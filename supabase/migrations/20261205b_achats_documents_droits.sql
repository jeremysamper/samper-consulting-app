-- =============================================================================
-- P0-B-24-CORRECTIF, étape 1 (décisions D-24-1 à D-24-7 du Lead, 04.12.2026) :
-- les écritures des documents d'achat suivent les droits de l'écran.
--
-- Avant (instantané du 02.12.2026) : quatre policies achats_doc_* sous la
-- seule condition user_can_access_etab(etablissement_id). Tout compte actif
-- de la maison créait, modifiait et supprimait un document non réglé
-- (P0-B-24-01) ; une facture réglée changeait encore d'exclusion, de type, de
-- HT, de fournisseur et de numéro (P0-B-24-03) ; un compte de deux maisons
-- déplaçait un document (P0-B-24-11) ; created_by était écrit par le client
-- (P0-B-24-09) ; aucune écriture ne laissait de trace (P0-B-24-08).
--
-- Après :
--   - achats_doc_ins : la maison et la page Inventaire ;
--   - achats_doc_upd : la maison, et la page Inventaire ou « Régler les
--     factures » (rapprochement et règlement de la Comptabilité) ;
--   - achats_doc_del : la maison et « Modifier » de l'Inventaire (une facture
--     réglée demande en plus « Régler les factures », déclencheur
--     achats_documents_garde_reglement, inchangé) ;
--   - achats_doc_sel : inchangée (lecture des lignes et des montants en B2,
--     D-24-4) ;
--   - déclencheur achats_documents_garde_colonnes (BEFORE INSERT OR UPDATE),
--     dans cet ordre :
--       1. une facture réglée garde son exclusion, son type, son HT, son
--          fournisseur et son numéro, sauf pour qui a « Régler les
--          factures » (P0-B-24-03 en tête, D-24-2) ; le TTC, l'échéance, la
--          date et la TVA restent gardés par les déclencheurs existants ;
--          la remise à vide du fournisseur par la suppression de sa fiche
--          (clé étrangère en on delete set null) reste permise ;
--       2. un document ne change pas de maison (23514, ACHATS_ETABLISSEMENT_FIXE) ;
--       3. exclure ou réintégrer un document demande « Modifier » de
--          l'Inventaire, comme l'écran ; à la création aussi, un document ne
--          naît pas exclu sans ce droit (le renvoi par upsert d'un document
--          déjà exclu reste permis : la branche UPDATE juge) ;
--       4. created_by est posé par la base : l'auteur de la session à la
--          création, inchangé ensuite ;
--   - journal d'activité (journal_activite_log, générique) sur la table.
-- Restent ouverts, à qui ouvre l'Inventaire, sur une facture réglée : les
-- lignes (rattachement aux produits, sans effet sur les montants exportés) et
-- le périmètre (renommage). Aucune unicité fournisseur et numéro (D-24-6).
-- Aucune donnée n'est touchée.
--
-- Gardes :
--   - de forme, avant tout changement : table sous RLS, fonctions de droits
--     user_peut_ouvrir(text, text[]), user_peut_gerer(text, text[]),
--     user_can_access_etab(text) et journal_activite_log() présentes,
--     déclencheurs du règlement et de la TVA présents et actifs, policies dans
--     l'état d'avant (instantané) ou dans l'état d'après (rejeu). Tout autre
--     état est refusé (ACHATS_DROITS_FORME), rien n'est fait ;
--   - de droits, après le changement : policies exactement dans l'état
--     d'après, déclencheurs actifs, fonction de garde non exécutable par
--     authenticated ni anon ; authenticated garde SELECT, INSERT, UPDATE et
--     DELETE sur la table (l'écran en a besoin, les policies trient) ; anon
--     n'a aucun droit, colonnes comprises (ACHATS_DROITS_EFFECTIFS). Sinon la
--     transaction entière est annulée.
--
-- Compatibilité, mesurée sur la base locale (achats-inventaire-audit.test.mjs,
-- achats-inventaire-garde.test.mjs, matrice, e2e/pwa/achats-inventaire-correctif.pwa.mjs) :
--   - l'import (upsert, INSERT puis UPDATE sur conflit) passe pour qui ouvre
--     l'Inventaire ; « Vérifier la lecture » et le rattachement des lignes
--     aussi ; la Comptabilité règle, annule et rapproche avec « Régler les
--     factures » ;
--   - front en ligne et anciens bundles : un geste que l'écran refuse déjà
--     reçoit 42501 et l'écran affiche son message ; un upsert qui renvoie une
--     facture réglée inchangée passe (aucune colonne gardée ne bouge) ;
--   - clé de service, Edge Functions et tâches : aucune session, la garde
--     laisse passer, comme les déclencheurs du règlement.
-- Ordre : étape 1 de P0-B-24 (D-24-7), avant le front de l'étape 4 ; sa place
-- dans l'ordre de production se fixe à l'intégration (étape 0), hors service,
-- sur feu vert écrit de Jérémy.
-- Dépendance technique : user_peut_ouvrir(text, text[]), créée par P0-B-11
-- (20261203_documents_ecriture_droits), qui n'est pas en production. Sans
-- elle, la garde de forme refuse et rien n'est fait.
--
-- Retour arrière (20261205b_achats_documents_droits.rollback.sql) : dans une
-- transaction, recréer les quatre policies maison seule de l'instantané,
-- retirer le déclencheur et la fonction de garde, retirer le déclencheur du
-- journal. Le défaut 1 revient ; le journal déjà écrit et les auteurs posés
-- restent.
-- =============================================================================

begin;

set local lock_timeout = '3s';
set local search_path = public, pg_catalog;

do $garde$
declare
  v_avant constant text :=
       'achats_doc_del/DELETE/public/user_can_access_etab(etablissement_id)/-;'
    || 'achats_doc_ins/INSERT/public/-/user_can_access_etab(etablissement_id);'
    || 'achats_doc_sel/SELECT/public/user_can_access_etab(etablissement_id)/-;'
    || 'achats_doc_upd/UPDATE/public/user_can_access_etab(etablissement_id)/user_can_access_etab(etablissement_id)';
  v_apres constant text :=
       'achats_doc_del/DELETE/authenticated/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_gerer(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_gerer))/-;'
    || 'achats_doc_ins/INSERT/authenticated/-/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir));'
    || 'achats_doc_sel/SELECT/public/user_can_access_etab(etablissement_id)/-;'
    || 'achats_doc_upd/UPDATE/authenticated/(user_can_access_etab(etablissement_id) AND (( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir) OR ( SELECT user_peut_gerer(''factures_achat''::text, ARRAY[''consultant''::text, ''patron''::text]) AS user_peut_gerer)))/(user_can_access_etab(etablissement_id) AND (( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir) OR ( SELECT user_peut_gerer(''factures_achat''::text, ARRAY[''consultant''::text, ''patron''::text]) AS user_peut_gerer)))';
  v_etat text;
begin
  if to_regclass('public.achats_documents') is null
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.achats_documents'::regclass) then
    raise exception using errcode = 'P0001', message = 'ACHATS_DROITS_FORME : public.achats_documents absente ou sans RLS, rien n''est fait.', detail = 'ACHATS_DROITS_FORME';
  end if;
  if to_regprocedure('public.user_peut_ouvrir(text,text[])') is null
     or to_regprocedure('public.user_peut_gerer(text,text[])') is null
     or to_regprocedure('public.user_can_access_etab(text)') is null
     or to_regprocedure('public.journal_activite_log()') is null then
    raise exception using errcode = 'P0001', message = 'ACHATS_DROITS_FORME : une fonction de droits ou du journal manque, rien n''est fait.', detail = 'ACHATS_DROITS_FORME';
  end if;
  if (select count(*) from pg_trigger t
       where t.tgrelid = 'public.achats_documents'::regclass and not t.tgisinternal and t.tgenabled = 'O'
         and t.tgname in ('achats_documents_garde_reglement', 'achats_documents_garde_tva')) <> 2 then
    raise exception using errcode = 'P0001', message = 'ACHATS_DROITS_FORME : les déclencheurs du règlement et de la TVA ne sont pas tous deux actifs, rien n''est fait.', detail = 'ACHATS_DROITS_FORME';
  end if;
  select coalesce(string_agg(p.policyname || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname), '')
    into v_etat
    from pg_policies p where p.schemaname = 'public' and p.tablename = 'achats_documents';
  if v_etat is distinct from v_avant and v_etat is distinct from v_apres then
    raise exception using errcode = 'P0001', message = 'ACHATS_DROITS_FORME : les policies de public.achats_documents ne sont dans aucun état connu, rien n''est fait.', detail = 'ACHATS_DROITS_FORME';
  end if;
end
$garde$;

-- Policies : écriture par les droits de l'écran, lecture inchangée.
drop policy if exists achats_doc_ins on public.achats_documents;
create policy achats_doc_ins on public.achats_documents for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
              and (select public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine'])));
drop policy if exists achats_doc_upd on public.achats_documents;
create policy achats_doc_upd on public.achats_documents for update to authenticated
  using (user_can_access_etab(etablissement_id)
         and ((select public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']))
              or (select public.user_peut_gerer('factures_achat', array['consultant', 'patron']))))
  with check (user_can_access_etab(etablissement_id)
         and ((select public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']))
              or (select public.user_peut_gerer('factures_achat', array['consultant', 'patron']))));
drop policy if exists achats_doc_del on public.achats_documents;
create policy achats_doc_del on public.achats_documents for delete to authenticated
  using (user_can_access_etab(etablissement_id)
         and (select public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine'])));

-- Colonnes : ce que les policies ne savent pas dire.
create or replace function public.achats_documents_garde_colonnes()
returns trigger
language plpgsql
set search_path = ''
as $fonction$
declare
  v_uid text := (select auth.uid())::text;
begin
  -- Clé de service, maintenance, tâches : aucune session, rien à garder.
  if v_uid is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- 3 à la création : un document ne naît pas exclu sans « Modifier ». Un
    -- upsert passe d'abord ici avec la ligne proposée, avant le conflit : le
    -- renvoi d'un document déjà exclu reste permis, la branche UPDATE juge.
    if new.exclu
       and not coalesce(public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine']), false)
       and not exists (select 1 from public.achats_documents d where d.id = new.id and d.exclu) then
      raise exception using errcode = '42501',
        message = 'Seule une personne autorisée à modifier l''Inventaire peut exclure un document du calcul.';
    end if;
    new.created_by := v_uid;
    return new;
  end if;

  -- 1. Facture réglée : ce qui part en comptabilité ne bouge plus sans le droit
  -- de régler. Un fournisseur dont la fiche est supprimée repasse à vide (clé
  -- étrangère en on delete set null) : seul ce cas reste permis.
  if old.regle_le is not null
     and (new.exclu is distinct from old.exclu
          or new.type_document is distinct from old.type_document
          or new.total_ht is distinct from old.total_ht
          or nullif(new.numero, '') is distinct from nullif(old.numero, '')
          or nullif(new.fournisseur_nom, '') is distinct from nullif(old.fournisseur_nom, '')
          or (new.fournisseur_id is distinct from old.fournisseur_id
              and not (new.fournisseur_id is null
                       and not exists (select 1 from public.fournisseurs f where f.id = old.fournisseur_id))))
     and not coalesce(public.user_peut_gerer('factures_achat', array['consultant', 'patron']), false) then
    raise exception using errcode = '42501',
      message = 'Cette facture est réglée. Seule une personne autorisée à régler les factures peut changer ce qui part en comptabilité.';
  end if;

  -- 2. Un document reste dans sa maison : ses pièces sont rangées sous elle.
  if new.etablissement_id is distinct from old.etablissement_id then
    raise exception using errcode = '23514',
      message = 'Un document d''achat ne change pas d''établissement.',
      detail = 'ACHATS_ETABLISSEMENT_FIXE';
  end if;

  -- 3. Exclure ou réintégrer : « Modifier » de l'Inventaire, comme l'écran.
  if new.exclu is distinct from old.exclu
     and not coalesce(public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine']), false) then
    raise exception using errcode = '42501',
      message = 'Seule une personne autorisée à modifier l''Inventaire peut exclure un document du calcul.';
  end if;

  -- 4. L'auteur posé à la création ne change plus.
  new.created_by := old.created_by;
  return new;
end
$fonction$;

revoke all on function public.achats_documents_garde_colonnes() from public, anon, authenticated, service_role;

drop trigger if exists achats_documents_garde_colonnes on public.achats_documents;
create trigger achats_documents_garde_colonnes
  before insert or update on public.achats_documents
  for each row execute function public.achats_documents_garde_colonnes();

-- Journal : création, modification et suppression, avec l'auteur de la session.
drop trigger if exists trg_journal_activite on public.achats_documents;
create trigger trg_journal_activite
  after insert or delete or update on public.achats_documents
  for each row execute function public.journal_activite_log();

do $droits$
declare
  v_apres constant text :=
       'achats_doc_del/DELETE/authenticated/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_gerer(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_gerer))/-;'
    || 'achats_doc_ins/INSERT/authenticated/-/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir));'
    || 'achats_doc_sel/SELECT/public/user_can_access_etab(etablissement_id)/-;'
    || 'achats_doc_upd/UPDATE/authenticated/(user_can_access_etab(etablissement_id) AND (( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir) OR ( SELECT user_peut_gerer(''factures_achat''::text, ARRAY[''consultant''::text, ''patron''::text]) AS user_peut_gerer)))/(user_can_access_etab(etablissement_id) AND (( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir) OR ( SELECT user_peut_gerer(''factures_achat''::text, ARRAY[''consultant''::text, ''patron''::text]) AS user_peut_gerer)))';
  v_etat text;
begin
  select coalesce(string_agg(p.policyname || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname), '')
    into v_etat
    from pg_policies p where p.schemaname = 'public' and p.tablename = 'achats_documents';
  if v_etat is distinct from v_apres
     or (select count(*) from pg_trigger t
          where t.tgrelid = 'public.achats_documents'::regclass and not t.tgisinternal and t.tgenabled = 'O'
            and t.tgname in ('achats_documents_garde_colonnes', 'trg_journal_activite')) <> 2
     or (select p.prosecdef from pg_proc p where p.oid = 'public.achats_documents_garde_colonnes()'::regprocedure)
     or has_function_privilege('authenticated', 'public.achats_documents_garde_colonnes()', 'EXECUTE')
     or has_function_privilege('anon', 'public.achats_documents_garde_colonnes()', 'EXECUTE')
     or not has_table_privilege('authenticated', 'public.achats_documents', 'SELECT')
     or not has_table_privilege('authenticated', 'public.achats_documents', 'INSERT')
     or not has_table_privilege('authenticated', 'public.achats_documents', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.achats_documents', 'DELETE')
     or has_table_privilege('anon', 'public.achats_documents', 'SELECT')
     or has_table_privilege('anon', 'public.achats_documents', 'INSERT')
     or has_table_privilege('anon', 'public.achats_documents', 'UPDATE')
     or has_table_privilege('anon', 'public.achats_documents', 'DELETE')
     or has_any_column_privilege('anon', 'public.achats_documents', 'SELECT')
     or has_any_column_privilege('anon', 'public.achats_documents', 'INSERT')
     or has_any_column_privilege('anon', 'public.achats_documents', 'UPDATE') then
    raise exception using errcode = 'P0001', message = 'ACHATS_DROITS_EFFECTIFS : état après la migration différent de l''attendu, transaction annulée.', detail = 'ACHATS_DROITS_EFFECTIFS';
  end if;
end
$droits$;

commit;
