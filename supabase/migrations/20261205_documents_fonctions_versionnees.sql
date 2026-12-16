-- ============================================================================
-- Rattrapage : trois fonctions du module Documents entrent dans main
--   document_fichier_lisible(text, text, timestamptz)
--   documents_stockage_ecriture(text, text, text)
--   documents_garde_etablissement()
--
-- Écrit le 16.12.2026, daté du 05.12.2026, jour où elles sont entrées en prod.
-- Ce fichier passe ainsi avant tout fichier de main qui pourrait les appeler
-- (aucun ne le fait le 16.12.2026 : les policies et le déclencheur qui les
-- appellent en prod ne sont pas encore dans main, voir plus bas).
--
-- Origine : couche RH (Samper Human Intelligence), branches hi-integration et
-- hi-b1qa, jamais fusionnées. Posées en prod par execute_sql le 05.12.2026 :
--   - documents_stockage_ecriture et documents_garde_etablissement :
--     20261203_documents_ecriture_droits.sql (P0-B-11), ligne d'historique
--     20261205022003 sans instructions ;
--   - document_fichier_lisible : 20261204_documents_fichiers_orphelins.sql
--     (P0-B-23), ligne d'historique 20261205022347 sans instructions.
-- Les redéfinitions de 20261205c_achats_pieces_confidentialite.sql et
-- 20261205e_documents_fichiers_correctif.sql n'ont jamais été posées : la prod
-- garde les versions de P0-B-11 et P0-B-23, et ce fichier fige celles-là.
--
-- État de prod relu en lecture seule le 16.12.2026 à 17 h 12 (Zurich) :
-- pg_get_functiondef, proacl, propriétaire, obj_description (aucun
-- commentaire). Empreintes, md5 de prosrc sans CR (égal au md5 du texte entre
-- les délimiteurs dollar des fichiers d'origine, lus en LF) :
--   document_fichier_lisible       2b29d5f02603ccbece5498521a49af15
--   documents_stockage_ecriture    87b13eb06c6d1dcb73994923831a211f
--   documents_garde_etablissement  23e17505f70033a18f0b1f0956b1efc3
--
-- Effet en prod : aucun. Mêmes signatures, mêmes corps, mêmes attributs, mêmes
-- droits. CREATE OR REPLACE garde les OID : les policies et le déclencheur qui
-- en dépendent ne bougent pas. Rejouable.
-- Sur une base neuve : crée les trois fonctions avec les droits de prod
--   - document_fichier_lisible, documents_stockage_ecriture : EXECUTE pour
--     authenticated et service_role, rien pour anon ni PUBLIC ;
--   - documents_garde_etablissement : EXECUTE pour postgres seul.
-- Les corps plpgsql ne sont résolus qu'à l'appel. Pour qu'ils tournent, il
-- faut aussi : user_can_access_etab(text), user_peut_gerer(text, text[])
-- (20260928_rls_helpers_versionnes.sql et suivants), document_visible(text),
-- document_objet_visible(text) (20261122_lot5_bureau.sql), les tables
-- documents et achats_documents, et deux objets pas encore dans main :
-- user_peut_ouvrir(text, text[]) (branche chore/versionner-user-peut-ouvrir,
-- 20261205_user_peut_ouvrir_versionnee.sql) et la table
-- documents_fichiers_retires (20261204_documents_fichiers_orphelins.sql, sur
-- les branches HI seulement).
--
-- Ce qui les appelle en prod, pas encore dans main : les policies
-- documents_storage_select, _insert, _update, _delete de storage.objects et le
-- déclencheur trg_documents_garde_etablissement de public.documents. Ce
-- fichier ne les pose pas : sur une base reconstruite depuis main, les
-- policies restent celles de 20261122_lot5_bureau.sql et les trois fonctions
-- ne sont appelées par rien.
--
-- Garde : si l'une des trois existe sous un autre corps, ce fichier refuse
-- avant de rien changer. Une migration plus récente qui en change une ne peut
-- donc pas être défaite par un rejeu de celui-ci. Toute évolution passe par
-- une nouvelle migration.
--
-- ROLLBACK : aucun, rien ne change. Ne JAMAIS les supprimer : les policies du
-- bucket documents (lecture comprise) et le déclencheur de documents en
-- dépendent en prod.
-- Essai : supabase/essais/20261205_documents_fonctions_versionnees.sql (base
-- jetable, jamais la prod).
-- ============================================================================

-- Garde : chaque fonction est absente, ou déjà sous le corps de la prod.
do $garde$
declare
  r record;
  v_md5 text;
begin
  for r in
    select * from (values
      ('public.document_fichier_lisible(text, text, timestamptz)', '2b29d5f02603ccbece5498521a49af15'),
      ('public.documents_stockage_ecriture(text, text, text)', '87b13eb06c6d1dcb73994923831a211f'),
      ('public.documents_garde_etablissement()', '23e17505f70033a18f0b1f0956b1efc3')
    ) as t(sig, attendu)
  loop
    select md5(replace(p.prosrc, chr(13), '')) into v_md5
      from pg_proc p
     where p.oid = to_regprocedure(r.sig);
    if v_md5 is not null and v_md5 <> r.attendu then
      raise exception 'documents_fonctions_versionnees : % existe sous un autre corps (md5 %), ce fichier ne la remplace pas', r.sig, v_md5;
    end if;
  end loop;
end;
$garde$;

-- ── Lecture d'un objet du bucket documents (P0-B-23) ────────────────────────
-- p_proprietaire et p_cree : storage.objects.owner_id et created_at de la
-- ligne lue (passés par la policy, aussi pour la ligne qu'un dépôt insère).
-- Fichier suivi : toutes ses lignes de documents sont des fichiers de sa
-- maison, toutes visibles. Fichier sans ligne : fermé, sauf pendant une heure
-- pour la personne qui le dépose ou qui vient de supprimer sa ligne, avec le
-- droit « Modifier » de Documents. Pièces d'achat : règle de P0-B-11.
create or replace function public.document_fichier_lisible(p_chemin text, p_proprietaire text, p_cree timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_moi text := (select auth.uid())::text;
  v_etab text := split_part(p_chemin, '/', 1);
  v_lignes int;
  v_valides int;
begin
  if v_moi is null or p_chemin is null then
    return false;
  end if;
  if not coalesce(public.user_can_access_etab(v_etab), false) then
    return false;
  end if;

  -- Pièces d'achat : règle de P0-B-11, inchangée (P0-B-24).
  if split_part(p_chemin, '/', 2) = 'achats' then
    return coalesce(public.document_objet_visible(p_chemin), false);
  end if;

  select count(*), count(*) filter (where d.type = 'file' and d.etablissement_id = v_etab)
    into v_lignes, v_valides
    from public.documents d
   where d.storage_path = p_chemin;

  -- Fichier suivi : toutes ses lignes valides et visibles.
  if v_lignes > 0 then
    return v_lignes = v_valides
       and not exists (select 1 from public.documents d
                        where d.storage_path = p_chemin
                          and not coalesce(public.document_visible(d.id), false));
  end if;

  -- Fichier sans ligne : la personne qui le dépose, ou qui vient de supprimer
  -- sa ligne, avec le droit « Modifier », pendant une heure.
  if not coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false) then
    return false;
  end if;
  return (p_proprietaire is not null and p_proprietaire = v_moi
          and p_cree is not null and p_cree > now() - interval '1 hour')
      or exists (select 1 from public.documents_fichiers_retires r
                  where r.storage_path = p_chemin
                    and r.etablissement_id = v_etab
                    and r.retire_par = v_moi
                    and r.retire_le > now() - interval '1 hour');
end;
$function$;

-- ── Écriture dans le bucket documents (P0-B-11) ─────────────────────────────
-- p_operation : insert ; update (USING d'un remplacement ou d'un déplacement :
-- l'objet existant) ; destination (WITH CHECK du même ordre : le nouveau nom) ;
-- delete. p_proprietaire : storage.objects.owner_id, pour le seul retour
-- arrière d'une pièce d'achat déposée par l'appelant.
create or replace function public.documents_stockage_ecriture(p_chemin text, p_operation text, p_proprietaire text default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_moi text := (select auth.uid())::text;
  v_etab text := split_part(p_chemin, '/', 1);
  v_doc text;
  v_doc_etab text;
  v_regle date;
  v_existe boolean;
  v_gere_inventaire boolean;
begin
  if v_moi is null or p_chemin is null or p_operation is null
     or p_operation not in ('insert', 'update', 'destination', 'delete') then
    return false;
  end if;
  if not coalesce(public.user_can_access_etab(v_etab), false) then
    return false;
  end if;

  -- Documents de la maison : droit « Modifier » du module, fichier visible ;
  -- un remplacement ne vise qu'un fichier suivi par une ligne de sa maison.
  if split_part(p_chemin, '/', 2) <> 'achats' then
    return coalesce(public.document_objet_visible(p_chemin), false)
       and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
       and (p_operation <> 'destination'
            or exists (select 1 from public.documents d
                        where d.storage_path = p_chemin
                          and d.type = 'file'
                          and d.etablissement_id = v_etab));
  end if;

  -- Pièces d'achat : <maison>/achats/<document d'achat>/<fichier>, rien d'autre.
  v_doc := split_part(p_chemin, '/', 3);
  if v_doc = '' or split_part(p_chemin, '/', 4) = '' or split_part(p_chemin, '/', 5) <> '' then
    return false;
  end if;
  if not coalesce(public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']), false) then
    return false;
  end if;

  select a.etablissement_id, a.regle_le
    into v_doc_etab, v_regle
    from public.achats_documents a
   where a.id = v_doc;
  v_existe := found;

  if p_operation = 'insert' then
    -- La pièce part avant le document : seulement pour un document à venir.
    return not v_existe;
  end if;
  if p_operation <> 'delete' then
    -- Une pièce ne se remplace ni ne se déplace.
    return false;
  end if;

  v_gere_inventaire := coalesce(public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine']), false);

  if not v_existe then
    -- Retour arrière d'un import par la personne qui a déposé, ou ménage
    -- après la suppression du document.
    return (p_proprietaire is not null and p_proprietaire = v_moi)
        or v_gere_inventaire;
  end if;

  return v_doc_etab = v_etab
     and v_gere_inventaire
     and (v_regle is null
          or coalesce(public.user_peut_gerer('factures_achat', array['consultant', 'patron']), false));
end;
$function$;

-- ── Un document ne change pas de maison (P0-B-11) ───────────────────────────
-- Fonction du déclencheur AFTER UPDATE OF etablissement_id de documents : les
-- policies refusent d'abord un compte sans droit ; sans session (rôle de
-- service, maintenance), rien n'est contrôlé.
create or replace function public.documents_garde_etablissement()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if (select auth.uid()) is not null
     and new.etablissement_id is distinct from old.etablissement_id then
    raise exception 'Un document ne change pas d''établissement.'
      using errcode = '23514', detail = 'DOCUMENTS_ETABLISSEMENT_FIXE';
  end if;
  return null;
end;
$function$;

-- Droits : ceux de la prod. Grant avant revoke, comme dans
-- 20260928_rls_helpers_versionnes.sql : authenticated garde EXECUTE à tout
-- instant sur les deux fonctions que les policies évaluent sous son rôle.
grant execute on function public.document_fichier_lisible(text, text, timestamptz) to authenticated, service_role;
revoke execute on function public.document_fichier_lisible(text, text, timestamptz) from anon, public;
grant execute on function public.documents_stockage_ecriture(text, text, text) to authenticated, service_role;
revoke execute on function public.documents_stockage_ecriture(text, text, text) from anon, public;
revoke execute on function public.documents_garde_etablissement() from public, anon, authenticated, service_role;

-- Contrôle : corps, attributs et droits posés sont ceux de la prod.
do $controle$
declare
  r record;
  v_oid regprocedure;
begin
  for r in
    select * from (values
      ('public.document_fichier_lisible(text, text, timestamptz)', '2b29d5f02603ccbece5498521a49af15', true, 's', true),
      ('public.documents_stockage_ecriture(text, text, text)', '87b13eb06c6d1dcb73994923831a211f', true, 's', true),
      ('public.documents_garde_etablissement()', '23e17505f70033a18f0b1f0956b1efc3', false, 'v', false)
    ) as t(sig, attendu, definer, volatilite, appel_api)
  loop
    v_oid := to_regprocedure(r.sig);
    if v_oid is null then
      raise exception 'documents_fonctions_versionnees : % n''a pas été créée', r.sig;
    end if;
    if not exists (
      select 1 from pg_proc p
       where p.oid = v_oid
         and md5(replace(p.prosrc, chr(13), '')) = r.attendu
         and p.prosecdef = r.definer
         and p.provolatile = r.volatilite::"char"
         and p.proconfig = array['search_path=""']
    ) then
      raise exception 'documents_fonctions_versionnees : % : corps ou attributs différents de la prod', r.sig;
    end if;
    if has_function_privilege('anon', v_oid, 'execute')
       or has_function_privilege('authenticated', v_oid, 'execute') <> r.appel_api
       or has_function_privilege('service_role', v_oid, 'execute') <> r.appel_api
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = v_oid and a.grantee = 0) then
      raise exception 'documents_fonctions_versionnees : % : droits différents de la prod', r.sig;
    end if;
  end loop;
end;
$controle$;

-- Vérification (3 lignes, lues en prod le 16.12.2026 à 17 h 12) :
--   document_fichier_lisible : prosecdef true, provolatile s,
--     proacl {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres},
--     corps 2b29d5f02603ccbece5498521a49af15, définition f4d3b7d6cac96c824844f6c02e2ea635
--   documents_garde_etablissement : prosecdef false, provolatile v,
--     proacl {postgres=X/postgres},
--     corps 23e17505f70033a18f0b1f0956b1efc3, définition 21a8a90bddbb6d07957d00c10b780a01
--   documents_stockage_ecriture : prosecdef true, provolatile s,
--     proacl {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres},
--     corps 87b13eb06c6d1dcb73994923831a211f, définition 656f16ed73e8ac89ac52ca834bbf1ee3
-- Toutes : proconfig {"search_path=\"\""}, propriétaire postgres, sans commentaire.
--   select p.oid::regprocedure, p.prosecdef, p.provolatile, p.proconfig, p.proacl,
--          md5(replace(p.prosrc, chr(13), '')) as corps,
--          md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as definition
--     from pg_proc p
--    where p.oid in (to_regprocedure('public.document_fichier_lisible(text, text, timestamptz)'),
--                    to_regprocedure('public.documents_stockage_ecriture(text, text, text)'),
--                    to_regprocedure('public.documents_garde_etablissement()'))
--    order by 1::text;
