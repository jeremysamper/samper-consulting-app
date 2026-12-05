-- =============================================================================
-- P0-B-03 « Samper Absence Privacy », étape 2 sur 2 : CONTRACT (03.12.2026).
--
-- Après l'Expand (20261203_absences_motifs_expand.sql) et le nouveau front,
-- qui ne lit plus jamais absences.motif : la colonne absences.motif ne garde
-- plus que la valeur neutre 'absence' (la personne est absente, sans dire
-- pourquoi). Le motif réel ne vit plus que dans public.absences_motifs, lue par
-- la personne concernée ou le droit absences_motifs.
--
-- CHANGEMENT DE COMPORTEMENT. Toute lecture de absences (API, temps réel,
-- anciennes valeurs, select('*') des anciens bundles) rend 'absence' pour
-- chaque ligne. La table, ses policies, ses privilèges et sa publication ne
-- changent pas ; aucune ligne n'est supprimée.
--
-- 1. absences_motif_neutre() rend 'absence' : le déclencheur trg_absences_motif
--    remplace le motif saisi à chaque création (après l'avoir recopié dans
--    absences_motifs) et à chaque modification de motif permise.
-- 2. Chaque absence garde sa ligne confidentielle (complétée si besoin), puis
--    absences.motif passe à 'absence'. Le déclencheur voit la valeur neutre :
--    absences_motifs ne change pas.
--
-- Anciens bundles : ils lisent 'absence' partout (libellé vrai : la personne
-- est absente) ; leurs soldes d'heures, calculés sur ce motif, sont faux (un
-- jour de vacances n'y est plus crédité). Leur création d'absence garde le
-- motif réel saisi dans absences_motifs. La valeur neutre n'y change rien :
-- en production, ce Contract exige que les anciens bundles soient neutralisés
-- ou mis à jour de force (P0-B-E3) avant son application.
--
-- Retour arrière : 20261203_absences_motifs_contract.rollback.sql (remet les
-- motifs réels dans absences.motif).
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
begin
  if to_regclass('public.absences_motifs') is null
     or to_regprocedure('public.absences_motif_neutre()') is null
     or not exists (
       select 1 from pg_trigger
       where tgrelid = 'public.absences'::regclass and tgname = 'trg_absences_motif' and not tgisinternal
     ) then
    raise exception 'P0-B-03 : l''Expand n''est pas appliqué';
  end if;
end
$garde$;

create or replace function public.absences_motif_neutre()
returns text
language sql
stable
set search_path = ''
as $$
  select 'absence'::text
$$;

-- Toute absence a son motif confidentiel avant la neutralisation.
insert into public.absences_motifs (absence_id, etablissement_id, user_id, motif, created_at, updated_at)
select a.id, a.etablissement_id, a.user_id, a.motif, a.created_at, a.updated_at
from public.absences a
on conflict (absence_id) do nothing;

update public.absences
   set motif = public.absences_motif_neutre()
 where motif is distinct from public.absences_motif_neutre();

do $releve$
declare
  v_sans_motif bigint;
  v_non_neutres bigint;
begin
  select count(*) into v_sans_motif
  from public.absences a
  where not exists (select 1 from public.absences_motifs m where m.absence_id = a.id);
  select count(*) into v_non_neutres
  from public.absences a
  where a.motif is distinct from public.absences_motif_neutre();
  if v_sans_motif > 0 or v_non_neutres > 0 then
    raise exception 'P0-B-03 Contract : % absence(s) sans motif confidentiel, % motif(s) non neutre(s)', v_sans_motif, v_non_neutres;
  end if;
  raise notice 'P0-B-03 Contract : absences.motif neutre partout, motifs réels dans absences_motifs';
end
$releve$;

commit;
