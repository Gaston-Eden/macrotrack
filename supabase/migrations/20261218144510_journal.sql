-- Contrat dans docs/architecture.md. Chaque appel RPC est transactionnel.
begin;
create schema mt_internal;
revoke all on schema mt_internal from public, anon, authenticated;

create domain mt_internal.nutrient as numeric
 check (value between 0 and 100000 and value=trunc(value,3));
create domain mt_internal.quantity as numeric
 check (value between 0.1 and 100000 and value=trunc(value,1));

create table public.profiles(
 owner uuid primary key references auth.users on delete cascade,
 zone text not null,
 revision bigint not null default 0
);
create table public.goals(
 owner uuid references public.profiles on delete cascade, day date,
 kcal mt_internal.nutrient not null check(kcal>0),
 p mt_internal.nutrient not null, c mt_internal.nutrient not null, f mt_internal.nutrient not null,
 primary key(owner,day)
);
create table public.foods(
 owner uuid references public.profiles on delete cascade, id uuid,
 name text not null check(length(btrim(name)) between 1 and 100),
 unit text not null check(unit in ('g','ml')),
 kcal mt_internal.nutrient not null, p mt_internal.nutrient, c mt_internal.nutrient, f mt_internal.nutrient,
 code text check(code ~ '^[0-9]{8,14}$'), archived boolean not null default false,
 primary key(owner,id)
);
create table public.portions(
 owner uuid, food_id uuid, id uuid, name text not null check(length(btrim(name)) between 1 and 60),
 size mt_internal.quantity not null, pos int not null, primary key(owner,food_id,id),
 foreign key(owner,food_id) references public.foods on delete cascade
);
create table public.meals(
 owner uuid references public.profiles on delete cascade, id uuid, day date not null,
 at_time time, category int not null check(category between 0 and 3),
 version int not null default 1, seq bigint generated always as identity,
 primary key(owner,id)
);
create index journal_days on public.meals(owner,day,category,at_time,seq);
create table public.entries(
 owner uuid, meal_id uuid, id uuid, pos int not null,
 food_id uuid not null, snapshot jsonb not null, amount mt_internal.quantity not null,
 unit text not null check(unit in ('g','ml','portion')),
 portion_id uuid, ratio mt_internal.quantity not null,
 primary key(owner,meal_id,id),
 foreign key(owner,meal_id) references public.meals on delete cascade,
 foreign key(owner,food_id) references public.foods on delete cascade,
 check((unit='portion')=(portion_id is not null)),
 check(unit<>'portion' or amount<=1000)
);
create index entry_source on public.entries(owner,food_id);
create table public.consents(
 owner uuid references public.profiles on delete cascade, seq bigint generated always as identity,
 enabled boolean not null, changed timestamptz not null default now(), version int not null default 1,
 primary key(owner,seq)
);
create table public.measures(
 owner uuid references public.profiles on delete cascade,id uuid,day date not null,
 kg mt_internal.quantity not null check(kg<=1000), note text not null check(length(note)<=500),
 details jsonb not null check(jsonb_typeof(details)='object'),primary key(owner,id),unique(owner,day)
);
create table mt_internal.receipts(
 owner uuid references public.profiles on delete cascade, request_id uuid,
 fingerprint bytea not null,primary key(owner,request_id)
);
do $policy$
declare tab text;
begin
 foreach tab in array array['profiles','goals','foods','portions','meals','entries','consents','measures'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on public.%I from public,anon,authenticated',tab);
  execute format('grant select on public.%I to authenticated',tab);
  execute format('create policy own_rows on public.%I for select to authenticated using (owner=(select auth.uid()))',tab);
 end loop;
end $policy$;

create function mt_internal.food_json(food public.foods) returns jsonb
language sql stable set search_path='' as $$
 select (to_jsonb(food)-'owner'-'archived')||jsonb_build_object('portions',coalesce((
 select jsonb_agg(to_jsonb(p)-'owner'-'food_id'-'pos' order by p.pos)
 from public.portions p where p.owner=food.owner and p.food_id=food.id),'[]'::jsonb))
$$;

create function public.mt_read(initial_zone text default 'UTC') returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 if not exists(select from public.profiles where owner=u) then
  if not exists(select from pg_catalog.pg_timezone_names where name=initial_zone) then initial_zone:='UTC'; end if;
  insert into public.profiles(owner,zone) values(u,initial_zone) on conflict do nothing;
 end if;
 return (select jsonb_build_object(
 'revision',pr.revision,'zone',pr.zone,
 'goals',coalesce((select jsonb_agg(to_jsonb(g)-'owner' order by g.day desc) from public.goals g where g.owner=u),'[]'),
 'foods',coalesce((select jsonb_agg(mt_internal.food_json(f.*) order by f.name) from public.foods f where f.owner=u and not f.archived),'[]'),
 'meals',coalesce((select jsonb_agg(jsonb_build_object(
  'day',m.day,'time',coalesce(to_char(m.at_time,'HH24:MI'),''),'category',m.category,'version',m.version,'id',m.id,
  'entries',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'food',e.snapshot,'unit',e.unit,'amount',e.amount,
   'ratio',e.ratio,'portionId',e.portion_id) order by e.pos) from public.entries e where e.owner=u and e.meal_id=m.id),'[]')
 ) order by m.seq) from public.meals m where m.owner=u),'[]'),
 'consents',coalesce((select jsonb_agg(jsonb_build_object('date',c.changed,'enabled',c.enabled,'version',c.version) order by c.seq desc)
 from public.consents c where c.owner=u),'[]'),
 'measures',coalesce((select jsonb_agg(to_jsonb(w)-'owner' order by w.day desc) from public.measures w where w.owner=u),'[]')
 ) from public.profiles pr where pr.owner=u);
