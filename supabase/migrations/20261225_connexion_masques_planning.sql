-- ============================================================================
-- Personnes masquées du Planning : masquées aussi à la connexion (25.12.2026)
--
-- Demande de Jérémy du 24.12.2026 : l'appareil de l'établissement affiche tous
-- les comptes, « sauf ceux masqués ». La direction masquait déjà des personnes
-- dans le Planning (planning_masques, 20261005). La migration
-- 20261224_code_pin_unique.sql a posé une seconde liste (connexion_masques)
-- sans lire la première : ces personnes s'affichaient toujours.
--
-- mode_pin_personne_visible lit maintenant les deux listes. Toutes les
-- fonctions de la connexion et de la borne passent par elle : la personne
-- quitte la liste des comptes, n'entre plus par code sur les appareils de cet
-- établissement et ne pointe plus à sa borne. Elle garde son code, son compte
-- personnel et ses autres établissements. La réafficher dans le Planning la
-- fait revenir partout.
--
-- Inchangé : le balayage de 5 minutes suit mode_pin_personne_admise ; masquer
-- une personne en plein service ne ferme pas sa session.
--
-- Compatible avec le front en ligne : aucune signature, aucun droit, aucune
-- politique ne change ; aucune ligne n'est écrite. Idempotente et rejouable.
-- Retour : 20261225_connexion_masques_planning.rollback.sql.
-- Essais : jamais en production ; supabase/essais/connexion-masques-planning/.
-- ============================================================================

do $pre$
begin
  if to_regclass('public.planning_masques') is null then
    raise exception 'comptes masqués : planning_masques (20261005_planning_masques.sql) est attendue';
  end if;
  if to_regclass('public.connexion_masques') is null
     or to_regprocedure('public.mode_pin_personne_visible(text, text)') is null then
    raise exception 'comptes masqués : 20261224_code_pin_unique.sql est attendue';
  end if;
end
$pre$;

-- Une personne admise dans l'établissement (mode_pin_personne_admise), et
-- masquée ni dans Réglages, Comptes, ni dans le Planning.
create or replace function public.mode_pin_personne_visible(p_user_id text, p_etablissement_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select public.mode_pin_personne_admise(p_user_id, p_etablissement_id, null)
     and not exists (select 1 from public.connexion_masques m
                      where m.etablissement_id = p_etablissement_id and m.user_id = p_user_id)
     and not exists (select 1 from public.planning_masques pm
                      where pm.etablissement_id = p_etablissement_id and pm.user_id = p_user_id);
$fn$;

revoke all on function public.mode_pin_personne_visible(text, text) from public, anon, authenticated, service_role;

comment on table public.planning_masques is
  'Personnes masquées du Planning & Pointage d''un établissement, de sa page de connexion et de sa borne (mode_pin_personne_visible). Réglé par le consultant et le patron.';
