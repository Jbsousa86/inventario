-- Execute once in the Supabase SQL Editor to enable protected archival and its audit log.
create extension if not exists pgcrypto with schema extensions;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'operator'));

create or replace function public.is_inventory_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid())
      and role in ('admin', 'operator')
  );
$$;

revoke all on function public.is_inventory_user() from public, anon;
grant execute on function public.is_inventory_user() to authenticated;

create table if not exists public.deletion_credentials (
  singleton boolean primary key default true check (singleton),
  password_hash text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.deletion_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.profiles(id),
  actor_name text not null,
  action text not null check (action = 'archive'),
  target_type text not null check (target_type in ('material', 'environment')),
  target_id bigint not null,
  target_name text not null,
  created_at timestamptz not null default now()
);

alter table public.deletion_credentials enable row level security;
alter table public.deletion_audit enable row level security;

revoke all on public.deletion_credentials, public.deletion_audit from public, anon, authenticated;
revoke all on sequence public.deletion_audit_id_seq from public, anon, authenticated;
grant select on public.deletion_audit to authenticated;

-- Existing database migration: operators can use the inventory but cannot manage settings or archive records.
drop policy if exists "inventory users read institution" on public.institution;
create policy "inventory users read institution"
  on public.institution for select to authenticated
  using ((select public.is_inventory_user()));

drop policy if exists "admins manage environments" on public.environments;
drop policy if exists "inventory users manage environments" on public.environments;
create policy "inventory users manage environments"
  on public.environments for all to authenticated
  using ((select public.is_inventory_user()))
  with check ((select public.is_inventory_user()));

drop policy if exists "admins manage categories" on public.categories;
drop policy if exists "inventory users manage categories" on public.categories;
create policy "inventory users manage categories"
  on public.categories for all to authenticated
  using ((select public.is_inventory_user()))
  with check ((select public.is_inventory_user()));

drop policy if exists "admins manage items" on public.inventory_items;
drop policy if exists "inventory users manage items" on public.inventory_items;
create policy "inventory users manage items"
  on public.inventory_items for all to authenticated
  using ((select public.is_inventory_user()))
  with check ((select public.is_inventory_user()));

drop policy if exists "admins manage photos" on public.inventory_photos;
drop policy if exists "inventory users manage photos" on public.inventory_photos;
create policy "inventory users manage photos"
  on public.inventory_photos for all to authenticated
  using ((select public.is_inventory_user()))
  with check ((select public.is_inventory_user()));

drop policy if exists "admins manage sessions" on public.inventory_sessions;
drop policy if exists "inventory users manage sessions" on public.inventory_sessions;
create policy "inventory users manage sessions"
  on public.inventory_sessions for all to authenticated
  using ((select public.is_inventory_user()))
  with check ((select public.is_inventory_user()));

drop policy if exists "admins read inventory photos" on storage.objects;
drop policy if exists "inventory users read inventory photos" on storage.objects;
create policy "inventory users read inventory photos"
  on storage.objects for select to authenticated
  using (bucket_id = 'inventory-photos' and (select public.is_inventory_user()));

drop policy if exists "admins upload inventory photos" on storage.objects;
drop policy if exists "inventory users upload inventory photos" on storage.objects;
create policy "inventory users upload inventory photos"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'inventory-photos' and (select public.is_inventory_user()));

drop policy if exists "admins update inventory photos" on storage.objects;
drop policy if exists "inventory users update inventory photos" on storage.objects;
create policy "inventory users update inventory photos"
  on storage.objects for update to authenticated
  using (bucket_id = 'inventory-photos' and (select public.is_inventory_user()))
  with check (bucket_id = 'inventory-photos' and (select public.is_inventory_user()));

drop policy if exists "admins read deletion audit" on public.deletion_audit;
create policy "admins read deletion audit"
  on public.deletion_audit for select to authenticated
  using ((select public.is_inventory_admin()));

-- Archiving must go through the password-checking RPCs below.
revoke insert on public.environments, public.inventory_items, public.categories from authenticated;
grant insert (name, type, responsible) on public.environments to authenticated;
grant insert (name, category, environment_id, quantity, condition, observations, title, author, isbn, unit, batch, expiry_date) on public.inventory_items to authenticated;
grant insert (name) on public.categories to authenticated;
revoke update on public.environments, public.inventory_items, public.categories from authenticated;
grant update (name, type, responsible, confirmed, updated_at) on public.environments to authenticated;
grant update (name, category, environment_id, quantity, condition, observations, title, author, isbn, unit, batch, expiry_date, updated_at) on public.inventory_items to authenticated;
grant update (name) on public.categories to authenticated;

