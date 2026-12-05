-- =============================================================================
-- P0-B-E3-B, étage P0 (décision D-E3B-2 du Lead, 04.12.2026) : la suppression
-- d'un établissement est fermée à authenticated.
--
-- Avant : une seule policy etabs_write (ALL, authenticated, rôle consultant
-- seul, aucune maison). Tout consultant supprimait par l'API n'importe quelle
-- maison, même non rattachée, et la cascade effaçait ses données de 143 tables
-- (P0-B-E3-B-ETABLISSEMENTS-2026-12-04.md).
--
-- Après :
--   - etabs_insert (INSERT) et etabs_update (UPDATE), même condition
--     qu'etabs_write, inchangée : current_user_role() = 'consultant'. La
--     borne de la modification par maison attend P0-B-17 (étage P1, D-E3B-4) ;
--   - aucune policy DELETE, et authenticated perd le droit DELETE sur la table ;
--   - etabs_read (lecture) n'est pas touchée (D-E3B-3).
-- Aucune donnée n'est touchée. Une vraie suppression devient une maintenance
-- relue et décidée par Jérémy (rôle propriétaire de la table).
--
-- Gardes :
--   - de forme, avant tout changement : la table existe sous RLS, et ses
--     policies sont dans l'un des deux états connus. Soit l'état d'avant
--     (etabs_read et etabs_write telles qu'à l'instantané du 02.12.2026), soit
--     l'état d'après (etabs_read, etabs_insert, etabs_update), ce qui rend la
--     migration rejouable. Tout autre état est refusé, rien n'est fait ;
--   - de droits, après le changement : authenticated et anon n'ont plus DELETE
--     sur la table, PUBLIC et rôles hérités compris (has_table_privilege lit
--     les droits effectifs). Sinon la transaction entière est annulée.
--
-- Compatibilité, mesurée sur la base locale (etablissements-consultant.test.mjs,
-- e2e/pwa/etablissement-suppression-fermee.pwa.mjs) :
--   - front en ligne et anciens bundles : « Enregistrer » et les
--     interrupteurs de modules passent par upsert (INSERT puis UPDATE sur
--     conflit), tous deux permis au consultant comme avant ;
--   - « Supprimer l'établissement » d'un ancien bundle : la base refuse
--     (42501), l'écran affiche « Suppression impossible. Vous n'avez pas le
--     droit de faire cette action. », rien n'est effacé ;
--   - clé de service, Edge Functions et tâches pg_cron : droits inchangés ;
--   - TRUNCATE reste accordé à authenticated, sans chemin public démontré
--     (audit TRUNCATE en B2, hors de ce lot).
-- La migration ne dépend d'aucune autre et peut partir avant son front.
-- Ordre de production : hors de la chaîne HI, sur feu vert écrit de Jérémy
-- (DJ-E3B-1), après le relevé D-E3B-5, hors service.
--
-- Retour arrière (20261205_etablissements_suppression_fermee.rollback.sql) :
-- dans une transaction, retirer etabs_insert et etabs_update, recréer
-- etabs_write (ALL, authenticated, current_user_role() = 'consultant' en using
-- et en with check) et rendre DELETE à authenticated. Il rouvre le chemin
-- destructeur : seulement sur décision écrite de Jérémy, jamais pour
-- accompagner un retour arrière du front, qui reste compatible sans lui.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
declare
  v_attendu constant text := '(current_user_role() = ''consultant''::text)';
  v_lecture constant text := '((current_user_role() = ''consultant''::text) OR user_can_access_etab(id))';
  v_noms text;
  v_avant boolean;
  v_apres boolean;
