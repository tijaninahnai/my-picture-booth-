-- PictureTime schema. Run ONCE: Supabase → SQL Editor → New query → paste → Run.

create table if not exists folders (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  rows int not null default 4 check (rows between 1 and 6),
  filter text not null default 'none',
  created_at timestamptz not null default now()
);

create table if not exists folder_members (
  folder_id uuid not null references folders(id) on delete cascade,
  user_id uuid not null,
  side text not null check (side in ('left', 'right')),
  props jsonb not null default '[]'::jsonb,
  joined_at timestamptz not null default now(),
  primary key (folder_id, user_id),
  unique (folder_id, side)
);

create table if not exists photos (
  folder_id uuid not null references folders(id) on delete cascade,
  side text not null check (side in ('left', 'right')),
  idx int not null check (idx between 0 and 5),
  image text not null,
  primary key (folder_id, side, idx)
);

create table if not exists invites (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  folder_id uuid not null references folders(id) on delete cascade,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz
);

-- Helpers. Security definer lets policies check membership without recursion.
create or replace function is_member(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from folder_members where folder_id = fid and user_id = auth.uid());
$$;

create or replace function owns_side(fid uuid, s text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from folder_members where folder_id = fid and user_id = auth.uid() and side = s);
$$;

-- Writes that need more than one table go through these functions.
create or replace function create_folder(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into folders (name) values (left(coalesce(nullif(trim(p_name), ''), 'Our strip'), 60)) returning id into fid;
  insert into folder_members (folder_id, user_id, side) values (fid, auth.uid(), 'left');
  return fid;
end $$;

create or replace function create_invite(p_folder uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not is_member(p_folder) then raise exception 'Not a member of this PictureTime'; end if;
  if (select count(*) from folder_members where folder_id = p_folder) >= 2 then
    raise exception 'This PictureTime already has two people';
  end if;
  insert into invites (folder_id, created_by) values (p_folder, auth.uid()) returning token into t;
  return t;
end $$;

create or replace function accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites%rowtype; taken text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into inv from invites where token = p_token;
  if not found or inv.expires_at < now() then raise exception 'This invite link is not valid'; end if;
  if is_member(inv.folder_id) then return inv.folder_id; end if;
  if inv.used_at is not null then raise exception 'This invite was already used'; end if;
  if (select count(*) from folder_members where folder_id = inv.folder_id) >= 2 then
    raise exception 'This PictureTime already has two people';
  end if;
  select side into taken from folder_members where folder_id = inv.folder_id limit 1;
  insert into folder_members (folder_id, user_id, side)
    values (inv.folder_id, auth.uid(), case when taken = 'left' then 'right' else 'left' end);
  update invites set used_at = now() where token = p_token;
  return inv.folder_id;
end $$;

-- Row level security: only the two people in a folder see it.
alter table folders enable row level security;
alter table folder_members enable row level security;
alter table photos enable row level security;
alter table invites enable row level security;

create policy "members read folder" on folders for select using (is_member(id));
create policy "members update folder" on folders for update using (is_member(id)) with check (is_member(id));

create policy "members read members" on folder_members for select using (is_member(folder_id));
create policy "update own props" on folder_members for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "members read photos" on photos for select using (is_member(folder_id));
create policy "own side writes photos" on photos for insert with check (owns_side(folder_id, side));
create policy "own side updates photos" on photos for update using (owns_side(folder_id, side)) with check (owns_side(folder_id, side));
create policy "own side deletes photos" on photos for delete using (owns_side(folder_id, side));
-- invites: no policies on purpose. Only the functions above touch them.

-- Live updates for the gallery and booth.
alter publication supabase_realtime add table folders, folder_members, photos;

-- Private realtime channels ("room:<folder id>") are limited to that folder's members.
create or replace function room_member() returns boolean
language sql stable security definer set search_path = public as $$
  select case when realtime.topic() like 'room:%'
    then is_member(substring(realtime.topic() from 6)::uuid)
    else false end;
$$;

alter table realtime.messages enable row level security;
create policy "room members listen" on realtime.messages for select to authenticated using (room_member());
create policy "room members talk" on realtime.messages for insert to authenticated with check (room_member());
