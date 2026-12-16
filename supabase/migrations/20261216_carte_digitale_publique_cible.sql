-- ============================================================================
-- Carte digitale, lot 3a : correctif du contrat D-6 (brief amendé à 17 h 02)
--
-- Passer un lien en carte_digitale garde cible_url telle quelle : on revient à
-- l'adresse web d'un geste. La contrainte qr_liens_cible_carte_digitale
-- (cible_url nulle pour carte_digitale), posée par
-- 20261216_carte_digitale_publique.sql, est retirée. La garde de forme du lot
-- 1 (qr_liens_cible_url) reste celle du type url : un lien url porte toujours
-- une adresse valide. qr_resoudre ne lit pas cible_url pour carte_digitale.
--
-- Élargissement seulement, idempotente. Aucune donnée touchée.
-- Retour arrière : 20261216_carte_digitale_publique_cible.rollback.sql.
-- ============================================================================

alter table public.qr_liens
  drop constraint if exists qr_liens_cible_carte_digitale;

comment on column public.qr_liens.type_cible is
  'url : le QR mène à cible_url ; carte_digitale : le QR mène à la version en ligne de la carte digitale de la maison (/menu/<espace>), cible_url gardée telle quelle pour revenir à l''adresse web d''un geste.';
