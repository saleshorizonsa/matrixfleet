-- MatrixFleet — container shuttling: ports / terminals / depots, container moves and their legs.
-- A container move holds the container and shipping details; each leg (port → customer, customer → depot…)
-- is an ordinary job, so dispatch, the driver app, GPS tracking, POD and CMR work unchanged.
-- Additive only. Run as supabase_admin.
create schema if not exists matrixfleet;
set search_path = matrixfleet, public, extensions;

-- 1. Saved places: ports, terminals, depots, warehouses
create table if not exists hl_locations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references hl_organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  kind text not null default 'port' check (kind in ('port','terminal','depot','warehouse','customer_site','other')),
  address text, city text, postcode text,
  country char(2),
  lat double precision, lng double precision,
  opening_hours text,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists hl_locations_org_idx on hl_locations(org_id);
alter table hl_locations enable row level security;
alter table hl_locations owner to matrixfleet;
grant select, insert, update, delete on hl_locations to authenticated;
grant all on hl_locations to service_role;
drop policy if exists office_select on hl_locations;
drop policy if exists office_insert on hl_locations;
drop policy if exists office_update on hl_locations;
drop policy if exists office_delete on hl_locations;
create policy office_select on hl_locations for select using (hl_is_office(org_id));
create policy office_insert on hl_locations for insert with check (hl_is_office(org_id) and hl_org_active(org_id));
create policy office_update on hl_locations for update using (hl_is_office(org_id)) with check (hl_is_office(org_id));
create policy office_delete on hl_locations for delete using (hl_has_role(org_id, array['owner','admin','dispatcher']::hl_role[]));

-- 2. Container moves
alter table hl_organizations add column if not exists next_container_number integer not null default 1;

create table if not exists hl_container_moves (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references hl_organizations(id) on delete cascade,
  reference text not null default '',
  customer_id uuid references hl_customers(id) on delete set null,
  direction text not null default 'import' check (direction in ('import','export','one_way')),
  container_no text,
  container_size text not null default '40' check (container_size in ('20','40','40HC','45HC')),
  container_type text not null default 'dry' check (container_type in ('dry','reefer','open_top','flat_rack','tank','other')),
  seal_no text,
  gross_weight_kg numeric(10,1),
  shipping_line text,
  booking_ref text,
  bl_no text,
  vessel text,
  voyage text,
  release_no text,                       -- terminal release / PIN code (drivers of this move can see it)
  cutoff_at timestamptz,                 -- export: latest time the full container must be at the port
  port_free_until date,                  -- import: last free day at the port (demurrage after)
  detention_free_hours numeric(6,1) not null default 2,
  detention_rate numeric(10,2) not null default 0,   -- per hour beyond the free time, in the company currency
  live_unload boolean not null default true,         -- driver waits (true) or drop & collect later (false)
  status text not null default 'planned' check (status in ('planned','active','completed','cancelled')),
  notes text,
  invoice_id uuid references hl_invoices(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, reference),
  constraint hl_container_no_chk check (container_no is null or container_no ~ '^[A-Z]{4}[0-9]{7}$')
);
create index if not exists hl_container_moves_org_idx on hl_container_moves(org_id);
create index if not exists hl_container_moves_no_idx on hl_container_moves(org_id, container_no);

create or replace function hl_assign_move_reference() returns trigger
language plpgsql security definer set search_path = matrixfleet, public, extensions as $$
declare n integer;
begin
  if coalesce(new.reference, '') = '' then
    update hl_organizations set next_container_number = next_container_number + 1
     where id = new.org_id returning next_container_number - 1 into n;
    new.reference := 'CM-' || lpad(n::text, 6, '0');
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists hl_container_moves_reference on hl_container_moves;
create trigger hl_container_moves_reference before insert on hl_container_moves for each row execute function hl_assign_move_reference();