end $$;

create function mt_internal.save_meal(u uuid, d jsonb, today date, confirmed boolean)
returns void language plpgsql set search_path='' as $$
declare
 mid uuid:=(d->>'id')::uuid; v int; e jsonb; eid uuid; fid uuid; pid uuid;
 original jsonb; existing public.entries%rowtype; factor numeric; qty numeric;
 ids uuid[]:='{}'; unit_name text;
begin
 if (d->>'day')::date>today or not isfinite((d->>'day')::date)
  or coalesce(d->>'time','') !~ '^$|^([01][0-9]|2[0-3]):[0-5][0-9]$'
  or jsonb_typeof(d->'entries') is distinct from 'array' or jsonb_array_length(d->'entries')>200
 then raise exception 'INVALID_MEAL'; end if;
 if jsonb_array_length(d->'entries')=0 and not confirmed then raise exception 'CONFIRM'; end if;
 select version into v from public.meals where owner=u and id=mid;
 if coalesce(v,0) is distinct from (d->>'version')::int then raise exception 'CONFLICT'; end if;
 insert into public.meals(owner,id,day,at_time,category) values(u,mid,(d->>'day')::date,nullif(d->>'time','')::time,(d->>'category')::int)
 on conflict(owner,id) do update set day=excluded.day,at_time=excluded.at_time,category=excluded.category,version=public.meals.version+1;

 for e in select value from jsonb_array_elements(d->'entries') loop
  eid:=(e->>'id')::uuid; fid:=(e->'food'->>'id')::uuid; pid:=(e->>'portionId')::uuid;
  qty:=(e->>'amount')::numeric;unit_name:=e->>'unit';factor:=(e->>'ratio')::numeric;
  if eid=any(ids) then raise exception 'DUPLICATE_LINE'; end if;
  ids:=array_append(ids,eid);
  if not confirmed and qty>(case when unit_name='portion' then 10 else 2000 end) then raise exception 'CONFIRM'; end if;
  select * into existing from public.entries where owner=u and meal_id=mid and id=eid;
  if found then
   original:=existing.snapshot;
   if existing.food_id is distinct from fid then raise exception 'IMMUTABLE_LINE'; end if;
   if existing.unit=unit_name and existing.portion_id is not distinct from pid and factor is distinct from existing.ratio
    then raise exception 'IMMUTABLE_RATIO'; end if;
  else
   select mt_internal.food_json(f.*) into original from public.foods f where f.owner=u and f.id=fid and not f.archived;
  end if;
  if original is null or original is distinct from e->'food' then raise exception 'UNKNOWN_FOOD'; end if;
  if unit_name='portion' then
   if not exists(select from jsonb_array_elements(original->'portions') p where (p->>'id')::uuid=pid and (p->>'size')::numeric=factor)
    then raise exception 'UNKNOWN_PORTION'; end if;
  elsif unit_name=original->>'unit' and factor<>1 then raise exception 'INVALID_RATIO'; end if;
  insert into public.entries(owner,meal_id,id,pos,food_id,snapshot,amount,unit,portion_id,ratio)
  values(u,mid,eid,cardinality(ids),fid,original,qty,unit_name,pid,factor)
  on conflict(owner,meal_id,id) do update set amount=excluded.amount,unit=excluded.unit,
   portion_id=excluded.portion_id,ratio=excluded.ratio,pos=excluded.pos;
 end loop;
 delete from public.entries where owner=u and meal_id=mid and not(id=any(ids));
