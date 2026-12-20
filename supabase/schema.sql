-- NeuroForge private cloud schema.
-- Apply this file in Supabase SQL Editor. Never use the service-role key in the browser.

create extension if not exists pgcrypto;

create table if not exists public.vaults (
  user_id uuid primary key references auth.users(id) on delete cascade,
  salt text not null,
  kdf_iterations integer not null default 600000,
  verifier_iv text not null,
  verifier_ciphertext text not null,
  created_at timestamptz not null default now()
);

alter table public.vaults add column if not exists kdf_iterations integer not null default 600000;

create table if not exists public.cognitive_records (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  iv text not null,
  ciphertext text not null
);

create index if not exists cognitive_records_user_created_idx
  on public.cognitive_records (user_id, created_at desc);

alter table public.vaults enable row level security;
alter table public.cognitive_records enable row level security;

-- An authenticated user can access only their own vault metadata.
drop policy if exists "Users manage their own vault" on public.vaults;
create policy "Users manage their own vault"
  on public.vaults for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- A user can access only their own encrypted blobs.
drop policy if exists "Users manage their own cognitive records" on public.cognitive_records;
create policy "Users manage their own cognitive records"
  on public.cognitive_records for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.vaults from anon;
revoke all on public.cognitive_records from anon;
grant select, insert, update, delete on public.vaults to authenticated;
grant select, insert, update, delete on public.cognitive_records to authenticated;

-- Optional: enable MFA in Supabase Dashboard -> Authentication -> Settings.
-- For a single-person deployment, disable public sign-ups after creating your account.
