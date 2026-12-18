-- Restauration unique d'un journal dans un compte vide. Le rôle client
-- n'obtient aucun droit d'écriture sur les tables.
begin;

create function mt_internal.check_food(f jsonb) returns void
language plpgsql set search_path='' as $$
declare part jsonb;
begin
 if jsonb_typeof(f) is distinct from 'object' or
    not (f ?& array['id','unit','name','kcal','p','c','f','code','portions']) or
    f->>'id' is null or (f->>'id')::uuid is null or
    jsonb_typeof(f->'name') <> 'string' or length(btrim(f->>'name')) not between 1 and 100 or
    coalesce(f->>'unit','') not in ('g','ml') or
    jsonb_typeof(f->'kcal') <> 'number' or (f->>'kcal')::mt_internal.nutrient is null or
    jsonb_typeof(f->'p') not in ('null','number') or (f->>'p')::mt_internal.nutrient < 0 or
    jsonb_typeof(f->'c') not in ('null','number') or (f->>'c')::mt_internal.nutrient < 0 or
    jsonb_typeof(f->'f') not in ('null','number') or (f->>'f')::mt_internal.nutrient < 0 or
    jsonb_typeof(f->'portions') <> 'array' or jsonb_array_length(f->'portions')>100
 then raise exception 'INVALID_FOOD'; end if;
 for part in select value from jsonb_array_elements(f->'portions') loop
  if (part->>'id')::uuid is null or jsonb_typeof(part->'name') is distinct from 'string' or
     length(btrim(part->>'name')) not between 1 and 60 or
     jsonb_typeof(part->'size') is distinct from 'number' or (part->>'size')::mt_internal.quantity is null
  then raise exception 'INVALID_PORTION'; end if;
 end loop;
end $$;

-- L'ordre des fiches n'est pas fonctionnel. Les repas, lignes, portions et
-- consentements conservent leur ordre. Les dates de consentement sont en UTC.
create function mt_internal.canonical(s jsonb) returns jsonb
language sql stable set search_path='' as $$
 select s || jsonb_build_object(
 'foods', coalesce((select jsonb_agg(f order by f->>'id') from jsonb_array_elements(s->'foods') f),'[]'),
 'goals', coalesce((select jsonb_agg(g order by g->>'day') from jsonb_array_elements(s->'goals') g),'[]'),
 'measures', coalesce((select jsonb_agg(w order by w->>'day') from jsonb_array_elements(s->'measures') w),'[]'),
 'consents', coalesce((select jsonb_agg(c||jsonb_build_object('date',(c->>'date')::timestamptz) order by n)
  from jsonb_array_elements(s->'consents') with ordinality as records(c,n)),'[]'))
$$;

