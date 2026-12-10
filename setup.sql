-- =====================================================================
-- Fit-App: Datenbank einrichten
-- In Supabase: SQL Editor → New query → alles einfügen → Run
-- =====================================================================

-- 1) Tabellen ---------------------------------------------------------

-- Ein Eintrag pro Tag (Werte aus Apple Health)
create table if not exists days (
  owner      uuid not null default auth.uid() references auth.users on delete cascade,
  date       date not null,
  steps      integer,
  kcal       integer,
  hr_rest    integer,
  hr_avg     integer,
  sleep      numeric(4,2),          -- Stunden
  updated_at timestamptz not null default now(),
  primary key (owner, date)
);

-- Workouts (von Hand oder aus Apple Health)
create table if not exists workouts (
  id         bigint generated always as identity primary key,
  owner      uuid not null default auth.uid() references auth.users on delete cascade,
  date       date not null,
  name       text not null,
  minutes    integer,
  kcal       integer,
  exercises  jsonb not null default '[]',   -- [{name, sets, reps, weight}]
  source     text not null default 'manual',
  created_at timestamptz not null default now()
);

-- Gespeicherte Trainingspläne
create table if not exists plans (
  id         bigint generated always as identity primary key,
  owner      uuid not null default auth.uid() references auth.users on delete cascade,
  plan       jsonb not null,
  created_at timestamptz not null default now()
);

-- Geheimer Schlüssel für den Kurzbefehl (nicht über die API lesbar)
create table if not exists ingest_tokens (
  token text primary key,
  owner uuid not null references auth.users on delete cascade
);

-- 2) Zugriffsschutz: jeder sieht nur seine eigenen Zeilen ------------

alter table days          enable row level security;
alter table workouts      enable row level security;
alter table plans         enable row level security;
alter table ingest_tokens enable row level security;   -- bewusst ohne Policy

drop policy if exists own_days on days;
create policy own_days on days for all
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists own_workouts on workouts;
create policy own_workouts on workouts for all
  using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists own_plans on plans;
create policy own_plans on plans for all
  using (owner = auth.uid()) with check (owner = auth.uid());

-- Nur angemeldete Nutzer dürfen über die API auf die Tabellen zugreifen
-- (die Policies oben beschränken das zusätzlich auf die eigenen Zeilen)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on days, workouts, plans to authenticated;
revoke all on days, workouts, plans, ingest_tokens from anon;

-- 3) Hilfsfunktion: Zahlen aus dem Kurzbefehl lesen --------------------
-- versteht "8.432", "8432", "7,2", "7.2", "520 kcal"
create or replace function to_num(t text) returns numeric
language plpgsql immutable as $$
declare s text := trim(coalesce(t, ''));
begin
  if s ~ '^\d{1,3}(\.\d{3})+$' then s := replace(s, '.', ''); end if;
  s := replace(s, ',', '.');
  s := regexp_replace(s, '[^0-9.\-]', '', 'g');
  if s = '' or s = '.' or s = '-' then return null; end if;
  return s::numeric;
exception when others then return null;
end $$;

-- 4) Eingang für den Kurzbefehl ---------------------------------------
-- Aufruf: POST /rest/v1/rpc/ingest  mit JSON
-- {"p_token":"…","p_datum":"2026-12-08","p_schritte":"8432","p_kcal":"520",
--  "p_ruhepuls":"58","p_puls":"72","p_schlaf":"25920",
--  "p_workout":"Krafttraining","p_workout_min":"55","p_workout_kcal":"340"}
-- Alle Felder außer p_token sind optional.
create or replace function ingest(
  p_token text,
  p_datum text default null,
  p_schritte text default null,
  p_kcal text default null,
  p_ruhepuls text default null,
  p_puls text default null,
  p_schlaf text default null,
  p_workout text default null,
  p_workout_min text default null,
  p_workout_kcal text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  o uuid;
  d date;
  sl numeric := to_num(p_schlaf);
begin
  select owner into o from ingest_tokens where token = p_token;
  if o is null then raise exception 'Ungültiger Schlüssel'; end if;

  begin
    d := coalesce(nullif(trim(p_datum), '')::date, (now() at time zone 'Europe/Berlin')::date);
  exception when others then
    d := (now() at time zone 'Europe/Berlin')::date;
  end;

  -- Schlaf kann in Sekunden, Minuten oder Stunden ankommen
  if sl > 1440 then sl := sl / 3600; elsif sl > 24 then sl := sl / 60; end if;

  insert into days (owner, date, steps, kcal, hr_rest, hr_avg, sleep, updated_at)
  values (o, d,
          round(to_num(p_schritte)), round(to_num(p_kcal)),
          round(to_num(p_ruhepuls)), round(to_num(p_puls)),
          round(sl, 2), now())
  on conflict (owner, date) do update set
    steps   = coalesce(excluded.steps,   days.steps),
    kcal    = coalesce(excluded.kcal,    days.kcal),
    hr_rest = coalesce(excluded.hr_rest, days.hr_rest),
    hr_avg  = coalesce(excluded.hr_avg,  days.hr_avg),
    sleep   = coalesce(excluded.sleep,   days.sleep),
    updated_at = now();

  if nullif(trim(coalesce(p_workout, '')), '') is not null then
    -- gleiches Workout am gleichen Tag nicht doppelt anlegen
    if not exists (select 1 from workouts
                   where owner = o and date = d and source = 'health'
                     and name = trim(p_workout)) then
      insert into workouts (owner, date, name, minutes, kcal, source)
      values (o, d, trim(p_workout), round(to_num(p_workout_min)),
              round(to_num(p_workout_kcal)), 'health');
    end if;
  end if;

  return 'ok ' || d::text;
end $$;

revoke all on function ingest from public;
grant execute on function ingest to anon, authenticated;

-- 5) Schlüssel für den Kurzbefehl erzeugen ----------------------------
-- ERST ausführen, NACHDEM du unter Authentication → Users deinen
-- Benutzer angelegt hast. E-Mail unten anpassen, dann nur diese
-- Zeilen markieren und "Run" drücken. Das Ergebnis ist dein Token.
--
-- insert into ingest_tokens (token, owner)
-- select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), id
-- from auth.users where email = 'DEINE@EMAIL.de'
-- returning token;