begin
  if to_regclass('public.etablissements') is null then
    raise exception using errcode = 'P0001',
      message = 'Fermeture de la suppression des établissements refusée : public.etablissements est absente.',
      detail = 'ETABLISSEMENTS_FERMETURE_FORME';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.etablissements'::regclass) then
    raise exception using errcode = 'P0001',
      message = 'Fermeture de la suppression des établissements refusée : la RLS est désactivée sur public.etablissements.',
      detail = 'ETABLISSEMENTS_FERMETURE_FORME';
  end if;

  select string_agg(policyname, ',' order by policyname) into v_noms
    from pg_policies where schemaname = 'public' and tablename = 'etablissements';

  v_avant := v_noms = 'etabs_read,etabs_write'
    and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'etablissements'
                and policyname = 'etabs_write' and cmd = 'ALL' and permissive = 'PERMISSIVE'
                and roles = array['authenticated']::name[] and qual = v_attendu and with_check = v_attendu);
  v_apres := v_noms = 'etabs_insert,etabs_read,etabs_update'
    and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'etablissements'
                and policyname = 'etabs_insert' and cmd = 'INSERT' and permissive = 'PERMISSIVE'
                and roles = array['authenticated']::name[] and qual is null and with_check = v_attendu)
    and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'etablissements'
                and policyname = 'etabs_update' and cmd = 'UPDATE' and permissive = 'PERMISSIVE'
                and roles = array['authenticated']::name[] and qual = v_attendu and with_check = v_attendu);

  if not (v_avant or v_apres) then
    raise exception using errcode = 'P0001',
      message = 'Fermeture de la suppression des établissements refusée : les policies de public.etablissements ne sont dans aucun état connu.',
      detail = 'ETABLISSEMENTS_FERMETURE_FORME : policies ' || coalesce(v_noms, 'aucune'),
      hint = 'Relever pg_policies de public.etablissements (relevé D-E3B-5) et adapter la migration, sans la forcer.';
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'etablissements'
                 and policyname = 'etabs_read' and cmd = 'SELECT' and qual = v_lecture) then
    raise exception using errcode = 'P0001',
      message = 'Fermeture de la suppression des établissements refusée : etabs_read n''est pas celle de l''instantané.',
      detail = 'ETABLISSEMENTS_FERMETURE_FORME : etabs_read',
      hint = 'La lecture ne change pas dans ce lot (D-E3B-3) : relever la policy avant de rejouer.';
  end if;
end;
$garde$;

drop policy if exists etabs_write on public.etablissements;

drop policy if exists etabs_insert on public.etablissements;
create policy etabs_insert on public.etablissements
  for insert to authenticated
  with check (current_user_role() = 'consultant');

drop policy if exists etabs_update on public.etablissements;
create policy etabs_update on public.etablissements
  for update to authenticated
  using (current_user_role() = 'consultant')
  with check (current_user_role() = 'consultant');

revoke delete on table public.etablissements from authenticated;

do $droits$
begin
  if has_table_privilege('authenticated', 'public.etablissements', 'DELETE')
     or has_table_privilege('anon', 'public.etablissements', 'DELETE') then
    raise exception using errcode = 'P0001',
      message = 'Fermeture de la suppression des établissements annulée : un compte connecté ou anonyme garde le droit DELETE (PUBLIC ou rôle hérité).',
      detail = 'ETABLISSEMENTS_FERMETURE_DROITS',
      hint = 'Relever pg_class.relacl et les appartenances de authenticated et anon : la migration ne révoque rien d''autre.';
  end if;
  if not (has_table_privilege('authenticated', 'public.etablissements', 'INSERT')
          and has_table_privilege('authenticated', 'public.etablissements', 'UPDATE')
          and has_table_privilege('authenticated', 'public.etablissements', 'SELECT')) then
    raise exception using errcode = 'P0001',
      message = 'Fermeture de la suppression des établissements annulée : authenticated n''a plus INSERT, UPDATE ou SELECT, l''enregistrement de Paramètres serait refusé.',
      detail = 'ETABLISSEMENTS_FERMETURE_DROITS';
  end if;
end;
$droits$;

commit;
