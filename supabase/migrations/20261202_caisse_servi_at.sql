-- ============================================================================
-- Caisse : heure de la confirmation « Servi », et avis « plats prêts » soldés
-- à la clôture du ticket (02.12.2026).
--
-- APPLIQUÉE en production le 02.12.2026 à 23:18 (historique 20261202221835,
-- nom caisse_servi_at), hors service, avant le front. Aucun essai sur la base
-- de production, même dans une transaction annulée (décision du 02.12.2026).
-- Essai joué le 02.12.2026 sur une base jetable sans réseau chargée du schéma
-- de la prod :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261202_caisse_servi_at.sql \
--     supabase/migrations/20261202_caisse_servi_at.sql supabase/migrations/20261202_caisse_servi_at.rollback.sql
-- 33 tests sur 33 (rejeu, inverse puis nouvelle application, parcours caisse
-- et KDS sous les rôles serveur, cuisinier et patron). Puis application hors
-- service, AVANT le front de la branche feat/caisse-service-sans-servi : la
-- famille « Préparation et service » des Statistiques lit servi_at et
-- échouerait sans la colonne.
--
--   caisse_lignes.servi_at : posée par la base quand une ligne passe à
--     'servi' (geste facultatif de la salle), retirée quand elle repasse à
--     'envoye', inchangée sinon. Jamais par l'API : ce que l'appelant écrit
--     est ignoré, sans erreur (même forme que envoye_par, 20261112). Aucune
--     reprise de l'historique : une ligne servie avant ce fichier garde
--     servi_at null, sa durée prêt vers servi reste inconnue. Rien d'autre ne
--     la pose : ni la clôture du ticket, ni la réclamation d'une suite, ni
--     l'ouverture d'une table, ni un avis lu, ni un délai.
--   trg_caisse_ticket_cloture_avis : à la clôture définitive d'un ticket
--     (ouvert vers encaisse ou annule), ses avis encore a_envoyer passent à
--     annule. L'Edge Function notifications les écartait déjà à l'envoi
--     (ticket relu, platsPrets.js) ; la file ne garde plus d'avis vivant pour
--     un ticket clos. Aucune heure de service n'est écrite.
--
-- Rejeu : un double appel de kds_bump_item ne change pas bump_status, donc ni
-- pret_at ni avis (trg_kds_item_pret_caisse ne joue qu'au changement) ; un
-- passage à prêt arrivé après la clôture n'écrit rien (kds_item_pret_caisse
-- n'écrit que sur un ticket ouvert). Ce fichier ne touche à aucun des deux.
--
-- Additive : rien de ce que lit le front déployé ne change (ses select sont
-- explicites ; une lecture en '*' reçoit une colonne de plus). Aucune fonction
-- de service de la caisse ou du KDS n'est réécrite.
-- Inverse : 20261202_caisse_servi_at.rollback.sql
-- ============================================================================

set local lock_timeout = '3s';

-- ----------------------------------------------------------------------------
-- 1. caisse_lignes.servi_at
-- ----------------------------------------------------------------------------
alter table public.caisse_lignes
  add column if not exists servi_at timestamptz;

comment on column public.caisse_lignes.servi_at is
  'Heure de la confirmation « Servi » par la salle (facultative). Posée par trg_caisse_ligne_servi_at au passage a servi, retirée au retour a envoye, jamais par l''API. Null : pas de confirmation, ou confirmation d''avant le 02.12.2026.';

-- Aucune lecture ici : SECURITY INVOKER suffit. Une affectation ne lève pas :
-- l'écriture de la caisse ne peut pas échouer à cause de ce déclencheur.
create or replace function public.caisse_ligne_servi_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.servi_at := null;
  elsif new.statut = 'servi' and old.statut is distinct from 'servi' then
    new.servi_at := clock_timestamp();
  elsif new.statut is distinct from 'servi' then
    new.servi_at := null;
  else
    new.servi_at := old.servi_at;
  end if;
  return new;
end;
$$;

revoke all on function public.caisse_ligne_servi_at() from public, anon, authenticated;

drop trigger if exists trg_caisse_ligne_servi_at on public.caisse_lignes;
create trigger trg_caisse_ligne_servi_at
  before insert or update on public.caisse_lignes
  for each row execute function public.caisse_ligne_servi_at();

comment on function public.caisse_ligne_servi_at() is
  'Caisse : pose caisse_lignes.servi_at au passage a servi, la retire au retour a envoye, la fige ailleurs ; ignore ce que l''appelant ecrit. Ne leve jamais.';

-- ----------------------------------------------------------------------------
-- 2. Clôture du ticket : ses avis encore à envoyer sont annulés
-- ----------------------------------------------------------------------------
-- SECURITY DEFINER : caisse_prets_avis n'a aucun droit pour anon et
-- authenticated (20261112). La clôture ne doit jamais échouer pour cela.
create or replace function public.caisse_ticket_cloture_avis()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set lock_timeout = '300ms'
as $$
begin
  begin
    update public.caisse_prets_avis
       set etat = 'annule', traite_at = clock_timestamp()
     where ticket_id = new.id
       and etat = 'a_envoyer';
  exception when others then
    raise warning 'caisse_ticket_cloture_avis: avis du ticket % laisses tels quels : %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function public.caisse_ticket_cloture_avis() from public, anon, authenticated;

drop trigger if exists trg_caisse_ticket_cloture_avis on public.caisse_tickets;
create trigger trg_caisse_ticket_cloture_avis
  after update of statut on public.caisse_tickets
  for each row
  when (old.statut = 'ouvert' and new.statut in ('encaisse', 'annule'))
  execute function public.caisse_ticket_cloture_avis();

comment on function public.caisse_ticket_cloture_avis() is
  'Caisse : a la cloture definitive d''un ticket, ses avis plats prets encore a_envoyer passent a annule. N''ecrit aucune heure de service. Ne leve jamais.';
