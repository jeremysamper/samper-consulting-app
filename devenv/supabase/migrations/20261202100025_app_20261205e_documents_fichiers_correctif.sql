-- =============================================================================
-- P0-B-23, correctif (décisions L-C-1 et L-C-2 du Lead, revues d22ec83d et
-- 9187a65c, 05.12.2026) : constats QALC-1 à QALC-4 de QA-L-c, sur le bucket
-- `documents`. Suite de P0-B-23 (20261204_documents_fichiers_orphelins) et de
-- P0-B-24 étape 2 (20261205c_achats_pieces_confidentialite).
--
-- Avant :
--   - QALC-1 : un compte avec le droit « Modifier » déplaçait un fichier vers
--     un chemin porté par une autre ligne de documents dont le fichier manque
--     (aussi d'une maison à l'autre pour le consultant) : la règle de
--     destination ne demandait qu'une ligne à ce chemin. La ligne d'origine
--     pointait ensuite vers un fichier absent ;
--   - QALC-2 : la personne qui avait déposé un fichier le relisait, dans son
--     heure, après qu'un autre avait rangé son document en dossier réservé
--     puis supprimé sa ligne (l'exception de dépôt ne lisait pas le journal) ;
--     elle pouvait aussi le rattacher à une ligne neuve ;
--   - QALC-3 : document_fichier_lisible, appelée en RPC, répondait vrai pour
--     un chemin inconnu et faux pour le chemin d'un document caché de sa
--     maison : l'écart révélait l'existence de ce document à un gestionnaire.
--     document_objet_visible donnait le même écart à tout compte de la maison ;
--   - QALC-4 : la personne qui avait supprimé une ligne lisait, dans l'heure,
--     un fichier neuf déposé par un autre au même chemin (l'exception du
--     journal portait sur le chemin, pas sur l'objet).
--
-- Après, pour un compte connecté :
--   - déplacement : refusé. Le nouveau nom d'un remplacement ou d'un
--     déplacement (WITH CHECK « destination ») doit être celui d'un objet déjà
--     présent, lu avant l'écriture (le WITH CHECK d'un UPDATE est évalué
--     avant que la nouvelle version de la ligne soit écrite) : seul un
--     remplacement sur place passe. Aucun écran ni aucune fonction ne déplace
--     un fichier (front, application historique, Edge Functions relus) ; un
--     déplacement voulu passera par une opération serveur qui réécrit la ligne
--     dans le même geste (à décider, voir la livraison) ;
--   - journal lié à l'objet : une exception ne vaut que pour l'objet présent
--     au moment du retrait. Suppression en cours : la ligne supprimée par
--     l'appelant l'a été après la création de cet objet. Dépôt en cours :
--     aucune ligne portant ce chemin n'a été supprimée depuis la création de
--     l'objet (un dépôt rattaché puis retiré n'est plus « en cours ») ; le
--     rattachement d'une ligne neuve suit la même règle ;
--   - arguments authentifiés : la policy passe à document_fichier_lisible le
--     propriétaire et la date de création de la ligne lue. Ils ne valent que
--     s'ils sont ceux d'un objet présent à ce chemin (même date de création).
--     Sinon (ligne qu'un dépôt insère, pas encore visible dans l'instantané,
--     ou appel direct en RPC), la réponse ne dépend que des arguments et des
--     droits de l'appelant, jamais des lignes de documents, du journal ni des
--     objets : un chemin inconnu et le chemin d'un document caché reçoivent
--     la même réponse. La fonction reste exécutable par authenticated : les
--     policies de storage.objects l'appellent avec les droits de l'appelant ;
--   - document_objet_visible n'est plus exécutable par authenticated : aucune
--     policy ne l'appelle directement, seules documents_stockage_ecriture et
--     document_fichier_lisible (SECURITY DEFINER) la lisent.
--
-- Ne change pas : les policies de storage.objects (empreinte de
-- documents_storage_* inchangée), le dépôt (insert), la suppression, les
-- pièces d'achat (même règle qu'à l'étape 2, sauf l'authentification des
-- arguments), les policies et déclencheurs de public.documents hors
-- rattachement, le rôle de service, les autres buckets. Ni donnée ni fichier
-- touchés. Le lot P1 (achats_depot_permis et ses deux policies RESTRICTIVE)
-- ne lit aucune de ces fonctions : compatible avant comme après lui.
--
-- Limite : la règle de destination ne distingue pas une version archivée
-- d'un objet (versionnement du Storage, éteint sur ce bucket) ; la colonne
-- archived_at n'est pas lue, la production pouvant ne pas l'avoir.
--
-- Gardes :
--   - de forme, avant tout changement : document_fichier_lisible et
--     documents_stockage_ecriture sous la forme de l'étape 2 de P0-B-24 ou sous
--     celle d'après (rejeu), documents_garde_fichier sous celle de P0-B-23 ou
--     d'après, toutes en SECURITY DEFINER au search_path vide ; policies
--     documents_storage_* de P0-B-23 ; document_objet_visible présente. Sinon
--     DOCUMENTS_CORRECTIF_FORME, rien n'est fait ;
--   - de droits, après : corps à l'empreinte d'après, SECURITY DEFINER,
--     search_path vide ; écriture en STABLE (L-E-1, revue 0dc62728 : un
--     create or replace futur qui oublierait le mot est refusé) ; lecture et
--     écriture exécutables par authenticated,
--     jamais par anon ; document_objet_visible exécutable ni par anon ni par
--     authenticated ; fonction du déclencheur exécutable par personne. Sinon
--     DOCUMENTS_CORRECTIF_DROITS, la transaction entière est annulée.
--
-- Rejeu de P0-B-23 ou de l'étape 2 de P0-B-24 par-dessus : refusé par leur
-- propre garde (document_fichier_lisible n'a plus leur forme). Procédure si
-- l'un d'eux doit être rejoué : retour arrière d'ici, puis le fichier, puis
-- ici.
--
-- Ordre : après l'étape 2 de P0-B-24 (dépendance technique) ; sa place dans
-- l'ordre de production se fixe à l'intégration, hors service, sur feu vert
-- écrit de Jérémy. Aucun front requis : le front en ligne et les anciens
-- bundles ne déplacent aucun fichier et lisent comme avant.
--
-- Retour arrière : 20261205e_documents_fichiers_correctif.rollback.sql (rend
-- les trois fonctions de l'étape 2 et de P0-B-23, et l'exécution de
-- document_objet_visible à authenticated). Il rouvre QALC-1 à QALC-4 : il se
-- décide, il ne s'automatise pas. À jouer avant le retour arrière de l'étape
-- 2 de P0-B-24 et avant celui de P0-B-23.
-- =============================================================================

begin;

set local lock_timeout = '3s';
set local search_path = public, pg_catalog;

do $garde$
declare
  v_lecture text;
  v_ecriture text;
  v_rattachement text;
  v_policies text;
begin
  if to_regprocedure('public.document_fichier_lisible(text,text,timestamp with time zone)') is null
     or to_regprocedure('public.documents_stockage_ecriture(text,text,text)') is null
     or to_regprocedure('public.documents_garde_fichier()') is null
     or to_regprocedure('public.document_objet_visible(text)') is null
     or to_regprocedure('public.user_peut_ouvrir(text,text[])') is null
     or to_regprocedure('public.user_peut_gerer(text,text[])') is null
     or to_regclass('public.documents_fichiers_retires') is null then
    raise exception using errcode = 'P0001', message = 'DOCUMENTS_CORRECTIF_FORME : une fonction ou le journal de P0-B-23 manque (P0-B-11, P0-B-23 et l''étape 2 de P0-B-24 appliquées ?), rien n''est fait.', detail = 'DOCUMENTS_CORRECTIF_FORME';
  end if;
  select md5(replace(p.prosrc, chr(13), '')) into v_lecture from pg_proc p
   where p.oid = 'public.document_fichier_lisible(text,text,timestamp with time zone)'::regprocedure
     and p.prosecdef and p.proconfig = array['search_path=""'];
  select md5(replace(p.prosrc, chr(13), '')) into v_ecriture from pg_proc p
   where p.oid = 'public.documents_stockage_ecriture(text,text,text)'::regprocedure
     and p.prosecdef and p.proconfig = array['search_path=""'];
  select md5(replace(p.prosrc, chr(13), '')) into v_rattachement from pg_proc p
   where p.oid = 'public.documents_garde_fichier()'::regprocedure
     and p.prosecdef and p.proconfig = array['search_path=""'];
  if v_lecture is null or v_lecture not in ('1bb3f759968c15f449baec80f25d8a73', 'c66095ec9a638c6d9938e37d5132078e')
     or v_ecriture is null or v_ecriture not in ('c11565f410853be28e0f34834508f61c', '2c634a148540051dbfd949eaa02f7f35')
     or v_rattachement is null or v_rattachement not in ('12a2138a95431d1fadc5e7f637f038c5', 'f20e2afc6d46899d599db5d5584df532') then
    raise exception using errcode = 'P0001', message = 'DOCUMENTS_CORRECTIF_FORME : document_fichier_lisible, documents_stockage_ecriture ou documents_garde_fichier n''est ni sous la forme de l''étape 2 de P0-B-24 (et de P0-B-23) ni sous celle d''après, rien n''est fait.', detail = 'DOCUMENTS_CORRECTIF_FORME';
  end if;
  select md5(string_agg(p.policyname || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname))
    into v_policies
    from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname like 'documents\_storage\_%';
  if v_policies is distinct from '796190aa121ad28a59296569e9106a61' then
    raise exception using errcode = 'P0001', message = 'DOCUMENTS_CORRECTIF_FORME : les policies documents_storage_* ne sont pas celles de P0-B-23, rien n''est fait.', detail = 'DOCUMENTS_CORRECTIF_FORME';
  end if;
end
$garde$;

-- ── Écriture dans le bucket documents ───────────────────────────────────────
-- p_operation : insert ; update (USING d'un remplacement ou d'un déplacement :
-- l'objet existant) ; destination (WITH CHECK du même ordre : le nouveau nom) ;
-- delete. p_proprietaire : storage.objects.owner_id, pour le seul retour
-- arrière d'une pièce d'achat déposée par l'appelant.
-- Seul changement depuis l'étape 2 de P0-B-24 : la destination d'un document
-- de la maison doit être un objet déjà présent (QALC-1). Le WITH CHECK d'un
-- UPDATE est évalué avant l'écriture de la nouvelle version de la ligne :
-- aucune lecture n'y voit encore le nouveau nom, que la fonction soit STABLE
-- ou VOLATILE (mesuré, témoin dans documents-fichiers-correctif.test.mjs).
-- Elle est STABLE ; la garde de droits fige cet attribut (L-E-1).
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
  -- un remplacement ne vise qu'un fichier suivi par une ligne de sa maison,
  -- sur place : le nouveau nom est celui d'un objet déjà présent. Un
  -- déplacement (nom neuf) est refusé.
  if split_part(p_chemin, '/', 2) <> 'achats' then
    return coalesce(public.document_objet_visible(p_chemin), false)
       and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
       and (p_operation <> 'destination'
            or (exists (select 1 from public.documents d
                         where d.storage_path = p_chemin
                           and d.type = 'file'
                           and d.etablissement_id = v_etab)
                and exists (select 1 from storage.objects o
                             where o.bucket_id = 'documents'
                               and o.name = p_chemin)));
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

  -- Arguments authentifiés (QALC-3) : ceux d'un objet présent à ce chemin.
  -- Sinon, ligne qu'un dépôt insère (absente de l'instantané) ou appel direct
  -- en RPC : la réponse ne dépend que des arguments et des droits, jamais des
  -- lignes, du journal ni des objets. Un dépôt neuf porte l'appelant et la
  -- date de la transaction ; les règles du dépôt (documents_stockage_ecriture,
  -- insert) ont déjà été vérifiées par sa policy.
  if not exists (select 1 from storage.objects o
                  where o.bucket_id = 'documents'
                    and o.name = p_chemin
                    and o.created_at = p_cree) then
    if p_proprietaire is null or p_proprietaire <> v_moi
       or p_cree is null or p_cree <= now() - interval '1 hour' or p_cree > now() then
      return false;
    end if;
    if split_part(p_chemin, '/', 2) = 'achats' then
      return split_part(p_chemin, '/', 3) <> '' and split_part(p_chemin, '/', 4) <> ''
         and split_part(p_chemin, '/', 5) = ''
         and coalesce(public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']), false);
    end if;
    return coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false);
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

  -- Fichier sans ligne, avec le droit « Modifier », pendant une heure :
  --   - dépôt en cours : l'appelant a déposé cet objet et aucune ligne qui
  --     portait ce chemin n'a été supprimée depuis (QALC-2) ;
  --   - suppression en cours : l'appelant a supprimé, après la création de
  --     cet objet, la ligne qui le portait (QALC-4).
  if not coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false) then
    return false;
  end if;
  return (p_proprietaire is not null and p_proprietaire = v_moi
          and p_cree is not null and p_cree > now() - interval '1 hour'
          and not exists (select 1 from public.documents_fichiers_retires r
                           where r.storage_path = p_chemin
                             and r.retire_le >= p_cree))
      or exists (select 1 from public.documents_fichiers_retires r
                  where r.storage_path = p_chemin
                    and r.etablissement_id = v_etab
                    and r.retire_par = v_moi
                    and r.retire_le > now() - interval '1 hour'
                    and r.retire_le >= p_cree);
