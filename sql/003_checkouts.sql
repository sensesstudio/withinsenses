-- 第 3 階段：網上付款（Stripe Checkout）。
-- 一筆 checkout = 客人一次網上付款。預約類的 checkout 在付款期間保留時段，
-- 收到 Stripe 通知付款成功後才建立預約或套票。
create table if not exists checkouts (
  id bigserial primary key,
  customer_id bigint not null references customers,
  kind text not null check (kind in ('booking', 'pack')),
  service_id int not null references services,
  starts_at timestamptz,
  ends_at timestamptz,
  pack_total int,
  amount int not null,
  price_kind text not null default '',
  health_notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'failed', 'refunded')),
  hold_expires_at timestamptz,
  stripe_session_id text unique,
  stripe_payment_intent text,
  booking_id bigint references bookings,
  pack_id bigint references packs,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  -- 付款中的時段不可重疊，兩個客人不能同時保留同一時段
  constraint checkout_hold exclude using gist (tstzrange(starts_at, ends_at) with &&) where (status = 'pending' and kind = 'booking')
);
create index if not exists checkouts_customer_idx on checkouts (customer_id);
create index if not exists checkouts_hold_idx on checkouts (hold_expires_at) where status = 'pending';
