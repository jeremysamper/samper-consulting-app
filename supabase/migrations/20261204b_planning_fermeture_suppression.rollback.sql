-- =============================================================================
-- Retour arrière de 20261204b_planning_fermeture_suppression.sql (P0-B-E3,
-- E3-05 étape 2, option a2).
--
-- Rend le droit DELETE de authenticated sur public.shifts. La policy
-- shifts_delete, restée en place, s'applique de nouveau telle quelle ; les
-- droits de la table reviennent à l'identique (relacl comparé octet pour
-- octet sur la base locale). Aucune donnée n'est touchée.
--
-- Garde (OPT-RETOUR-A2, décision D-QA-9 ; QALD-2, décision L-D-2 du Lead,
-- revue 9187a65c) : refus tant que la garde de chevauchement
-- (20261204c_planning_garde_chevauchement, déclencheurs
-- trg_shifts_verif_chevauchement_ins et trg_shifts_verif_chevauchement_maj) ou
-- B-02A (20261203_horaires_affectation_garde, déclencheur
-- trg_shifts_verif_affectation) sont posées, même éteintes. Le refus
-- (PLANNING_FERMETURE_RETOUR_REFUSE) nomme ce qui reste à retirer ; rien n'est
-- fait. Rendre DELETE avant leur retrait ferait perdre une semaine à un
-- ancien client qui efface puis recrée.
--
-- Ordre : retour de 20261204c_planning_garde_chevauchement, puis retour de
-- 20261203_horaires_affectation_garde, puis ce fichier ; sur décision écrite,
-- hors service, jamais avec un Instant Rollback.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
declare
  v_garde boolean;
  v_b02a boolean;
  v_restent text[] := array[]::text[];
  v_retours text[] := array[]::text[];
begin
  select exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.shifts'::regclass and not t.tgisinternal
                    and t.tgname in ('trg_shifts_verif_chevauchement_ins', 'trg_shifts_verif_chevauchement_maj'))
    into v_garde;
  select exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.shifts'::regclass and not t.tgisinternal
                    and t.tgname = 'trg_shifts_verif_affectation')
    into v_b02a;
  if v_garde then
    v_restent := v_restent || 'la garde de chevauchement'::text;
    v_retours := v_retours || '20261204c_planning_garde_chevauchement.rollback.sql'::text;
  end if;
  if v_b02a then
    v_restent := v_restent || 'B-02A'::text;
    v_retours := v_retours || '20261203_horaires_affectation_garde.rollback.sql'::text;
  end if;
  if cardinality(v_restent) > 0 then
    raise exception using errcode = '55000',
      message = 'PLANNING_FERMETURE_RETOUR_REFUSE : le droit DELETE sur public.shifts ne revient pas tant que restent posées : '
        || array_to_string(v_restent, ' et ') || '. Jouer d''abord, dans cet ordre : ' || array_to_string(v_retours, ', puis ') || ' ; rien n''est fait.',
      detail = 'PLANNING_FERMETURE_RETOUR_REFUSE',
      hint = 'Ordre des retours arrière : 20261204c_planning_garde_chevauchement, puis 20261203_horaires_affectation_garde, puis ce fichier ; sur décision écrite, hors service, jamais avec un Instant Rollback.';
  end if;
end
$garde$;

grant delete on table public.shifts to authenticated;

commit;