end;
$$;

revoke all on function public.document_fichier_lisible(text, text, timestamptz) from public, anon;
grant execute on function public.document_fichier_lisible(text, text, timestamptz) to authenticated, service_role;

-- ── Rattachement d'une ligne à un fichier ───────────────────────────────────
-- BEFORE : refus clair avant les policies. Sans session (rôle de service,
-- maintenance), rien n'est contrôlé, comme les autres gardes de documents.
-- Seul changement depuis P0-B-23 : un dépôt dont une ligne a été supprimée
-- depuis sa création n'est plus « en cours » (QALC-2).
create or replace function public.documents_garde_fichier()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi text := (select auth.uid())::text;
begin
  if v_moi is null or new.storage_path is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.storage_path is not distinct from old.storage_path then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('documents_garde_fichier:' || new.storage_path, 0));
  if not exists (select 1 from storage.objects o
                  where o.bucket_id = 'documents'
                    and o.name = new.storage_path
                    and o.owner_id = v_moi
                    and o.created_at > now() - interval '1 hour'
                    and not exists (select 1 from public.documents_fichiers_retires r
                                     where r.storage_path = o.name
                                       and r.retire_le >= o.created_at))
     or exists (select 1 from public.documents d
                 where d.storage_path = new.storage_path
                   and d.id is distinct from new.id) then
    raise exception 'Ce fichier ne peut pas être rattaché à un document : seul un fichier que vous venez de déposer, sans autre document, peut l''être.'
      using errcode = '42501', detail = 'DOCUMENTS_FICHIER_NON_RATTACHABLE';
  end if;
  return new;
