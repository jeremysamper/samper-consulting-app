-- Refonte Hôtel, lot 5, H14 : demandes acceptées et vérifiées
-- (dossier du 04.12.2026, sections 16.4 et 18).
--
-- Expand seul, idempotent. Le front déployé ne lit ni n'écrit les colonnes
-- neuves ; le check élargi accepte toutes les valeurs d'avant.
--
-- 1. Colonnes : acceptee_par, acceptee_at (qui a pris la demande),
--    categorie, verification_requise, verifiee_par, verifiee_at.
-- 2. Statut a_verifier, ajouté au check. Une demande qui demande une
--    vérification ne se clôt pas avant elle : « faite » posée par celui qui
--    a fait le travail la met « à vérifier » (l'ancien front compris) ; la
--    vérification la passe « faite », par une autre personne que celle qui
--    l'a faite, qui a créé la demande ou qui gère les Demandes (ou les
--    Étages pour une demande des étages).
-- 3. demandes_avant_ecriture remplacée : corps d'avant, plus l'auteur et
--    l'heure de la fin gardés à « à vérifier », l'acceptation signée par la
--    base et la vérification.
-- 4. demandes_journal_ecrire remplacée : corps d'avant, plus l'acceptation
--    (action « acceptee », ajoutée au check du journal).
-- 5. demande_chambre_suivi (QR public) : « à vérifier » se lit « prise »
--    pour l'hôte, jamais « annulée ».

set local lock_timeout = '3s';

-- ── 1. Colonnes ────────────────────────────────────────────────────────────
alter table public.demandes
  add column if not exists acceptee_par text,
  add column if not exists acceptee_at timestamptz,
  add column if not exists categorie text,
  add column if not exists verification_requise boolean not null default false,
  add column if not exists verifiee_par text,
  add column if not exists verifiee_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'demandes_categorie_check' and conrelid = 'public.demandes'::regclass) then
    alter table public.demandes add constraint demandes_categorie_check check (
      categorie is null or categorie in ('menage', 'linge', 'minibar', 'technique', 'room_service', 'information', 'autre'));
  end if;
end $$;

-- ── 2. Statut à vérifier ───────────────────────────────────────────────────
alter table public.demandes drop constraint if exists demandes_statut_check;
alter table public.demandes add constraint demandes_statut_check check (
  statut in ('ouverte', 'en_cours', 'a_verifier', 'faite', 'annulee'));

alter table public.demandes_journal drop constraint if exists demandes_journal_action_check;
alter table public.demandes_journal add constraint demandes_journal_action_check check (
  action in ('creee', 'statut', 'assignation', 'escalade', 'echeance', 'pole', 'acceptee'));

create index if not exists idx_demandes_acceptee_par on public.demandes (acceptee_par) where acceptee_par is not null;
create index if not exists idx_demandes_verifiee_par on public.demandes (verifiee_par) where verifiee_par is not null;

comment on column public.demandes.verification_requise is
  'Lot 5 Hôtel (H14) : la demande ne se clôt pas avant sa vérification. « faite » la met à vérifier ; une autre personne que celle qui l''a faite la passe faite.';
comment on column public.demandes.acceptee_par is
  'Lot 5 Hôtel (H14) : personne qui a accepté la demande, posée par la base (jamais au nom d''un autre).';

