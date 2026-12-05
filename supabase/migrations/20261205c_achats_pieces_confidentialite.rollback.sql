-- Retour arrière de 20261205c_achats_pieces_confidentialite.sql (P0-B-24-CORRECTIF,
-- étape 2). Rend documents_stockage_ecriture telle que P0-B-11 l'a posée
-- (20261203_documents_ecriture_droits) et document_fichier_lisible telle que
-- P0-B-23 l'a posée (20261204_documents_fichiers_orphelins), copiées de leurs
-- fichiers à l'octet près. Rouvre une exposition : les pièces d'achat
-- redeviennent lisibles par toute la maison, la compensation d'un import
-- retire de nouveau la pièce d'un document enregistré, un dossier en cours
-- se complète par une autre personne. Se décide, ne s'automatise pas :
-- seulement sur décision écrite de Jérémy, hors service. Rejouable.
begin;

set local lock_timeout = '3s';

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
$$;

revoke all on function public.document_fichier_lisible(text, text, timestamptz) from public, anon;
grant execute on function public.document_fichier_lisible(text, text, timestamptz) to authenticated, service_role;

commit;
