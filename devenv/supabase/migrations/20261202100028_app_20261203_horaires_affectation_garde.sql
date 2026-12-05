-- =============================================================================
-- P0-B-02, ensemble B-02A (03.12.2026) : un horaire ne s'attribue qu'à une
-- personne active de sa maison.
--
-- CHANGEMENT DE COMPORTEMENT, PAS UNE MIGRATION ADDITIVE. La base devient plus
-- stricte : le front qui l'accompagne doit être en ligne AVANT elle (voir
-- « Prérequis » plus bas).
--
-- Avant : les policies shifts_insert et shifts_update contrôlent la maison et
-- le droit Modifier du planning de la personne qui écrit, jamais la personne
-- visée. Un horaire pouvait viser une personne d'une autre maison, un compte
-- désactivé ou un profil sans maison ; le rôle de service et les fonctions
-- SECURITY DEFINER ne contrôlaient rien non plus.
--
-- Après : un déclencheur AFTER INSERT OR UPDATE par ligne sur public.shifts,
-- qui s'applique à tous les chemins (API, rôle de service, fonctions), refuse
-- l'horaire quand la personne visée n'a pas la maison de l'horaire dans
-- profiles.etablissement_ids (personne inconnue ou sans maison comprise), ou
-- quand son compte est désactivé (profiles.actif = false). Le contrôle porte :
--   - sur tout ajout ;
--   - sur toute modification qui change la personne ou la maison ;
--   - sur toute modification de la date, du début ou de la fin quand le début
--     de l'horaire tombe ensuite dans le futur. « Futur » se lit sur l'heure du
--     serveur, en Europe/Zurich : (date + début) > now() à Zurich. Jamais une
--     heure fournie par le client.
-- Reste permis : corriger un horaire dont le début est passé (pointage, note,
-- heures, date vers un autre jour passé), personne et maison inchangées, même
-- pour un collaborateur désactivé ou parti ; modifier les autres champs (poste,
-- note, statut, pointage) d'un horaire futur existant ; supprimer.
--
-- Refus explicite, jamais de ligne ignorée : le déclencheur lève une erreur
-- (code 23514), l'écriture entière est annulée (une insertion groupée aussi).
-- Le message est une phrase française sans code, lue telle quelle par le
-- planning ; le code métier stable est dans DETAIL :
--   HORAIRE_HORS_ETABLISSEMENT  personne inconnue, sans maison ou d'une autre maison
--   HORAIRE_COMPTE_DESACTIVE    compte désactivé, dans la maison
-- La maison est contrôlée avant l'état du compte : un refus ne dit pas si un
-- compte d'une autre maison est désactivé. Le déclencheur part après les
-- policies : un compte connecté sans accès à la maison de l'horaire, ou sans
-- le droit Modifier du planning, reçoit le refus des policies, inchangé, et
-- n'apprend rien de la personne visée. Dans une fonction SECURITY DEFINER, où
-- les policies ne s'appliquent pas, un compte connecté (auth.uid()) sans
-- accès à la maison reçoit un refus d'accès (42501,
-- HORAIRE_ETABLISSEMENT_NON_AUTORISE), le même quelle que soit la personne
-- visée ; sans session (rôle de service, borne, tâches planifiées), le
-- contrôle de la personne s'applique seul.
--
-- Horaires existants : aucun n'est modifié ni supprimé. Les horaires futurs
-- d'une personne déjà partie ou désactivée restent en place et visibles,
-- affectations à reprendre par le responsable (Samper Rescue, Zero Admin :
-- non développés ici). Un relevé (NOTICE) les compte à l'application.
--
-- Concurrence : pas de verrou de ligne sur le profil. Le contrôle lit l'état
-- validé au moment de l'écriture : un retrait de maison validé avant est
-- refusé ; un retrait en cours, validé après, laisse un horaire futur de plus
-- à reprendre, comme ceux qui existaient déjà. Aucune attente ni interblocage
-- nouveau avec les mises à jour de profils.
--
-- Contournement connu, voulu : vitrine.avancer() (établissement Démo) écrit en
-- session_replication_role = replica, où les déclencheurs ne partent pas.
--
-- Sécurité : SECURITY DEFINER pour lire l'état réel du profil quelle que soit
-- la policy de lecture de l'appelant ; search_path vide, références
-- qualifiées ; aucun droit d'exécution pour PUBLIC, anon, authenticated ni
-- service_role (une fonction de déclencheur ne s'appelle pas en RPC). Le
-- déclencheur AFTER part après les déclencheurs BEFORE (trg_shifts_fin_auto,
-- trg_shifts_updated) et après les policies : il contrôle la ligne finale,
-- et son refus annule toute l'écriture.
--
-- Prérequis de production : le moteur atomique, planning_supprimer, le front
-- V2 et la fermeture a2 en place AVANT cette migration (garde d'ordre
-- ci-dessous) ; la proposition front de P0-B-02 (planning, la
-- duplication écarte les personnes qui ne sont plus actives dans la maison)
-- revue, acceptée par Jérémy, livrée et en ligne AVANT cette migration. Sans
-- elle, « Reprendre la semaine », « Copier sur la suivante » et « Autres
-- copies » échouent en entier dès que la semaine source contient un horaire
-- d'une personne partie ou désactivée.
--
-- Garde d'ordre (P0-B-24-PRE, décision 8 du Product Architect, 04.12.2026) :
-- la migration refuse de s'appliquer tant que les prérequis serveur ne sont
-- pas effectivement en place. Ils se lisent dans le catalogue, droits compris,
-- jamais sur le seul nom d'un objet :
--   1. moteur atomique (20261204_planning_operations_atomiques) :
--      planning_appliquer et planning_annuler en SECURITY DEFINER,
--      exécutables par authenticated, pas par anon ;
--   2. planning_supprimer (20261204_planning_supprimer), même contrôle ;
--   3. fermeture a2 (20261204b_planning_fermeture_suppression) : authenticated
--      n'a plus le droit DELETE sur shifts, ni en propre, ni par PUBLIC, ni
--      par un rôle dont il hérite (has_table_privilege lit les droits
--      effectifs).
-- Raison : avec B-02A seule, un client V0 qui fait « Remplacer » sur une
-- personne désactivée après l'aperçu efface la semaine cible, puis voit la
-- recréation refusée (P0-B-E3, section 10). Refus nommé, rien n'est fait :
-- détail HORAIRES_AFFECTATION_SANS_PREREQUIS, le message liste ce qui manque.
-- La garde ne prouve pas que le front V2 est en ligne sur tous les appareils :
-- ce prérequis reste opérationnel (procédure de livraison de P0-B-E3).
--
-- Gardes : colonnes et types attendus sur shifts et profiles ; nom du
-- déclencheur libre ou déjà pris par cette fonction. Sinon, rien n'est fait.
-- Idempotente. Verrou court sur shifts (création du déclencheur), lock_timeout
-- 3 s. Retour arrière : 20261203_horaires_affectation_garde.rollback.sql.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $ordre$
declare
  v_manque text[] := '{}';
  v_fonction text;
  v_oid oid;
begin
  foreach v_fonction in array array[
    'public.planning_appliquer(uuid, text, text, jsonb, jsonb)',
    'public.planning_annuler(uuid)',
    'public.planning_supprimer(text, jsonb)'
  ] loop
    v_oid := pg_catalog.to_regprocedure(v_fonction);
    if v_oid is null then
      v_manque := v_manque || (v_fonction || ' absente');
    elsif not (select p.prosecdef from pg_catalog.pg_proc p where p.oid = v_oid)
       or not pg_catalog.has_function_privilege('authenticated', v_oid, 'EXECUTE')
       or pg_catalog.has_function_privilege('anon', v_oid, 'EXECUTE') then
      v_manque := v_manque || (v_fonction || ' sans SECURITY DEFINER ou aux droits d''exécution inattendus');
    end if;
  end loop;

  if pg_catalog.has_table_privilege('authenticated', 'public.shifts', 'DELETE') then
    v_manque := v_manque || 'suppression directe de public.shifts encore permise à authenticated'::text;
  end if;

  if pg_catalog.cardinality(v_manque) > 0 then
    raise exception using
      errcode = 'P0001',
      message = 'Garde d''affectation des horaires refusée : ' || pg_catalog.array_to_string(v_manque, ' ; ') || '.',
      detail = 'HORAIRES_AFFECTATION_SANS_PREREQUIS',
      hint = 'Appliquer d''abord, dans l''ordre : 20261204_planning_operations_atomiques, 20261204_planning_supprimer et le front V2 qui l''appelle, 20261204b_planning_fermeture_suppression.';
  end if;
end;
$ordre$;

do $garde$
declare
  v_n int;
  v_fonction oid;
begin
  select count(*) into v_n
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'shifts'
     and (c.column_name, c.data_type) in (
       ('user_id', 'text'), ('etablissement_id', 'text'), ('date', 'date'),
       ('debut', 'time without time zone'), ('fin', 'time without time zone'));
  if v_n <> 5 then
    raise exception 'horaires_affectation_garde : colonnes de public.shifts différentes de celles attendues (% sur 5)', v_n;
  end if;

  select count(*) into v_n
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'profiles'
     and ((c.column_name = 'id' and c.data_type = 'text')
       or (c.column_name = 'actif' and c.data_type = 'boolean')
       or (c.column_name = 'etablissement_ids' and c.udt_name = '_text'));
  if v_n <> 3 then
    raise exception 'horaires_affectation_garde : colonnes de public.profiles différentes de celles attendues (% sur 3)', v_n;
  end if;

  v_fonction := to_regprocedure('public.shifts_verif_affectation()');
  if exists (
    select 1 from pg_trigger t
     where t.tgrelid = 'public.shifts'::regclass
       and t.tgname = 'trg_shifts_verif_affectation'
       and t.tgfoid is distinct from v_fonction
  ) then
    raise exception 'horaires_affectation_garde : trg_shifts_verif_affectation existe déjà sur une autre fonction';
  end if;
end;
$garde$;

create or replace function public.shifts_verif_affectation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fonction$
declare
  v_actif boolean;
  v_etabs text[];
begin
  -- Correction permise sans contrôle : même personne, même maison, et ni la
  -- date ni les heures ne placent l'horaire dans le futur.
  if tg_op = 'UPDATE'
     and new.user_id is not distinct from old.user_id
     and new.etablissement_id is not distinct from old.etablissement_id
     and not (
       (new.date is distinct from old.date
         or new.debut is distinct from old.debut
         or new.fin is distinct from old.fin)
       and (new.date + new.debut) > (pg_catalog.now() at time zone 'Europe/Zurich')
     ) then
    return new;
  end if;

  -- Par l'API, les policies ont déjà refusé un compte sans accès à la maison.
  -- Dans une fonction SECURITY DEFINER, elles ne s'appliquent pas : un compte
  -- connecté sans accès reçoit le même refus quelle que soit la personne
  -- visée (rien n'est dit d'une personne d'une autre maison).
  if (select auth.uid()) is not null and not public.user_can_access_etab(new.etablissement_id) then
    raise exception using
      errcode = '42501',
      message = 'Vous n''avez pas accès à cet établissement.',
      detail = 'HORAIRE_ETABLISSEMENT_NON_AUTORISE';
  end if;

  select p.actif, p.etablissement_ids
    into v_actif, v_etabs
    from public.profiles p
   where p.id = new.user_id;

  if not found or not (new.etablissement_id = any (coalesce(v_etabs, '{}'::text[]))) then
    raise exception using
      errcode = '23514',
      message = 'Cette personne ne fait pas partie de cet établissement : un horaire ne peut pas lui être attribué.',
      detail = 'HORAIRE_HORS_ETABLISSEMENT';
  end if;

  if v_actif is false then
    raise exception using
      errcode = '23514',
      message = 'Ce compte est désactivé : un nouvel horaire ne peut pas lui être attribué.',
      detail = 'HORAIRE_COMPTE_DESACTIVE';
  end if;

  return new;
end;
$fonction$;

comment on function public.shifts_verif_affectation() is
  'P0-B-02 (B-02A) : un horaire ne vise qu''une personne active de sa maison, à l''ajout, au changement de personne ou de maison, et quand la date ou les heures le placent dans le futur (heure du serveur, Europe/Zurich). Refus explicite, code dans DETAIL.';

revoke all on function public.shifts_verif_affectation() from public, anon, authenticated, service_role;

drop trigger if exists trg_shifts_verif_affectation on public.shifts;
create trigger trg_shifts_verif_affectation
  after insert or update of user_id, etablissement_id, date, debut, fin on public.shifts
  for each row execute function public.shifts_verif_affectation();

-- Relevé, sans rien changer : horaires existants qui ne passeraient plus.
do $releve$
declare
  v_futurs int;
  v_passes int;
begin
  select count(*) filter (where (s.date + s.debut) > (now() at time zone 'Europe/Zurich')),
         count(*) filter (where (s.date + s.debut) <= (now() at time zone 'Europe/Zurich'))
    into v_futurs, v_passes
    from public.shifts s
    left join public.profiles p on p.id = s.user_id
   where p.id is null
      or p.actif is false
      or not (s.etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[])));
  raise notice 'horaires_affectation_garde : % horaire(s) futur(s) et % passé(s) visent une personne partie ou désactivée ; laissés en place.', v_futurs, v_passes;
end;
$releve$;

commit;
