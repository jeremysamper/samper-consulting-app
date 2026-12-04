-- =============================================================================
-- P0-B-E3, E3-C2 (tranchée par le Lead sur délégation de Jérémy, 04.12.2026) :
-- garde de chevauchement des horaires, déclencheur par instruction, portée
-- maison.
--
-- Une même personne ne peut pas avoir deux horaires qui se recoupent dans la
-- même maison. Seul un service coupé à bornes jointives reste permis
-- (10:00-14:00 puis 14:00-18:00). Aucune exception typée : un besoin futur
-- passera par B3 ou RH Core.
--
-- Règle, la même que le moteur (planning_appliquer) :
--   - intervalle [début, fin) ; une fin avant le début tombe le lendemain
--     (22:00 à 02:00) : un horaire de nuit est comparé à la veille et au
--     lendemain ;
--   - horaire vide ignoré (début ou fin absent, fin égale au début) ;
--   - portée maison : un horaire dans une autre maison n'est ni lu ni cité
--     (portée à revoir en B3) ;
--   - jours passés compris : une correction qui crée un chevauchement est
--     refusée, sans exemption ;
--   - refus stable : 23P01, détail HORAIRE_CHEVAUCHEMENT, message en clair,
--     rien d'écrit.
--
-- Ce qui n'est jamais contrôlé : une mise à jour qui ne change ni la
-- personne, ni la maison, ni le jour, ni le début, ni la fin (pointage, statut,
-- note, ligne renvoyée entière avec les mêmes valeurs). Les colonnes de
-- pointage ne sont jamais lues. Les chevauchements déjà là restent tels quels
-- (en production, 23 paires, toutes dans la maison Démo, relevé E3-C3 du
-- 04.12.2026) : seule une ligne ajoutée ou dont une clé change est contrôlée.
-- La vitrine écrit en mode réplique (20261126_vitrine_demo) et ne passe pas
-- par la garde.
--
-- Verrous : les clés de toutes les lignes de l'instruction sont rassemblées,
-- triées par maison puis par jour (l'ordre du moteur et de
-- planning_supprimer, mêmes clés 'planning|maison|jour'), prises, puis le
-- contrôle lit shifts. Un ajout direct et une opération du moteur sur les
-- mêmes jours passent l'un après l'autre. Un verrou mortel reste possible dans
-- un cas étroit (mise à jour directe d'un horaire que le moteur remplace au
-- même moment) : PostgreSQL annule l'une des deux (40P01), sans perte ; l'écran
-- dit de relire puis de réessayer.
--
-- PostgreSQL refuse une table de transition sur un déclencheur à plusieurs
-- événements : deux déclencheurs, insertion et mise à jour. La suppression n'a
-- rien à contrôler.
--
-- Ordre de production : APRÈS 20261204b_planning_fermeture_suppression (a2),
-- jamais avant : un ancien bundle qui efface puis recrée (Remplacer d'avant le
-- moteur) perdrait la semaine si la recréation était refusée. La migration
-- refuse de s'appliquer tant que authenticated garde le droit DELETE sur
-- shifts. Puis B-02A, puis cette garde (docs/human-intelligence/
-- P0-B-E3-LIVRAISON-2026-12-04.md, section 21).
--
-- Démontré sur la base locale : devenv/tests/planning-garde-chevauchement.
-- test.mjs (garde officielle posée sur des chevauchements déjà là, comparée
-- aux variantes par ligne et par instruction des deux portées ; migration
-- rejouée, retirée, reprise, refusée sans a2).
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
begin
  if pg_catalog.has_table_privilege('authenticated', 'public.shifts', 'DELETE') then
    raise exception using
      errcode = 'P0001',
      message = 'Garde de chevauchement refusée : la suppression directe d''horaires est encore ouverte.',
      detail = 'PLANNING_GARDE_SANS_FERMETURE',
      hint = 'Appliquer d''abord 20261204b_planning_fermeture_suppression.';
  end if;
end;
$garde$;

create or replace function public.shifts_verif_chevauchement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fonction$
declare
  v_lignes jsonb;
  v_cle text;
begin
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

  -- Clés de l'instruction, la veille, le jour et le lendemain de chaque ligne,
  -- triées par maison puis par jour, prises dans l'ordre.
  for v_cle in
    select 'planning|' || k.e || '|' || k.jour::text
      from (
        select distinct l.e, l.d + j as jour
          from jsonb_to_recordset(v_lignes) as l(id text, u text, e text, d date, b time, f time)
         cross join generate_series(-1, 1) as j
      ) k
     order by k.e, k.jour
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_cle, 0));
  end loop;

  if exists (
    select 1
      from jsonb_to_recordset(v_lignes) as l(id text, u text, e text, d date, b time, f time)
      join public.shifts s
        on s.user_id = l.u
       and s.etablissement_id = l.e
       and s.id <> l.id
       and s.date between l.d - 1 and l.d + 1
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

revoke all on function public.shifts_verif_chevauchement() from public, anon, authenticated, service_role;

comment on function public.shifts_verif_chevauchement() is
  'Garde de chevauchement des horaires (P0-B-E3, E3-C2) : une personne, une maison, aucun recoupement ; bornes jointives permises ; règle de nuit du moteur ; refus 23P01 HORAIRE_CHEVAUCHEMENT.';

drop trigger if exists trg_shifts_verif_chevauchement_ins on public.shifts;
create trigger trg_shifts_verif_chevauchement_ins
  after insert on public.shifts
  referencing new table as nouveaux
  for each statement execute function public.shifts_verif_chevauchement();

drop trigger if exists trg_shifts_verif_chevauchement_maj on public.shifts;
create trigger trg_shifts_verif_chevauchement_maj
  after update on public.shifts
  referencing old table as anciens new table as nouveaux
  for each statement execute function public.shifts_verif_chevauchement();

commit;
