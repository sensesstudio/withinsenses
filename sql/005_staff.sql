-- 員工帳戶及權限。密碼以 scrypt 雜湊儲存。
create table if not exists staff (
  id serial primary key,
  username text not null unique,
  name text not null default '',
  role text not null default 'front' check (role in ('owner','manager','front')),
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
