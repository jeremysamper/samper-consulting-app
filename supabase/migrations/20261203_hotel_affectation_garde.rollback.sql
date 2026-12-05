-- =============================================================================
-- Retour arrière de 20261203_hotel_affectation_garde.sql (P0-B-02, B-02B).
--
-- Retire les quatre déclencheurs et leur fonction. Les contrôles de maison en
-- place avant l'aller (demandes, ordres de travail, activités) restent ; la
-- chambre redevient attribuable sans contrôle de la personne. Aucune donnée
-- n'est modifiée, ni par l'aller ni par le retour. Idempotent.
-- =============================================================================

begin;

set local lock_timeout = '3s';

drop trigger if exists trg_chambres_verif_affectation on public.chambres;
drop trigger if exists trg_demandes_verif_affectation on public.demandes;
drop trigger if exists trg_ordres_travail_verif_affectation on public.ordres_travail;
drop trigger if exists trg_activites_verif_affectation on public.activites;
drop function if exists public.hotel_verif_affectation();

commit;
