-- =============================================================================
-- Retour arrière de 20261203_historiques_rh_restrict.sql (P0-B-01).
--
-- Rend aux sept clés leur ON DELETE CASCADE et à handle_user_delete() son
-- corps relevé dans le snapshot du 02.12.2026 (toute erreur avalée en
-- avertissement).
--
-- LIMITE : un retour arrière de schéma ne récupère aucune donnée. Après lui,
-- supprimer un profil efface de nouveau ses horaires, pointages, absences,
-- contrats, salaires estimés, points et accusés de lecture ; et ce qui aurait
-- été supprimé avant la migration ne revient pas. À n'utiliser que si le
-- refus des suppressions bloque un geste légitime qu'aucune désactivation ne
-- remplace, sur décision de Jérémy.
--
-- Gardes : chaque clé doit exister sur la bonne colonne, vers profiles, en
-- RESTRICT ou déjà en CASCADE (rejeu). Idempotent. Hors service.
-- Jamais rejoué par la synchronisation locale (refus des fichiers rollback) :
-- il s'essaie dans une transaction annulée, en local (test cycle de vie).
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
declare
  r record;
  v_type "char";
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
    if v_type is null or v_type not in ('r', 'c') then
      raise exception 'historiques_rh_restrict (retour) : clé % absente ou inattendue', r.nom;
    end if;
  end loop;
end
$garde$;

alter table public.shifts
  drop constraint shifts_user_id_fkey,
  add constraint shifts_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;

alter table public.absences
  drop constraint absences_user_id_fkey,
  add constraint absences_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;

alter table public.contrats_travail
  drop constraint contrats_travail_profile_id_fkey,
  add constraint contrats_travail_profile_id_fkey foreign key (profile_id) references public.profiles(id) on delete cascade;

alter table public.salaires_estimes
  drop constraint salaires_estimes_profile_id_fkey,
  add constraint salaires_estimes_profile_id_fkey foreign key (profile_id) references public.profiles(id) on delete cascade;

alter table public.points_mouvements
  drop constraint points_mouvements_user_id_fkey,
  add constraint points_mouvements_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;

alter table public.points_commandes
  drop constraint points_commandes_user_id_fkey,
  add constraint points_commandes_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;

alter table public.passation_lectures
  drop constraint passation_lectures_user_id_fkey,
  add constraint passation_lectures_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;

create or replace function public.handle_user_delete()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $$
BEGIN
  DELETE FROM public.profiles WHERE id = OLD.id::text;
  RETURN OLD;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'handle_user_delete() failed for user %: %', OLD.id, SQLERRM;
    RETURN OLD;
END;
$$;

comment on function public.handle_user_delete() is null;

commit;
