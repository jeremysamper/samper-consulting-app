-- =============================================================================
-- P0-B-E3, E3-03 (04.12.2026) : registre de compatibilité des clients.
--
-- MIGRATION ADDITIVE. Une table neuve et une fonction de lecture ; rien de
-- l'existant n'est modifié, aucune donnée n'est touchée.
--
-- Rôle : coordonner les clients honnêtes. Le serveur dit quelles capacités
-- fonctionnelles il attend d'un client, à quel niveau, et quelles opérations
-- sont suspendues pour un client qui ne les a pas. Le client compare cette
-- liste à celle qu'il porte (src/pwa/compatibilite.js) et l'annonce à
-- l'équipe. Passer une capacité au niveau 2 ou 3 se fait par une ligne, sans
-- redéployer le front.
--
-- Ce que le registre ne fait pas : il ne prouve rien et n'autorise rien. Une
-- valeur déclarée par un client se falsifie ; un ancien client sans ce
-- mécanisme ne le lit jamais. Toute protection reste dans les droits et les
-- refus du serveur (option C d'E3-03), opération par opération.
--
-- Niveaux :
--   1 ordinaire : mise à jour proposée, rien n'est suspendu ;
--   2 requise   : les opérations listées sont suspendues sur le client qui
--                 n'a pas la capacité ; le reste continue ;
--   3 critique  : idem, mise à jour présentée en priorité ; le serveur refuse
--                 de son côté l'opération dangereuse.
-- Une table vide : tous les clients sont compatibles, comme aujourd'hui.
--
-- Données : ni appareil, ni personne, ni navigation. Le client ne fait que
-- lire, il n'écrit jamais rien : aucun droit sur la table pour anon ni pour
-- authenticated, aucune policy. Une ligne s'écrit par migration ou par
-- Jérémy en SQL.
--
-- Lecture : public.compatibilite_lire(), accordée à authenticated seulement.
-- La page de connexion n'en a pas besoin : avant la connexion, aucune
-- opération du registre n'est possible. La borne de pointage (anon) ne la lit
-- pas : un pointage n'est jamais suspendu pendant le service.
--
-- Front : il tolère l'absence de la fonction (PGRST202, 42883) et reste alors
-- dans l'état d'aujourd'hui. Il peut donc partir avant la migration.
--
-- Exemple (non exécuté) :
--   insert into public.compatibilite_capacites (capacite, niveau, module, operations, message)
--   values ('planning.suppression.serveur', 2, 'planning', array['planning.supprimer'],
--           'Supprimer un horaire demande la dernière version de l''app.');
--
-- Production : non appliquée. Retour arrière :
-- 20261204_compatibilite_clients.rollback.sql.
-- =============================================================================
begin;
set local lock_timeout = '3s';

create table if not exists public.compatibilite_capacites (
  capacite   text primary key
             check (capacite ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' and char_length(capacite) <= 80),
  niveau     smallint not null default 1 check (niveau in (1, 2, 3)),
  module     text not null check (module ~ '^[a-z][a-z0-9_]*$' and char_length(module) <= 40),
  operations text[] not null default '{}'::text[]
             check (cardinality(operations) <= 20 and array_position(operations, null) is null),
  message    text not null default '' check (char_length(message) <= 280),
  maj_le     timestamptz not null default now()
);

comment on table public.compatibilite_capacites is
  'Registre de compatibilité des clients (P0-B-E3, E3-03) : capacités attendues, niveau 1 à 3, opérations suspendues pour un client qui ne les a pas. Coordination seulement, jamais une autorisation.';

alter table public.compatibilite_capacites enable row level security;
revoke all on table public.compatibilite_capacites from public, anon, authenticated;

create or replace function public.compatibilite_lire()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fonction$
  select pg_catalog.jsonb_build_object(
    'protocole', 1,
    'capacites', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'capacite', c.capacite,
               'niveau', c.niveau,
               'module', c.module,
               'operations', pg_catalog.to_jsonb(c.operations),
               'message', c.message)
             order by c.capacite)
        from public.compatibilite_capacites c), '[]'::jsonb));
$fonction$;

revoke all on function public.compatibilite_lire() from public, anon, service_role;
grant execute on function public.compatibilite_lire() to authenticated;

commit;
