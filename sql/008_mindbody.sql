-- Mindbody 匯入：記住每筆資料在 Mindbody 的編號，重複匯入不會重複建立。
alter table customers add column if not exists mindbody_id text unique;
alter table packs add column if not exists mindbody_id text unique;
alter table bookings add column if not exists mindbody_id text unique;
alter table therapists add column if not exists mindbody_id text unique;

create table if not exists import_runs (
  id bigserial primary key,
  source text not null default 'mindbody',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  dry_run boolean not null default false,
  actor text not null default '',
  status text not null default 'running',   -- running | done | failed
  summary jsonb not null default '{}',
  log text not null default ''
);
