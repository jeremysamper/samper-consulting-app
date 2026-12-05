-- =============================================================================
-- P0-B-02, ensemble B-02B (03.12.2026) : les affectations hôtelières ne visent
-- qu'une personne active de la maison.
--
-- CHANGEMENT DE COMPORTEMENT, PAS UNE MIGRATION ADDITIVE, distincte de celle
-- des horaires (20261203_horaires_affectation_garde.sql). Quatre colonnes,
-- toutes facultatives, toutes en ON DELETE SET NULL vers public.profiles :
--
--   chambres.attribuee_a       la personne chargée du ménage de la chambre.
--                              Avant : aucun contrôle de la personne.
--   demandes.assignee_a        la personne chargée d'une demande.
--   ordres_travail.assigne_a   la personne chargée d'un ordre de travail.
--   activites.responsable      la personne qui encadre une activité.
--                              Ces trois-là : maison déjà contrôlée à l'ajout
--                              et au changement (demandes_avant_ecriture,
--                              hotel_h8_coherence, hotel_h5_coherence),
--                              jamais l'état du compte.
--
-- Règle, colonne par colonne, sans date (une affectation hôtelière est un état
-- courant, pas un créneau planifié) :
--   - vide (null) : toujours permis, rien n'est contrôlé ;
--   - à l'ajout d'une ligne qui porte une personne, et à chaque changement de
--     personne : la personne doit avoir la maison de la ligne dans
--     profiles.etablissement_ids et un compte actif (actif n'est pas false) ;
--   - personne inchangée : aucun contrôle. Une chambre, une demande, un ordre
--     ou une activité qui garde une personne partie ou désactivée reste
--     modifiable (statut du ménage, demande faite, ordre terminé, activité
--     annulée), et rien n'est effacé : l'affectation reste visible jusqu'à ce
--     qu'on la change ou la vide.
-- Aucun contrôle de rôle : qui peut écrire la colonne reste décidé par les
-- policies et les déclencheurs en place (droit Étages ou Hébergement pour une
-- chambre, réception et gouvernante pour les demandes, case Modifier de
-- Technique pour assigner un ordre à une autre personne, d'Activités pour une
-- activité). Les colonnes d'auteur (cree_par, created_by, faite_par,
-- termine_par, par) ne sont pas touchées (P0-B-19).
--
-- Refus explicite, jamais de ligne ignorée (comme les déclencheurs voisins,
-- le code métier ouvre le message) :
--   <TABLE>_HORS_ETABLISSEMENT  (23503) personne inconnue, sans maison ou d'une autre maison
--   <TABLE>_COMPTE_DESACTIVE    (23514) compte désactivé, dans la maison
--   où <TABLE> vaut CHAMBRE_ATTRIBUTION, DEMANDE_ASSIGNATION,
--   ORDRE_ASSIGNATION ou ACTIVITE_RESPONSABLE. La maison est contrôlée avant
--   l'état du compte. Le déclencheur part après les policies : un compte
--   connecté sans accès à la maison de la ligne reçoit leur refus, inchangé.
--   Dans une fonction SECURITY DEFINER, où les policies ne s'appliquent pas,
--   il reçoit <TABLE>_ETABLISSEMENT_NON_AUTORISE (42501), quelle que soit la
--   personne visée. Pour les trois colonnes déjà contrôlées, le déclencheur
--   BEFORE voisin garde son propre refus de maison, qui part le premier
--   (ASSIGNEE_INCONNU, ASSIGNE_INCONNU, RESPONSABLE_INCONNU).
--
-- Sécurité : une fonction SECURITY DEFINER commune, une branche explicite par
-- table (chaque colonne et son code sont nommés, une table non prévue est
-- refusée), search_path vide, références qualifiées, aucun droit d'exécution
-- pour PUBLIC, anon, authenticated ni service_role. Un déclencheur par table,
-- AFTER INSERT OR UPDATE OF la colonne, par ligne : il part après les
-- déclencheurs BEFORE en place et après les policies, contrôle la valeur
-- finale, et son refus annule toute l'écriture.
--
-- Données existantes : aucune n'est modifiée. Un relevé (NOTICE) compte les
-- affectations déjà portées par une personne partie ou désactivée.
--
-- Gardes : colonnes attendues ; noms de déclencheurs libres ou déjà pris par
-- cette fonction. Sinon, rien n'est fait. Idempotente. Verrou court sur les
-- quatre tables, lock_timeout 3 s. Retour arrière :
-- 20261203_hotel_affectation_garde.rollback.sql.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
declare
  r record;
  v_fonction oid := to_regprocedure('public.hotel_verif_affectation()');
begin
  for r in select * from (values
    ('chambres', 'attribuee_a', 'trg_chambres_verif_affectation'),
    ('demandes', 'assignee_a', 'trg_demandes_verif_affectation'),
    ('ordres_travail', 'assigne_a', 'trg_ordres_travail_verif_affectation'),
    ('activites', 'responsable', 'trg_activites_verif_affectation')
  ) as t(tbl, col, declencheur) loop
    if not exists (
      select 1 from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = r.tbl and c.column_name = r.col and c.data_type = 'text'
    ) or not exists (
      select 1 from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = r.tbl and c.column_name = 'etablissement_id' and c.data_type = 'text'
    ) then
      raise exception 'hotel_affectation_garde : colonnes %.% ou %.etablissement_id absentes ou différentes', r.tbl, r.col, r.tbl;
    end if;
    if exists (
      select 1 from pg_trigger t
       where t.tgrelid = to_regclass('public.' || r.tbl)
         and t.tgname = r.declencheur
         and t.tgfoid is distinct from v_fonction
    ) then
      raise exception 'hotel_affectation_garde : % existe déjà sur une autre fonction', r.declencheur;
    end if;
  end loop;

  if (select count(*) from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = 'profiles'
         and ((c.column_name = 'id' and c.data_type = 'text')
           or (c.column_name = 'actif' and c.data_type = 'boolean')
           or (c.column_name = 'etablissement_ids' and c.udt_name = '_text'))) <> 3 then
    raise exception 'hotel_affectation_garde : colonnes de public.profiles différentes de celles attendues';
  end if;
