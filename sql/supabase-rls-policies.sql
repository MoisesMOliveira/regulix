-- Supabase RLS policies for current app architecture
-- Context: this app writes/reads via backend using service role key.
-- Effect: keeps RLS enabled while blocking direct anon/authenticated access.
--
-- Run in Supabase SQL Editor.

begin;

-- 1) Enable RLS on app tables
alter table if exists public."user" enable row level security;
alter table if exists public.contracts enable row level security;
alter table if exists public.contract_observations enable row level security;
alter table if exists public.payments enable row level security;
alter table if exists public.reviews enable row level security;
alter table if exists public.service_requests enable row level security;

-- 2) Remove old policies (idempotent)
drop policy if exists user_select_own on public."user";
drop policy if exists user_update_own on public."user";
drop policy if exists user_insert_own on public."user";

drop policy if exists contracts_select_participants on public.contracts;
drop policy if exists contracts_insert_client on public.contracts;
drop policy if exists contracts_update_participants on public.contracts;
drop policy if exists contracts_delete_participants on public.contracts;

drop policy if exists obs_select_participants on public.contract_observations;
drop policy if exists obs_insert_participant_author on public.contract_observations;
drop policy if exists obs_update_author on public.contract_observations;
drop policy if exists obs_delete_author on public.contract_observations;

drop policy if exists payments_select_owner on public.payments;
drop policy if exists payments_insert_owner on public.payments;
drop policy if exists payments_update_owner on public.payments;

drop policy if exists reviews_select_public on public.reviews;
drop policy if exists reviews_insert_reviewer on public.reviews;
drop policy if exists reviews_update_reviewer on public.reviews;
drop policy if exists reviews_delete_reviewer on public.reviews;

-- 3) Lockdown mode (recommended for your current backend-only access)
-- No policy is created for anon/authenticated.
-- With RLS enabled and no policy, direct access is denied.

-- Optional hardening of SQL grants (safe to keep):
revoke all on table public."user" from anon, authenticated;
revoke all on table public.contracts from anon, authenticated;
revoke all on table public.contract_observations from anon, authenticated;
revoke all on table public.payments from anon, authenticated;
revoke all on table public.reviews from anon, authenticated;
revoke all on table public.service_requests from anon, authenticated;

commit;
-- SERVICE REQUESTS RLS POLICIES
create policy service_requests_select_participants
on public.service_requests
for select
to authenticated
using (
  client_id::text = auth.uid()::text
  or professional_id::text = auth.uid()::text
);

create policy service_requests_insert_client
on public.service_requests
for insert
to authenticated
with check (client_id::text = auth.uid()::text);

create policy service_requests_update_participants
on public.service_requests
for update
to authenticated
using (
  client_id::text = auth.uid()::text
  or professional_id::text = auth.uid()::text
)
with check (
  client_id::text = auth.uid()::text
  or professional_id::text = auth.uid()::text
);
-- ==============================================================
-- OPTIONAL SECTION (future): direct client access with Supabase Auth
-- If you migrate login to Supabase Auth and need frontend direct access,
-- comment the REVOKE lines above and create participant policies below.
-- ==============================================================

/*
-- USER
create policy user_select_own
on public."user"
for select
to authenticated
using (id::text = auth.uid()::text);

create policy user_update_own
on public."user"
for update
to authenticated
using (id::text = auth.uid()::text)
with check (id::text = auth.uid()::text);

-- CONTRACTS
create policy contracts_select_participants
on public.contracts
for select
to authenticated
using (
  client_id::text = auth.uid()::text
  or professional_id::text = auth.uid()::text
);

create policy contracts_insert_client
on public.contracts
for insert
to authenticated
with check (client_id::text = auth.uid()::text);

create policy contracts_update_participants
on public.contracts
for update
to authenticated
using (
  client_id::text = auth.uid()::text
  or professional_id::text = auth.uid()::text
)
with check (
  client_id::text = auth.uid()::text
  or professional_id::text = auth.uid()::text
);

-- CONTRACT OBSERVATIONS
create policy obs_select_participants
on public.contract_observations
for select
to authenticated
using (
  exists (
    select 1
    from public.contracts c
    where c.id = contract_observations.contract_id
      and (
        c.client_id::text = auth.uid()::text
        or c.professional_id::text = auth.uid()::text
      )
  )
);

create policy obs_insert_participant_author
on public.contract_observations
for insert
to authenticated
with check (
  author_id::text = auth.uid()::text
  and exists (
    select 1
    from public.contracts c
    where c.id = contract_observations.contract_id
      and (
        c.client_id::text = auth.uid()::text
        or c.professional_id::text = auth.uid()::text
      )
  )
);

-- PAYMENTS
create policy payments_select_owner
on public.payments
for select
to authenticated
using (professional_id::text = auth.uid()::text);

-- REVIEWS (public read, owner write)
create policy reviews_select_public
on public.reviews
for select
to anon, authenticated
using (true);

create policy reviews_insert_reviewer
on public.reviews
for insert
to authenticated
with check (user_id::text = auth.uid()::text);
*/


