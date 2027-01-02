-- 治療師逐日更表：某日有紀錄就取代每週預設；start_time 為空代表該日休息。
create table if not exists therapist_days (
  therapist_id int not null references therapists on delete cascade,
  day date not null,
  start_time time,
  end_time time,
  primary key (therapist_id, day)
);
