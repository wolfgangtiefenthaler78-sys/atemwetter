-- Tipp der Woche: jeden Montag einmal für jeden Ort erstellt und gespeichert, damit er die ganze Woche
-- gleich bleibt und alle denselben Tipp sehen. Erstellt von der Edge Function „weekly-tip“
-- (gleiche Rechnung wie die App, src/tips.js). Die App liest nur; fehlt ein Tipp, rechnet sie selbst.
create table if not exists public.weekly_tips (
  week       text not null,                       -- ISO-Woche, z. B. '2026-W52'
  place_id   text not null references public.places(id) on delete cascade,
  title      text not null,
  text       text not null,
  created_at timestamptz not null default now(),
  primary key (week, place_id)
);
alter table public.weekly_tips enable row level security;
drop policy if exists "weekly_tips lesen" on public.weekly_tips;
create policy "weekly_tips lesen" on public.weekly_tips for select to anon, authenticated using (true);
-- Schreiben nur mit service_role (Edge Function); keine Regeln für anon/authenticated.

-- Ruft die Edge Function auf, wenn es für diese Woche noch keinen Tipp gibt und die Luftwerte von heute
-- schon geschrieben sind. Läuft täglich mehrmals am Morgen: normal klappt es am Montag, sonst wird nachgeholt.
create or replace function public.trigger_weekly_tip()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today  date := (now() at time zone 'Europe/Vienna')::date;
  v_week   text := to_char(v_today, 'IYYY-"W"IW');
  v_last   timestamptz;
  v_called timestamptz;
begin
  delete from public.weekly_tips where created_at < now() - interval '8 weeks';
  if exists (select 1 from public.weekly_tips where week = v_week) then
    return 'Tipp der Woche ' || v_week || ' vorhanden';
  end if;
  select max(updated_at) into v_last from public.air_days;
  if v_last is null or (v_last at time zone 'Europe/Vienna')::date <> v_today then
    return 'Tipp der Woche: wartet auf die Luftwerte von heute';
  end if;
  select nullif(value, '')::timestamptz into v_called from public.app_secrets where name = 'weekly_tip_called_at';
  if v_called is not null and v_called > now() - interval '30 minutes' then
    return 'Tipp der Woche: wird erstellt';
  end if;
  perform net.http_post(
    url := 'https://evrcdznvgasiaszgxsnn.supabase.co/functions/v1/weekly-tip',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-key', (select value from public.app_secrets where name = 'cron_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000);
  insert into public.app_secrets (name, value) values ('weekly_tip_called_at', now()::text)
  on conflict (name) do update set value = excluded.value;
  return 'Tipp der Woche ' || v_week || ': wird erstellt';
end;
$$;
revoke all on function public.trigger_weekly_tip() from public, anon, authenticated;

-- 06:20 bis 11:20 Uhr Wiener Winterzeit (pg_cron rechnet in UTC), jeden Tag; tut nichts, solange der Tipp da ist.
select cron.unschedule('atemwetter-weekly-tip') where exists (select 1 from cron.job where jobname = 'atemwetter-weekly-tip');
select cron.schedule('atemwetter-weekly-tip', '20 5-10 * * *', $$ select public.trigger_weekly_tip(); $$);
