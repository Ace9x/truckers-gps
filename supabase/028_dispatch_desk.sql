-- RigRoute Dispatch: carrier intake fields plus the owner desk.
-- Drivers (anon) may insert a lead and may not read leads back.
-- Trucks, booked loads, and the lead list are admin-only through security definer functions.
-- Fee is 5% of linehaul, stored on the row. GPS stays free; this is not a driver charge.

alter table public.rr_dispatch_leads drop constraint if exists rr_dispatch_leads_eq_chk;
alter table public.rr_dispatch_leads add constraint rr_dispatch_leads_eq_chk
  check (equipment in ('dry van', 'reefer', 'flatbed', 'box truck', 'hotshot', 'step deck', 'other'));

alter table public.rr_dispatch_leads
  add column if not exists factoring text,
  add column if not exists factoring_company text,
  add column if not exists equipment_note text,
  add column if not exists packet jsonb not null default '{}'::jsonb;

alter table public.rr_dispatch_leads drop constraint if exists rr_dispatch_leads_fac_chk;
alter table public.rr_dispatch_leads add constraint rr_dispatch_leads_fac_chk
  check (factoring is null or factoring in ('no', 'yes'));

alter table public.rr_dispatch_leads drop constraint if exists rr_dispatch_leads_facco_chk;
alter table public.rr_dispatch_leads add constraint rr_dispatch_leads_facco_chk
  check (factoring_company is null or char_length(factoring_company) <= 120);

alter table public.rr_dispatch_leads drop constraint if exists rr_dispatch_leads_eqnote_chk;
alter table public.rr_dispatch_leads add constraint rr_dispatch_leads_eqnote_chk
  check (equipment_note is null or char_length(equipment_note) <= 80);

alter table public.rr_dispatch_leads drop constraint if exists rr_dispatch_leads_packet_chk;
alter table public.rr_dispatch_leads add constraint rr_dispatch_leads_packet_chk
  check (jsonb_typeof(packet) = 'object' and octet_length(packet::text) <= 400);

create index if not exists rr_dispatch_leads_created_idx on public.rr_dispatch_leads (created_at desc);

create table if not exists public.rr_dispatch_trucks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  carrier text not null,
  phone text,
  equipment text not null,
  status text not null default 'active',
  note text,
  constraint rr_dispatch_trucks_carrier_chk check (char_length(btrim(carrier)) between 1 and 80),
  constraint rr_dispatch_trucks_phone_chk check (phone is null or char_length(btrim(phone)) between 7 and 40),
  constraint rr_dispatch_trucks_eq_chk check (equipment in ('dry van', 'reefer', 'flatbed', 'box truck', 'hotshot', 'step deck', 'other')),
  constraint rr_dispatch_trucks_status_chk check (status in ('active', 'idle')),
  constraint rr_dispatch_trucks_note_chk check (note is null or char_length(note) <= 400)
);
alter table public.rr_dispatch_trucks enable row level security;
revoke all on table public.rr_dispatch_trucks from public, anon, authenticated;

create index if not exists rr_dispatch_trucks_status_idx on public.rr_dispatch_trucks (status, created_at desc);

create table if not exists public.rr_dispatch_loads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  truck_id uuid references public.rr_dispatch_trucks (id) on delete set null,
  carrier text,
  ref text,
  lane text,
  linehaul numeric(12,2) not null,
  fee numeric(12,2) generated always as (round(linehaul * 0.05, 2)) stored,
  status text not null default 'booked',
  note text,
  constraint rr_dispatch_loads_carrier_chk check (carrier is null or char_length(btrim(carrier)) between 1 and 80),
  constraint rr_dispatch_loads_ref_chk check (ref is null or char_length(ref) <= 80),
  constraint rr_dispatch_loads_lane_chk check (lane is null or char_length(lane) <= 160),
  constraint rr_dispatch_loads_linehaul_chk check (linehaul >= 0 and linehaul <= 1000000),
  constraint rr_dispatch_loads_status_chk check (status in ('booked', 'delivered', 'cancelled')),
  constraint rr_dispatch_loads_note_chk check (note is null or char_length(note) <= 400)
);
alter table public.rr_dispatch_loads enable row level security;
revoke all on table public.rr_dispatch_loads from public, anon, authenticated;

create index if not exists rr_dispatch_loads_status_idx on public.rr_dispatch_loads (status, created_at desc);
create index if not exists rr_dispatch_loads_truck_idx on public.rr_dispatch_loads (truck_id);

create or replace function public.rr_dispatch_desk()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(public.is_rr_admin(), false) is not true then
    raise exception 'admin only';
  end if;
  return jsonb_build_object(
    'leads', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select id, created_at, name, phone, email, mc_dot, equipment, equipment_note, home_base, lanes, factoring, factoring_company, packet
        from public.rr_dispatch_leads
        order by created_at desc
        limit 500
      ) x
    ), '[]'::jsonb),
    'trucks', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select id, created_at, updated_at, carrier, phone, equipment, status, note
        from public.rr_dispatch_trucks
        order by created_at desc
        limit 500
      ) x
    ), '[]'::jsonb),
    'loads', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select id, created_at, updated_at, truck_id, carrier, ref, lane, linehaul, fee, status, note
        from public.rr_dispatch_loads
        order by created_at desc
        limit 500
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.rr_dispatch_desk() from public, anon;
grant execute on function public.rr_dispatch_desk() to authenticated;

