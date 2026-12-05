-- Variante locale E3-C2, déclencheur par instruction (lot P0-B-E3).
--
-- Prototype jamais livré, posé puis retiré par
-- devenv/tests/planning-garde-chevauchement.test.mjs, base locale seulement,
-- jamais dans supabase/migrations. Toute garde sur shifts attend l'arbitrage
-- (ChatGPT puis Jérémy).
--
-- Même règle que la variante par ligne (e3c2-garde-chevauchement.sql) :
-- portée en paramètre (__PORTEE__ : maison ou toutes), horaire vide ignoré,
-- règle de nuit du moteur, refus stable 23P01 HORAIRE_CHEVAUCHEMENT.
--
-- Ce qui change : les verrous. La variante par ligne verrouille ligne après
-- ligne, la veille, le jour et le lendemain de chaque ligne, dans l'ordre où
-- l'instruction écrit ses lignes. Un ajout de plusieurs lignes à dates
-- décroissantes prend alors ses clés dans le désordre face au moteur, qui
-- prend les siennes dans l'ordre des jours : verrou mortel (40P01), mesuré.
-- Ici, un déclencheur par instruction rassemble les clés de toutes les lignes
-- de l'instruction, les trie (clés des maisons par maison puis par jour,
-- l'ordre du moteur, puis clés des personnes), les prend dans cet ordre, et
-- contrôle ensuite.
--
-- PostgreSQL refuse une table de transition sur un déclencheur à plusieurs
-- événements, et sur un UPDATE OF avec une liste de colonnes : deux
-- déclencheurs, et la comparaison des clés se fait dans la fonction. Une mise
-- à jour qui ne change aucune clé rend la main sans rien verrouiller ni lire
-- dans shifts (pointage, statut, note).
begin;
set local lock_timeout = '3s';

create or replace function public.shifts_garde_chevauchement_instruction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fonction$
declare
  v_portee text := tg_argv[0];
  v_lignes jsonb;
  v_cle text;
begin
  if v_portee is null or v_portee not in ('maison', 'toutes') then
    raise exception using errcode = '22023', message = 'Garde de chevauchement mal posée.', detail = 'HORAIRE_GARDE_PORTEE';
  end if;

  -- Lignes à contrôler : toutes à l'insertion ; à la mise à jour, celles dont
  -- une clé a changé (ou dont l'identifiant a changé). Horaires vides exclus.
  if tg_op = 'INSERT' then
    select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'u', n.user_id, 'e', n.etablissement_id, 'd', n.date, 'b', n.debut, 'f', n.fin)), '[]'::jsonb)
      into v_lignes
      from nouveaux n
     where n.user_id is not null and n.etablissement_id is not null and n.date is not null
       and n.debut is not null and n.fin is not null and n.fin <> n.debut;
  else
    select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'u', n.user_id, 'e', n.etablissement_id, 'd', n.date, 'b', n.debut, 'f', n.fin)), '[]'::jsonb)
      into v_lignes
      from nouveaux n
      left join anciens o on o.id = n.id
     where (o.id is null
            or (n.user_id, n.etablissement_id, n.date, n.debut, n.fin)
               is distinct from (o.user_id, o.etablissement_id, o.date, o.debut, o.fin))
       and n.user_id is not null and n.etablissement_id is not null and n.date is not null
       and n.debut is not null and n.fin is not null and n.fin <> n.debut;
  end if;

  if jsonb_array_length(v_lignes) = 0 then
    return null;
  end if;

  -- Toutes les clés de l'instruction, triées, prises dans l'ordre.
  for v_cle in
    select k.cle
      from (
        select distinct 0 as famille, l.e as a, l.d + j as jour, 'planning|' || l.e || '|' || (l.d + j)::text as cle
          from jsonb_to_recordset(v_lignes) as l(id text, u text, e text, d date, b time, f time)
         cross join generate_series(-1, 1) as j
        union
        select distinct 1, l.u, l.d + j, 'planning-personne|' || l.u || '|' || (l.d + j)::text
          from jsonb_to_recordset(v_lignes) as l(id text, u text, e text, d date, b time, f time)
         cross join generate_series(-1, 1) as j
         where v_portee = 'toutes'
      ) k
     order by k.famille, k.a, k.jour
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_cle, 0));
  end loop;

  if exists (
    select 1
      from jsonb_to_recordset(v_lignes) as l(id text, u text, e text, d date, b time, f time)
      join public.shifts s
        on s.user_id = l.u
       and s.id <> l.id
       and s.date between l.d - 1 and l.d + 1
       and (v_portee = 'toutes' or s.etablissement_id = l.e)
     where s.debut is not null and s.fin is not null
       and pg_catalog.tsrange(s.date + s.debut,
             s.date + s.fin + case when s.fin < s.debut then interval '1 day' else interval '0' end, '[)')
        && pg_catalog.tsrange(l.d + l.b,
             l.d + l.f + case when l.f < l.b then interval '1 day' else interval '0' end, '[)')
  ) then
    raise exception using
      errcode = '23P01',
      message = 'Cet horaire chevauche un autre horaire de la même personne.',
      detail = 'HORAIRE_CHEVAUCHEMENT';
  end if;

  return null;
end;
$fonction$;

revoke all on function public.shifts_garde_chevauchement_instruction() from public, anon, authenticated, service_role;

drop trigger if exists trg_shifts_garde_chevauchement_ins on public.shifts;
create trigger trg_shifts_garde_chevauchement_ins
  after insert on public.shifts
  referencing new table as nouveaux
  for each statement execute function public.shifts_garde_chevauchement_instruction('__PORTEE__');

drop trigger if exists trg_shifts_garde_chevauchement_maj on public.shifts;
create trigger trg_shifts_garde_chevauchement_maj
  after update on public.shifts
  referencing old table as anciens new table as nouveaux
  for each statement execute function public.shifts_garde_chevauchement_instruction('__PORTEE__');

commit;
