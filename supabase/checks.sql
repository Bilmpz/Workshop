-- Køres af .github/scripts/migrate.mjs i samme transaktion som migrationerne, lige før commit.
-- Fejler et tjek, rulles hele opdateringen tilbage, og den gamle version kører videre.
savepoint route_check;

do $$
begin
  if (public.route_hello() ->> 'version')::int <> 2 then
    raise exception 'route_hello svarer ikke med version 2';
  end if;
  if (select count(distinct level) from route.maps) <> (select count(*) from route.levels) then
    raise exception 'der mangler kort til en bane';
  end if;
  if not exists (select 1 from public.admin_secret) then
    raise exception 'public.admin_secret er tom, så underviseren kan ikke logge ind';
  end if;
end $$;

set local role anon;

do $$
declare
  joined jsonb;
  player uuid;
begin
  joined := public.route_join('ZZCHECK', 'Kontrol');
  player := (joined -> 'state' ->> 'id')::uuid;
  perform public.route_state(player, joined ->> 'token');

  begin
    perform public.route_ticket(player, joined ->> 'token', 1);
    raise exception 'en bane kunne åbnes, før spillet var startet';
  exception when raise_exception then
    if sqlerrm <> 'not_started' then raise; end if;
  end;

  begin
    update public.players set score = 800 where id = player;
    raise exception 'eleverne kan stadig skrive direkte i players';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.rooms (session, paused) values ('ZZCHECK', false);
    raise exception 'eleverne kan stadig skrive direkte i rooms';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.admin_secret;
    raise exception 'eleverne kan læse admin_secret';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from route.maps;
    raise exception 'eleverne kan læse kortene';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
rollback to savepoint route_check;