create function public.mt_restore(actor uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
 u uuid:=auth.uid(); pr public.profiles%rowtype; restored jsonb; k text;
 f jsonb; m jsonb; e jsonb; v jsonb; pid uuid; pos int; factor numeric; rev bigint;
begin
 if u is null or actor is distinct from u then raise exception 'AUTH_REQUIRED'; end if;
 select * into pr from public.profiles where owner=u for update;
 if not found then raise exception 'PROFILE_REQUIRED'; end if;
 if payload is null or jsonb_typeof(payload) <> 'object' or octet_length(payload::text)>16777216 or
  not exists(select from pg_catalog.pg_timezone_names where name=payload->>'zone')
 then raise exception 'BAD_BACKUP'; end if;
 foreach k in array array['meals','foods','goals','consents','measures'] loop
  if jsonb_typeof(payload->k) is distinct from 'array' then raise exception 'BAD_BACKUP'; end if;
 end loop;
 rev:=(payload->>'revision')::bigint;
 if rev is null or rev not between 1 and 9007199254740990 then raise exception 'BAD_REVISION'; end if;
 if pr.revision<>0 then
  if pr.revision=rev and mt_internal.canonical(public.mt_read())=mt_internal.canonical(payload)
  then return public.mt_read(); end if;
  raise exception 'NONEMPTY_JOURNAL';
 end if;
 if exists(select from public.foods where owner=u) or exists(select from public.meals where owner=u)
  or exists(select from public.measures where owner=u) or exists(select from public.goals where owner=u)
  or exists(select from public.consents where owner=u)
 then raise exception 'NONEMPTY_JOURNAL'; end if;

 for f in select value from jsonb_array_elements(payload->'foods') loop
  perform mt_internal.check_food(f);
  insert into public.foods(owner,id,name,unit,kcal,p,c,f,code)
   values(u,(f->>'id')::uuid,f->>'name',f->>'unit',(f->>'kcal')::numeric,
   (f->>'p')::numeric,(f->>'c')::numeric,(f->>'f')::numeric,f->>'code');
  insert into public.portions(owner,food_id,id,name,size,pos)
   select u,(f->>'id')::uuid,(p->>'id')::uuid,p->>'name',(p->>'size')::numeric,n
   from jsonb_array_elements(f->'portions') with ordinality as items(p,n);
 end loop;
 for m in select value from jsonb_array_elements(payload->'meals') loop
  if not isfinite((m->>'day')::date) or (m->>'version')::int<1 or
    jsonb_array_length(m->'entries')>200 or (m->>'time') !~ '^$|^([01][0-9]|2[0-3]):[0-5][0-9]$'
  then raise exception 'INVALID_MEAL'; end if;
  insert into public.meals(owner,id,day,at_time,category,version)
  values(u,(m->>'id')::uuid,(m->>'day')::date,nullif(m->>'time','')::time,(m->>'category')::int,(m->>'version')::int);
  pos:=0;
  for e in select value from jsonb_array_elements(m->'entries') loop
   pos:=pos+1;
   f:=e->'food';
   perform mt_internal.check_food(f);
   -- Une fiche peut avoir disparu depuis le repas. La garder archivée
   -- assure la référence sans la faire réapparaître dans la bibliothèque.
   insert into public.foods(owner,id,name,unit,kcal,p,c,f,code,archived)
    values(u,(f->>'id')::uuid,f->>'name',f->>'unit',(f->>'kcal')::numeric,
    (f->>'p')::numeric,(f->>'c')::numeric,(f->>'f')::numeric,f->>'code',true)
    on conflict(owner,id) do nothing;
   pid:=(e->>'portionId')::uuid;
   factor:=(e->>'ratio')::numeric;
   if (e->>'unit'=f->>'unit' and factor<>1) or
    (e->>'unit'='portion' and not exists(select from jsonb_array_elements(f->'portions') p
      where (p->>'id')::uuid=pid and (p->>'size')::numeric=factor))
   then raise exception 'INVALID_RATIO'; end if;
   insert into public.entries(owner,meal_id,id,pos,food_id,snapshot,amount,unit,portion_id,ratio)
    values(u,(m->>'id')::uuid,(e->>'id')::uuid,pos,(f->>'id')::uuid,f,
    (e->>'amount')::numeric,e->>'unit',pid,factor);
  end loop;
 end loop;
 for v in select value from jsonb_array_elements(payload->'goals') loop
  if not isfinite((v->>'day')::date) then raise exception 'INVALID_DAY'; end if;
  insert into public.goals values(u,(v->>'day')::date,(v->>'kcal')::numeric,
   (v->>'p')::numeric,(v->>'c')::numeric,(v->>'f')::numeric);
 end loop;
 for v in select value from jsonb_array_elements(payload->'consents') with ordinality order by ordinality desc loop
  if (v->>'version')::integer<>1 or not isfinite((v->>'date')::timestamptz) then raise exception 'INVALID_CONSENT'; end if;
  insert into public.consents(owner,enabled,changed,version)
   values(u,(v->>'enabled')::boolean,(v->>'date')::timestamptz,1);
 end loop;
 for v in select value from jsonb_array_elements(payload->'measures') loop
  if not exists(select from public.consents where owner=u and enabled) or not isfinite((v->>'day')::date)
   or exists(select from jsonb_each(v->'details') d where d.key not in ('Taille','Hanches','Poitrine','Bras','Cuisse')
    or jsonb_typeof(d.value)<>'number' or (d.value::text)::mt_internal.quantity>1000)
  then raise exception 'INVALID_MEASURE'; end if;
  insert into public.measures(owner,id,day,kg,note,details)
   values(u,(v->>'id')::uuid,(v->>'day')::date,(v->>'kg')::numeric,v->>'note',v->'details');
 end loop;
 update public.profiles set zone=payload->>'zone', revision=rev where owner=u;
 restored:=public.mt_read();
 if mt_internal.canonical(restored) is distinct from mt_internal.canonical(payload)
 then raise exception 'RESTORE_MISMATCH'; end if;
 return restored;
end $$;
revoke all on function mt_internal.check_food(jsonb),mt_internal.canonical(jsonb) from public,anon,authenticated;
revoke all on function public.mt_restore(uuid,jsonb) from public,anon;
grant execute on function public.mt_restore(uuid,jsonb) to authenticated;
commit;
