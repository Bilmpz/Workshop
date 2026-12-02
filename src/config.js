export const config = Object.freeze({
  version: "v1.0",
  room: "AAU",
  supabase: Object.freeze({
    url: "https://azgwfkevijzrvgrheqeb.supabase.co",
    key: "sb_publishable_x2YSt8MfjV1FRwaOdEiUAw_cfPMoAK7",
    library: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js",
  }),
  localPin: "2026",
});

export const isLive = () => Boolean(config.supabase.url && config.supabase.key);
