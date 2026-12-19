-- Modèles d'horaires de nuit (19.12.2026). Un créneau de modèle peut finir
-- après minuit (22:00 à 02:00), comme un horaire saisi à la main : la durée
-- (dureeHoraire.js) et le chevauchement (chevauche, planningModeles.js) le
-- lisent déjà comme le lendemain. Seule planning_modeles_remplacer refusait
-- encore une fin avant le début. Une fin égale au début reste refusée : le
-- créneau ne durerait rien.
--
-- La fonction est réécrite à partir de sa définition en base
-- (pg_get_functiondef), comme dans 20261127_roles_hotel_droits.sql : le droit
-- de la gouvernante reçu ce jour-là est gardé. CREATE OR REPLACE garde le
-- propriétaire, SECURITY INVOKER et les droits d'exécution.
-- Empreinte md5(pg_get_functiondef) lue le 19.12.2026 avant la pose :
-- 7a21dab46ff5109753f72c24d2136cef ; attendue après la pose (même réécriture
-- rejouée en Node sur une copie exacte de la définition) :
-- 0d03f929a5c43a8e0caa50a64d8b3af6.
--
-- Élargissement seul : le front déployé ne propose jamais de fin avant le
-- début, il continue de marcher. À poser avant le front qui l'accepte
-- (ModelesModal.jsx).
-- Idempotente : relancée, elle trouve la nouvelle règle et ne change rien.
-- Retour arrière : 20261219_planning_modeles_nuit.rollback.sql.

begin;

do $migration$
declare
  v_regle_avant constant text := 'or (s ->> ''fin'') <= (s ->> ''debut'')';
  v_regle_apres constant text := 'or (s ->> ''fin'') = (s ->> ''debut'')';
  v_note_avant constant text := '-- Chaque créneau : heures HH:MM, fin après début, pause entière positive.';
  v_note_apres constant text := '-- Chaque créneau : heures HH:MM, fin différente du début (une fin avant le début tombe le lendemain), pause entière positive.';
  v_oid oid;
  v_def text;
begin
  select p.oid into strict v_oid
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'planning_modeles_remplacer';
  v_def := pg_get_functiondef(v_oid);

  -- Relance : la nouvelle règle est en place, rien à faire.
  if position(v_regle_apres in v_def) > 0 and position(v_regle_avant in v_def) = 0 then
    return;
  end if;

  -- Première pose : chaque texte remplacé se trouve une fois et une seule,
  -- sinon la définition n'est pas celle qu'on attend et rien ne change.
  if (length(v_def) - length(replace(v_def, v_regle_avant, ''))) / length(v_regle_avant) <> 1
     or (length(v_def) - length(replace(v_def, v_note_avant, ''))) / length(v_note_avant) <> 1 then
    raise exception 'planning_modeles_nuit: définition de planning_modeles_remplacer inattendue, rien n''est changé';
  end if;

  execute replace(replace(v_def, v_regle_avant, v_regle_apres), v_note_avant, v_note_apres);
end
$migration$;

commit;
