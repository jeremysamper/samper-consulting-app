-- ============================================================================
-- Messages privés : entre personnes d'un même établissement (26.12.2026)
--
-- Demande de Jérémy : seules les personnes d'un même établissement s'écrivent,
-- et une personne masquée ne se voit pas dans Messages.
--
-- Avant : pm_insert acceptait tout compte actif que l'expéditeur pouvait lire
-- (profiles_read : un établissement en commun, ou tous pour le consultant). Une
-- personne masquée dans le Planning (planning_masques) ou à la connexion
-- (connexion_masques) recevait donc encore des messages.
--
-- Règle : deux personnes s'écrivent quand elles ont en commun au moins un
-- établissement ouvert (actif) où ni l'une ni l'autre n'est masquée. Elle vaut
-- dans les deux sens et pour tous les rôles, consultant compris.
--
-- Objets :
--   messagerie_relations(moi)       interne : qui voit qui, et par quels
--                                   établissements. Aucun droit d'appel.
--   messagerie_contacts()           la liste de l'écran Messages.
--   messagerie_non_lus()            le compteur, sans les messages d'une
--                                   personne que l'écran ne montre pas.
--   messagerie_peut_ecrire(autre)   la garde de pm_insert.
--
-- Une conversation déjà commencée avec quelqu'un qui a quitté l'établissement
-- ou dont le compte est fermé reste lisible, sans réponse possible
-- (ouvert = false). Avec une personne masquée, elle ne s'affiche plus ; elle
-- revient quand la personne est de nouveau affichée. Rien n'est effacé.
--
-- Inchangé : pm_select, pm_update_read et pm_delete (chacun garde la lecture de
-- ses propres messages), les fils d'équipe (canaux_messages), et
-- remplacement_message, qui écrit au nom du Planning dans un établissement
-- commun par construction.
--
-- Compatible avec le front en ligne : aucune ligne ne change, l'envoi à une
-- personne masquée est refusé. À appliquer AVANT le front, qui lit
-- messagerie_contacts() et messagerie_non_lus().
-- Idempotente et rejouable.
-- Retour : 20261226c_messagerie_meme_etablissement.rollback.sql.
-- Essais : jamais en production ; supabase/essais/messagerie-etablissement/.
-- Appliquée en production le 26.12.2026, avant le front.
-- ============================================================================

do $pre$
begin
  if to_regclass('public.planning_masques') is null or to_regclass('public.connexion_masques') is null then
    raise exception 'messages privés : planning_masques (20261005) et connexion_masques (20261224) sont attendues';
  end if;
  if not exists (select 1 from pg_catalog.pg_policies
                  where schemaname = 'public' and tablename = 'private_messages' and policyname = 'pm_insert') then
    raise exception 'messages privés : la politique pm_insert est attendue';
  end if;
end
$pre$;

-- ── 1. Qui voit qui ─────────────────────────────────────────────────────────
create or replace function public.messagerie_relations(p_moi text)
returns table (user_id text, etablissements text[], ouvert boolean)
language sql
stable
security definer
set search_path = ''
as $fn$
  with miens as (
    -- Mes établissements ouverts, et si j'y suis masqué.
    select e.id as etab,
           exists (select 1 from public.planning_masques pm where pm.etablissement_id = e.id and pm.user_id = moi.id)
           or exists (select 1 from public.connexion_masques cm where cm.etablissement_id = e.id and cm.user_id = moi.id) as masque
      from public.profiles moi
      join public.etablissements e on e.id = any(moi.etablissement_ids)
     where moi.id = p_moi
       and moi.actif is not false
       and e.actif is not false
  ),
  communs as (
    -- Chaque personne rattachée à l'un d'eux, avec les mêmes deux questions.
    select p.id, p.actif is not false as actif, m.etab, m.masque as moi_masque,
           exists (select 1 from public.planning_masques pm where pm.etablissement_id = m.etab and pm.user_id = p.id)
           or exists (select 1 from public.connexion_masques cm where cm.etablissement_id = m.etab and cm.user_id = p.id) as masque
      from miens m
      join public.profiles p on m.etab = any(p.etablissement_ids)
     where p.id <> p_moi
  ),
  ouverts as (
    select c.id, array_agg(c.etab order by c.etab) as etabs
      from communs c
     where c.actif and not c.masque and not c.moi_masque
     group by c.id
  ),
  correspondants as (
    select distinct case when pm.sender_id = p_moi then pm.recipient_id else pm.sender_id end as id
      from public.private_messages pm
     where (pm.sender_id = p_moi or pm.recipient_id = p_moi)
       and exists (select 1 from public.profiles moi where moi.id = p_moi and moi.actif is not false)
  )
  select o.id, o.etabs, true
    from ouverts o
  union all
  -- Conversation commencée, plus d'échange possible : à relire seulement.
  select x.id,
         coalesce((select array_agg(c.etab order by c.etab) from communs c where c.id = x.id), array[]::text[]),
         false
    from correspondants x
   where x.id <> p_moi
     and not exists (select 1 from ouverts o where o.id = x.id)
     and not exists (select 1 from communs c where c.id = x.id and c.masque);
