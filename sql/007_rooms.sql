-- 房間及資源：每個預約佔用一個資源；同一資源的已確認預約不可重疊。
create extension if not exists btree_gist;
create table if not exists rooms (
  id serial primary key,
  name text not null,
  active boolean not null default true,
  sort int not null default 0
);
insert into rooms (name, sort)
select v.name, v.sort from (values ('Private Massage', 1), ('Bed 1', 2), ('Bed 2', 3), ('Bed 3', 4)) as v(name, sort)
where not exists (select 1 from rooms);

alter table bookings add column if not exists room_id int references rooms;
update bookings set room_id = (select id from rooms order by sort, id limit 1) where room_id is null;
alter table bookings drop constraint if exists one_room;
alter table bookings add constraint one_room exclude using gist (room_id with =, tstzrange(starts_at, ends_at) with &&) where (status = 'confirmed');

alter table checkouts add column if not exists room_id int references rooms;
update checkouts set room_id = (select id from rooms order by sort, id limit 1) where room_id is null and kind = 'booking';
alter table checkouts drop constraint if exists checkout_hold;
alter table checkouts add constraint checkout_hold exclude using gist (room_id with =, tstzrange(starts_at, ends_at) with &&) where (status = 'pending' and kind = 'booking');
