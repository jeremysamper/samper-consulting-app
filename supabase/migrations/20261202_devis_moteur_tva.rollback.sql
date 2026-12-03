-- Retour arrière de 20261202_devis_moteur_tva.sql.
--
-- Perd le contenu riche des devis v2 saisis depuis : leurs lignes plates et
-- leur total restent, et l'ancien front sait les relire et les modifier.
-- Exporter d'abord les devis dont contenu n'est pas nul si des données réelles
-- existent :
--   select id, numero, contenu from public.groupe_devis where contenu is not null;
--
-- Ordre imposé : la garde reprend d'abord son corps de
-- 20261123_groupes_devis_factures.sql (sans contenu), sinon chaque écriture
-- d'un devis lirait une colonne disparue.

create or replace function public.groupe_devis_garde()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_libres text[] := array['groupe_evenement_id', 'notes', 'envoye_le', 'statut', 'accepte_le',
                           'accepte_par', 'refuse_le', 'updated_at'];
begin
  if tg_op = 'INSERT' then
    new.numero := null;
    -- L'auteur est l'appelant, jamais une valeur envoyée par le client
    -- (sans session : service role, la valeur fournie reste).
    new.created_by := coalesce((select auth.uid())::text, new.created_by);
    new.created_at := now();
    new.accepte_le := case when new.statut = 'accepte' then now() else null end;
    new.accepte_par := case when new.statut = 'accepte' then (select auth.uid())::text else null end;
    new.envoye_le := case when new.statut in ('envoye', 'accepte') then now() else null end;
    new.refuse_le := case when new.statut = 'refuse' then now() else null end;
  else
    if new.etablissement_id is distinct from old.etablissement_id
       or new.numero is distinct from old.numero
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'Numéro, établissement et auteur d''un devis ne se modifient pas'
        using errcode = '42501';
    end if;

    if old.statut = 'accepte' and new.statut = 'accepte'
       and (to_jsonb(new) - v_libres - 'total') is distinct from (to_jsonb(old) - v_libres - 'total') then
      raise exception 'Devis accepté : son contenu est figé (rouvrir le devis pour le changer)'
        using errcode = '42501';
    end if;

    if old.statut = 'accepte' and new.statut <> 'accepte'
       and exists (select 1 from public.groupe_factures f
                   where f.devis_id = old.id and f.statut in ('prevue', 'emise')) then
      raise exception 'Ce devis a déjà des factures : il reste accepté'
        using errcode = '42501';
    end if;

    if new.statut is distinct from old.statut then
      if new.statut = 'accepte' then
        new.accepte_le := now();
        new.accepte_par := (select auth.uid())::text;
      elsif new.statut = 'envoye' then
        new.envoye_le := coalesce(new.envoye_le, now());
      elsif new.statut = 'refuse' then
        new.refuse_le := now();
      end if;
      if new.statut <> 'accepte' then
        new.accepte_le := null;
        new.accepte_par := null;
      end if;
      if new.statut <> 'refuse' then
        new.refuse_le := null;
      end if;
    end if;
  end if;

  -- Un groupe relié appartient au même établissement.
  if new.groupe_evenement_id is not null
     and (tg_op = 'INSERT' or new.groupe_evenement_id is distinct from old.groupe_evenement_id)
     and not exists (select 1 from public.groupe_evenements g
                     where g.id = new.groupe_evenement_id and g.etablissement_id = new.etablissement_id) then
    raise exception 'Groupe introuvable dans cet établissement' using errcode = '42501';
  end if;

  new.total := public.groupe_lignes_total(new.lignes);
  return new;
end;
$$;

alter table public.groupe_devis drop constraint if exists groupe_devis_contenu_objet;
alter table public.groupe_devis drop column if exists contenu;

drop table if exists public.tva_taux;