$fn$;

revoke all on function public.messagerie_relations(text) from public, anon, authenticated, service_role;
comment on function public.messagerie_relations(text) is
  'Messages privés : les personnes que p_moi voit dans Messages, leurs établissements en commun, et si elles peuvent s''écrire (ouvert). Une personne masquée (planning_masques, connexion_masques) n''y figure pas. Interne : lue par messagerie_contacts, messagerie_non_lus et messagerie_peut_ecrire.';

-- ── 2. Liste de l'écran ─────────────────────────────────────────────────────
create or replace function public.messagerie_contacts()
returns table (user_id text, prenom text, nom text, role text, etablissements text[], ouvert boolean)
language sql
stable
security definer
set search_path = ''
as $fn$
  select r.user_id, p.prenom, p.nom, p.role, r.etablissements, r.ouvert
    from public.messagerie_relations((select auth.uid())::text) r
    join public.profiles p on p.id = r.user_id
   order by lower(p.prenom), lower(p.nom), r.user_id;
$fn$;

revoke all on function public.messagerie_contacts() from public, anon, service_role;
grant execute on function public.messagerie_contacts() to authenticated;
comment on function public.messagerie_contacts() is
  'Messages privés : les personnes à montrer à l''appelant, avec leur nom, leur rôle et les établissements en commun. ouvert = false : conversation à relire, sans réponse possible. SECURITY DEFINER : connexion_masques n''est lisible par personne. Advisor 0029 attendu.';

-- ── 3. Compteur des non-lus ─────────────────────────────────────────────────
create or replace function public.messagerie_non_lus()
returns integer
language sql
stable
security definer
set search_path = ''
as $fn$
  select count(*)::integer
    from public.private_messages pm
    join public.messagerie_relations((select auth.uid())::text) r on r.user_id = pm.sender_id
   where pm.recipient_id = (select auth.uid())::text
     and pm.read_at is null;
$fn$;

revoke all on function public.messagerie_non_lus() from public, anon, service_role;
grant execute on function public.messagerie_non_lus() to authenticated;
comment on function public.messagerie_non_lus() is
  'Messages privés : messages non lus de l''appelant, venus des personnes que messagerie_contacts() lui montre. Advisor 0029 attendu.';

-- ── 4. Garde de l'envoi ─────────────────────────────────────────────────────
create or replace function public.messagerie_peut_ecrire(p_destinataire text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (
    select 1 from public.messagerie_relations((select auth.uid())::text) r
     where r.user_id = p_destinataire and r.ouvert
  );
$fn$;

revoke all on function public.messagerie_peut_ecrire(text) from public, anon, service_role;
grant execute on function public.messagerie_peut_ecrire(text) to authenticated;
comment on function public.messagerie_peut_ecrire(text) is
  'Garde de pm_insert : vrai si l''appelant et le destinataire ont en commun un établissement ouvert où ni l''un ni l''autre n''est masqué. Ne répond que pour l''appelant. Advisor 0029 attendu.';

-- Avant (26.12.2026), WITH CHECK :
--   sender_id = (select auth.uid())::text and recipient_id <> sender_id
--   and (select current_user_role()) <> ''
--   and exists (select 1 from profiles r where r.id = private_messages.recipient_id
--               and r.actif is not false)
alter policy pm_insert on public.private_messages
  with check (
    sender_id = (select auth.uid())::text
    and recipient_id <> sender_id
    and (select public.current_user_role()) <> ''
    and public.messagerie_peut_ecrire(recipient_id)
  );
