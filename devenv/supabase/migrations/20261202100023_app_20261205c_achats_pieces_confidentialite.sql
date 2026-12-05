-- =============================================================================
-- P0-B-24-CORRECTIF, étape 2 (décisions D-24-1, D-24-3 et D-24-4 du Lead,
-- 04.12.2026) : les pièces d'achat du bucket `documents`
-- (<maison>/achats/<document>/<fichier>) suivent l'écran. Suite de P0-B-11
-- et de P0-B-23.
--
-- Avant (P0-B-11 pour l'écriture, P0-B-23 pour la lecture) :
--   - lecture, liste et lien signé par toute la maison, document présent ou
--     non (document_objet_visible) : les factures fournisseurs étaient lues
--     par le serveur, l'hôte ou la réception (P0-B-24-02, P0-B-24-13) ;
--   - dépôt par qui ouvre l'Inventaire dans le dossier de tout document à
--     venir, même déjà commencé par une autre personne (P0-B-24-12) ;
--   - retrait de la pièce d'un document enregistré par « Modifier » : la
--     compensation d'un import dont la réponse est perdue retirait le
--     justificatif d'un document bien enregistré (P0-B-24-04).
--
-- Après, pour un compte connecté, pièces d'achat seulement :
--   - lecture (document_fichier_lisible) : forme exacte du chemin exigée ;
--     document enregistré dans la même maison : qui ouvre l'Inventaire ou la
--     Comptabilité ; document absent (import en cours ou abandonné, document
--     supprimé) : la personne qui a déposé la pièce, ou « Modifier » de
--     l'Inventaire (ménage). Plus toute la maison ;
--   - dépôt (documents_stockage_ecriture, insert) : document absent, et
--     dossier vide ou ne contenant que des pièces de la même personne (la
--     fonction lit storage.objects, n'y écrit jamais) ;
--   - retrait (delete) : document absent, par la personne qui a déposé ou par
--     « Modifier » (inchangé). Document présent : aucun compte (D-24-3). Une
--     pièce erronée se corrige en supprimant le document puis en le
--     réimportant. Aucun écran ne retire une pièce d'un document présent ;
--   - remplacement et déplacement : toujours refusés.
-- Les documents de la maison (hors `achats`), les autres buckets, les
-- policies de storage.objects et le rôle de service ne changent pas. Aucune
-- donnée ni aucun fichier n'est touché.
--
-- Gardes :
--   - de forme, avant tout changement : les deux fonctions existent sous la
--     forme posée par P0-B-11 et P0-B-23 (empreinte md5 du corps) ou sous la
--     forme d'après (rejeu), empreinte prise sans retour chariot pour ne pas
--     dépendre des fins de ligne du fichier collé, en SECURITY DEFINER avec un search_path vide ; les
--     quatre policies documents_storage_* sont celles de P0-B-23 (empreinte),
--     et user_peut_ouvrir(text, text[]) existe. Tout autre état est refusé
--     (ACHATS_PIECES_FORME), rien n'est fait ;
--   - de droits, après le changement : corps à l'empreinte d'après, SECURITY
--     DEFINER, search_path vide, exécutables par authenticated (les policies
--     les appellent) et jamais par anon (ACHATS_PIECES_DROITS). Sinon la
--     transaction entière est annulée.
--
-- Dépendance technique : P0-B-11 (20261203_documents_ecriture_droits) et
-- P0-B-23 (20261204_documents_fichiers_orphelins), qui ne sont pas en
-- production. Sans elles, la garde de forme refuse et rien n'est fait.
--
-- Compatibilité, mesurée sur la base locale (documents.test.mjs,
-- confidentialite-documents.test.mjs, achats-inventaire-audit.test.mjs,
-- achats-inventaire-garde.test.mjs, matrice, e2e/pwa/achats-inventaire-correctif.pwa.mjs) :
--   - import : dépôt des pièces avant le document, comme l'écran ; un échec
--     d'enregistrement laisse le déposant retirer ses pièces (document absent) ;
--   - vignettes, liens signés et export fiduciaire : qui ouvre l'Inventaire ou
--     la Comptabilité, comme les écrans qui les montrent ;
--   - ancien bundle dont la compensation suit une réponse perdue : le retrait
--     est refusé, la pièce reste avec son document (effet voulu).
-- Ordre : étape 2 de P0-B-24 (D-24-7), après P0-B-11 et P0-B-23, avant le
-- front de l'étape 4 ; sa place dans l'ordre de production se fixe à
-- l'intégration (étape 0), hors service, sur feu vert écrit de Jérémy.
--
-- Retour arrière (20261205c_achats_pieces_confidentialite.rollback.sql) :
-- rendre les deux fonctions copiées de P0-B-11 et de P0-B-23. Il rouvre une
-- exposition : il se décide, il ne s'automatise pas.
-- =============================================================================

begin;

set local lock_timeout = '3s';
set local search_path = public, pg_catalog;

do $garde$
declare
  v_ecriture text;
  v_lecture text;
  v_policies text;
begin
  if to_regprocedure('public.documents_stockage_ecriture(text,text,text)') is null
     or to_regprocedure('public.document_fichier_lisible(text,text,timestamp with time zone)') is null
     or to_regprocedure('public.user_peut_ouvrir(text,text[])') is null
     or to_regprocedure('public.user_peut_gerer(text,text[])') is null
     or to_regprocedure('public.user_can_access_etab(text)') is null then
    raise exception using errcode = 'P0001', message = 'ACHATS_PIECES_FORME : une fonction attendue manque (P0-B-11 et P0-B-23 appliquées ?), rien n''est fait.', detail = 'ACHATS_PIECES_FORME';
  end if;
  select md5(replace(p.prosrc, chr(13), '')) into v_ecriture from pg_proc p
   where p.oid = 'public.documents_stockage_ecriture(text,text,text)'::regprocedure
     and p.prosecdef and p.proconfig = array['search_path=""'];
  select md5(replace(p.prosrc, chr(13), '')) into v_lecture from pg_proc p
   where p.oid = 'public.document_fichier_lisible(text,text,timestamp with time zone)'::regprocedure
     and p.prosecdef and p.proconfig = array['search_path=""'];
  if v_ecriture is null or v_ecriture not in ('87b13eb06c6d1dcb73994923831a211f', 'c11565f410853be28e0f34834508f61c')
     or v_lecture is null or v_lecture not in ('2b29d5f02603ccbece5498521a49af15', '1bb3f759968c15f449baec80f25d8a73') then
    raise exception using errcode = 'P0001', message = 'ACHATS_PIECES_FORME : documents_stockage_ecriture ou document_fichier_lisible n''est ni sous la forme de P0-B-11 et P0-B-23 ni sous celle d''après, rien n''est fait.', detail = 'ACHATS_PIECES_FORME';
  end if;
  select md5(string_agg(p.policyname || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname))
    into v_policies
    from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname like 'documents\_storage\_%';
  if v_policies is distinct from '796190aa121ad28a59296569e9106a61' then
    raise exception using errcode = 'P0001', message = 'ACHATS_PIECES_FORME : les policies documents_storage_* ne sont pas celles de P0-B-23, rien n''est fait.', detail = 'ACHATS_PIECES_FORME';
  end if;
end
$garde$;

-- ── Écriture dans le bucket documents ───────────────────────────────────────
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
as $$
declare
  v_moi text := (select auth.uid())::text;
  v_etab text := split_part(p_chemin, '/', 1);
  v_doc text;
  v_existe boolean;
  v_motif text;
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

  v_existe := exists (select 1 from public.achats_documents a where a.id = v_doc);

  if p_operation = 'insert' then
    -- La pièce part avant le document : seulement pour un document à venir,
    -- dans un dossier vide ou qui ne porte que des pièces de la même personne
    -- (P0-B-24, étape 2).
    if v_existe then
      return false;
    end if;
    v_motif := replace(replace(replace(v_etab || '/achats/' || v_doc || '/', '\', '\\'), '%', '\%'), '_', '\_') || '%';
    return not exists (select 1 from storage.objects o
                        where o.bucket_id = 'documents'
                          and o.name like v_motif escape '\'
                          and o.owner_id is distinct from v_moi);
  end if;
  if p_operation <> 'delete' then
    -- Une pièce ne se remplace ni ne se déplace.
    return false;
  end if;

  if v_existe then
    -- Pièce d'un document enregistré : aucun compte ne la retire (D-24-3).
    return false;
  end if;

  -- Retour arrière d'un import par la personne qui a déposé, ou ménage après
  -- la suppression du document.
  return (p_proprietaire is not null and p_proprietaire = v_moi)
      or coalesce(public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine']), false);
end;
$$;

revoke all on function public.documents_stockage_ecriture(text, text, text) from public, anon;
grant execute on function public.documents_stockage_ecriture(text, text, text) to authenticated, service_role;

-- ── Lecture d'un objet du bucket documents ──────────────────────────────────
-- p_proprietaire et p_cree : storage.objects.owner_id et created_at de la
-- ligne lue (passés par la policy, aussi pour la ligne qu'un dépôt insère).
create or replace function public.document_fichier_lisible(p_chemin text, p_proprietaire text, p_cree timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi text := (select auth.uid())::text;
  v_etab text := split_part(p_chemin, '/', 1);
  v_lignes int;
  v_valides int;
  v_doc text;
  v_doc_etab text;
begin
  if v_moi is null or p_chemin is null then
    return false;
  end if;
  if not coalesce(public.user_can_access_etab(v_etab), false) then
    return false;
  end if;

  -- Pièces d'achat (P0-B-24, étape 2) : <maison>/achats/<document>/<fichier>.
  if split_part(p_chemin, '/', 2) = 'achats' then
    v_doc := split_part(p_chemin, '/', 3);
    if v_doc = '' or split_part(p_chemin, '/', 4) = '' or split_part(p_chemin, '/', 5) <> '' then
      return false;
    end if;
    select a.etablissement_id into v_doc_etab
      from public.achats_documents a
     where a.id = v_doc;
    if found then
      -- Document enregistré : qui ouvre l'Inventaire ou la Comptabilité, dans
      -- la maison du document.
      return v_doc_etab = v_etab
         and (coalesce(public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']), false)
              or coalesce(public.user_peut_ouvrir('comptabilite', array['consultant', 'patron']), false));
    end if;
    -- Sans document (import en cours ou abandonné, document supprimé) : la
    -- personne qui a déposé la pièce, ou « Modifier » de l'Inventaire.
    return (p_proprietaire is not null and p_proprietaire = v_moi)
        or coalesce(public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine']), false);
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
$$;

revoke all on function public.document_fichier_lisible(text, text, timestamptz) from public, anon;
grant execute on function public.document_fichier_lisible(text, text, timestamptz) to authenticated, service_role;

do $droits$
begin
  if (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = 'public.documents_stockage_ecriture(text,text,text)'::regprocedure) is distinct from 'c11565f410853be28e0f34834508f61c'
     or (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = 'public.document_fichier_lisible(text,text,timestamp with time zone)'::regprocedure) is distinct from '1bb3f759968c15f449baec80f25d8a73'
     or (select count(*) from pg_proc p
          where p.oid in ('public.documents_stockage_ecriture(text,text,text)'::regprocedure,
                          'public.document_fichier_lisible(text,text,timestamp with time zone)'::regprocedure)
            and p.prosecdef and p.proconfig = array['search_path=""']) <> 2
     or not has_function_privilege('authenticated', 'public.documents_stockage_ecriture(text,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.document_fichier_lisible(text,text,timestamp with time zone)', 'EXECUTE')
     or has_function_privilege('anon', 'public.documents_stockage_ecriture(text,text,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.document_fichier_lisible(text,text,timestamp with time zone)', 'EXECUTE') then
    raise exception using errcode = 'P0001', message = 'ACHATS_PIECES_DROITS : état après la migration différent de l''attendu, transaction annulée.', detail = 'ACHATS_PIECES_DROITS';
  end if;
end
$droits$;

commit;
