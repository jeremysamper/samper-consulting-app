-- ============================================================================
-- Retour arrière de 20261210b_demandes_en_ligne_suivi.sql
-- Ordre : d'abord republier spa-mailer à l'état du commit 6baeed31 (v18, qui
-- appelle demande_en_ligne_admettre), puis jouer
-- 20261210c_demandes_en_ligne_purge_et_veille.rollback.sql, ensuite seulement
-- ce fichier. Dans l'autre ordre, spa-mailer v19 échoue à chaque demande
-- (fonction absente) et la purge de la nuit échoue.
-- La garde refuse tant que la tâche de purge ou une règle de veille existe,
-- quand demande_en_ligne_admettre manque ou a changé (v18 n'aurait plus de
-- quoi compter), et quand une fonction de ce fichier ne porte plus le corps
-- de 20261210b (une migration plus récente l'a changée). Les empreintes
-- ignorent les retours chariot.
-- Les colonnes nature, issue et conclue_at sont retirées : les issues notées
-- sont perdues. Le fichier porte begin et commit : le jouer tel quel.
-- ============================================================================

begin;

do $garde$
declare
  v text;
begin
  if exists (select 1 from cron.job where jobname = 'demandes-en-ligne-purge')
     or exists (select 1 from public.alert_rules where rule_type = 'demandes_en_ligne') then
    raise exception 'Retour arrière refusé : jouer d''abord 20261210c_demandes_en_ligne_purge_et_veille.rollback.sql.';
  end if;

  select md5(replace(p.prosrc, E'\r', '')) into v from pg_proc p
   where p.oid = to_regprocedure('public.demande_en_ligne_admettre(text, text, text, integer, integer, integer, integer)');
  if v is distinct from '2b84eaa9afe62f72d1da7cb8d3cb7c99' then
    raise exception 'Retour arrière refusé : demande_en_ligne_admettre absente ou changée (md5 %), spa-mailer v18 ne pourrait plus compter.', coalesce(v, 'absente');
  end if;

  select md5(replace(p.prosrc, E'\r', '')) into v from pg_proc p
   where p.oid = to_regprocedure('public.demande_en_ligne_inscrire(text, text, text, text, integer, integer, integer, integer, integer, integer)');
  if v is not null and v <> 'b1da62a0710b1b83985b1fc22d96e8d9' then
    raise exception 'Retour arrière refusé : demande_en_ligne_inscrire a changé depuis 20261210b (md5 %).', v;
  end if;

  select md5(replace(p.prosrc, E'\r', '')) into v from pg_proc p
   where p.oid = to_regprocedure('public.demande_en_ligne_conclure(bigint, text)');
  if v is not null and v <> 'db6f80c91733db8bb3dcd99d50032187' then
    raise exception 'Retour arrière refusé : demande_en_ligne_conclure a changé depuis 20261210b (md5 %).', v;
  end if;

  select md5(replace(p.prosrc, E'\r', '')) into v from pg_proc p
   where p.oid = to_regprocedure('public.demandes_en_ligne_purger()');
  if v is not null and v <> 'fa8c786bf3e60cf624ee58ea64f8fce6' then
    raise exception 'Retour arrière refusé : demandes_en_ligne_purger a changé depuis 20261210b (md5 %).', v;
  end if;
end $garde$;

drop function if exists public.demandes_en_ligne_purger();
drop function if exists public.demande_en_ligne_conclure(bigint, text);
drop function if exists public.demande_en_ligne_inscrire(text, text, text, text, integer, integer, integer, integer, integer, integer);

alter table public.spa_demandes_en_ligne
  drop column if exists conclue_at,
  drop column if exists issue,
  drop column if exists nature;

commit;
