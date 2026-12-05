-- Liste blanche des appels pg_net, base locale seulement (lot P0-A.1, ticket 04).
--
-- pg_net envoie depuis le conteneur Postgres toute requête inscrite dans
-- net.http_request_queue (net.http_post, http_get, http_delete). Le schéma de
-- référence ne vise plus que le simulacre, mais une fonction pourrait recevoir
-- une adresse à l'exécution. Ce déclencheur refuse, avant tout départ et
-- avant toute résolution DNS, toute adresse qui n'est pas exactement celle du
-- simulacre local (http://host.docker.internal:54399/...). Refus = exception :
-- l'appelant qui la rattrape (les deux notifications le font) écrit un
-- avertissement et continue, rien ne part.
--
-- Fail-closed : schéma, hôte et port exacts, aucune information d'identité
-- (@), aucun antislash, aucun espace ni caractère de contrôle. Une adresse en
-- majuscules ou en https est refusée aussi.
--
-- Placé dans le schéma devenv (propre à la base locale, écarté de la
-- comparaison de structure). Inexistant en production : ce fichier ne se joue
-- que par la CLI avec --workdir devenv.

create schema if not exists devenv;
revoke all on schema devenv from public, anon, authenticated;

create or replace function devenv.pg_net_liste_blanche()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_prefixe constant text := 'http://host.docker.internal:54399/';
begin
  if left(new.url, length(v_prefixe)) = v_prefixe
     and substr(new.url, length(v_prefixe) + 1) ~ '^[A-Za-z0-9/_.~%-]*([?][A-Za-z0-9=&_.~%-]*)?$' then
    return new;
  end if;
  raise exception 'devenv : appel pg_net refusé vers « % » (seul le simulacre local http://host.docker.internal:54399/ est permis)', left(new.url, 200)
    using errcode = 'P0001', hint = 'liste_blanche_pg_net';
end;
$$;

revoke all on function devenv.pg_net_liste_blanche() from public, anon, authenticated;

comment on function devenv.pg_net_liste_blanche() is
  'Base locale (devenv) : refuse toute requête pg_net qui ne vise pas le simulacre http://host.docker.internal:54399/.';

drop trigger if exists pg_net_liste_blanche on net.http_request_queue;
create trigger pg_net_liste_blanche
  before insert or update of url on net.http_request_queue
  for each row execute function devenv.pg_net_liste_blanche();
