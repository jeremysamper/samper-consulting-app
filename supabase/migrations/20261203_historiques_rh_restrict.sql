-- =============================================================================
-- P0-B-01 « Samper People Lifecycle » (03.12.2026) : conservation des
-- historiques RH à la suppression d'un compte.
--
-- CHANGEMENT DE COMPORTEMENT, PAS UNE MIGRATION ADDITIVE. Après elle, la base
-- refuse de supprimer un profil qui porte un historique RH ; avant elle, la
-- suppression effaçait cet historique en cascade, sans le dire.
--
-- 1. Sept clés étrangères vers public.profiles passent de ON DELETE CASCADE à
--    ON DELETE RESTRICT (mêmes noms, mêmes colonnes, ON UPDATE inchangé) :
--      shifts.user_id                horaires et pointages
--      absences.user_id              absences
--      contrats_travail.profile_id   contrats
--      salaires_estimes.profile_id   salaires estimés
--      points_mouvements.user_id     registre des points (conservatoire)
--      points_commandes.user_id      commandes de la boutique (conservatoire)
--      passation_lectures.user_id    accusés de lecture des passations (conservatoire)
--    Les clés des réglages courants restent en CASCADE (permissions_utilisateurs,
--    planning_masques, planning_groupe_membres, pointage_postes, pointage_codes,
--    pointage_codes_refus, profile_contacts, caisse_prets_avis), comme
--    private_messages et appels. Les SET NULL et NO ACTION ne changent pas.
--
-- 2. public.handle_user_delete(), fonction du déclencheur de suppression d'un
--    compte Auth (on_auth_user_deleted en production, absent de la base locale
--    reconstruite) : une suppression du profil refusée par une clé étrangère
--    n'est plus avalée. Elle remonte et annule la suppression du compte Auth :
--    plus de compte Auth parti avec un profil resté seul. Les autres erreurs
--    restent un avertissement, comme avant.
--
-- Effet pour l'équipe : un compte qui a un historique se désactive (écran
-- Rôles, profiles.actif = false) au lieu de se supprimer. delete-user répond
-- déjà 409 « Désactivez-le plutôt que de le supprimer » sur un refus 23503,
-- avant de toucher au compte Auth ; son repli du front (suppression du profil
-- par l'API) reçoit le même refus. Aucune donnée n'est modifiée ni effacée.
--
-- Gardes : chaque clé doit exister sur la bonne colonne, vers profiles, en
-- CASCADE ou déjà en RESTRICT (rejeu) ; la fonction doit avoir le corps relevé
-- dans le snapshot du 02.12.2026 ou déjà celui-ci. Sinon, rien n'est fait.
-- Idempotente. Hors service : chaque ALTER TABLE verrouille sa table le temps
-- de revalider la clé. Retour arrière : 20261203_historiques_rh_restrict.rollback.sql
-- (il ne rend aucune donnée supprimée avant ou après).
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
declare
  r record;
  v_type "char";
  v_corps text;
begin
  for r in select * from (values
    ('shifts', 'user_id', 'shifts_user_id_fkey'),
    ('absences', 'user_id', 'absences_user_id_fkey'),
    ('contrats_travail', 'profile_id', 'contrats_travail_profile_id_fkey'),
    ('salaires_estimes', 'profile_id', 'salaires_estimes_profile_id_fkey'),
    ('points_mouvements', 'user_id', 'points_mouvements_user_id_fkey'),
    ('points_commandes', 'user_id', 'points_commandes_user_id_fkey'),
    ('passation_lectures', 'user_id', 'passation_lectures_user_id_fkey')
  ) as t(tbl, col, nom) loop
    select c.confdeltype into v_type
      from pg_constraint c
     where c.conname = r.nom
       and c.contype = 'f'
       and c.conrelid = to_regclass('public.' || r.tbl)
       and c.confrelid = 'public.profiles'::regclass
       and c.conkey = array[(select a.attnum from pg_attribute a
                              where a.attrelid = c.conrelid and a.attname = r.col)];
    if v_type is null then
      raise exception 'historiques_rh_restrict : clé % absente ou différente de celle attendue (%.%)', r.nom, r.tbl, r.col;
    end if;
    if v_type not in ('c', 'r') then
      raise exception 'historiques_rh_restrict : clé % en mode % inattendu', r.nom, v_type;
    end if;
  end loop;

  -- Empreinte du corps relevé dans le snapshot, fins de ligne ramenées à LF
  -- (une base rechargée depuis un fichier en CRLF garde des retours chariot).
  select prosrc into v_corps from pg_proc where oid = 'public.handle_user_delete()'::regprocedure;
  if md5(replace(v_corps, E'\r', '')) <> 'ffd278622ef64f823a03be4608400568'
     and position('P0-B-01 : historique RH conservé' in v_corps) = 0 then
    raise exception 'historiques_rh_restrict : handle_user_delete() a une définition inattendue, relire avant de la remplacer';
  end if;
end
$garde$;

alter table public.shifts
  drop constraint shifts_user_id_fkey,
  add constraint shifts_user_id_fkey foreign key (user_id) references public.profiles(id) on delete restrict;

alter table public.absences
  drop constraint absences_user_id_fkey,
  add constraint absences_user_id_fkey foreign key (user_id) references public.profiles(id) on delete restrict;

alter table public.contrats_travail
  drop constraint contrats_travail_profile_id_fkey,
  add constraint contrats_travail_profile_id_fkey foreign key (profile_id) references public.profiles(id) on delete restrict;

alter table public.salaires_estimes
  drop constraint salaires_estimes_profile_id_fkey,
  add constraint salaires_estimes_profile_id_fkey foreign key (profile_id) references public.profiles(id) on delete restrict;

alter table public.points_mouvements
  drop constraint points_mouvements_user_id_fkey,
  add constraint points_mouvements_user_id_fkey foreign key (user_id) references public.profiles(id) on delete restrict;

alter table public.points_commandes
  drop constraint points_commandes_user_id_fkey,
  add constraint points_commandes_user_id_fkey foreign key (user_id) references public.profiles(id) on delete restrict;

alter table public.passation_lectures
  drop constraint passation_lectures_user_id_fkey,
  add constraint passation_lectures_user_id_fkey foreign key (user_id) references public.profiles(id) on delete restrict;

create or replace function public.handle_user_delete()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $$
BEGIN
  -- P0-B-01 : historique RH conservé. Un profil encore référencé par un
  -- historique (clé en RESTRICT ou NO ACTION) bloque la suppression du compte
  -- Auth au lieu de laisser un profil seul : on désactive le compte à la place.
  DELETE FROM public.profiles WHERE id = OLD.id::text;
  RETURN OLD;
EXCEPTION
  WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'Compte % : son profil porte un historique, désactivez-le plutôt que de le supprimer.', OLD.id
      USING ERRCODE = 'foreign_key_violation', DETAIL = SQLERRM;
  WHEN OTHERS THEN
    RAISE WARNING 'handle_user_delete() failed for user %: %', OLD.id, SQLERRM;
    RETURN OLD;
END;
$$;

comment on function public.handle_user_delete() is
  'Déclencheur de suppression d''un compte Auth : retire le profil. Un profil qui porte un historique (P0-B-01) fait refuser la suppression du compte Auth (23503) ; les autres erreurs restent un avertissement.';

commit;
