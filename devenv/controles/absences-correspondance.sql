-- Contrôle de correspondance entre public.absences et public.absences_motifs
-- (P0-B-03, identités ; QA-B7 de B1-QA). Lecture seule, agrégats seuls : aucun
-- motif, aucune personne, aucune date ne sort. Prêt pour un contrôle planifié
-- (pg_cron ou relevé manuel), sur décision de Jérémy ; en production, seulement
-- sur son accord écrit (gouvernance, Production). Attendu : quatre zéros.
--
-- Joué en local par devenv/tests/absences-concurrence-motif.test.mjs, qui
-- vérifie aussi qu'il voit un désalignement posé exprès.
select
  count(*) filter (where m.absence_id is null)                                         as absence_sans_ligne_confidentielle,
  count(*) filter (where a.id is null)                                                 as ligne_confidentielle_sans_absence,
  count(*) filter (where a.id is not null and m.absence_id is not null
                     and a.etablissement_id is distinct from m.etablissement_id)       as maison_differente,
  count(*) filter (where a.id is not null and m.absence_id is not null
                     and a.user_id is distinct from m.user_id)                         as personne_differente
from public.absences a
full join public.absences_motifs m on m.absence_id = a.id;
