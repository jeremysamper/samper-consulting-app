-- ============================================================================
-- Notes de frais, photos verrouillées (18.12.2026), suite de
-- 20261218_notes_de_frais (revue de sécurité du commit 64bcdb0d).
--
-- 1. Une note ne pointe que vers une photo que son auteur vient d'envoyer :
--    rangée sous l'établissement de la note, déposée par l'appelant, et
--    attachée à une seule note. Sans cela, un employé pouvait faire pointer
--    sa note vers le ticket d'un autre ; la direction, en corrigeant ou en
--    supprimant la note, aurait retiré la photo de l'autre note.
-- 2. Le ticket d'une note traitée reste : sans le droit « gérer », on ne
--    supprime plus sa propre photo une fois la note traitée (pièce
--    justificative de la comptabilité).
--
-- Table encore vide à l'application, front pas encore en production :
-- aucune donnée ni aucun écran en service n'est touché. Rejouable.
-- Retour arrière : 20261218_notes_de_frais.rollback.sql (retire le tout).
-- ============================================================================

-- Une photo, une note.
create unique index if not exists notes_frais_photo_path_unique
  on public.notes_frais (photo_path) where photo_path is not null;

create or replace function public.notes_frais_avant_ecriture()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $f$
declare
  v_uid text := (select auth.uid())::text;
begin
  if tg_op = 'INSERT' then
    new.cree_par := coalesce(v_uid, new.cree_par);
    new.cree_le := now();
    if new.statut = 'traite' then
      new.traite_par := v_uid;
      new.traite_le := now();
    else
      new.traite_par := null;
      new.traite_le := null;
    end if;
  else
    new.etablissement_id := old.etablissement_id;
    new.cree_par := old.cree_par;
    new.cree_le := old.cree_le;
    if new.statut is distinct from old.statut then
      if new.statut = 'traite' then
        new.traite_par := v_uid;
        new.traite_le := now();
      else
        new.traite_par := null;
        new.traite_le := null;
      end if;
    else
      new.traite_par := old.traite_par;
      new.traite_le := old.traite_le;
    end if;
  end if;

  -- Photo neuve ou changée : sous l'établissement de la note, déposée par
  -- l'appelant. Le service (sans utilisateur) n'est pas concerné.
  if new.photo_path is not null
     and v_uid is not null
     and (tg_op = 'INSERT' or new.photo_path is distinct from old.photo_path) then
    if split_part(new.photo_path, '/', 1) is distinct from new.etablissement_id
       or not exists (
         select 1 from storage.objects o
          where o.bucket_id = 'notes-frais'
            and o.name = new.photo_path
            and o.owner_id = v_uid
       ) then
      raise exception 'notes_frais_photo_refusee' using errcode = '42501';
    end if;
  end if;

  new.modifie_le := now();
  return new;
end;
$f$;

comment on function public.notes_frais_avant_ecriture() is
  'Notes de frais : auteur, heures et traitement posés par le serveur ; établissement et auteur figés ; photo déposée par l''appelant sous l''établissement de la note.';

-- Suppression d'une photo sans le droit « gérer » : la sienne, tant qu'aucune
-- note traitée ne s'y rattache.
alter policy notes_frais_storage_delete on storage.objects
  using (
    bucket_id = 'notes-frais'
    and public.user_can_access_etab(split_part(name, '/', 1))
    and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
    and (
      coalesce((select public.user_peut_gerer('notes_frais', array['consultant', 'patron'])), false)
      or (
        owner_id = (select auth.uid())::text
        and not exists (
          select 1 from public.notes_frais n
           where n.photo_path = storage.objects.name
             and n.statut = 'traite'
        )
      )
    )
  );

-- Vérification (lecture seule, après application) :
--   select indexname from pg_indexes where indexname = 'notes_frais_photo_path_unique';
--   select pg_get_expr(polqual, polrelid) from pg_policy where polname = 'notes_frais_storage_delete';
--   select prosrc like '%notes_frais_photo_refusee%' from pg_proc where proname = 'notes_frais_avant_ecriture';