create or replace function public.rr_dispatch_upsert_truck(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_carrier text;
  v_phone text;
  v_eq text;
  v_status text;
  v_note text;
begin
  if coalesce(public.is_rr_admin(), false) is not true then
    raise exception 'admin only';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'truck';
  end if;
  v_carrier := btrim(p->>'carrier');
  v_phone := nullif(btrim(coalesce(p->>'phone', '')), '');
  v_eq := btrim(coalesce(p->>'equipment', ''));
  v_status := coalesce(nullif(btrim(coalesce(p->>'status', '')), ''), 'active');
  v_note := nullif(btrim(coalesce(p->>'note', '')), '');
  if v_carrier is null or char_length(v_carrier) < 1 or char_length(v_carrier) > 80 then
    raise exception 'carrier';
  end if;
  if v_phone is not null and (char_length(v_phone) < 7 or char_length(v_phone) > 40) then
    raise exception 'phone';
  end if;
  if v_eq not in ('dry van', 'reefer', 'flatbed', 'box truck', 'hotshot', 'step deck', 'other') then
    raise exception 'equipment';
  end if;
  if v_status not in ('active', 'idle') then
    raise exception 'status';
  end if;
  if v_note is not null and char_length(v_note) > 400 then
    raise exception 'note';
  end if;
  if nullif(p->>'id', '') is null then
    v_id := null;
  else
    v_id := (p->>'id')::uuid;
  end if;
  if v_id is null then
    insert into public.rr_dispatch_trucks (carrier, phone, equipment, status, note)
    values (v_carrier, v_phone, v_eq, v_status, v_note)
    returning id into v_id;
  else
    update public.rr_dispatch_trucks
      set carrier = v_carrier, phone = v_phone, equipment = v_eq, status = v_status, note = v_note, updated_at = now()
      where id = v_id;
    if not found then
      insert into public.rr_dispatch_trucks (id, carrier, phone, equipment, status, note)
      values (v_id, v_carrier, v_phone, v_eq, v_status, v_note);
    end if;
  end if;
  return v_id;
end;
$$;

revoke all on function public.rr_dispatch_upsert_truck(jsonb) from public, anon;
grant execute on function public.rr_dispatch_upsert_truck(jsonb) to authenticated;

create or replace function public.rr_dispatch_upsert_load(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_truck uuid;
  v_carrier text;
  v_ref text;
  v_lane text;
  v_linehaul numeric(12,2);
  v_status text;
  v_note text;
begin
  if coalesce(public.is_rr_admin(), false) is not true then
    raise exception 'admin only';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'load';
  end if;
  v_carrier := nullif(btrim(coalesce(p->>'carrier', '')), '');
  v_ref := nullif(btrim(coalesce(p->>'ref', '')), '');
  v_lane := nullif(btrim(coalesce(p->>'lane', '')), '');
  v_note := nullif(btrim(coalesce(p->>'note', '')), '');
  v_status := coalesce(nullif(btrim(coalesce(p->>'status', '')), ''), 'booked');
  v_linehaul := round((p->>'linehaul')::numeric, 2);
  if v_linehaul is null or v_linehaul < 0 or v_linehaul > 1000000 then
    raise exception 'linehaul';
  end if;
  if v_status not in ('booked', 'delivered', 'cancelled') then
    raise exception 'status';
  end if;
  if v_carrier is not null and char_length(v_carrier) > 80 then
    raise exception 'carrier';
  end if;
  if v_ref is not null and char_length(v_ref) > 80 then
    raise exception 'ref';
  end if;
  if v_lane is not null and char_length(v_lane) > 160 then
    raise exception 'lane';
  end if;
  if v_note is not null and char_length(v_note) > 400 then
    raise exception 'note';
  end if;
  if nullif(p->>'truck_id', '') is null then
    v_truck := null;
  else
    v_truck := (p->>'truck_id')::uuid;
  end if;
  if nullif(p->>'id', '') is null then
    v_id := null;
  else
    v_id := (p->>'id')::uuid;
  end if;
  if v_id is null then
    insert into public.rr_dispatch_loads (truck_id, carrier, ref, lane, linehaul, status, note)
    values (v_truck, v_carrier, v_ref, v_lane, v_linehaul, v_status, v_note)
    returning id into v_id;
  else
    update public.rr_dispatch_loads
      set truck_id = v_truck, carrier = v_carrier, ref = v_ref, lane = v_lane, linehaul = v_linehaul, status = v_status, note = v_note, updated_at = now()
      where id = v_id;
    if not found then
      insert into public.rr_dispatch_loads (id, truck_id, carrier, ref, lane, linehaul, status, note)
      values (v_id, v_truck, v_carrier, v_ref, v_lane, v_linehaul, v_status, v_note);
    end if;
  end if;
  return v_id;
end;
$$;

revoke all on function public.rr_dispatch_upsert_load(jsonb) from public, anon;
grant execute on function public.rr_dispatch_upsert_load(jsonb) to authenticated;

create or replace function public.rr_dispatch_remove(p_kind text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(public.is_rr_admin(), false) is not true then
    raise exception 'admin only';
  end if;
  if p_id is null then
    raise exception 'id';
  end if;
  if p_kind = 'truck' then
    delete from public.rr_dispatch_trucks where id = p_id;
  elsif p_kind = 'load' then
    delete from public.rr_dispatch_loads where id = p_id;
  else
    raise exception 'kind';
  end if;
end;
$$;

revoke all on function public.rr_dispatch_remove(text, uuid) from public, anon;
grant execute on function public.rr_dispatch_remove(text, uuid) to authenticated;

notify pgrst, 'reload schema';
