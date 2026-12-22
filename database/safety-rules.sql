-- Hayat Grand: safety rules for the live database.
-- Publish the new app.js first, then run this once in the Supabase SQL editor.
begin;

-- 1. The same room can never be booked twice for the same night, even if two people press Save together.
create or replace function public.check_room_free() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.col <> 'bookings' or coalesce(new.data->>'state','') not in ('Reserved','Processing') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.data->'lines' is not distinct from old.data->'lines'
     and old.data->>'state' in ('Reserved','Processing') then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('hayat-bookings'));
  if exists (
    select 1
    from public.records r
    cross join lateral jsonb_array_elements(r.data->'lines') theirs
    cross join lateral jsonb_array_elements(new.data->'lines') mine
    where r.col = 'bookings' and r.id <> new.id
      and r.data->>'state' in ('Reserved','Processing')
      and theirs->>'room' = mine->>'room'
      and theirs->>'in' < mine->>'out'
      and mine->>'in' < theirs->>'out'
  ) then
    raise exception 'ROOM_TAKEN:%', new.id;
  end if;
  return new;
end $$;
revoke all on function public.check_room_free() from public, anon, authenticated;

drop trigger if exists a_room_free_trg on public.records;
create trigger a_room_free_trg before insert or update on public.records
  for each row execute function public.check_room_free();

-- 2. Only admins delete records. Other staff can still Undo something they added in the last 15 minutes.
create or replace function public.can_delete_record(c text, i text) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce(public.my_role() = 'admin', false)
      or (public.my_role() is not null and exists (
            select 1 from public.records_log l
            where l.col = c and l.id = i and l.op = 'insert'
              and l.by = lower(coalesce(auth.jwt()->>'email',''))
              and l.at > now() - interval '15 minutes'))
$$;
revoke all on function public.can_delete_record(text, text) from public, anon;
grant execute on function public.can_delete_record(text, text) to authenticated;

drop policy if exists "staff remove" on public.records;
create policy "staff remove" on public.records for delete to authenticated
  using (public.can_delete_record(col, id));

-- 3. The app saves with "insert or update", which made every edit also appear as "Added" in the change history.
create or replace function public.log_record() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.records_log(col,id,op,old) values (old.col, old.id, 'delete', old.data);
    return old;
  elsif tg_op = 'UPDATE' then
    if new.data is distinct from old.data then
      insert into public.records_log(col,id,op,old,new) values (new.col, new.id, 'update', old.data, new.data);
    end if;
    new.updated_at := now();
    new.updated_by := lower(coalesce(auth.jwt()->>'email',''));
    return new;
  else
    if not exists (select 1 from public.records r where r.col = new.col and r.id = new.id) then
      insert into public.records_log(col,id,op,new) values (new.col, new.id, 'insert', new.data);
    end if;
    return new;
  end if;
end $$;

commit;