end;
$$;

revoke all on function public.documents_garde_fichier() from public, anon, authenticated, service_role;

-- ── document_objet_visible : hors de l'API ──────────────────────────────────
-- Lue seulement par des fonctions SECURITY DEFINER ; appelée en RPC, elle
-- disait à tout compte de la maison si un chemin exact porte un document
-- caché (QALC-3).
revoke execute on function public.document_objet_visible(text) from public, anon, authenticated;

do $droits$
begin
  if (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = 'public.documents_stockage_ecriture(text,text,text)'::regprocedure) is distinct from '2c634a148540051dbfd949eaa02f7f35'
     or (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = 'public.document_fichier_lisible(text,text,timestamp with time zone)'::regprocedure) is distinct from 'c66095ec9a638c6d9938e37d5132078e'
     or (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = 'public.documents_garde_fichier()'::regprocedure) is distinct from 'f20e2afc6d46899d599db5d5584df532'
     or (select count(*) from pg_proc p
          where p.oid in ('public.documents_stockage_ecriture(text,text,text)'::regprocedure,
                          'public.document_fichier_lisible(text,text,timestamp with time zone)'::regprocedure,
                          'public.documents_garde_fichier()'::regprocedure)
            and p.prosecdef and p.proconfig = array['search_path=""']) <> 3
     or (select p.provolatile from pg_proc p where p.oid = 'public.documents_stockage_ecriture(text,text,text)'::regprocedure) is distinct from 's'
     or not has_function_privilege('authenticated', 'public.documents_stockage_ecriture(text,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.document_fichier_lisible(text,text,timestamp with time zone)', 'EXECUTE')
     or has_function_privilege('anon', 'public.documents_stockage_ecriture(text,text,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.document_fichier_lisible(text,text,timestamp with time zone)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.document_objet_visible(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.document_objet_visible(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.documents_garde_fichier()', 'EXECUTE') then
    raise exception using errcode = 'P0001', message = 'DOCUMENTS_CORRECTIF_DROITS : état après la migration différent de l''attendu, transaction annulée.', detail = 'DOCUMENTS_CORRECTIF_DROITS';
  end if;
end
$droits$;

commit;
