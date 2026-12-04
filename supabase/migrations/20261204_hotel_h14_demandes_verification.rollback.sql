-- Inverse de 20261204_hotel_h14_demandes_verification.sql, seulement si aucun
-- front déployé ne lit les colonnes neuves ni le statut a_verifier.
-- Une demande encore « à vérifier » repasse « faite » (son auteur et son
-- heure de fin sont gardés) avant que le check d'avant revienne.
-- Corps des fonctions : ceux de la production du 02.12.2026.

update public.demandes set statut = 'faite' where statut = 'a_verifier';

CREATE OR REPLACE FUNCTION "public"."demandes_avant_ecriture"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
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
    if (select auth.uid()) is not null then
      new.cree_par := (select auth.uid())::text;
    end if;
  else
    -- L'auteur ne se réécrit pas, et ne s'efface que si son profil a disparu.
    if new.cree_par is distinct from old.cree_par and (select auth.uid()) is not null
       and (new.cree_par is not null or exists (select 1 from public.profiles p where p.id = old.cree_par)) then
      new.cree_par := old.cree_par;
    end if;
  end if;
  if tg_op = 'UPDATE' and new.etablissement_id <> old.etablissement_id then
    raise exception 'DEMANDE_ETABLISSEMENT_FIXE: une demande ne change pas d''établissement' using errcode = '23514';
  end if;
  if new.statut = 'faite' and (tg_op = 'INSERT' or old.statut <> 'faite') then
    new.faite_at := coalesce(new.faite_at, now());
    if (select auth.uid()) is not null then
      new.faite_par := (select auth.uid())::text;
    end if;
  elsif tg_op = 'UPDATE' and new.statut = 'faite' then
    -- Déjà faite : qui et quand ne se réécrivent pas, sauf effacement de
    -- l'auteur par la suppression de son profil (on delete set null).
    if not (new.faite_par is null and old.faite_par is not null
            and not exists (select 1 from public.profiles p where p.id = old.faite_par)) then
      new.faite_par := old.faite_par;
    end if;
    new.faite_at := old.faite_at;
  end if;
  if new.statut <> 'faite' then
    new.faite_at := null;
    new.faite_par := null;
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

CREATE OR REPLACE FUNCTION "public"."demandes_journal_ecrire"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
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
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."demande_chambre_suivi"("p_jeton" "text", "p_appareil" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $_$
declare v record; v_appareil text; v_liste jsonb;
begin
  select * into v from public.demandes_qr_chambre_du_jeton(coalesce(p_jeton, ''));
  if not found then return jsonb_build_object('erreur', 'introuvable'); end if;
  v_appareil := lower(btrim(coalesce(p_appareil, '')));
  if v_appareil !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('demandes', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('libelle', x.titre, 'etat', x.etat, 'at', x.at) order by x.at desc), '[]'::jsonb) into v_liste
    from (select d.titre,
                 case d.statut when 'ouverte' then 'recue' when 'en_cours' then 'prise'
                               when 'faite' then 'faite' else 'annulee' end as etat,
                 to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at
        from public.demandes_qr_sources s join public.demandes d on d.id = s.demande_id
       where s.chambre_id = v.chambre_id and s.appareil = v_appareil and s.created_at > now() - interval '24 hours'
       order by s.created_at desc limit 10) x;
  return jsonb_build_object('demandes', v_liste);
end;
$_$;

alter table public.demandes drop constraint if exists demandes_statut_check;
alter table public.demandes add constraint demandes_statut_check check (
  statut in ('ouverte', 'en_cours', 'faite', 'annulee'));
alter table public.demandes drop constraint if exists demandes_categorie_check;
delete from public.demandes_journal where action = 'acceptee';
alter table public.demandes_journal drop constraint if exists demandes_journal_action_check;
alter table public.demandes_journal add constraint demandes_journal_action_check check (
  action in ('creee', 'statut', 'assignation', 'escalade', 'echeance', 'pole'));
drop index if exists public.idx_demandes_acceptee_par;
drop index if exists public.idx_demandes_verifiee_par;
alter table public.demandes
  drop column if exists acceptee_par,
  drop column if exists acceptee_at,
  drop column if exists categorie,
  drop column if exists verification_requise,
  drop column if exists verifiee_par,
  drop column if exists verifiee_at;
