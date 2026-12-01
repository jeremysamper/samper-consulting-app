-- =============================================================================
-- Devis Groupes et Mariages, lot 1 : moteur et TVA (écrite le 01.12.2026)
--
--   tva_taux            taux de TVA datés, communs à tous les établissements.
--                       Lus par tout compte connecté ; écrits par migration
--                       seulement (aucune policy d'écriture, droits retirés).
--                       Un changement de taux = une ligne de plus, aucun code.
--                       Lus côté front par src/services/tva.js (listerTaux).
--   groupe_devis        + contenu jsonb : le devis riche (v2, plan du
--                       01.12.2026, 2.2). Nul pour les devis d'aujourd'hui.
--                       Les lignes plates restent la projection du contenu et
--                       la seule chose que la base totalise.
--   groupe_devis_garde  + refus d'un ancien bundle : modifier les lignes d'un
--                       devis v2 sans écrire son contenu est refusé (42501).
--                       Un devis accepté fige déjà contenu comme toute colonne
--                       hors liste libre (to_jsonb(new) - v_libres - 'total').
--
-- Ajout seul (expand) : le front déployé ne lit ni tva_taux ni contenu, et
-- contenu reste nul tant qu'aucun écran ne l'écrit, donc la garde neuve ne
-- refuse rien aujourd'hui. Idempotente (jouée deux fois à l'essai à blanc).
-- Retour arrière : 20261202_devis_moteur_tva.rollback.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Table des taux
-- -----------------------------------------------------------------------------
create table if not exists public.tva_taux (
  id           text          primary key default gen_random_uuid()::text,
  pays         text          not null check (pays ~ '^[A-Z]{2}$'),
  code         text          not null,
  libelle      text          not null,
  taux         numeric(5,2)  not null check (taux >= 0 and taux < 100),
  nature       text          not null check (nature in ('imposable', 'exonere', 'exclu')),
  valable_du   date          not null,
  valable_au   date          check (valable_au is null or valable_au >= valable_du),
  unique (code, valable_du)
);

-- -----------------------------------------------------------------------------
-- 2. Droits : lecture par tout compte connecté, aucune écriture par l'API.
--    La RLS refuse déjà toute écriture faute de policy ; le retrait des droits
--    ferme aussi TRUNCATE, que la RLS ne couvre pas. anon ne lit rien.
-- -----------------------------------------------------------------------------
alter table public.tva_taux enable row level security;

revoke all on table public.tva_taux from anon, authenticated;
grant select on table public.tva_taux to authenticated;

drop policy if exists tva_taux_select on public.tva_taux;
create policy tva_taux_select on public.tva_taux
  for select to authenticated
  using (true);

-- -----------------------------------------------------------------------------
-- 3. Taux suisses de départ. Une ligne déjà présente n'est jamais réécrite :
--    un rejeu ne défait pas une correction faite depuis.
-- -----------------------------------------------------------------------------
insert into public.tva_taux (pays, code, libelle, taux, nature, valable_du, valable_au) values
  ('CH', 'CH-NORMAL',      'Taux normal',               7.70, 'imposable', '2018-01-01', '2023-12-31'),
  ('CH', 'CH-NORMAL',      'Taux normal',               8.10, 'imposable', '2024-01-01', null),
  ('CH', 'CH-REDUIT',      'Taux réduit',               2.50, 'imposable', '2018-01-01', '2023-12-31'),
  ('CH', 'CH-REDUIT',      'Taux réduit',               2.60, 'imposable', '2024-01-01', null),
  ('CH', 'CH-HEBERGEMENT', 'Taux spécial hébergement',  3.70, 'imposable', '2018-01-01', '2023-12-31'),
  ('CH', 'CH-HEBERGEMENT', 'Taux spécial hébergement',  3.80, 'imposable', '2024-01-01', null),
  ('CH', 'CH-EXONERE',     'Exonéré',                   0.00, 'exonere',   '2018-01-01', null),
  ('CH', 'CH-EXCLU',       'Exclu du champ de la TVA',  0.00, 'exclu',     '2018-01-01', null)
on conflict (code, valable_du) do nothing;

-- -----------------------------------------------------------------------------
-- 4. Contenu riche d'un devis. Nullable et sans défaut : un défaut '{}' ferait
--    de chaque devis d'aujourd'hui un devis v2, et la garde ci-dessous
--    refuserait alors leur modification par le front déployé.
-- -----------------------------------------------------------------------------
alter table public.groupe_devis add column if not exists contenu jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.groupe_devis'::regclass and conname = 'groupe_devis_contenu_objet'
  ) then
    alter table public.groupe_devis
      add constraint groupe_devis_contenu_objet
      check (contenu is null or jsonb_typeof(contenu) = 'object');
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Garde des devis (droits de l'appelant). Corps lu dans pg_proc le
--    01.12.2026 à 21:51 UTC (md5 a9714578, identique à
--    20261123_groupes_devis_factures.sql), plus le refus de l'ancien bundle,
--    placé après le contrôle du devis accepté et avant le calcul du total.
--    Le message est celui que l'ancien front affiche tel quel.
-- -----------------------------------------------------------------------------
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

    -- Lot 1 des devis (01.12.2026) : un devis v2 (contenu non nul) ne voit
    -- pas ses lignes changer sans son contenu. Un ancien bundle, qui ne connaît
    -- que lignes, reçoit ce refus au lieu de désaccorder les lignes du contenu.
    -- Envoyer, accepter, refuser, relier à un groupe, annoter : permis.
    -- Opérateurs sûrs face à NULL (is [not] distinct from) : pas de garde muette.
    if tg_op = 'UPDATE'
       and old.contenu is not null
       and new.lignes is distinct from old.lignes
       and new.contenu is not distinct from old.contenu then
      raise exception 'Mettez l''app à jour pour modifier ce devis' using errcode = '42501';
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

-- -----------------------------------------------------------------------------
-- 6. Commentaires
-- -----------------------------------------------------------------------------
comment on table public.tva_taux is
  'Taux de TVA datés, communs à tous les établissements. Lecture par tout compte connecté, écriture par migration. Un taux se résout à la date de la prestation puis se fige dans la ligne du devis (tvaTaux).';
comment on column public.tva_taux.nature is
  'imposable, exonere (0 %, mention « exonéré ») ou exclu (0 %, hors du champ de la TVA). Les deux natures à 0 % n''impriment pas la même mention.';
comment on column public.groupe_devis.contenu is
  'Devis riche v2 (blocs, variantes, options, convives). Nul = devis v1 fait de lignes seules. Les lignes plates en sont la projection et restent seules totalisées. Garde : un devis v2 ne voit pas ses lignes changer sans son contenu.';
