-- ============================================================================
-- Demandes en ligne : tâche de purge et règles de veille (configuration).
-- A appliquer APRES 20261210b_demandes_en_ligne_suivi.sql (fonction de purge,
-- colonne issue lue par la veille).
--
-- 1. Purge. Tâche pg_cron demandes-en-ligne-purge, chaque nuit à 02 h 23 UTC
--    (03 h 23 ou 04 h 23 à Zurich) : public.demandes_en_ligne_purger(). La
--    première nuit efface toutes les lignes déjà plus vieilles que 30 jours.
--    cron.schedule avec un nom remplace le travail du même nom.
--    A vérifier après la première nuit, une ligne dans cron.job ne prouve
--    aucune exécution :
--      select d.status, d.return_message, d.start_time
--        from cron.job j join cron.job_run_details d on d.jobid = j.jobid
--       where j.jobname = 'demandes-en-ligne-purge'
--       order by d.start_time desc limit 3;
--
-- 2. Veille. Une règle d'alerte demandes_en_ligne (alerts-evaluator, chaque
--    jour à 7 h à Zurich, au consultant) pour chaque maison dont la
--    réservation en ligne (tables ou spa) est ouverte au moment de la
--    migration. Elle signale les demandes des dernières 24 heures restées
--    sans suite : erreur du serveur, ou issue non notée. Une maison qui
--    ouvre la réservation en ligne plus tard reçoit sa règle en rejouant ce
--    fichier (aucun doublon).
--
-- Idempotent : se rejoue sans effet.
-- Retour arrière : 20261210c_demandes_en_ligne_purge_et_veille.rollback.sql.
-- ============================================================================

select cron.schedule(
  'demandes-en-ligne-purge',
  '23 2 * * *',
  $$select public.demandes_en_ligne_purger()$$
);

insert into public.alert_rules
  (etablissement_id, name, description, rule_type, rule_config, severity,
   schedule_type, schedule_time, schedule_days, target_roles, is_active, created_by)
select e.id,
       'Demandes en ligne sans suite',
       'Chaque matin à 7 h : les demandes de réservation en ligne (tables et soins) des dernières 24 heures restées sans suite, sur une erreur du serveur ou sans issue notée.',
       'demandes_en_ligne', '{}'::jsonb, 'warning',
       'daily', time '07:00', null, array['consultant'], true, 'systeme'
  from public.etablissements e
 where (exists (select 1 from public.reservation_en_ligne_parametres r
                 where r.etablissement_id = e.id and r.en_ligne_actif)
        or exists (select 1 from public.spa_parametres s
                    where s.etablissement_id = e.id and s.en_ligne_actif))
   and not exists (select 1 from public.alert_rules a
                    where a.etablissement_id = e.id and a.rule_type = 'demandes_en_ligne');
