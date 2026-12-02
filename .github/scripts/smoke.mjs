// Checks the live game through the same API the students use, with the publishable key.

const { SUPABASE_URL: url, SUPABASE_KEY: key } = process.env;
const headers = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
const failures = [];

const rest = async (path, init = {}) => {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { ...headers, ...init.headers },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const expect = (ok, label) => {
  console.log(`${ok ? "ok  " : "FEJL"} ${label}`);
  if (!ok) failures.push(label);
};

const hello = await rest("rpc/route_hello", { method: "POST", body: "{}" });
expect(
  hello.status === 200 && hello.body?.version === 2,
  `route_hello svarer version 2 (${JSON.stringify(hello.body)})`,
);

const stranger = await rest("rpc/route_state", {
  method: "POST",
  body: JSON.stringify({ p_player: crypto.randomUUID(), p_token: "gæt" }),
});
expect(stranger.body?.message === "unknown_player", "en ukendt spiller bliver afvist");

const write = await rest("players", {
  method: "POST",
  body: JSON.stringify({ id: crypto.randomUUID(), session: "ZZSMOKE", name: "Snyd" }),
});
expect(write.status >= 400, `direkte skriv i players bliver afvist (${write.status})`);

const pause = await rest("rooms?session=eq.AAU", {
  method: "PATCH",
  body: JSON.stringify({ paused: false }),
});
expect(pause.status >= 400, `direkte ændring af pausen bliver afvist (${pause.status})`);

const pin = await rest("admin_secret?select=pin");
expect(pin.status >= 400, `admin_secret kan ikke læses (${pin.status})`);

const rooms = await rest("rooms?select=session,paused");
expect(rooms.status === 200, "scoreboardets tabeller kan læses");

if (failures.length) {
  console.error(`\n${failures.length} tjek fejlede.`);
  process.exit(1);
}
