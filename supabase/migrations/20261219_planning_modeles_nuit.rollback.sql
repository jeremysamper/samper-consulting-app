-- Retour arrière de 20261219_planning_modeles_nuit.sql :
-- planning_modeles_remplacer refuse de nouveau une fin avant le début.
-- Les modèles de nuit déjà enregistrés restent en base et se posent toujours.
-- Mais tant qu'il en reste un, la fenêtre des modèles ne peut plus
-- enregistrer la liste de l'établissement (le serveur la refuse en entier) :
-- retirer d'abord ces modèles dans la fenêtre, ou garder la migration.
-- Empreinte md5(pg_get_functiondef) attendue après le retour arrière :
-- 7a21dab46ff5109753f72c24d2136cef (celle d'avant la pose).
-- Idempotent : relancé, il trouve l'ancienne règle et ne change rien.

begin;

do $migration$
declare
  v_regle_avant constant text := 'or (s ->> ''fin'') = (s ->> ''debut'')';
  v_regle_apres constant text := 'or (s ->> ''fin'') <= (s ->> ''debut'')';
  v_note_avant constant text := '-- Chaque créneau : heures HH:MM, fin différente du début (une fin avant le début tombe le lendemain), pause entière positive.';
  v_note_apres constant text := '-- Chaque créneau : heures HH:MM, fin après début, pause entière positive.';
  v_oid oid;
  v_def text;
begin
  select p.oid into strict v_oid
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'planning_modeles_remplacer';
  v_def := pg_get_functiondef(v_oid);

  -- Relance : l'ancienne règle est en place, rien à faire.
  if position(v_regle_apres in v_def) > 0 and position(v_regle_avant in v_def) = 0 then
    return;
  end if;

  if (length(v_def) - length(replace(v_def, v_regle_avant, ''))) / length(v_regle_avant) <> 1
     or (length(v_def) - length(replace(v_def, v_note_avant, ''))) / length(v_note_avant) <> 1 then
    raise exception 'planning_modeles_nuit (retour): définition de planning_modeles_remplacer inattendue, rien n''est changé';
  end if;

  execute replace(replace(v_def, v_regle_avant, v_regle_apres), v_note_avant, v_note_apres);
end
$migration$;

commit;
