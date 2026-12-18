-- Seule l'administration peut déposer un journal avant l'inscription.
-- Le compte de destination est vérifié sur auth.users, jamais via le client.
begin;
create table mt_internal.pending_imports (
 email_digest bytea primary key check (octet_length(email_digest)=32),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 staged_at timestamptz not null default now()
);
alter table mt_internal.pending_imports enable row level security;
alter table mt_internal.receipts enable row level security;
revoke all on mt_internal.pending_imports,mt_internal.receipts from public,anon,authenticated;

-- Les fonctions privilégiées résident hors des schémas de l'API.
alter function public.mt_read(text) set schema mt_internal;
alter function mt_internal.mt_read(text) rename to base_read;
alter function public.mt_apply(bigint,uuid,jsonb) set schema mt_internal;
alter function public.mt_restore(uuid,jsonb) set schema mt_internal;
revoke all on function mt_internal.base_read(text) from public,anon,authenticated;

create function mt_internal.open_journal(initial_zone text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); fingerprint bytea; backup jsonb; current_state jsonb;
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 select sha256(convert_to(lower(btrim(au.email)),'UTF8')) into fingerprint
 from auth.users au where au.id=u and au.email_confirmed_at is not null and au.email is not null;
 if fingerprint is null then raise exception 'EMAIL_VERIFICATION_REQUIRED'; end if;
 -- Retrait et restauration dans la même transaction. Une erreur conserve
 -- le dépôt. La relecture dans mt_restore ne peut plus le réclamer.
 delete from mt_internal.pending_imports where email_digest=fingerprint returning payload into backup;
 current_state:=mt_internal.base_read(initial_zone);
 if backup is not null then
  return mt_internal.mt_restore(u,backup);
 end if;
 return current_state;
end $$;

create function public.mt_read(initial_zone text default 'UTC') returns jsonb
language sql security invoker set search_path='' as $$
 select mt_internal.open_journal(initial_zone)
$$;
create function public.mt_apply(expected bigint, request_id uuid, action jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select mt_internal.mt_apply(expected,request_id,action)
$$;
create function public.mt_restore(actor uuid, payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select mt_internal.mt_restore(actor,payload)
$$;

revoke all on function mt_internal.open_journal(text),mt_internal.mt_apply(bigint,uuid,jsonb),
 mt_internal.mt_restore(uuid,jsonb),public.mt_read(text),public.mt_apply(bigint,uuid,jsonb),
 public.mt_restore(uuid,jsonb) from public,anon,authenticated;
grant usage on schema mt_internal to authenticated;
grant execute on function mt_internal.open_journal(text),mt_internal.mt_apply(bigint,uuid,jsonb),
 mt_internal.mt_restore(uuid,jsonb),public.mt_read(text),public.mt_apply(bigint,uuid,jsonb),
 public.mt_restore(uuid,jsonb) to authenticated;
commit;
