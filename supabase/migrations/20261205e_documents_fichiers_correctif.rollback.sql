-- =============================================================================
-- Retour arrière de 20261205e_documents_fichiers_correctif.sql (P0-B-23,
-- correctif, L-C-1 et L-C-2). Rend documents_stockage_ecriture et
-- document_fichier_lisible telles que l'étape 2 de P0-B-24 les a posées
-- (20261205c_achats_pieces_confidentialite), documents_garde_fichier telle que
-- P0-B-23 l'a posée (20261204_documents_fichiers_orphelins), corps recopiés à
-- l'identique, et l'exécution de document_objet_visible à authenticated.
--
-- Il rouvre QALC-1 à QALC-4 (déplacement vers un chemin référencé dont le
-- fichier manque, relecture d'un dépôt rattaché puis retiré, écart de réponse
-- de document_fichier_lisible et de document_objet_visible en RPC, exception du
-- journal liée au chemin) : il se décide, il ne s'automatise pas. Ni donnée ni
-- fichier touchés ; les policies de storage.objects ne bougent pas.
--
-- Ordre : à jouer avant le retour arrière de l'étape 2 de P0-B-24 et avant
-- celui de P0-B-23 (le retour de P0-B-23 remet une policy de lecture qui
-- appelle document_objet_visible directement).
--
-- Garde, avant tout changement : les trois fonctions sont sous la forme du
-- correctif, ou déjà sous celle de l'étape 2 de P0-B-24 et de P0-B-23 (retour
-- rejoué), en SECURITY DEFINER au search_path vide, et le journal et
-- document_objet_visible existent. Sinon DOCUMENTS_CORRECTIF_RETOUR_FORME,
-- rien n'est fait : un retour de l'étape 2 ou de P0-B-23 joué avant celui-ci
-- est refusé ici, au lieu que ce fichier repose l'étape 2 par-dessus.
-- =============================================================================

begin;

set local lock_timeout = '3s';
set local search_path = public, pg_catalog;

do $garde$
declare
  v_lecture text;
  v_ecriture text;
  v_rattachement text;
begin
  select md5(replace(p.prosrc, chr(13), '')) into v_lecture from pg_proc p
   where p.oid = to_regprocedure('public.document_fichier_lisible(text,text,timestamp with time zone)')
     and p.prosecdef and p.proconfig = array['search_path=""'];
  select md5(replace(p.prosrc, chr(13), '')) into v_ecriture from pg_proc p
   where p.oid = to_regprocedure('public.documents_stockage_ecriture(text,text,text)')
     and p.prosecdef and p.proconfig = array['search_path=""'];
  select md5(replace(p.prosrc, chr(13), '')) into v_rattachement from pg_proc p
   where p.oid = to_regprocedure('public.documents_garde_fichier()')
     and p.prosecdef and p.proconfig = array['search_path=""'];
  if v_lecture is null or v_lecture not in ('c66095ec9a638c6d9938e37d5132078e', '1bb3f759968c15f449baec80f25d8a73')
     or v_ecriture is null or v_ecriture not in ('2c634a148540051dbfd949eaa02f7f35', 'c11565f410853be28e0f34834508f61c')
     or v_rattachement is null or v_rattachement not in ('f20e2afc6d46899d599db5d5584df532', '12a2138a95431d1fadc5e7f637f038c5')
     or to_regclass('public.documents_fichiers_retires') is null
     or to_regprocedure('public.document_objet_visible(text)') is null then
    raise exception using errcode = 'P0001',
      message = 'DOCUMENTS_CORRECTIF_RETOUR_FORME : document_fichier_lisible, documents_stockage_ecriture ou documents_garde_fichier n''est ni sous la forme du correctif ni sous celle de l''étape 2 de P0-B-24 et de P0-B-23, ou le journal de P0-B-23 manque : rien n''est fait.',
      detail = 'DOCUMENTS_CORRECTIF_RETOUR_FORME',
      hint = 'Ordre des retours arrière : celui-ci d''abord, puis celui de l''étape 2 de P0-B-24 (20261205c), puis celui de P0-B-23 (20261204_documents_fichiers_orphelins).';
  end if;
end
$garde$;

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
                    and o.created_at > now() - interval '1 hour')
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

grant execute on function public.document_objet_visible(text) to authenticated, service_role;

commit;
