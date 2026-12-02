-- ROUTE//EU v2 · Databasen afgør spillet
--
-- Efter denne migration kan eleverne kun læse tabellerne og kalde funktionerne i afsnit 7.
-- Kort, ruter, point, tid, hints, pause og baner afgøres her, ikke i browseren.
-- Underviser-PIN'en i public.admin_secret bevares.
-- Interne tabeller og hjælpefunktioner ligger i skemaet route, som API'et ikke kan se.

create schema if not exists route;
revoke all on schema route from public, anon, authenticated;

-- 1) Point fra før v2 kan ikke kontrolleres. De gemmes i route.v1_players og
--    route.v1_events, og spillet starter forfra med alle baner låst.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'players' and column_name = 'clock_ms'
  ) then
    create table if not exists route.v1_players as table public.players;
    create table if not exists route.v1_events as table public.events;
    delete from public.events;
    delete from public.players;
    update public.rooms set paused = (session like '%-bane-%'), updated_at = now();
  end if;
end $$;

-- 2) Baner, lande og kort ------------------------------------------------------
create table if not exists route.countries (
  code     text primary key,
  name     text not null,
  currency text not null,
  eu       boolean not null
);

create table if not exists route.levels (
  id           int primary key,
  title        text not null,
  par          int not null,
  test_keys    text[] not null default '{}',
  random_tests int not null default 0,
  hint_enc     text not null default ''
);

create table if not exists route.maps (
  level int not null references route.levels (id) on delete cascade,
  key   text not null,
  map   jsonb not null,
  primary key (level, key)
);

-- 3) Spillere og adgang --------------------------------------------------------
alter table public.players
  add column if not exists skipped       int[]       not null default '{}',
  add column if not exists hinted        int[]       not null default '{}',
  add column if not exists tries         jsonb       not null default '{}'::jsonb,
  add column if not exists score_time_ms bigint      not null default 0,
  add column if not exists clock_ms      bigint      not null default 0,
  add column if not exists clock_since   timestamptz,
  add column if not exists flags         jsonb       not null default '{}'::jsonb;

create unique index if not exists players_session_name on public.players (session, lower(name));

create table if not exists route.secrets (
  player_id  uuid primary key references public.players (id) on delete cascade,
  token_hash text not null
);

create table if not exists route.tickets (
  id         uuid primary key default gen_random_uuid(),
  player_id  uuid not null references public.players (id) on delete cascade,
  level      int not null,
  map_keys   text[] not null,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);
create index if not exists tickets_player on route.tickets (player_id, created_at);

create table if not exists route.admin_sessions (
  token_hash text primary key,
  expires_at timestamptz not null
);

create table if not exists route.attempts (
  kind   text not null,
  source text not null,
  at     timestamptz not null default now()
);
create index if not exists attempts_lookup on route.attempts (kind, source, at);

-- 4) Ingen skriver direkte i tabellerne ----------------------------------------
do $$
declare
  rule record;
begin
  for rule in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('players', 'events', 'rooms') and cmd <> 'SELECT'
  loop
    execute format('drop policy %I on public.%I', rule.policyname, rule.tablename);
  end loop;
end $$;

revoke insert, update, delete, truncate, references, trigger
  on public.players, public.events, public.rooms from anon, authenticated;
grant select on public.players, public.events, public.rooms to anon, authenticated;
revoke all on public.admin_secret from anon, authenticated;
revoke execute on function public.check_pin(text) from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon, authenticated;

-- 5) Hjælpefunktioner ----------------------------------------------------------
create or replace function route.now() returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('route.now', true), '')::timestamptz, now())
$$;

create or replace function route.millis(p_span interval) returns bigint
language sql immutable set search_path = '' as $$
  select floor(extract(epoch from p_span) * 1000)::bigint
$$;

create or replace function route.epoch(p_at timestamptz) returns bigint
language sql immutable set search_path = '' as $$
  select floor(extract(epoch from p_at) * 1000)::bigint
$$;

create or replace function route.level_count() returns int
language sql stable set search_path = '' as $$
  select count(*)::int from route.levels
