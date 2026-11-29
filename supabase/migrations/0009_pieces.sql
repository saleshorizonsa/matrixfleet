-- MatrixFleet — pieces (pallets / parcels) with barcode labels and driver scanning. Run as supabase_admin.
-- Additive only.
create schema if not exists matrixfleet;
set search_path = matrixfleet, public, extensions;

create table if not exists hl_job_pieces (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references hl_organizations(id) on delete cascade,
  job_id uuid not null references hl_jobs(id) on delete cascade,
  seq integer not null,                          -- 1, 2, 3 … ("piece 3 of 12")
  code text not null,                            -- printed barcode, e.g. JOB-000123-03
  external boolean not null default false,       -- the customer's own barcode, added by scanning
  description text,
  status text not null default 'pending' check (status in ('pending','collected','delivered','missing','damaged')),
  collected_at timestamptz,
  delivered_at timestamptz,
  scanned_by uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  unique (job_id, seq),
  unique (job_id, code),
  constraint hl_job_pieces_code_chk check (char_length(code) between 1 and 80 and code !~ '[[:cntrl:]]'),
  constraint hl_job_pieces_seq_chk check (seq between 1 and 999)
);
create index if not exists hl_job_pieces_job_idx on hl_job_pieces(job_id);
create index if not exists hl_job_pieces_org_idx on hl_job_pieces(org_id);

alter table hl_job_pieces enable row level security;
alter table hl_job_pieces owner to matrixfleet;
grant select, insert, update, delete on hl_job_pieces to authenticated;
grant all on hl_job_pieces to service_role;

-- office: read all, create/edit, delete (owner/admin, or anyone while nothing has been scanned)
drop policy if exists office_select on hl_job_pieces;
drop policy if exists office_insert on hl_job_pieces;
drop policy if exists office_update on hl_job_pieces;
drop policy if exists office_delete on hl_job_pieces;
create policy office_select on hl_job_pieces for select using (hl_is_office(org_id));
create policy office_insert on hl_job_pieces for insert
  with check (hl_is_office(org_id) and hl_org_active(org_id)
              and exists (select 1 from hl_jobs j where j.id = job_id and j.org_id = hl_job_pieces.org_id));
create policy office_update on hl_job_pieces for update using (hl_is_office(org_id)) with check (hl_is_office(org_id));
create policy office_delete on hl_job_pieces for delete
  using (hl_has_role(org_id, array['owner','admin']::hl_role[]) or (hl_is_office(org_id) and status = 'pending'));

-- drivers: read the pieces of their assigned jobs; changes only through the scan functions below
drop policy if exists driver_select on hl_job_pieces;
create policy driver_select on hl_job_pieces for select
  using (job_id in (select j.id from hl_jobs j where j.driver_id in (select hl_my_driver_ids())));

-- Driver scans a code at pickup ('collected') or delivery ('delivered').
-- Returns: ok | already | unknown | wrong_stage | forbidden, plus the piece.
create or replace function hl_driver_scan_piece(p_job uuid, p_code text, p_stage text)
returns jsonb
language plpgsql security definer set search_path = matrixfleet, public, extensions as $$
declare v_job hl_jobs; v_piece hl_job_pieces; v_code text := btrim(coalesce(p_code, ''));
begin
  if p_stage not in ('collected','delivered') then return jsonb_build_object('result','wrong_stage'); end if;
  select * into v_job from hl_jobs where id = p_job and driver_id in (select hl_my_driver_ids());
  if not found then return jsonb_build_object('result','forbidden'); end if;
  if v_job.status in ('delivered','invoiced','cancelled') then return jsonb_build_object('result','closed'); end if;

  select * into v_piece from hl_job_pieces where job_id = p_job and upper(code) = upper(v_code) for update;
  if not found then return jsonb_build_object('result','unknown','code', left(v_code, 80)); end if;

  if (p_stage = 'collected' and v_piece.status in ('collected','delivered'))
     or (p_stage = 'delivered' and v_piece.status = 'delivered') then
    return jsonb_build_object('result','already','piece', to_jsonb(v_piece));
  end if;
  if p_stage = 'delivered' and v_piece.status = 'pending' then
    -- delivered without a pickup scan: record both
    update hl_job_pieces set collected_at = coalesce(collected_at, now()) where id = v_piece.id;
  end if;

  update hl_job_pieces
     set status = p_stage,
         collected_at = case when p_stage = 'collected' then now() else collected_at end,
         delivered_at = case when p_stage = 'delivered' then now() else delivered_at end,
         scanned_by = auth.uid()
   where id = v_piece.id
   returning * into v_piece;
  return jsonb_build_object('result','ok','piece', to_jsonb(v_piece));
end $$;

-- Driver adds the customer's own barcode as a new piece (at pickup only).
create or replace function hl_driver_add_piece(p_job uuid, p_code text)
returns jsonb
language plpgsql security definer set search_path = matrixfleet, public, extensions as $$
declare v_job hl_jobs; v_piece hl_job_pieces; v_code text := btrim(coalesce(p_code, '')); v_seq int;
begin
  if char_length(v_code) < 1 or char_length(v_code) > 80 or v_code ~ '[[:cntrl:]]' then
    return jsonb_build_object('result','invalid');
  end if;
  select * into v_job from hl_jobs where id = p_job and driver_id in (select hl_my_driver_ids()) for update;
  if not found then return jsonb_build_object('result','forbidden'); end if;
  if v_job.status not in ('booked','assigned') then return jsonb_build_object('result','wrong_stage'); end if;
  if exists (select 1 from hl_job_pieces where job_id = p_job and upper(code) = upper(v_code)) then
    return jsonb_build_object('result','already');
  end if;
  select coalesce(max(seq), 0) + 1 into v_seq from hl_job_pieces where job_id = p_job;
  if v_seq > 999 then return jsonb_build_object('result','too_many'); end if;
  insert into hl_job_pieces(org_id, job_id, seq, code, external, status, collected_at, scanned_by)
  values (v_job.org_id, p_job, v_seq, v_code, true, 'collected', now(), auth.uid())
  returning * into v_piece;
  return jsonb_build_object('result','ok','piece', to_jsonb(v_piece));
end $$;

-- Public tracking page: piece counts only (no codes).
create or replace function hl_get_tracking_pieces(p_token text)
returns jsonb
language sql stable security definer set search_path = matrixfleet, public, extensions as $$
  select case when count(p.id) = 0 then null else jsonb_build_object(
    'total', count(p.id),
    'collected', count(p.id) filter (where p.status in ('collected','delivered')),
    'delivered', count(p.id) filter (where p.status = 'delivered')) end
    from hl_jobs j left join hl_job_pieces p on p.job_id = j.id
   where j.tracking_token = p_token and j.status <> 'quote';
$$;

revoke all on function hl_driver_scan_piece(uuid, text, text) from public, anon;
revoke all on function hl_driver_add_piece(uuid, text) from public, anon;
grant execute on function hl_driver_scan_piece(uuid, text, text) to authenticated;
grant execute on function hl_driver_add_piece(uuid, text) to authenticated;
revoke all on function hl_get_tracking_pieces(text) from public;
grant execute on function hl_get_tracking_pieces(text) to anon, authenticated;

alter function hl_driver_scan_piece(uuid, text, text) owner to postgres;
alter function hl_driver_add_piece(uuid, text) owner to postgres;
alter function hl_get_tracking_pieces(text) owner to postgres;