create or replace function hl_touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists hl_container_moves_touch on hl_container_moves;
create trigger hl_container_moves_touch before update on hl_container_moves for each row execute function hl_touch_updated_at();

alter table hl_container_moves enable row level security;
alter table hl_container_moves owner to matrixfleet;
grant select, insert, update, delete on hl_container_moves to authenticated;
grant all on hl_container_moves to service_role;
drop policy if exists office_select on hl_container_moves;
drop policy if exists office_insert on hl_container_moves;
drop policy if exists office_update on hl_container_moves;
drop policy if exists office_delete on hl_container_moves;
drop policy if exists driver_select on hl_container_moves;
create policy office_select on hl_container_moves for select using (hl_is_office(org_id));
create policy office_insert on hl_container_moves for insert with check (hl_is_office(org_id) and hl_org_active(org_id));
create policy office_update on hl_container_moves for update using (hl_is_office(org_id)) with check (hl_is_office(org_id));
create policy office_delete on hl_container_moves for delete using (hl_has_role(org_id, array['owner','admin']::hl_role[]));

-- 3. Legs = jobs linked to a move
alter table hl_jobs
  add column if not exists container_move_id uuid references hl_container_moves(id) on delete set null,
  add column if not exists leg_seq smallint,
  add column if not exists leg_kind text;
alter table hl_jobs drop constraint if exists hl_jobs_leg_kind_chk;
alter table hl_jobs add constraint hl_jobs_leg_kind_chk check (leg_kind is null or leg_kind in
  ('port_to_customer','customer_to_depot','depot_to_customer','customer_to_port','one_way'));
create index if not exists hl_jobs_container_move_idx on hl_jobs(container_move_id) where container_move_id is not null;

-- drivers see the container details of moves they drive a leg of
create policy driver_select on hl_container_moves for select
  using (exists (select 1 from hl_jobs j where j.container_move_id = hl_container_moves.id and j.driver_id in (select hl_my_driver_ids())));

-- 4. Driver records the seal number (often only known when the container is loaded)
create or replace function hl_driver_set_seal(p_job uuid, p_seal text)
returns text
language plpgsql security definer set search_path = matrixfleet, public, extensions as $$
declare v_job hl_jobs; v_seal text := upper(btrim(coalesce(p_seal, '')));
begin
  if char_length(v_seal) < 1 or char_length(v_seal) > 40 or v_seal ~ '[[:cntrl:]]' then return 'invalid'; end if;
  select * into v_job from hl_jobs where id = p_job and driver_id in (select hl_my_driver_ids());
  if not found or v_job.container_move_id is null then return 'forbidden'; end if;
  if v_job.status in ('delivered','invoiced','cancelled') then return 'closed'; end if;
  update hl_container_moves set seal_no = v_seal where id = v_job.container_move_id;
  insert into hl_job_events(org_id, job_id, kind, message, created_by)
  values (v_job.org_id, v_job.id, 'note', 'Seal ' || v_seal, auth.uid());
  return 'ok';
end $$;
revoke all on function hl_driver_set_seal(uuid, text) from public, anon;
grant execute on function hl_driver_set_seal(uuid, text) to authenticated;

-- 5. Public tracking page: container number, size and type only
create or replace function hl_get_tracking_container(p_token text)
returns jsonb
language sql stable security definer set search_path = matrixfleet, public, extensions as $$
  select jsonb_build_object('container_no', m.container_no, 'size', m.container_size, 'type', m.container_type, 'direction', m.direction)
    from hl_jobs j join hl_container_moves m on m.id = j.container_move_id
   where j.tracking_token = p_token and j.status <> 'quote';
$$;
revoke all on function hl_get_tracking_container(text) from public;
grant execute on function hl_get_tracking_container(text) to anon, authenticated;

alter function hl_assign_move_reference() owner to postgres;
alter function hl_driver_set_seal(uuid, text) owner to postgres;
alter function hl_get_tracking_container(text) owner to postgres;
