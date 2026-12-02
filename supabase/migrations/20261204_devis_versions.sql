-- =============================================================================
-- Devis Groupes et Mariages, lot 5a : versions des devis (écrite le 02.12.2026)
--
--   groupe_devis_versions   une ligne par version figée d'un devis : à l'envoi
--                           et à l'acceptation. Écrite par déclencheur
--                           seulement ; lue avec le droit factures_groupes,
--                           comme groupe_devis.
--   groupe_devis            + version_courante : le numéro que l'écran montre
--                           et que le PDF imprime (« DEV-2026-0012, version 3 »).
--   groupe_devis_versionner déclencheur SECURITY DEFINER qui fige les versions
--                           et tient version_courante.
--
-- Invariant : version_courante = numéro de la dernière version figée si le
-- contenu, les lignes et le total du devis lui sont égaux, sinon ce numéro plus
-- un (la version en préparation), et 1 s'il n'existe aucune version.
--
-- Quand une version se fige :
--   envoi        statut passé à envoye depuis brouillon ou refuse, ou nouvel
--                envoye_le sur un devis déjà envoyé (renvoi) ; rien si le devis
--                est égal à sa dernière version (pas de doublon).
--   acceptation  statut passé à accepte : la dernière version égale au devis
--                passe en accepte (sans ligne neuve) ; sinon une version neuve
--                accepte.
--   rien         au refus, à la réouverture d'un devis accepté (accepte vers
--                envoye), à toute autre écriture.
--
-- Mécanique : groupe_devis_garde (trg_groupe_devis_10_garde) pose le total.
-- Le déclencheur BEFORE trg_groupe_devis_30_version passe après elle (ordre
-- alphabétique des déclencheurs d'un même moment) et avant
-- trg_groupe_devis_updated_at : il lit le total posé, fige la version et pose
-- version_courante sur la ligne même. Un déclencheur AFTER devrait réécrire le
-- devis par un second UPDATE, que la garde refuse sur un devis accepté
-- (version_courante hors de ses colonnes libres) : il faudrait alors modifier
-- la garde. À l'insertion, la version 1 d'un devis créé envoyé ou accepté
-- s'écrit après (trg_groupe_devis_90_version_apres) : la clé étrangère exige
-- la ligne du devis.
--
-- Ajout seul (expand) : le front déployé ne lit ni la table ni la colonne, et
-- groupe_devis_garde n'est pas modifiée. Idempotente (jouée deux fois à
-- l'essai à blanc ; la reprise ne double rien et ne remet pas
-- version_courante à 1). Retour arrière : 20261204_devis_versions.rollback.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Table des versions et colonne version_courante
-- -----------------------------------------------------------------------------
create table if not exists public.groupe_devis_versions (
  id                text          primary key default (gen_random_uuid())::text,
  devis_id          text          not null references public.groupe_devis(id) on delete cascade,
  etablissement_id  text          not null,
  version           integer       not null check (version >= 1),
  statut            text          not null check (statut in ('envoye', 'accepte')),
  numero            text,
  contenu           jsonb,
  lignes            jsonb         not null,
  total             numeric(12,2) not null,
  cree_le           timestamptz   not null default now(),
  cree_par          text,
  constraint groupe_devis_versions_devis_version_unique unique (devis_id, version)
);

-- Défaut constant : ajout sans réécriture de la table, 1 pour chaque devis
-- existant. Jamais remis à 1 par un rejeu.
alter table public.groupe_devis add column if not exists version_courante integer not null default 1;

-- -----------------------------------------------------------------------------
-- 2. Index. L'index unique (devis_id, version) sert la clé étrangère et la
--    lecture de la dernière version d'un devis (devis_id en tête) ; un second
--    index sur devis_id seul ferait double emploi.
-- -----------------------------------------------------------------------------
create index if not exists idx_groupe_devis_versions_etab on public.groupe_devis_versions(etablissement_id);

-- -----------------------------------------------------------------------------
-- 3. Droits : lecture seule pour les comptes connectés qui ont le droit
--    factures_groupes, même écriture que la policy select de groupe_devis.
--    Aucune policy d'écriture. Les droits par défaut de la plateforme sont
--    retirés : sans cela anon et authenticated garderaient INSERT, UPDATE,
--    DELETE et TRUNCATE au niveau des privilèges, et la RLS ne couvre pas
--    TRUNCATE.
-- -----------------------------------------------------------------------------
alter table public.groupe_devis_versions enable row level security;

revoke all on table public.groupe_devis_versions from public, anon, authenticated;
revoke insert, update, delete, truncate on table public.groupe_devis_versions from anon, authenticated;
grant select on table public.groupe_devis_versions to authenticated;

drop policy if exists groupe_devis_versions_select on public.groupe_devis_versions;
create policy groupe_devis_versions_select on public.groupe_devis_versions
  for select to authenticated
  using (user_can_access_etab(etablissement_id) and user_peut_gerer('factures_groupes', array['consultant', 'patron']));

-- -----------------------------------------------------------------------------
-- 4. Déclencheur des versions. SECURITY DEFINER : il écrit une table que
--    l'appelant ne peut pas écrire. Il ne réécrit jamais groupe_devis (pas
--    d'UPDATE, donc pas de récursion ni de second passage par la garde).
--    Égalité au sens de jsonb (ordre des clés libre) ; contenu nul possible
--    (devis v1), d'où is not distinct from.
-- -----------------------------------------------------------------------------
create or replace function public.groupe_devis_versionner()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_der    public.groupe_devis_versions%rowtype;
  v_existe boolean;
  v_egal   boolean;
  v_envoi  boolean;
