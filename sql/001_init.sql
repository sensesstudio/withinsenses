-- Within Senses 第 2 階段：資料庫結構。時間一律以 timestamptz 儲存，營業時間按 Asia/Hong_Kong 計算。
create extension if not exists btree_gist;

create table if not exists customers (
  id bigserial primary key,
  google_sub text unique,
  name text not null default '',
  phone text not null default '',
  email text not null default '',
  health_notes text not null default '',
  internal_notes text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists customers_phone_idx on customers (regexp_replace(phone, '\D', '', 'g'));

create table if not exists services (
  id serial primary key,
  minutes int not null unique,
  area text not null,
  price_first int,
  price_single int not null,
  price_pack5 int,
  price_pack10 int,
  active boolean not null default true,
  sort int not null default 0
);

create table if not exists therapists (
  id serial primary key,
  name text not null,
  active boolean not null default true,
  sort int not null default 0
);

create table if not exists settings (
  key text primary key,
  value jsonb not null
);

create sequence if not exists booking_ref_seq start 2400;
create sequence if not exists pack_ref_seq start 400;

create table if not exists packs (
  id bigserial primary key,
  ref text not null unique default ('PK-' || nextval('pack_ref_seq')),
  customer_id bigint not null references customers,
  service_id int not null references services,
  total int not null,
  remaining int not null,
  price int not null default 0,
  payment text not null default '',
  purchased_at timestamptz not null default now(),
  expires_at timestamptz,
  note text not null default ''
);

create table if not exists bookings (
  id bigserial primary key,
  ref text not null unique default ('SS-' || nextval('booking_ref_seq')),
  customer_id bigint not null references customers,
  service_id int not null references services,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('confirmed','completed','cancelled','no_show')),
  therapist_id int references therapists,
  payment text not null default '',
  amount int not null default 0,
  pack_id bigint references packs,
  health_notes text not null default '',
  source text not null default 'online',
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  -- 只有一間私人房：已確認的預約時間不可重疊（資料庫層面保證）
  constraint one_room exclude using gist (tstzrange(starts_at, ends_at) with &&) where (status = 'confirmed')
);
create index if not exists bookings_starts_idx on bookings (starts_at);
create index if not exists bookings_customer_idx on bookings (customer_id);

create table if not exists pack_ledger (
  id bigserial primary key,
  pack_id bigint not null references packs,
  booking_id bigint references bookings,
  delta int not null,
  note text not null default '',
  actor text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists booking_events (
  id bigserial primary key,
  booking_id bigint not null references bookings,
  kind text not null,
  actor text not null default '',
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- 初始資料（規格第 1、2 節）；已存在則不覆蓋，價目之後在後台修改
insert into services (minutes, area, price_first, price_single, price_pack5, price_pack10, sort) values
  (30, '肩頸', 250, 280, 1225, 2150, 1),
  (45, '肩頸', 350, 380, 1650, 2900, 2),
  (60, '全身', 600, 650, 2825, 5000, 3),
  (90, '全身', 800, 850, 3700, 6550, 4)
on conflict (minutes) do nothing;

insert into therapists (name, sort) select '治療師 A', 1 where not exists (select 1 from therapists);
insert into therapists (name, sort) select '治療師 B', 2 where (select count(*) from therapists) = 1;

insert into settings (key, value) values
  ('hours', '{"open":"11:00","close":"20:00","step":30,"advanceDays":14}'),
  ('policy', '{"cancelHours":12}'),
  ('location', '{"name":"尖沙咀 · One Humphrey''s","address":"18/F, One Humphrey''s, 1-2A Humphrey''s Avenue, Tsim Sha Tsui","whatsapp":"9881 0801"}')
on conflict (key) do nothing;