end $$;

create function public.mt_apply(expected bigint, request_id uuid, action jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid();pr public.profiles%rowtype;today date; d jsonb:=action->'data';typ text:=action->>'type';
 key_id uuid:=(d->>'id')::uuid; item jsonb; n int:=0; previous bytea;
 signature bytea:=sha256(convert_to(action::text,'UTF8'));
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 if action->>'actor' is distinct from u::text then raise exception 'AUTH_REQUIRED'; end if;
 select * into pr from public.profiles where owner=u for update;
 if not found then raise exception 'PROFILE_REQUIRED'; end if;
 select r.fingerprint into previous from mt_internal.receipts r where r.owner=u and r.request_id=$2;
 if found then
  if previous is distinct from signature then raise exception 'CONFLICT'; end if;
  return public.mt_read();
 end if;
 if pr.revision is distinct from expected then raise exception 'CONFLICT'; end if;
 today:=(now() at time zone pr.zone)::date;
 case typ
 when 'zone' then
  if not exists(select from pg_catalog.pg_timezone_names where name=action->>'data') then raise exception 'ZONE'; end if;
  update public.profiles set zone=action->>'data' where owner=u;
 when 'goal' then
  if (d->>'day')::date is distinct from today then raise exception 'LOCAL_DAY'; end if;
  insert into public.goals values(u,today,(d->>'kcal')::numeric,(d->>'p')::numeric,(d->>'c')::numeric,(d->>'f')::numeric)
  on conflict(owner,day) do update set kcal=excluded.kcal,p=excluded.p,c=excluded.c,f=excluded.f;
 when 'food' then
  insert into public.foods(owner,id,name,unit,kcal,p,c,f,code)
   values(u,key_id,d->>'name',d->>'unit',(d->>'kcal')::numeric,(d->>'p')::numeric,(d->>'c')::numeric,(d->>'f')::numeric,d->>'code')
   on conflict(owner,id) do update set name=excluded.name,unit=excluded.unit,kcal=excluded.kcal,p=excluded.p,c=excluded.c,
     f=excluded.f,code=excluded.code where not public.foods.archived;
  if not found then raise exception 'CONFLICT'; end if;
  delete from public.portions where owner=u and food_id=key_id;
  for item in select value from jsonb_array_elements(d->'portions') loop
   n:=n+1;
   insert into public.portions values(u,key_id,(item->>'id')::uuid,item->>'name',(item->>'size')::numeric,n);
  end loop;
 when 'deleteFood' then
  update public.foods set archived=true where owner=u and id=(action->>'data')::uuid and not archived;
  if not found then raise exception 'CONFLICT'; end if;
 when 'meal' then perform mt_internal.save_meal(u,d,today,(action->'confirmed') is not distinct from 'true'::jsonb);
 when 'deleteMeal' then
  delete from public.meals where owner=u and id=key_id and version=(d->>'version')::int;
  if not found then raise exception 'CONFLICT'; end if;
 when 'consent' then
  insert into public.consents(owner,enabled) values(u,(action->>'data')::boolean);
 when 'measure' then
  if (select enabled from public.consents where owner=u order by seq desc limit 1) is not true then raise exception 'CONSENT_REQUIRED';end if;
  if (d->>'day')::date>today or not isfinite((d->>'day')::date) or exists(select from jsonb_each(d->'details') v
    where v.key not in ('Taille','Hanches','Poitrine','Bras','Cuisse') or jsonb_typeof(v.value)<>'number' or (v.value::text)::mt_internal.quantity>1000)
    then raise exception 'INVALID_MEASURE';end if;
  insert into public.measures values(u,key_id,(d->>'day')::date,(d->>'kg')::numeric,d->>'note',d->'details')
   on conflict(owner,id) do update set day=excluded.day,kg=excluded.kg,note=excluded.note,details=excluded.details;
 when 'deleteMeasure' then delete from public.measures where owner=u and id=(action->>'data')::uuid;
 else raise exception 'UNKNOWN_COMMAND';
 end case;
 insert into mt_internal.receipts values(u,request_id,signature);
 update public.profiles set revision=revision+1 where owner=u;
 return public.mt_read();
end $$;
revoke all on function public.mt_read(text),public.mt_apply(bigint,uuid,jsonb) from public,anon;
grant execute on function public.mt_read(text),public.mt_apply(bigint,uuid,jsonb) to authenticated;
revoke all on all functions in schema mt_internal from public,anon,authenticated;
commit;