-- ── 3. Garde d'écriture ────────────────────────────────────────────────────
create or replace function public.demandes_avant_ecriture()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
begin
  if new.chambre_id is not null and not exists (
    select 1 from public.chambres c where c.id = new.chambre_id and c.etablissement_id = new.etablissement_id
  ) then
    raise exception 'CHAMBRE_INCONNUE: la chambre n''appartient pas à cet établissement' using errcode = '23503';
  end if;
  if new.sejour_id is not null and not exists (
    select 1 from public.sejours s where s.id = new.sejour_id and s.etablissement_id = new.etablissement_id
  ) then
    raise exception 'SEJOUR_INCONNU: le séjour n''appartient pas à cet établissement' using errcode = '23503';
  end if;
  -- L'assignation ne se revérifie que quand elle change : une personne partie
  -- de l'établissement ne bloque pas les autres mises à jour de la demande.
  if new.assignee_a is not null and (tg_op = 'INSERT' or new.assignee_a is distinct from old.assignee_a) and not exists (
    select 1 from public.profiles p where p.id = new.assignee_a and new.etablissement_id = any (p.etablissement_ids)
  ) then
    raise exception 'ASSIGNEE_INCONNU: la personne n''appartient pas à cet établissement' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.cree_par := v_uid;
    end if;
  else
    -- L'auteur ne se réécrit pas, et ne s'efface que si son profil a disparu.
    if new.cree_par is distinct from old.cree_par and v_uid is not null
       and (new.cree_par is not null or exists (select 1 from public.profiles p where p.id = old.cree_par)) then
      new.cree_par := old.cree_par;
    end if;
  end if;
  if tg_op = 'UPDATE' and new.etablissement_id <> old.etablissement_id then
    raise exception 'DEMANDE_ETABLISSEMENT_FIXE: une demande ne change pas d''établissement' using errcode = '23514';
  end if;

  -- H14 : la vérification ne se retire pas d'une demande déjà finie, et ne
  -- se retire ailleurs qu'avec le droit Modifier des Demandes.
  if tg_op = 'UPDATE' and v_uid is not null and new.verification_requise is distinct from old.verification_requise then
    if old.statut in ('a_verifier', 'faite') then
      raise exception 'VERIFICATION_FIGEE: la vérification d''une demande finie ne change plus' using errcode = '42501';
    end if;
    if old.verification_requise
       and not public.user_peut_gerer('demandes', array['consultant', 'patron', 'receptionniste']) then
      raise exception 'VERIFICATION_RESERVEE: retirer la vérification demande le droit Modifier des Demandes'
        using errcode = '42501';
    end if;
  end if;

  -- Fin du travail : « à vérifier » et « faite » gardent qui et quand.
  if new.statut in ('a_verifier', 'faite') and (tg_op = 'INSERT' or old.statut not in ('a_verifier', 'faite')) then
    new.faite_at := coalesce(new.faite_at, now());
    if v_uid is not null then
      new.faite_par := v_uid;
    end if;
  elsif tg_op = 'UPDATE' and new.statut in ('a_verifier', 'faite') then
    -- Déjà finie : qui et quand ne se réécrivent pas, sauf effacement de
    -- l'auteur par la suppression de son profil (on delete set null).
    if not (new.faite_par is null and old.faite_par is not null
            and not exists (select 1 from public.profiles p where p.id = old.faite_par)) then
      new.faite_par := old.faite_par;
    end if;
    new.faite_at := old.faite_at;
  end if;
  if new.statut not in ('a_verifier', 'faite') then
    new.faite_at := null;
    new.faite_par := null;
  end if;

  -- Vérification : « faite » d'une demande à vérifier.
  new.verifiee_par := case when tg_op = 'UPDATE' then old.verifiee_par end;
  new.verifiee_at := case when tg_op = 'UPDATE' then old.verifiee_at end;
  if new.verification_requise and new.statut = 'faite' and (tg_op = 'INSERT' or old.statut <> 'faite') then
    if tg_op = 'UPDATE' and old.statut = 'a_verifier' then
      if v_uid is not null then
        if v_uid = new.faite_par then
          raise exception 'VERIFICATION_PAR_EXECUTANT: la vérification revient à une autre personne que celle qui a fait le travail'
            using errcode = '42501';
        end if;
        if not (coalesce(new.cree_par = v_uid, false)
                or public.user_peut_gerer('demandes', array['consultant', 'patron', 'receptionniste'])
                or (new.pole = 'etages'
                    and public.user_peut_gerer('etages', array['consultant', 'patron', 'gouvernante']))) then
          raise exception 'VERIFICATION_RESERVEE: vérifier une demande revient à qui l''a créée ou à qui gère les Demandes'
            using errcode = '42501';
        end if;
      end if;
      new.verifiee_par := v_uid;
      new.verifiee_at := now();
    else
      new.statut := 'a_verifier';
    end if;
  end if;
  if new.statut <> 'faite' then
    new.verifiee_par := null;
    new.verifiee_at := null;
  end if;

  -- Acceptation : signée par la base, jamais au nom d'un autre.
  if tg_op = 'INSERT' then
    if new.acceptee_par is not null then
      new.acceptee_par := v_uid;
      new.acceptee_at := case when v_uid is not null then now() end;
    else
      new.acceptee_at := null;
    end if;
  elsif new.acceptee_par is distinct from old.acceptee_par then
    if new.acceptee_par is not null then
      new.acceptee_par := coalesce(v_uid, new.acceptee_par);
      new.acceptee_at := now();
    else
      new.acceptee_at := null;
    end if;
  else
    new.acceptee_at := old.acceptee_at;
  end if;

  if new.escaladee and (tg_op = 'INSERT' or not old.escaladee) then
    new.escaladee_at := coalesce(new.escaladee_at, now());
  end if;
  if not new.escaladee then
    new.escaladee_at := null;
  end if;
  return new;
