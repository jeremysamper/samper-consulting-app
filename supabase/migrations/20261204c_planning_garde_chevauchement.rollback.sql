-- =============================================================================
-- Retour arrière de 20261204c_planning_garde_chevauchement (P0-B-E3, E3-C2).
--
-- Retire les deux déclencheurs puis la fonction. Aucune donnée n'est touchée :
-- les horaires écrits sous la garde restent tels quels. Après ce retour, une
-- écriture directe peut de nouveau créer un chevauchement.
--
-- À jouer AVANT le retour arrière de 20261204b_planning_fermeture_suppression
-- si les deux doivent être retirés (ordre inverse de la production).
-- =============================================================================

begin;

set local lock_timeout = '3s';

drop trigger if exists trg_shifts_verif_chevauchement_maj on public.shifts;
drop trigger if exists trg_shifts_verif_chevauchement_ins on public.shifts;
drop function if exists public.shifts_verif_chevauchement();

commit;
