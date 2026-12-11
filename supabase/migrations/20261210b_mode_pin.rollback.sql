-- ============================================================================
-- Retour arrière de 20261210b_mode_pin.sql (mode PIN, lot 8 révisé)
--
-- Ordre (Deployment safety) : d'abord le front qui appelle le mode PIN, puis
-- la fonction connexion-pin (secret PIN_ACTIF éteint, ou fonction retirée),
-- enfin ce fichier. Hors service.
--
-- Effet : les PIN, les codes d'invitation, les postes et le journal des
-- échecs sont effacés ; toutes les tablettes reviennent au mot de passe.
-- Les sessions PIN encore vivantes sont coupées d'abord (confirmées, et
-- sessions « otp » non confirmées ouvertes après une émission). Aucune
-- autre session n'est touchée.
--
-- Gardes : aucun DROP ... CASCADE. Si un objet postérieur dépend d'une de
-- ces tables (vue, politique, clé étrangère d'une autre table), le fichier
-- échoue et rien n'est retiré : relire cet objet avant d'aller plus loin.
-- Idempotent : rejoué sur une base déjà revenue en arrière, il ne fait rien.
-- ============================================================================

-- 1. Couper les sessions PIN encore vivantes, tant que les fonctions existent.
do $retour$
begin
  if to_regprocedure('public.mode_pin_couper(uuid[], timestamptz)') is not null
     and to_regprocedure('public.mode_pin_sessions_a_couper(uuid, text, timestamptz, timestamptz)') is not null then
    perform public.mode_pin_couper(
      array(select public.mode_pin_sessions_a_couper(null, null, null, now())), now());
  end if;
end
$retour$;

-- 2. Tâche de 4 h 05.
select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'mode-pin-purge-4h05';
select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'mode-pin-balayage-5min';

-- 3. RPC du contrat.
drop function if exists public.pin_personnes_maison(text);
drop function if exists public.pin_inviter(text, text);
drop function if exists public.poste_comptes_definir(uuid, text[]);
drop function if exists public.postes_lister(text);
drop function if exists public.poste_revoquer(uuid);
drop function if exists public.poste_renouveler(uuid);
drop function if exists public.poste_verrouiller(text, text);

-- 4. Fonctions de service et d'aide.
drop function if exists public.mode_pin_purger(timestamptz);
drop function if exists public.mode_pin_balayer(timestamptz);
drop function if exists public.mode_pin_changer(text, uuid, text);
drop function if exists public.mode_pin_confirmer(text, uuid, text);
drop function if exists public.mode_pin_inscrire(text, uuid, text, text);
drop function if exists public.mode_pin_inscription(text, text);
drop function if exists public.mode_pin_emettre(uuid);
drop function if exists public.mode_pin_tentative(text, text);
drop function if exists public.mode_pin_personnes(text);
drop function if exists public.mode_pin_couper(uuid[], timestamptz);
drop function if exists public.mode_pin_sessions_a_couper(uuid, text, timestamptz, timestamptz);
drop function if exists public.mode_pin_poste_bloque_jusqu_a(uuid, text, timestamptz);
drop function if exists public.mode_pin_personne_admise(text, text, text[]);
drop function if exists public.mode_pin_peut_inviter(text, text);
drop function if exists public.poste_renommer(uuid, text);
drop function if exists public.mode_pin_direction(text, boolean);
drop function if exists public.mode_pin_session_mot_de_passe(uuid);
drop function if exists public.mode_pin_debut_de_journee(timestamptz);
drop function if exists public.mode_pin_fin_de_journee(timestamptz);

-- 5. Tables (les clés étrangères internes imposent cet ordre).
drop table if exists public.pin_echecs;
drop table if exists public.pin_sessions;
drop table if exists public.pin_invitations;
drop table if exists public.pins;
drop table if exists public.postes_partages;