end;
$$;

-- ── 4. Journal ─────────────────────────────────────────────────────────────
create or replace function public.demandes_journal_ecrire()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  qui text := (select p.id from public.profiles p where p.id = (select auth.uid())::text);
begin
  if tg_op = 'INSERT' then
    insert into public.demandes_journal (etablissement_id, demande_id, action, detail, par)
    values (new.etablissement_id, new.id, 'creee', new.pole, qui);
    return new;
  end if;
  if new.statut is distinct from old.statut then
    insert into public.demandes_journal (etablissement_id, demande_id, action, detail, par)
    values (new.etablissement_id, new.id, 'statut', new.statut, qui);
  end if;
  if new.assignee_a is distinct from old.assignee_a then
    insert into public.demandes_journal (etablissement_id, demande_id, action, detail, par)
    values (new.etablissement_id, new.id, 'assignation', new.assignee_a, qui);
  end if;
  if new.escaladee is distinct from old.escaladee then
    insert into public.demandes_journal (etablissement_id, demande_id, action, detail, par)
    values (new.etablissement_id, new.id, 'escalade', case when new.escaladee then 'oui' else 'non' end, qui);
  end if;
  if new.echeance is distinct from old.echeance then
    insert into public.demandes_journal (etablissement_id, demande_id, action, detail, par)
    values (new.etablissement_id, new.id, 'echeance', to_char(new.echeance at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), qui);
  end if;
  if new.pole is distinct from old.pole then
    insert into public.demandes_journal (etablissement_id, demande_id, action, detail, par)
    values (new.etablissement_id, new.id, 'pole', new.pole, qui);
  end if;
  if new.acceptee_par is distinct from old.acceptee_par and new.acceptee_par is not null then
    insert into public.demandes_journal (etablissement_id, demande_id, action, detail, par)
    values (new.etablissement_id, new.id, 'acceptee', new.acceptee_par, qui);
  end if;
  return new;
end;
$$;

-- ── 5. Suivi public du QR ──────────────────────────────────────────────────
create or replace function public.demande_chambre_suivi(p_jeton text, p_appareil text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v record;
  v_appareil text;
  v_liste jsonb;
begin
  select * into v from public.demandes_qr_chambre_du_jeton(coalesce(p_jeton, ''));
  if not found then
    return jsonb_build_object('erreur', 'introuvable');
  end if;
  v_appareil := lower(btrim(coalesce(p_appareil, '')));
  if v_appareil !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('demandes', '[]'::jsonb);
  end if;

  -- D11 : les demandes de ce téléphone pour cette chambre, 24 heures, 10 au plus.
  -- H14 : « à vérifier » reste « prise » pour l'hôte.
  select coalesce(jsonb_agg(jsonb_build_object('libelle', x.titre, 'etat', x.etat, 'at', x.at) order by x.at desc), '[]'::jsonb)
    into v_liste
    from (
      select d.titre,
             case d.statut when 'ouverte' then 'recue' when 'en_cours' then 'prise' when 'a_verifier' then 'prise'
                           when 'faite' then 'faite' else 'annulee' end as etat,
             to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at
        from public.demandes_qr_sources s
        join public.demandes d on d.id = s.demande_id
       where s.chambre_id = v.chambre_id
         and s.appareil = v_appareil
         and s.created_at > now() - interval '24 hours'
       order by s.created_at desc
       limit 10
    ) x;

  return jsonb_build_object('demandes', v_liste);
end;
$$;

revoke all on function public.demande_chambre_suivi(text, text) from public, anon, authenticated;
grant execute on function public.demande_chambre_suivi(text, text) to anon, authenticated;
