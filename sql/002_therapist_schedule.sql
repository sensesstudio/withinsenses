-- 治療師更表：每週固定時間 + 休假／暫停時段。時段可預約的條件：房間有空，而且至少一位治療師當值。
create table if not exists therapist_hours (
  therapist_id int not null references therapists on delete cascade,
  dow int not null check (dow between 0 and 6),   -- 0 = 星期日
  start_time time not null,
  end_time time not null,
  primary key (therapist_id, dow)
);
create table if not exists therapist_time_off (
  id bigserial primary key,
  therapist_id int not null references therapists on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists therapist_time_off_idx on therapist_time_off (therapist_id, starts_at);
-- 現有治療師預設全週按營業時間當值
insert into therapist_hours (therapist_id, dow, start_time, end_time)
select t.id, d, '11:00', '20:00' from therapists t, generate_series(0, 6) d
on conflict do nothing;
