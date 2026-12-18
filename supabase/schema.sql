-- =============================================================================
-- SkillSwap Supabase Schema & RPC Functions (Read via RPC, Write via Edge Function)
-- Run this SQL inside your Supabase Dashboard -> SQL Editor.
-- =============================================================================

-- 1. Suspended Users Table
create table if not exists public.suspended_users (
  uid text primary key,
  email text not null,
  display_name text not null default 'Member',
  role text not null default 'member',
  status text not null default 'suspended',
  updated_by text not null default 'admin',
  updated_at timestamptz not null default now()
);

create index if not exists idx_suspended_users_email_lower
  on public.suspended_users (lower(email));

-- 2. Verified Course Completion Certificates Table
create table if not exists public.certificates (
  certificate_code text primary key,
  course_id text not null,
  user_id text not null,
  student_name text not null,
  course_title text not null,
  course_category text not null default '',
  creator_id text not null default '',
  creator_name text not null default '',
  template_id text not null default '',
  template_name text not null default '',
  layout_style text not null default 'classic-editorial',
  title text not null default 'Certificate of Completion',
  subtitle text not null default '',
  body_text text not null default '',
  issuer_name text not null default '',
  issuer_title text not null default '',
  accent_color text not null default '#8C6239',
  secondary_color text not null default '#231B15',
  show_seal boolean not null default true,
  show_border boolean not null default true,
  completion_date text not null default '',
  revoked boolean not null default false,
  verify_url text not null default '',
  synced_at timestamptz not null default now()
);

create index if not exists idx_certificates_course_id
  on public.certificates (course_id);

-- 3. Strict Row-Level Security (block direct table access from anon/authenticated;
--    all reads go through SECURITY DEFINER RPCs, all writes go through Edge Function)
alter table public.suspended_users enable row level security;
alter table public.certificates enable row level security;

revoke all on table public.suspended_users from public, anon, authenticated;
revoke all on table public.certificates from public, anon, authenticated;

-- 4. RPC: Check if a single user is suspended (returns boolean only; zero PII exposed)
create or replace function public.is_user_suspended(
  p_uid text default null,
  p_email text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid text := nullif(trim(coalesce(p_uid, '')), '');
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  -- Platform owner can never be suspended
  if v_email = 'tanishqlalwani202@gmail.com' then
    return false;
  end if;

  if v_uid is null and v_email is null then
    return false;
  end if;

  return exists (
    select 1
    from public.suspended_users su
    where su.status = 'suspended'
      and (
        (v_uid is not null and su.uid = v_uid)
        or (v_email is not null and lower(su.email) = v_email)
      )
  );
end;
$$;

revoke all on function public.is_user_suspended(text, text) from public;
grant execute on function public.is_user_suspended(text, text) to anon, authenticated, service_role;

-- 5. RPC: List all suspended users (server/service_role only to protect user emails)
create or replace function public.list_suspended_users()
returns setof public.suspended_users
language sql
security definer
set search_path = public
as $$
  select *
  from public.suspended_users
  where status = 'suspended'
  order by updated_at desc, uid asc;
$$;

revoke all on function public.list_suspended_users() from public, anon, authenticated;
grant execute on function public.list_suspended_users() to service_role;

-- 6. RPC: Verify / read a single certificate by exact Certificate ID
create or replace function public.get_certificate_by_code(
  p_code text
)
returns table (
  certificate_code text,
  course_id text,
  student_name text,
  course_title text,
  course_category text,
  creator_id text,
  creator_name text,
  template_id text,
  template_name text,
  layout_style text,
  title text,
  subtitle text,
  body_text text,
  issuer_name text,
  issuer_title text,
  accent_color text,
  secondary_color text,
  show_seal boolean,
  show_border boolean,
  completion_date text,
  revoked boolean,
  verify_url text,
  synced_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    c.certificate_code,
    c.course_id,
    c.student_name,
    c.course_title,
    c.course_category,
    c.creator_id,
    c.creator_name,
    c.template_id,
    c.template_name,
    c.layout_style,
    c.title,
    c.subtitle,
    c.body_text,
    c.issuer_name,
    c.issuer_title,
    c.accent_color,
    c.secondary_color,
    c.show_seal,
    c.show_border,
    c.completion_date,
    c.revoked,
    c.verify_url,
    c.synced_at
  from public.certificates c
  where c.certificate_code = trim(coalesce(p_code, ''))
  limit 1;
$$;

revoke all on function public.get_certificate_by_code(text) from public;
grant execute on function public.get_certificate_by_code(text) to anon, authenticated, service_role;