$$;

create or replace function route.fail(p_code text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code using errcode = 'P0001';
end $$;

-- The switches live in public.rooms: '<code>' is the pause, '<code>-bane-N' unlocks level N
-- and '<code>-slut' ends the game.
create or replace function route.room(p_session text)
returns table (paused boolean, ended boolean, unlocked int, started_at timestamptz)
language plpgsql stable set search_path = '' as $$
declare
  level_row public.rooms;
begin
  paused := coalesce((select r.paused from public.rooms r where r.session = p_session), false);
  ended := coalesce((select r.paused from public.rooms r where r.session = p_session || '-slut'), false);
  unlocked := 0;
  started_at := null;
  loop
    select * into level_row from public.rooms r where r.session = p_session || '-bane-' || (unlocked + 1);
    exit when not found or level_row.paused;
    if unlocked = 0 then
      started_at := level_row.updated_at;
    end if;
    unlocked := unlocked + 1;
    exit when unlocked >= 50;
  end loop;
  return next;
end $$;

create or replace function route.passed(p public.players, p_level int) returns boolean
language sql immutable set search_path = '' as $$
  select (p.best ? p_level::text) or p_level = any (p.skipped)
$$;

create or replace function route.frontier(p public.players) returns int
language plpgsql stable set search_path = '' as $$
declare
  level int := 1;
  total int := route.level_count();
begin
  while level <= total and route.passed(p, level) loop
    level := level + 1;
  end loop;
  return level;
end $$;

create or replace function route.can_open(p public.players, p_level int, p_unlocked int) returns boolean
language sql stable set search_path = '' as $$
  select p_level between 1 and least(p_unlocked, route.level_count())
     and (p_level = 1 or route.passed(p, p_level - 1))
$$;

create or replace function route.require_play(p_session text) returns void
language plpgsql stable set search_path = '' as $$
declare
  room record;
begin
  select * into room from route.room(p_session);
  if room.unlocked = 0 then perform route.fail('not_started'); end if;
  if room.ended then perform route.fail('ended'); end if;
  if room.paused then perform route.fail('paused'); end if;
end $$;

create or replace function route.clock_ms(p public.players, p_at timestamptz) returns bigint
language sql immutable set search_path = '' as $$
  select p.clock_ms + case when p.clock_since is null then 0 else greatest(0, route.millis(p_at - p.clock_since)) end
$$;

-- The clock runs while the game is on and the player has an unlocked level left to pass.
create or replace function route.tick(p_player uuid) returns void
language plpgsql set search_path = '' as $$
declare
  p public.players;
  room record;
  should_run boolean;
  at timestamptz := route.now();
begin
  select * into p from public.players where id = p_player for update;
  if not found then return; end if;
  select * into room from route.room(p.session);
  should_run := room.unlocked > 0 and not room.paused and not room.ended
    and route.frontier(p) <= least(room.unlocked, route.level_count());
  if should_run and p.clock_since is null then
    update public.players set clock_since = at where id = p_player;
  elsif not should_run and p.clock_since is not null then
    update public.players set clock_ms = route.clock_ms(p, at), clock_since = null where id = p_player;
  end if;
end $$;

create or replace function route.tick_session(p_session text) returns void
language plpgsql set search_path = '' as $$
declare
  member uuid;
begin
  for member in select id from public.players where session = p_session order by id loop
    perform route.tick(member);
  end loop;
end $$;

create or replace function route.on_room_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform route.tick_session(split_part(new.session, '-', 1));
  return null;
end $$;

drop trigger if exists route_room_change on public.rooms;
create trigger route_room_change after insert or update on public.rooms
  for each row execute function route.on_room_change();

-- String.prototype.trim()
create or replace function route.js_trim(p_text text) returns text
language sql immutable set search_path = '' as $$
  select btrim(p_text, E' \t\n\r\u000b\u000c\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff')
$$;

-- Number(text) from JavaScript. NaN is returned as null.
create or replace function route.js_number(p_text text) returns double precision
language plpgsql immutable set search_path = '' as $$
declare
  s text := route.js_trim(coalesce(p_text, ''));
  base int;
  digits text;
  result double precision := 0;
begin
  if s = '' then
    return 0;
  end if;
  if s ~ '^[+-]?Infinity$' then
    return case when left(s, 1) = '-' then '-Infinity'::double precision else 'Infinity'::double precision end;
  end if;
  if s ~ '^0[xXoObB][0-9A-Fa-f]+$' then
    base := case lower(substr(s, 2, 1)) when 'x' then 16 when 'o' then 8 else 2 end;
    digits := lower(substr(s, 3));
    if (base = 8 and digits ~ '[^0-7]') or (base = 2 and digits ~ '[^01]') then
      return null;
    end if;
    for i in 1 .. length(digits) loop
      result := result * base + (strpos('0123456789abcdef', substr(digits, i, 1)) - 1);
    end loop;
    return result;
  end if;
  if s !~ '^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$' then
    return null;
  end if;
  begin
    return s::double precision;
  exception when numeric_value_out_of_range then
    if s ~ '[eE]-' then
      return 0;
    end if;
    return case when left(s, 1) = '-' then '-Infinity'::double precision else 'Infinity'::double precision end;
  end;
end $$;

-- String(value) from JavaScript for the scalar values a trace can hold.
create or replace function route.js_string(p_value jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_value is null then 'undefined'
    when jsonb_typeof(p_value) = 'null' then 'null'
    else p_value #>> '{}'
  end
$$;

create or replace function route.cell(p_map jsonb, p_x int, p_y int) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_x < 0 or p_y < 0 or p_x >= (p_map ->> 'w')::int or p_y >= (p_map ->> 'h')::int then null
    else p_map -> 'cells' -> p_y ->> p_x
  end
$$;

create or replace function route.land(p_map jsonb, p_x int, p_y int) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_x < 0 or p_y < 0 or p_x >= (p_map ->> 'w')::int or p_y >= (p_map ->> 'h')::int then null
    else p_map -> 'land' -> p_y ->> p_x
  end
$$;

create or replace function route.is_eu(p_code text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select c.eu from route.countries c where c.code = p_code), false)
$$;

-- Replays the truck's orders on a map with the rules of src/engine/world.js and replay.js.
create or replace function route.replay(p_map jsonb, p_trace jsonb) returns text
language plpgsql stable set search_path = '' as $$
declare
  dx constant int[] := array[0, 1, 0, -1];
  dy constant int[] := array[-1, 0, 1, 0];
  x int := (p_map -> 'start' ->> 'x')::int;
  y int := (p_map -> 'start' ->> 'y')::int;
  dir int := (p_map -> 'start' ->> 'dir')::int;
  carrying boolean := coalesce((p_map ->> 'data')::boolean, false);
  gdpr boolean := coalesce((p_map ->> 'gdpr')::boolean, false);
  reported boolean := false;
  paid text[] := '{}';
  moves int := 0;
  step jsonb;
  ax int;
  ay int;
  cell text;
  land text;
  value double precision;
begin
  if jsonb_typeof(p_trace) is distinct from 'object' then
    return 'error';
  end if;
  for step in
    select t.value from jsonb_array_elements(
      case when jsonb_typeof(p_trace -> 'actions') = 'array' then p_trace -> 'actions' else '[]'::jsonb end) t
  loop
    continue when jsonb_typeof(step) not in ('object', 'array');
    continue when step ->> 't' = 'log';
    if moves >= 400 then
      return 'crash';
    end if;
    moves := moves + 1;
    ax := x + dx[dir + 1];
    ay := y + dy[dir + 1];
    case step ->> 't'
      when 'move' then
        cell := route.cell(p_map, ax, ay);
        if cell is null or cell = '' or cell = '#' then return 'crash'; end if;
        if cell = 'B' and not (format('%s,%s', ax, ay) = any (paid)) then return 'crash'; end if;
        land := route.land(p_map, ax, ay);
        if gdpr and carrying and coalesce(land, '') <> '' and not route.is_eu(land) then return 'crash'; end if;
        x := ax;
        y := ay;
      when 'turn' then
        dir := (dir + case when route.js_number(route.js_string(step -> 'r')) < 0 then 3 else 1 end) % 4;
      when 'pay' then
        if route.cell(p_map, ax, ay) is distinct from 'B' or format('%s,%s', ax, ay) = any (paid) then
          return 'crash';
        end if;
        if upper(route.js_trim(route.js_string(step -> 'v'))) is distinct from
           (select c.currency from route.countries c where c.code = route.land(p_map, ax, ay)) then
          return 'crash';
        end if;
        paid := paid || format('%s,%s', ax, ay);
      when 'report' then
        if x <> (p_map -> 'goal' ->> 'x')::int or y <> (p_map -> 'goal' ->> 'y')::int then return 'crash'; end if;
        value := route.js_number(route.js_string(step -> 'n'));
        if value is null or p_map ->> 'packages' is null or value <> (p_map ->> 'packages')::double precision then
          return 'crash';
        end if;
        reported := true;
      when 'drop' then
        if not carrying then return 'crash'; end if;
        land := route.land(p_map, ax, ay);
        if coalesce(land, '') = '' or route.is_eu(land) then return 'crash'; end if;
        carrying := false;
      else
        return 'crash';
    end case;
  end loop;

  case p_trace ->> 'status'
    when 'error' then return 'error';
    when 'halt' then return 'crash';
    when 'done' then
      if x = (p_map -> 'goal' ->> 'x')::int and y = (p_map -> 'goal' ->> 'y')::int then
        if coalesce((p_map ->> 'needReport')::boolean, false) and not reported then return 'stopped'; end if;
        return 'goal';
      end if;
      return 'stopped';
    else
      return 'error';
  end case;
end $$;

-- countLines() from src/game/scoring.js.
create or replace function route.count_lines(p_code text) returns int
language sql immutable set search_path = '' as $$
  select count(*)::int
  from regexp_split_to_table(regexp_replace(coalesce(p_code, ''), '/\*.*?\*/', '', 'g'), E'\n') as line
  where regexp_replace(regexp_replace(line, '//[^\n\r\u2028\u2029]*$', ''), '[{};\t\n\u000b\u000c\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]', '', 'g') <> ''
$$;

create or replace function route.score(p_lines int, p_par int, p_hinted boolean) returns int
language sql immutable set search_path = '' as $$
  select greatest(20, 100 - 10 * greatest(0, p_lines - p_par) - case when p_hinted then 30 else 0 end)
$$;

create or replace function route.token_hash(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
$$;

create or replace function route.new_token() returns text
language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
$$;

create or replace function route.player(p_player uuid, p_token text) returns public.players
language plpgsql set search_path = '' as $$
declare
  p public.players;
begin
  select pl.* into p
  from public.players pl
  join route.secrets s on s.player_id = pl.id
  where pl.id = p_player and s.token_hash = route.token_hash(p_token)
  for update of pl;
  if not found then
    perform route.fail('unknown_player');
  end if;
  return p;
end $$;

create or replace function route.state(p_player uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(p) || jsonb_build_object(
    'now', route.epoch(route.now()),
    'room', (select to_jsonb(r) from route.room(p.session) r))
  from public.players p
  where p.id = p_player
$$;

create or replace function route.headers() returns json
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json
$$;

create or replace function route.source() returns text
language sql stable set search_path = '' as $$
  select coalesce(
    nullif(btrim(route.headers() ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(route.headers() ->> 'x-forwarded-for', ',', 1)), ''),
    nullif(btrim(route.headers() ->> 'x-real-ip'), ''),
    'unknown')
$$;

-- Counts an attempt and tells whether the caller is over its limit.
create or replace function route.limited(p_kind text, p_limit int, p_window interval) returns boolean
language plpgsql set search_path = '' as $$
declare
  caller text := route.source();
  checked_at timestamptz := route.now();
begin
  if (select count(*) from route.attempts a
      where a.kind = p_kind and a.source = caller and a.at > checked_at - p_window) >= p_limit then
    return true;
  end if;
  insert into route.attempts (kind, source, at) values (p_kind, caller, checked_at);
  delete from route.attempts a where a.at < checked_at - interval '1 day';
  return false;
end $$;

create or replace function route.admin_ok(p_token text) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from route.admin_sessions s
    where s.token_hash = route.token_hash(p_token) and s.expires_at > route.now())
$$;

-- Hints are stored scrambled so they cannot be read straight out of the repository.
create or replace function route.unscramble(p_data text, p_salt text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  data bytea := decode(coalesce(p_data, ''), 'base64');
  stream bytea := ''::bytea;
  block int := 0;
begin
  while length(stream) < length(data) loop
    stream := stream || sha256(convert_to(format('route-eu/v2/%s/%s', p_salt, block), 'UTF8'));
    block := block + 1;
  end loop;
  for i in 0 .. length(data) - 1 loop
    data := set_byte(data, i, get_byte(data, i) # get_byte(stream, i));
  end loop;
  return convert_from(data, 'UTF8');
end $$;

-- 6) Lås det interne skema -----------------------------------------------------
revoke execute on all functions in schema route from public, anon, authenticated;
alter table route.countries enable row level security;
alter table route.levels enable row level security;
alter table route.maps enable row level security;
alter table route.secrets enable row level security;
alter table route.tickets enable row level security;
alter table route.admin_sessions enable row level security;
alter table route.attempts enable row level security;
alter table if exists route.v1_players enable row level security;
alter table if exists route.v1_events enable row level security;
revoke all on all tables in schema route from public, anon, authenticated;

-- 7) Spillets API --------------------------------------------------------------
create or replace function public.route_hello() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'version', 2,
    'now', route.epoch(route.now()),
    'levels', route.level_count(),
    'via', case
      when route.headers() ->> 'cf-connecting-ip' is not null then 'cf'
      when route.headers() ->> 'x-forwarded-for' is not null then 'xff'
      when route.headers() ->> 'x-real-ip' is not null then 'real-ip'
      else 'none'
    end)
$$;

create or replace function public.route_join(p_session text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  clean text := regexp_replace(route.js_trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  token text := route.new_token();
  new_id uuid := gen_random_uuid();
  room record;
  at timestamptz := route.now();
begin
  if coalesce(p_session, '') !~ '^[A-Za-z0-9]{1,16}$' then perform route.fail('bad_session'); end if;
  if char_length(clean) < 2 then perform route.fail('name_short'); end if;
  if char_length(clean) > 20 then perform route.fail('name_long'); end if;
  if clean ~ '[0-9<>"\\/@#$%^&*_=+~;:,!?(){}|`\u0001-\u001f\u007f-\u009f\u00ad\u2000-\u206f\ufeff]'
     or clean ~ '\[' or clean ~ '\]' then
    perform route.fail('name_chars');
  end if;
  select * into room from route.room(p_session);
  if room.ended then perform route.fail('ended'); end if;
  if (select count(*) from public.players where session = p_session) >= 200 then
    perform route.fail('full');
  end if;
  if route.source() <> 'unknown' and route.limited('join', 80, interval '10 minutes') then
    perform route.fail('slow_down');
  end if;
  begin
    insert into public.players (id, session, name, level, score, solved, best, attempts, hints,
                                level_started_at, updated_at, joined_at)
    values (new_id, p_session, clean, 1, 0, 0, '{}'::jsonb, 0, 0, at, at, at);
  exception when unique_violation then
    perform route.fail('name_taken');
  end;
  insert into route.secrets (player_id, token_hash) values (new_id, route.token_hash(token));
  perform route.tick(new_id);
  insert into public.events (session, player_id, name, kind, created_at)
  values (p_session, new_id, clean, 'join', at);
  return jsonb_build_object('token', token, 'state', route.state(new_id));
end $$;

create or replace function public.route_state(p_player uuid, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.players;
begin
  p := route.player(p_player, p_token);
  return route.state(p.id);
end $$;

-- A ticket fixes the maps the player's next run is judged on.
create or replace function public.route_ticket(p_player uuid, p_token text, p_level int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.players;
  room record;
  level_row route.levels;
  display_key text;
  test_keys text[];
  ticket_id uuid;
  at timestamptz := route.now();
begin
  p := route.player(p_player, p_token);
  perform route.require_play(p.session);
  select * into room from route.room(p.session);
  select * into level_row from route.levels l where l.id = p_level;
  if not found or not route.can_open(p, p_level, room.unlocked) then
    perform route.fail('locked');
  end if;
  if (select count(*) from route.tickets t where t.player_id = p.id and t.created_at > at - interval '1 minute') >= 40 then
    perform route.fail('slow_down');
  end if;

  select m.key into display_key from route.maps m where m.level = p_level order by random() limit 1;
  if level_row.random_tests > 0 then
    select coalesce(array_agg(k.key), '{}') into test_keys
    from (
      select m.key from route.maps m
      where m.level = p_level and m.key <> display_key
      order by random() limit level_row.random_tests
    ) k;
  else
    test_keys := level_row.test_keys;
  end if;

  insert into route.tickets (player_id, level, map_keys, created_at)
  values (p.id, p_level, array[display_key] || test_keys, at)
  returning id into ticket_id;
  delete from route.tickets t where t.player_id = p.id and t.created_at < at - interval '1 hour';

  update public.players set
    level = p_level,
    level_started_at = case when level = p_level then level_started_at else at end,
    attempts = coalesce((tries ->> p_level::text)::int, 0),
    updated_at = at
  where id = p.id;

  return jsonb_build_object(
    'ticket', ticket_id,
    'maps', (
      select jsonb_agg(m.map order by k.ord)
      from unnest(array[display_key] || test_keys) with ordinality as k(key, ord)
      join route.maps m on m.level = p_level and m.key = k.key),
    'state', route.state(p.id));
end $$;

create or replace function public.route_submit(
  p_player uuid, p_token text, p_ticket uuid, p_code text, p_traces jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.players;
  room record;
  ticket route.tickets;
  level_row route.levels;
  map jsonb;
  statuses text[] := '{}';
  kind text;
  lines int;
  hinted boolean;
  score int;
  previous int;
  improved boolean := false;
  total int;
  solved_count int;
  new_tries jsonb;
  at timestamptz := route.now();
begin
  p := route.player(p_player, p_token);
  select * into ticket from route.tickets t where t.id = p_ticket and t.player_id = p.id for update;
  if not found or ticket.used_at is not null or ticket.created_at < at - interval '15 minutes' then
    perform route.fail('ticket');
  end if;
  update route.tickets set used_at = at where id = ticket.id;

  perform route.require_play(p.session);
  select * into room from route.room(p.session);
  if not route.can_open(p, ticket.level, room.unlocked) then
    perform route.fail('locked');
  end if;
  if jsonb_typeof(p_traces) is distinct from 'array' or jsonb_array_length(p_traces) <> cardinality(ticket.map_keys) then
    perform route.fail('bad_traces');
  end if;
  if octet_length(p_traces::text) > 500000 or char_length(coalesce(p_code, '')) > 20000 then
    perform route.fail('too_large');
  end if;

  for i in 1 .. cardinality(ticket.map_keys) loop
    select m.map into map from route.maps m where m.level = ticket.level and m.key = ticket.map_keys[i];
    if not found then perform route.fail('ticket'); end if;
    statuses := statuses || route.replay(map, p_traces -> (i - 1));
  end loop;

  select * into level_row from route.levels l where l.id = ticket.level;
  lines := route.count_lines(p_code);
  hinted := ticket.level = any (p.hinted);
  previous := (p.best ->> ticket.level::text)::int;

  if (select bool_and(s = 'goal') from unnest(statuses) s) then
    kind := 'solved';
    score := route.score(lines, level_row.par, hinted);
    improved := previous is null or score > previous;
    if improved then
      p.best := p.best || jsonb_build_object(ticket.level::text, score);
      total := (select coalesce(sum(value::int), 0) from jsonb_each_text(p.best));
      solved_count := (select count(*) from jsonb_object_keys(p.best));
      update public.players set
        best = p.best,
        score_time_ms = case when total > p.score then route.clock_ms(p, at) else score_time_ms end,
        score = total,
        solved = solved_count,
        last_result = 'goal',
        updated_at = at
      where id = p.id;
      if previous is null then
        insert into public.events (session, player_id, name, kind, level, points, created_at)
        values (p.session, p.id, p.name, 'solve', ticket.level, score, at);
        if solved_count = route.level_count() then
          insert into public.events (session, player_id, name, kind, created_at)
          values (p.session, p.id, p.name, 'finish', at);
        end if;
      else
        insert into public.events (session, player_id, name, kind, level, points, created_at)
        values (p.session, p.id, p.name, 'improve', ticket.level, score - previous, at);
      end if;
    else
      update public.players set last_result = 'goal', updated_at = at where id = p.id;
    end if;
  else
    kind := case when statuses[1] = 'goal' then 'unstable' else 'failed' end;
    new_tries := p.tries;
    if previous is null then
      new_tries := jsonb_set(new_tries, array[ticket.level::text],
        to_jsonb(coalesce((new_tries ->> ticket.level::text)::int, 0) + 1));
    end if;
    update public.players set
      tries = new_tries,
      attempts = coalesce((new_tries ->> ticket.level::text)::int, 0),
      last_result = case when kind = 'unstable' then 'ustabil' else statuses[1] end,
      updated_at = at
    where id = p.id;
  end if;

  perform route.tick(p.id);
  return jsonb_build_object(
    'results', to_jsonb(statuses),
    'outcome', jsonb_build_object(
      'kind', kind, 'score', score, 'previous', previous, 'improved', improved, 'lines', lines, 'hinted', hinted),
    'state', route.state(p.id));
end $$;

create or replace function public.route_hint(p_player uuid, p_token text, p_level int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.players;
  room record;
  level_row route.levels;
begin
  p := route.player(p_player, p_token);
  select * into level_row from route.levels l where l.id = p_level;
  if not found then perform route.fail('locked'); end if;
  if not p_level = any (p.hinted) then
    perform route.require_play(p.session);
    select * into room from route.room(p.session);
    if not route.can_open(p, p_level, room.unlocked) then perform route.fail('locked'); end if;
    update public.players set
      hinted = array_append(hinted, p_level),
      hints = cardinality(hinted) + 1,
      updated_at = route.now()
    where id = p.id;
  end if;
  return jsonb_build_object(
    'hint', route.unscramble(level_row.hint_enc, 'hint/' || p_level),
    'state', route.state(p.id));
end $$;

create or replace function public.route_skip(p_player uuid, p_token text, p_level int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.players;
  room record;
begin
  p := route.player(p_player, p_token);
  perform route.require_play(p.session);
  select * into room from route.room(p.session);
  if not route.can_open(p, p_level, room.unlocked) then perform route.fail('locked'); end if;
  if route.passed(p, p_level) then perform route.fail('already_passed'); end if;
  if p_level >= route.level_count() then perform route.fail('last_level'); end if;
  if coalesce((p.tries ->> p_level::text)::int, 0) < 4 then perform route.fail('too_early'); end if;
  update public.players set skipped = array_append(skipped, p_level), updated_at = route.now() where id = p.id;
  perform route.tick(p.id);
  return route.state(p.id);
end $$;

create or replace function public.route_flag(p_player uuid, p_token text, p_kind text, p_ms int default 0)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.players;
  new_flags jsonb;
begin
  p := route.player(p_player, p_token);
  if p_kind not in ('lock', 'away', 'edit') then perform route.fail('bad_flag'); end if;
  new_flags := p.flags || jsonb_build_object(p_kind, coalesce((p.flags ->> p_kind)::int, 0) + 1);
  if p_kind = 'away' then
    new_flags := new_flags || jsonb_build_object(
      'awayMs', coalesce((p.flags ->> 'awayMs')::bigint, 0) + least(greatest(coalesce(p_ms, 0), 0), 3600000));
  end if;
  update public.players set flags = new_flags where id = p.id;
end $$;

-- The teacher signs in once with the PIN and gets a key for the rest of the day, so a class
-- guessing PINs can only block new sign-ins, never the teacher who is already in.
create or replace function public.route_admin_login(p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  token text := route.new_token();
  expires timestamptz := route.now() + interval '12 hours';
begin
  if (select count(*) from route.attempts a
      where a.kind = 'pin' and a.source = route.source() and a.at > route.now() - interval '10 minutes') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;
  if coalesce(p_pin, '') = '' or not exists (select 1 from public.admin_secret s where s.pin = p_pin) then
    perform route.limited('pin', 1000000, interval '10 minutes');
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  delete from route.admin_sessions s where s.expires_at < route.now();
  insert into route.admin_sessions (token_hash, expires_at) values (route.token_hash(token), expires);
  return jsonb_build_object('ok', true, 'token', token, 'expires', route.epoch(expires));
end $$;

create or replace function public.route_admin(p_admin text, p_session text, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  room record;
  at timestamptz := route.now();
begin
  if not route.admin_ok(p_admin) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if coalesce(p_session, '') !~ '^[A-Za-z0-9]{1,16}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_session');
  end if;
  select * into room from route.room(p_session);

  case p_action
    when 'check' then
      null;
    when 'logout' then
      delete from route.admin_sessions s where s.token_hash = route.token_hash(p_admin);
    when 'pause', 'resume' then
      insert into public.rooms (session, paused, updated_at) values (p_session, p_action = 'pause', at)
      on conflict (session) do update set paused = excluded.paused, updated_at = excluded.updated_at;
    when 'unlock' then
      if room.ended then return jsonb_build_object('ok', false, 'error', 'ended'); end if;
      if room.unlocked >= route.level_count() then return jsonb_build_object('ok', false, 'error', 'all_open'); end if;
      insert into public.rooms (session, paused, updated_at)
      values (p_session || '-bane-' || (room.unlocked + 1), false, at)
      on conflict (session) do update set paused = false, updated_at = excluded.updated_at;
    when 'end', 'reopen' then
      insert into public.rooms (session, paused, updated_at) values (p_session || '-slut', p_action = 'end', at)
      on conflict (session) do update set paused = excluded.paused, updated_at = excluded.updated_at;
    when 'reset' then
      delete from public.events where session = p_session;
      delete from public.players where session = p_session;
      update public.rooms set paused = true, updated_at = at where session like p_session || '-bane-%' and not paused;
      update public.rooms set paused = false, updated_at = at where session = p_session || '-slut' and paused;
    else
      return jsonb_build_object('ok', false, 'error', 'bad_action');
  end case;

  select * into room from route.room(p_session);
  return jsonb_build_object('ok', true, 'room', to_jsonb(room));
end $$;

create or replace function public.route_admin_remove(p_admin text, p_player uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not route.admin_ok(p_admin) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  delete from public.events where player_id = p_player;
  delete from public.players where id = p_player;
  return jsonb_build_object('ok', found);
end $$;

revoke execute on function
  public.route_hello(),
  public.route_join(text, text),
  public.route_state(uuid, text),
  public.route_ticket(uuid, text, int),
  public.route_submit(uuid, text, uuid, text, jsonb),
  public.route_hint(uuid, text, int),
  public.route_skip(uuid, text, int),
  public.route_flag(uuid, text, text, int),
  public.route_admin_login(text),
  public.route_admin(text, text, text),
  public.route_admin_remove(text, uuid)
from public;

grant execute on function
  public.route_hello(),
  public.route_join(text, text),
  public.route_state(uuid, text),
  public.route_ticket(uuid, text, int),
  public.route_submit(uuid, text, uuid, text, jsonb),
  public.route_hint(uuid, text, int),
  public.route_skip(uuid, text, int),
  public.route_flag(uuid, text, text, int),
  public.route_admin_login(text),
  public.route_admin(text, text, text),
  public.route_admin_remove(text, uuid)
to anon, authenticated;

-- PostgREST skal kende de nye funktioner med det samme.
notify pgrst, 'reload schema';
