-- 電郵通知紀錄：每封寄出（或寄失敗）的電郵一行，後台可查及重寄。
create table if not exists emails (
  id bigserial primary key,
  customer_id bigint references customers,
  booking_id bigint references bookings,
  checkout_id bigint references checkouts,
  kind text not null,                       -- confirmed | receipt_pack | rescheduled | cancelled
  to_email text not null,
  subject text not null,
  html text not null,
  status text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  error text not null default '',
  provider_id text not null default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists emails_booking_idx on emails (booking_id);
create index if not exists emails_customer_idx on emails (customer_id, id desc);