end;
$garde$;

create or replace function public.hotel_verif_affectation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fonction$
declare
  v_personne text;
  v_avant text;
  v_code text;
  v_actif boolean;
  v_etabs text[];
begin
  -- Une branche par table : la colonne d'affectation et son code.
  if tg_table_name = 'chambres' then
    v_personne := new.attribuee_a;
    v_code := 'CHAMBRE_ATTRIBUTION';
    if tg_op = 'UPDATE' then v_avant := old.attribuee_a; end if;
  elsif tg_table_name = 'demandes' then
    v_personne := new.assignee_a;
    v_code := 'DEMANDE_ASSIGNATION';
    if tg_op = 'UPDATE' then v_avant := old.assignee_a; end if;
  elsif tg_table_name = 'ordres_travail' then
    v_personne := new.assigne_a;
    v_code := 'ORDRE_ASSIGNATION';
    if tg_op = 'UPDATE' then v_avant := old.assigne_a; end if;
  elsif tg_table_name = 'activites' then
    v_personne := new.responsable;
    v_code := 'ACTIVITE_RESPONSABLE';
    if tg_op = 'UPDATE' then v_avant := old.responsable; end if;
  else
    raise exception 'hotel_verif_affectation : table % non prévue', tg_table_name using errcode = '39P01';
  end if;

  -- Vide, ou personne inchangée : rien à contrôler.
  if v_personne is null or (tg_op = 'UPDATE' and v_personne is not distinct from v_avant) then
    return new;
  end if;

  -- Par l'API, les policies ont déjà refusé un compte sans accès à la maison.
  -- Dans une fonction SECURITY DEFINER, elles ne s'appliquent pas : un compte
  -- connecté sans accès reçoit le même refus quelle que soit la personne
  -- visée (rien n'est dit d'une autre maison).
  if (select auth.uid()) is not null and not public.user_can_access_etab(new.etablissement_id) then
    raise exception '%_ETABLISSEMENT_NON_AUTORISE: vous n''avez pas accès à cet établissement', v_code
      using errcode = '42501';
  end if;

  select p.actif, p.etablissement_ids
    into v_actif, v_etabs
    from public.profiles p
   where p.id = v_personne;

  if not found or not (new.etablissement_id = any (coalesce(v_etabs, '{}'::text[]))) then
    raise exception '%_HORS_ETABLISSEMENT: la personne n''appartient pas à cet établissement', v_code
      using errcode = '23503';
  end if;

  if v_actif is false then
    raise exception '%_COMPTE_DESACTIVE: ce compte est désactivé, il ne reçoit plus de nouvelle affectation', v_code
      using errcode = '23514';
  end if;

  return new;
end;
$fonction$;

comment on function public.hotel_verif_affectation() is
  'P0-B-02 (B-02B) : chambres.attribuee_a, demandes.assignee_a, ordres_travail.assigne_a et activites.responsable ne reçoivent qu''une personne active de la maison, à l''ajout et au changement ; vide permis, personne inchangée non contrôlée.';

revoke all on function public.hotel_verif_affectation() from public, anon, authenticated, service_role;

drop trigger if exists trg_chambres_verif_affectation on public.chambres;
create trigger trg_chambres_verif_affectation
  after insert or update of attribuee_a on public.chambres
  for each row execute function public.hotel_verif_affectation();

drop trigger if exists trg_demandes_verif_affectation on public.demandes;
create trigger trg_demandes_verif_affectation
  after insert or update of assignee_a on public.demandes
  for each row execute function public.hotel_verif_affectation();

drop trigger if exists trg_ordres_travail_verif_affectation on public.ordres_travail;
create trigger trg_ordres_travail_verif_affectation
  after insert or update of assigne_a on public.ordres_travail
  for each row execute function public.hotel_verif_affectation();

drop trigger if exists trg_activites_verif_affectation on public.activites;
create trigger trg_activites_verif_affectation
  after insert or update of responsable on public.activites
  for each row execute function public.hotel_verif_affectation();

-- Relevé, sans rien changer : affectations déjà portées par une personne partie ou désactivée.
do $releve$
declare
  v_ligne text;
begin
  select string_agg(t.tbl || ' ' || t.n, ', ' order by t.tbl) into v_ligne
    from (
      select 'chambres' as tbl, count(*) as n from public.chambres x
        left join public.profiles p on p.id = x.attribuee_a
       where x.attribuee_a is not null and (p.id is null or p.actif is false or not (x.etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[]))))
      union all
      select 'demandes', count(*) from public.demandes x
        left join public.profiles p on p.id = x.assignee_a
       where x.assignee_a is not null and (p.id is null or p.actif is false or not (x.etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[]))))
      union all
      select 'ordres_travail', count(*) from public.ordres_travail x
        left join public.profiles p on p.id = x.assigne_a
       where x.assigne_a is not null and (p.id is null or p.actif is false or not (x.etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[]))))
      union all
      select 'activites', count(*) from public.activites x
        left join public.profiles p on p.id = x.responsable
       where x.responsable is not null and (p.id is null or p.actif is false or not (x.etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[]))))
    ) t;
  raise notice 'hotel_affectation_garde : affectations portées par une personne partie ou désactivée, laissées en place : %.', v_ligne;
end;
$releve$;

commit;