begin
  -- Après l'insertion : un devis créé déjà envoyé ou accepté reçoit sa
  -- version 1, égale au devis (version_courante est déjà 1).
  if tg_when = 'AFTER' then
    if new.statut in ('envoye', 'accepte') then
      insert into public.groupe_devis_versions
        (devis_id, etablissement_id, version, statut, numero, contenu, lignes, total, cree_par)
      values
        (new.id, new.etablissement_id, 1, new.statut, new.numero, new.contenu, new.lignes, new.total,
         (select auth.uid())::text);
    end if;
    return null;
  end if;

  -- Avant l'insertion : aucune version encore. Une valeur envoyée par le
  -- client n'est jamais gardée.
  if tg_op = 'INSERT' then
    new.version_courante := 1;
    return new;
  end if;

  -- Avant la mise à jour, après groupe_devis_garde : new.total est le sien.
  select * into v_der
    from public.groupe_devis_versions
   where devis_id = new.id
   order by version desc
   limit 1;
  v_existe := found;
  v_egal := v_existe
            and v_der.contenu is not distinct from new.contenu
            and v_der.lignes is not distinct from new.lignes
            and v_der.total is not distinct from new.total;

  if new.statut = 'accepte' and old.statut is distinct from 'accepte' then
    -- Acceptation.
    if v_egal then
      if v_der.statut = 'envoye' then
        update public.groupe_devis_versions set statut = 'accepte' where id = v_der.id;
      end if;
    else
      insert into public.groupe_devis_versions
        (devis_id, etablissement_id, version, statut, numero, contenu, lignes, total, cree_par)
      values
        (new.id, new.etablissement_id, coalesce(v_der.version, 0) + 1, 'accepte', new.numero,
         new.contenu, new.lignes, new.total, (select auth.uid())::text);
      v_der.version := coalesce(v_der.version, 0) + 1;
      v_existe := true;
      v_egal := true;
    end if;
  else
    -- Envoi : premier envoi (depuis brouillon ou refuse) ou renvoi (nouvel
    -- envoye_le sur un devis déjà envoyé). La réouverture d'un devis accepté
    -- (old.statut accepte) n'en est pas un.
    v_envoi := new.statut = 'envoye'
               and (old.statut in ('brouillon', 'refuse')
                    or (old.statut = 'envoye'
                        and new.envoye_le is not null
                        and new.envoye_le is distinct from old.envoye_le));
    if v_envoi and not v_egal then
      insert into public.groupe_devis_versions
        (devis_id, etablissement_id, version, statut, numero, contenu, lignes, total, cree_par)
      values
        (new.id, new.etablissement_id, coalesce(v_der.version, 0) + 1, 'envoye', new.numero,
         new.contenu, new.lignes, new.total, (select auth.uid())::text);
      v_der.version := coalesce(v_der.version, 0) + 1;
      v_existe := true;
      v_egal := true;
    end if;
  end if;

  new.version_courante := case
    when not v_existe then 1
    when v_egal then v_der.version
    else v_der.version + 1
  end;
  return new;
end;
$$;

-- Fonction de déclencheur : personne ne l'appelle directement.
revoke all on function public.groupe_devis_versionner() from public, anon, authenticated;

create or replace trigger trg_groupe_devis_30_version
  before insert or update on public.groupe_devis
  for each row execute function public.groupe_devis_versionner();
create or replace trigger trg_groupe_devis_90_version_apres
  after insert on public.groupe_devis
  for each row execute function public.groupe_devis_versionner();

-- -----------------------------------------------------------------------------
-- 5. Reprise de l'existant : chaque devis envoyé ou accepté sans version
--    reçoit sa version 1 (son statut, son contenu, ses lignes, son total).
--    Aucun devis n'est réécrit : les déclencheurs ne passent pas, aucun total
--    ne change. Un rejeu ne touche que les devis encore sans version.
-- -----------------------------------------------------------------------------
insert into public.groupe_devis_versions
  (devis_id, etablissement_id, version, statut, numero, contenu, lignes, total, cree_le, cree_par)
select d.id, d.etablissement_id, 1, d.statut, d.numero, d.contenu, d.lignes, d.total,
       case when d.statut = 'accepte' then coalesce(d.accepte_le, d.envoye_le, d.updated_at)
            else coalesce(d.envoye_le, d.updated_at) end,
       case when d.statut = 'accepte' then d.accepte_par end
  from public.groupe_devis d
 where d.statut in ('envoye', 'accepte')
   and not exists (select 1 from public.groupe_devis_versions v where v.devis_id = d.id)
on conflict (devis_id, version) do nothing;

-- -----------------------------------------------------------------------------
-- 6. Commentaires
-- -----------------------------------------------------------------------------
comment on table public.groupe_devis_versions is
  'Versions figées des devis de groupes (lot 5 des devis). Une ligne à chaque envoi qui change le devis et à chaque acceptation qui le change ; une acceptation sans changement passe la dernière version en accepte. Écrite par le déclencheur groupe_devis_versionner seulement ; lue avec le droit factures_groupes.';
comment on column public.groupe_devis_versions.cree_par is
  'Profil qui a figé la version (auth.uid). Nul pour les versions 1 reprises des devis envoyés avant le lot 5 ; accepte_par du devis pour les devis repris acceptés.';
comment on column public.groupe_devis.version_courante is
  'Numéro de version que l''écran montre et que le PDF imprime. Égal à la dernière version figée si le devis lui est égal (contenu, lignes, total), sinon ce numéro plus un (version en préparation) ; 1 sans version. Posé par le déclencheur groupe_devis_versionner : une valeur envoyée par le client n''est jamais gardée.';
