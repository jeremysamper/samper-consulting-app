-- ============================================================================
-- Retour arrière de 20261210c_demandes_en_ligne_purge_et_veille.sql
-- Retire la tâche de purge et les règles de veille (leurs alertes partent
-- avec elles). A jouer avant 20261210b_demandes_en_ligne_suivi.rollback.sql,
-- dont la garde refuse sinon. Se rejoue sans effet.
-- ============================================================================

begin;

select cron.unschedule(j.jobid)
  from cron.job j
 where j.jobname = 'demandes-en-ligne-purge';

delete from public.alert_rules
 where rule_type = 'demandes_en_ligne';

commit;
