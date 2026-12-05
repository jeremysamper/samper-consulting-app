-- =============================================================================
-- Retour arrière de 20261205_etablissements_suppression_fermee.sql (P0-B-E3-B,
-- étage P0).
--
-- Retire etabs_insert et etabs_update, recrée etabs_write telle qu'à
-- l'instantané du 02.12.2026 (ALL, authenticated, rôle consultant seul) et
-- rend DELETE à authenticated. Les policies et les droits de la table
-- reviennent à l'identique (comparés sur la base locale). Aucune donnée n'est
-- touchée.
--
-- Il rouvre le chemin destructeur (tout consultant supprime toute maison, avec
-- la cascade) : seulement sur décision écrite de Jérémy, hors service. Jamais
-- pour accompagner un retour arrière du front : le front en ligne et les
-- anciens bundles fonctionnent avec la fermeture.
-- =============================================================================

begin;

set local lock_timeout = '3s';

drop policy if exists etabs_insert on public.etablissements;
drop policy if exists etabs_update on public.etablissements;

drop policy if exists etabs_write on public.etablissements;
create policy etabs_write on public.etablissements
  for all to authenticated
  using (current_user_role() = 'consultant')
  with check (current_user_role() = 'consultant');

grant delete on table public.etablissements to authenticated;

commit;
