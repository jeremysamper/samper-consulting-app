-- Retour arrière de 20261205b_achats_documents_droits.sql (P0-B-24-CORRECTIF,
-- étape 1). Rend les quatre policies maison seule de l'instantané du
-- 02.12.2026 et retire la garde de colonnes et le journal des achats. Le
-- défaut 1 (P0-B-24-01) et P0-B-24-03 reviennent : seulement sur décision
-- écrite de Jérémy, hors service. Le journal déjà écrit et les auteurs déjà
-- posés restent. Rejouable.
begin;

set local lock_timeout = '3s';

drop trigger if exists trg_journal_activite on public.achats_documents;
drop trigger if exists achats_documents_garde_colonnes on public.achats_documents;
drop function if exists public.achats_documents_garde_colonnes();

drop policy if exists achats_doc_ins on public.achats_documents;
create policy achats_doc_ins on public.achats_documents for insert
  with check (user_can_access_etab(etablissement_id));
drop policy if exists achats_doc_upd on public.achats_documents;
create policy achats_doc_upd on public.achats_documents for update
  using (user_can_access_etab(etablissement_id))
  with check (user_can_access_etab(etablissement_id));
drop policy if exists achats_doc_del on public.achats_documents;
create policy achats_doc_del on public.achats_documents for delete
  using (user_can_access_etab(etablissement_id));

commit;