create or replace function public.has_deletion_password()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_inventory_admin()
    and exists (select 1 from public.deletion_credentials where singleton);
$$;

create or replace function public.save_deletion_password(p_password text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_inventory_admin() then
    raise exception 'Acesso não autorizado.';
  end if;
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'A senha deve ter pelo menos 8 caracteres.';
  end if;

  insert into public.deletion_credentials (singleton, password_hash)
  values (true, extensions.crypt(pg_catalog.encode(extensions.digest(p_password, 'sha256'), 'hex'), extensions.gen_salt('bf')))
  on conflict (singleton) do update
  set password_hash = excluded.password_hash, updated_at = now();
end;
$$;

create or replace function public.archive_inventory_item_with_audit(
  p_id bigint,
  p_actor_name text,
  p_password text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_profile_name text;
  v_password_hash text;
  v_target_name text;
begin
  if not public.is_inventory_admin() then
    raise exception 'Acesso não autorizado.';
  end if;
  select name into v_profile_name from public.profiles where id = v_actor_id;
  if v_profile_name is null or lower(btrim(v_profile_name)) <> lower(btrim(coalesce(p_actor_name, ''))) then
    raise exception 'Digite seu nome conforme cadastrado no perfil.';
  end if;
  select password_hash into v_password_hash from public.deletion_credentials where singleton;
  if v_password_hash is null then
    raise exception 'Configure a senha padrão em Configurações antes de excluir.';
  end if;
  if extensions.crypt(pg_catalog.encode(extensions.digest(coalesce(p_password, ''), 'sha256'), 'hex'), v_password_hash) <> v_password_hash then
    raise exception 'Senha padrão incorreta.';
  end if;

  update public.inventory_items set archived = true where id = p_id and not archived returning name into v_target_name;
  if v_target_name is null then
    raise exception 'Material não encontrado ou já arquivado.';
  end if;
  insert into public.deletion_audit (actor_id, actor_name, action, target_type, target_id, target_name)
  values (v_actor_id, v_profile_name, 'archive', 'material', p_id, v_target_name);
end;
$$;

create or replace function public.archive_environment_with_audit(
  p_id bigint,
  p_actor_name text,
  p_password text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_profile_name text;
  v_password_hash text;
  v_target_name text;
begin
  if not public.is_inventory_admin() then
    raise exception 'Acesso não autorizado.';
  end if;
  select name into v_profile_name from public.profiles where id = v_actor_id;
  if v_profile_name is null or lower(btrim(v_profile_name)) <> lower(btrim(coalesce(p_actor_name, ''))) then
    raise exception 'Digite seu nome conforme cadastrado no perfil.';
  end if;
  select password_hash into v_password_hash from public.deletion_credentials where singleton;
  if v_password_hash is null then
    raise exception 'Configure a senha padrão em Configurações antes de excluir.';
  end if;
  if extensions.crypt(pg_catalog.encode(extensions.digest(coalesce(p_password, ''), 'sha256'), 'hex'), v_password_hash) <> v_password_hash then
    raise exception 'Senha padrão incorreta.';
  end if;

  update public.environments set archived = true where id = p_id and not archived returning name into v_target_name;
  if v_target_name is null then
    raise exception 'Ambiente não encontrado ou já arquivado.';
  end if;
  insert into public.deletion_audit (actor_id, actor_name, action, target_type, target_id, target_name)
  values (v_actor_id, v_profile_name, 'archive', 'environment', p_id, v_target_name);
end;
$$;

revoke all on function public.has_deletion_password() from public, anon;
revoke all on function public.save_deletion_password(text) from public, anon;
revoke all on function public.archive_inventory_item_with_audit(bigint, text, text) from public, anon;
revoke all on function public.archive_environment_with_audit(bigint, text, text) from public, anon;
grant execute on function public.has_deletion_password() to authenticated;
grant execute on function public.save_deletion_password(text) to authenticated;
grant execute on function public.archive_inventory_item_with_audit(bigint, text, text) to authenticated;
grant execute on function public.archive_environment_with_audit(bigint, text, text) to authenticated;
