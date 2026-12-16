-- ============================================================================
-- Planning, lot D : garder un pointage à vérifier
--
-- Un pointage « à vérifier » (règle de pointageRegles.js, côté écrans) compte
-- comme un horaire non pointé en entier tant que la direction ne l'a ni gardé
-- ni corrigé. Cette migration porte la garde.
--
--   shifts.pointage_garde_par    id du profil qui a gardé. Clé vers
--                                profiles(id) en on delete set null, comme les
--                                colonnes d'auteur : la suppression d'un compte
--                                n'est jamais bloquée, la garde reste sans
--                                auteur.
--   shifts.pointage_garde_le     instant de la garde. « Gardé » se lit sur
--                                cette colonne.
--   trg_shifts_pointage_garde    déclencheur BEFORE, sur le modèle de
--                                trg_shifts_fin_auto. Un horaire naît sans
--                                garde. Tout changement de pointage_debut ou de
--                                pointage_fin, par qui que ce soit, l'efface.
--                                Hors de pointage_garder, une écriture des deux
--                                colonnes est neutralisée : l'ancienne valeur
--                                reste, sans erreur.
--   pointage_garder(p_shift_id)  security definer, même forme de retour que
--                                pointer_depart. Refus par message, dans cet
--                                ordre : HORAIRE_INTROUVABLE, DROIT_REFUSE,
--                                PROPRE_POINTAGE, POINTAGE_INCOMPLET. Un horaire
--                                déjà gardé est rendu tel quel.
--
-- Ajouts seuls (expand). Le front déployé lit shifts par select * et ignore
-- les deux colonnes ; il n'appelle pas la fonction. Hors corps de fonction,
-- aucune instruction drop, rename, truncate, delete ni update : la clause
-- « on delete set null » est l'action de la clé, pas une instruction.
--
-- Verrous : l'ajout des colonnes, sans défaut, prend un instant un verrou
-- ACCESS EXCLUSIVE sur shifts ; la clé valide les lignes existantes, toutes
-- vides, sous SHARE ROW EXCLUSIVE sur shifts et profiles. Hors service
-- seulement ; lock_timeout borne l'attente.
--
-- Idempotent, rejouable. Retour arrière : 20261216_pointage_garde.rollback.sql.
-- ============================================================================

set local lock_timeout = '3s';

-- 1. Colonnes -----------------------------------------------------------------
alter table public.shifts
  add column if not exists pointage_garde_par text,
  add column if not exists pointage_garde_le timestamptz;

comment on column public.shifts.pointage_garde_par is
  'Profil qui a gardé un pointage à vérifier (pointage_garder). Vide quand le compte a été supprimé depuis : la garde tient, elle se lit sur pointage_garde_le.';
comment on column public.shifts.pointage_garde_le is
  'Instant où un pointage à vérifier a été gardé (pointage_garder). Remis à vide par tout changement de pointage_debut ou de pointage_fin (trg_shifts_pointage_garde).';

-- 2. Clé et index --------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'shifts_pointage_garde_par_fkey'
                    and conrelid = 'public.shifts'::regclass) then
    alter table public.shifts
      add constraint shifts_pointage_garde_par_fkey
      foreign key (pointage_garde_par) references public.profiles(id) on delete set null;
  end if;
end;
$$;

create index if not exists idx_shifts_pointage_garde_par
  on public.shifts (pointage_garde_par)
  where pointage_garde_par is not null;

-- 3. Déclencheur ---------------------------------------------------------------
-- Invoker, comme shifts_fin_auto_garde : il ne lit que la ligne, un réglage
-- local et la profondeur des déclencheurs. Son nom le range après
-- trg_shifts_fin_auto et avant trg_shifts_updated, qui ne changent ni
-- pointage_debut ni pointage_fin : il voit les heures finales.
create or replace function public.shifts_pointage_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    -- Un horaire naît sans garde, copie de semaine comprise.
    new.pointage_garde_par := null;
    new.pointage_garde_le := null;
    return new;
  end if;

  if new.pointage_debut is distinct from old.pointage_debut
     or new.pointage_fin is distinct from old.pointage_fin then
    -- Arrivée ou départ pointé, rejoué, corrigé, effacé ou clos d'office : la
    -- garde portait sur les anciennes heures.
    new.pointage_garde_par := null;
    new.pointage_garde_le := null;
    return new;
  end if;

  -- pointage_garder pose la garde : réglage local à sa transaction, posé et
  -- retiré par elle.
  if current_setting('app.pointage_garder', true) = 'on' then
    return new;
  end if;

  -- Suppression du profil qui a gardé : l'action de la clé passe par ici,
  -- sous le déclencheur de la clé. Seul l'auteur s'efface, la garde reste.
  if pg_trigger_depth() > 1
     and old.pointage_garde_par is not null
     and new.pointage_garde_par is null
     and new.pointage_garde_le is not distinct from old.pointage_garde_le then
    return new;
  end if;

  -- Toute autre écriture des deux colonnes est neutralisée, sans erreur : le
  -- front peut renvoyer la ligne entière.
  new.pointage_garde_par := old.pointage_garde_par;
  new.pointage_garde_le := old.pointage_garde_le;
  return new;
end;
$$;

revoke all on function public.shifts_pointage_garde() from public, anon, authenticated;

create or replace trigger trg_shifts_pointage_garde
  before insert or update on public.shifts
  for each row execute function public.shifts_pointage_garde();

-- 4. Garder un pointage --------------------------------------------------------
create or replace function public.pointage_garder(p_shift_id text)
returns shifts
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   text := (select auth.uid())::text;
  v_shift shifts;
begin
  -- Ligne verrouillée : un pointage ou une correction passe avant ou après,
  -- jamais entre la lecture et la garde.
  select * into v_shift from shifts where id = p_shift_id for update;
  if not found then
    raise exception 'HORAIRE_INTROUVABLE';
  end if;

  -- Même expression que la politique shifts_update, relue en prod le
  -- 16.12.2026. Une valeur inconnue refuse.
  if (user_can_access_etab(v_shift.etablissement_id)
      and user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante'])) is not true then
    raise exception 'DROIT_REFUSE';
  end if;

  -- Personne ne garde son propre pointage, même avec le droit.
  if v_shift.user_id = v_uid then
    raise exception 'PROPRE_POINTAGE';
  end if;

  if v_shift.pointage_debut is null or v_shift.pointage_fin is null then
    raise exception 'POINTAGE_INCOMPLET';
  end if;

  -- Déjà gardé : rendu tel quel, la première garde reste.
  if v_shift.pointage_garde_le is not null then
    return v_shift;
  end if;

  perform set_config('app.pointage_garder', 'on', true);
  update shifts
     set pointage_garde_par = v_uid,
         pointage_garde_le = now()
   where id = v_shift.id
  returning * into v_shift;
  perform set_config('app.pointage_garder', '', true);

  return v_shift;
end;
$$;

revoke all on function public.pointage_garder(text) from public, anon;
grant execute on function public.pointage_garder(text) to authenticated;

comment on function public.pointage_garder(text) is
  'Garde un pointage à vérifier : réservée à qui peut modifier les horaires de la maison (expression de shifts_update), jamais sur sa propre ligne ni sur un horaire sans arrivée ou sans départ. Rend la ligne. Refus : HORAIRE_INTROUVABLE, DROIT_REFUSE, PROPRE_POINTAGE, POINTAGE_INCOMPLET.';
