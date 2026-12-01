-- MatrixFleet — container EIR (equipment interchange receipt): photo inspection at pickup and delivery.
-- Evidence: drivers add an EIR only through hl_driver_add_eir (validated); nobody can edit it afterwards.
-- Additive only. Run as supabase_admin.
create schema if not exists matrixfleet;
set search_path = matrixfleet, public, extensions;

create table if not exists hl_container_eirs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references hl_organizations(id) on delete cascade,
  move_id uuid not null references hl_container_moves(id) on delete cascade,
  job_id uuid not null references hl_jobs(id) on delete cascade,
  stage text not null check (stage in ('pickup','delivery')),
  condition text not null check (condition in ('ok','damaged')),
  -- [{ "side": "doors|front|left|right|roof|inside|damage", "path": "<org>/<job>/eir-….jpg", "damaged": bool, "note": "…" }]
  photos jsonb not null default '[]'::jsonb,
  seal_no text,
  seal_photo_path text,
  signed_by text,
  signature_path text,
  notes text,
  lat double precision,
  lng double precision,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists hl_container_eirs_move_idx on hl_container_eirs(move_id);
create index if not exists hl_container_eirs_job_idx on hl_container_eirs(job_id);

alter table hl_container_eirs enable row level security;
alter table hl_container_eirs owner to matrixfleet;
grant select, delete on hl_container_eirs to authenticated;
grant all on hl_container_eirs to service_role;
drop policy if exists office_select on hl_container_eirs;
drop policy if exists office_delete on hl_container_eirs;
drop policy if exists driver_select on hl_container_eirs;
create policy office_select on hl_container_eirs for select using (hl_is_office(org_id));
create policy office_delete on hl_container_eirs for delete using (hl_has_role(org_id, array['owner','admin']::hl_role[]));
create policy driver_select on hl_container_eirs for select
  using (job_id in (select j.id from hl_jobs j where j.driver_id in (select hl_my_driver_ids())));

create or replace function hl_driver_add_eir(
  p_job uuid, p_stage text, p_condition text, p_photos jsonb,
  p_seal text, p_seal_photo text, p_signed_by text, p_signature text, p_notes text,
  p_lat double precision, p_lng double precision
) returns jsonb
language plpgsql security definer set search_path = matrixfleet, public, extensions as $$
declare
  v_job hl_jobs; v_prefix text; v_photo jsonb; v_id uuid; v_damaged boolean := false;
  v_seal text := nullif(upper(btrim(coalesce(p_seal, ''))), '');
begin
  if p_stage not in ('pickup','delivery') or p_condition not in ('ok','damaged') then return jsonb_build_object('result','invalid'); end if;
  select * into v_job from hl_jobs where id = p_job and driver_id in (select hl_my_driver_ids());
  if not found or v_job.container_move_id is null then return jsonb_build_object('result','forbidden'); end if;
  if v_job.status in ('invoiced','cancelled') then return jsonb_build_object('result','closed'); end if;

  v_prefix := v_job.org_id::text || '/' || v_job.id::text || '/';
  if jsonb_typeof(p_photos) <> 'array' or jsonb_array_length(p_photos) < 1 or jsonb_array_length(p_photos) > 16 then
    return jsonb_build_object('result','photos');
  end if;
  for v_photo in select * from jsonb_array_elements(p_photos) loop
    if coalesce(v_photo->>'side','') not in ('doors','front','left','right','roof','inside','damage')
       or left(coalesce(v_photo->>'path',''), length(v_prefix)) <> v_prefix
       or char_length(coalesce(v_photo->>'note','')) > 300 then
      return jsonb_build_object('result','photos');
    end if;
    if coalesce((v_photo->>'damaged')::boolean, false) then v_damaged := true; end if;
  end loop;
  if (p_seal_photo is not null and left(p_seal_photo, length(v_prefix)) <> v_prefix)
     or (p_signature is not null and left(p_signature, length(v_prefix)) <> v_prefix) then
    return jsonb_build_object('result','photos');
  end if;
  if v_seal is not null and (char_length(v_seal) > 40 or v_seal ~ '[[:cntrl:]]') then return jsonb_build_object('result','invalid'); end if;

  insert into hl_container_eirs(org_id, move_id, job_id, stage, condition, photos, seal_no, seal_photo_path, signed_by, signature_path, notes, lat, lng, created_by)
  values (v_job.org_id, v_job.container_move_id, v_job.id, p_stage,
          case when v_damaged then 'damaged' else p_condition end,
          p_photos, v_seal, p_seal_photo, left(nullif(btrim(coalesce(p_signed_by,'')),''), 120), p_signature,
          left(nullif(btrim(coalesce(p_notes,'')),''), 1000), p_lat, p_lng, auth.uid())
  returning id into v_id;

  if v_seal is not null then update hl_container_moves set seal_no = v_seal where id = v_job.container_move_id; end if;
  insert into hl_job_events(org_id, job_id, kind, message, lat, lng, created_by)
  values (v_job.org_id, v_job.id, 'note',
          'EIR ' || p_stage || ': ' || case when v_damaged or p_condition = 'damaged' then 'DAMAGE noted' else 'condition OK' end,
          p_lat, p_lng, auth.uid());
  return jsonb_build_object('result','ok','id', v_id);
end $$;
revoke all on function hl_driver_add_eir(uuid, text, text, jsonb, text, text, text, text, text, double precision, double precision) from public, anon;
grant execute on function hl_driver_add_eir(uuid, text, text, jsonb, text, text, text, text, text, double precision, double precision) to authenticated;
alter function hl_driver_add_eir(uuid, text, text, jsonb, text, text, text, text, text, double precision, double precision) owner to postgres;
