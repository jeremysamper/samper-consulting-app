-- Retour arrière de 20261205_rh_remplacement.sql (à jouer à la main, jamais par
-- supabase db push).
--
-- Retire les cinq RPC, les six fonctions internes, les deux tables (et leurs
-- policies, index et entrées de la publication temps réel avec elles).
--
-- Ce que le retour arrière ne défait pas : les horaires déjà passés au
-- remplaçant par remplacement_valider restent à son nom (c'est le planning
-- réel), et les messages internes envoyés restent dans la messagerie.
--
-- Refuse de tourner s'il existe une demande validée : son historique (qui
-- était prévu, qui a remplacé, qui a validé) disparaîtrait avec la table.
-- Sortir d'abord les demandes en JSON (select * from remplacement_demandes,
-- puis remplacement_propositions) et décider avec Jérémy. Les demandes
-- ouvertes, acceptées ou annulées ne bloquent pas : elles n'ont rien changé au
-- planning.
--
-- Rejouable : sans les tables, il ne fait rien.

begin;

set local lock_timeout = '3s';

do $garde$
declare
  v_validees bigint := 0;
begin
  if to_regclass('public.remplacement_demandes') is not null then
    execute 'select count(*) from public.remplacement_demandes where statut = ''validee''' into v_validees;
  end if;
  if v_validees > 0 then
    raise exception 'REFUS : % demande(s) de remplacement validée(s), leur historique serait effacé. Les sortir en JSON et décider avec Jérémy.', v_validees;
  end if;
end $garde$;

drop function if exists public.remplacement_annuler(uuid);
drop function if exists public.remplacement_valider(uuid);
drop function if exists public.remplacement_repondre(uuid, boolean);
drop function if exists public.remplacement_proposer(text, text[], text);
drop function if exists public.remplacement_candidats(text);
drop function if exists public.remplacement_evaluer(text, text);
drop function if exists public.remplacement_message(text, text, text);
drop function if exists public.remplacement_creneau(date, time, time);
drop function if exists public.remplacement_nom(text);
drop function if exists public.remplacement_garde_chef(text);
drop function if exists public.remplacement_actif(text);

-- Les deux policies se lisent l'une l'autre (la demande regarde ses
-- propositions, la proposition sa demande) : elles partent avant les tables.
do $policies$
begin
  if to_regclass('public.remplacement_demandes') is not null then
    execute 'drop policy if exists remplacement_demandes_select on public.remplacement_demandes';
  end if;
  if to_regclass('public.remplacement_propositions') is not null then
    execute 'drop policy if exists remplacement_propositions_select on public.remplacement_propositions';
  end if;
end $policies$;

-- La suppression d'une table la retire aussi de la publication supabase_realtime.
drop table if exists public.remplacement_propositions;
drop table if exists public.remplacement_demandes;

commit;
