/**
 * The small part of PostgREST the game uses: calling functions and reading tables, always
 * as the anon role with the request headers set, so row level security and grants apply
 * exactly as on Supabase.
 */
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function parseArguments(signature) {
  if (!signature) return [];
  return signature.split(", ").map((part) => {
    const [name, ...type] = part.replace(/ DEFAULT .*$/i, "").split(" ");
    return { name, type: type.join(" ") };
  });
}

const toError = (error) => ({
  code: error.code ?? "XX000",
  message: error.message,
  details: error.detail ?? null,
  hint: error.hint ?? null,
});

export async function createApi(db) {
  const { rows } = await db.query(`
    select p.proname as name, pg_get_function_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'`);
  const functions = new Map(rows.map((row) => [row.name, parseArguments(row.args)]));

  async function asAnon(work, { headers = {}, now = null } = {}) {
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.headers', $1, true)", [JSON.stringify(headers)]);
      if (now) await tx.query("select set_config('route.now', $1, true)", [now]);
      await tx.exec("set local role anon");
      return work(tx);
    });
  }

  async function rpc(name, args = {}, options = {}) {
    const params = functions.get(name);
    if (!params) {
      return {
        data: null,
        error: {
          code: "PGRST202",
          message: `Could not find the function public.${name} in the schema cache`,
        },
      };
    }
    const used = params.filter((param) => param.name in args);
    const values = used.map(({ name: key, type }) => {
      const value = args[key];
      if (value == null) return null;
      return type === "jsonb" || type === "json" ? JSON.stringify(value) : String(value);
    });
    const call = used.map((param, i) => `${param.name} => $${i + 1}::${param.type}`).join(", ");
    try {
      const result = await asAnon(
        (tx) => tx.query(`select public.${name}(${call}) as result`, values),
        options,
      );
      return { data: result.rows[0]?.result ?? null, error: null };
    } catch (error) {
      return { data: null, error: toError(error) };
    }
  }

  async function select({ table, columns = "*", filters = [], order = null, limit = null }, options = {}) {
    if (!IDENTIFIER.test(table)) return { data: null, error: { code: "PGRST", message: "bad table" } };
    const fields =
      columns === "*"
        ? "*"
        : columns
            .split(",")
            .map((column) => column.trim())
            .filter((column) => IDENTIFIER.test(column))
            .join(", ");
    const values = [];
    const where = filters.map(({ op, column, value }) => {
      if (!IDENTIFIER.test(column)) throw new Error("bad column");
      if (op === "in") {
        values.push(value.map(String));
        return `${column}::text = any($${values.length}::text[])`;
      }
      values.push(String(value));
      return `${column}::text = $${values.length}`;
    });
    let sql = `select ${fields} from public.${table}`;
    if (where.length) sql += ` where ${where.join(" and ")}`;
    if (order && IDENTIFIER.test(order.column))
      sql += ` order by ${order.column} ${order.ascending ? "asc" : "desc"}`;
    if (Number.isInteger(limit)) sql += ` limit ${limit}`;
    try {
      const result = await asAnon((tx) => tx.query(sql, values), options);
      return { data: result.rows, error: null };
    } catch (error) {
      return { data: null, error: toError(error) };
    }
  }

  return { rpc, select, asAnon };
}
