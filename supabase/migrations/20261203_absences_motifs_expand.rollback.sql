-- =============================================================================
-- Retour arrière de 20261203_absences_motifs_expand.sql (P0-B-03, étape 1).
--
-- Seulement tant que le Contract n'est pas appliqué : absences.motif porte
-- alors encore le motif réel de chaque absence, et absences_motifs n'en est
-- qu'une copie. Après le Contract, jouer d'abord
-- 20261203_absences_motifs_contract.rollback.sql, qui remet les motifs réels
-- dans absences.
--
-- Retire le déclencheur, les trois fonctions et la table absences_motifs. Un
-- front qui lit absences_motifs retombe alors sur « motif non communiqué »
-- (aucune erreur bloquante) ; les anciens bundles ne la lisent pas.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
begin
  if to_regprocedure('public.absences_motif_neutre()') is not null then
    if public.absences_motif_neutre() is not null then
      raise exception 'P0-B-03 : le Contract est appliqué ; jouer d''abord son retour arrière';
    end if;
  end if;
  -- Requête imbriquée : elle n'est préparée que si la table existe encore
  -- (rejeu du retour arrière).
  if to_regclass('public.absences_motifs') is not null then
    if exists (
      select 1
      from public.absences_motifs m
      join public.absences a on a.id = m.absence_id
      where a.motif is distinct from m.motif
    ) then
      raise exception 'P0-B-03 : des motifs confidentiels diffèrent de absences.motif ; rien n''est retiré';
    end if;
  end if;
end
$garde$;

drop trigger if exists trg_absences_motif on public.absences;
drop function if exists public.absence_motif_corriger(text, text);
drop function if exists public.absences_motif_ecrire();
drop table if exists public.absences_motifs;
drop function if exists public.absences_motif_neutre();

commit;
