// The part of supabase-js the game uses, talking to dev/server.mjs instead of Supabase.
(() => {
  function createClient(url) {
    const base = url.replace(/\/$/, "");

    async function post(path, body) {
      try {
        const response = await fetch(`${base}${path}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return await response.json();
      } catch (error) {
        return { data: null, error: { message: `TypeError: ${error.message}`, code: "" } };
      }
    }

    class Query {
      constructor(table) {
        this.query = { table, columns: "*", filters: [], order: null, limit: null };
      }
      select(columns = "*") {
        this.query.columns = columns;
        return this;
      }
      eq(column, value) {
        this.query.filters.push({ op: "eq", column, value });
        return this;
      }
      in(column, value) {
        this.query.filters.push({ op: "in", column, value });
        return this;
      }
      order(column, { ascending = true } = {}) {
        this.query.order = { column, ascending };
        return this;
      }
      limit(count) {
        this.query.limit = count;
        return this;
      }
      then(resolve, reject) {
        return post("/select", this.query).then(resolve, reject);
      }
    }

    const channels = new Set();
    let source = null;

    function connect() {
      if (source) return;
      source = new EventSource(`${base}/realtime`);
      source.onopen = () => channels.forEach((channel) => channel.status("SUBSCRIBED"));
      source.onerror = () => channels.forEach((channel) => channel.status("CHANNEL_ERROR"));
      source.onmessage = (event) => {
        const change = JSON.parse(event.data);
        channels.forEach((channel) => channel.dispatch(change));
      };
    }

    class Channel {
      constructor() {
        this.handlers = [];
        this.callback = null;
      }
      on(_type, filter, handler) {
        this.handlers.push({ filter, handler });
        return this;
      }
      subscribe(callback) {
        this.callback = callback;
        channels.add(this);
        connect();
        if (source.readyState === EventSource.OPEN) setTimeout(() => this.status("SUBSCRIBED"), 0);
        return this;
      }
      status(value) {
        this.callback?.(value);
      }
      dispatch(change) {
        for (const { filter, handler } of this.handlers) {
          if (filter.table && filter.table !== change.table) continue;
          if (filter.event && filter.event !== "*" && filter.event !== change.eventType) continue;
          if (filter.filter && change.eventType !== "DELETE") {
            const [column, condition] = filter.filter.split("=");
            if (String(change.new?.[column]) !== condition.replace(/^eq\./, "")) continue;
          }
          handler(change);
        }
      }
    }

    return {
      rpc: (fn, args = {}) => post(`/rpc/${fn}`, args),
      from: (table) => new Query(table),
      channel: () => new Channel(),
      removeChannel: (channel) => channels.delete(channel),
    };
  }

  window.supabase = { createClient };
})();
