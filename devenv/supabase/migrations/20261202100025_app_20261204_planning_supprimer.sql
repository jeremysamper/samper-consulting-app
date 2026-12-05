-- =============================================================================
-- P0-B-E3, E3-05 étape 1 (04.12.2026) : la suppression d'horaires passe par
-- le serveur.
--
-- MIGRATION ADDITIVE. Une fonction neuve ; rien de l'existant n'est modifié,
-- aucune donnée n'est touchée. Elle reprend les fonctions communes de
-- 20261204_planning_operations_atomiques (planning_refus,
-- planning_verifier_acteur) : appliquée après elle.
--
-- Pourquoi : le planning supprime aujourd'hui par l'API (delete sur shifts,
-- policy shifts_delete). Fermer cette écriture directe (étape 2 d'E3-05) est
-- un point d'arrêt distinct, arbitré par ChatGPT puis Jérémy : il demande
-- d'abord un chemin serveur que le nouveau front emprunte. C'est cette
-- fonction. Elle ne ferme rien : la policy shifts_delete reste en place,
-- l'ancien front et l'application historique (/index.html) suppriment comme
-- avant.
--
--   public.planning_supprimer(p_etablissement_id text, p_horaires jsonb)
--     returns jsonb
--   p_horaires : [{ id, maj }] ; maj est la version lue par l'écran
--   (updated_at), facultative.
--
-- Contrôles, tous avant l'écriture :
--   - personne connectée, compte actif, accès à la maison et droit Modifier
--     du planning : même expression que la policy shifts_delete
--     (planning_verifier_acteur ; profil et droits verrouillés en partage
--     jusqu'à la fin) ;
--   - un horaire d'une autre maison suit le chemin d'un horaire absent : il
--     n'est ni verrouillé, ni effacé, et rien ne le distingue d'un horaire
--     déjà effacé. Un horaire déjà effacé ne fait pas échouer la demande :
--     la rejouer n'écrit rien de plus ;
--   - un horaire de la maison dont maj est donné et qui a changé depuis
--     (updated_at relu sous verrou de ligne) fait refuser toute la demande ;
--   - au plus 4000 horaires et 400 000 caractères.
-- Pour le reste, la règle de la policy : un horaire pointé, d'un jour passé
-- ou d'une personne partie se supprime comme aujourd'hui. Aucun refus neuf
-- sans arbitrage.
--
-- Tout ou rien, en une transaction. Concurrence : verrou consultatif de
-- transaction par maison et par jour des horaires effacés (même clé que
-- planning_appliquer, pris dans l'ordre des jours), puis verrou de ligne.
-- Une opération de planning_appliquer qui touche le même jour passe avant ou
-- après, jamais au milieu. Aucun verrou global.
--
-- Codes stables (DETAIL), message en français lu tel quel par l'écran :
--   PLANNING_CONNEXION_REQUISE, PLANNING_NON_AUTORISE (42501)
--   PLANNING_PARAMETRES_INVALIDES (22023)
--   PLANNING_PROPOSITION_TROP_GRANDE (54000)
--   PLANNING_APERCU_PERIME (40001, indice 'modifie')
-- Retour : { supprimes: [ids effacés], ignores: nombre } ; ignores compte
-- les horaires absents ou d'une autre maison, sans les distinguer.
--
-- SECURITY DEFINER, search_path vide, références qualifiées ; exécutable par
-- authenticated seulement (ni public, ni anon, ni service_role).
--
-- Idempotente (create or replace) ; begin et commit dans le fichier ;
-- lock_timeout 3 s. Retour arrière : 20261204_planning_supprimer.rollback.sql.
-- =============================================================================

begin;

set local lock_timeout = '3s';

create or replace function public.planning_supprimer(p_etablissement_id text, p_horaires jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_horaires jsonb := coalesce(p_horaires, '[]'::jsonb);
  v_demandes text[];
  v_ids text[];
  v_d date;
  v_n int;
  v_supprimes jsonb;
begin
  -- 1. Forme des arguments, avant toute lecture.
  if jsonb_typeof(v_horaires) <> 'array' then
    perform public.planning_refus('PLANNING_PARAMETRES_INVALIDES', '22023', 'Cette demande de planning est incomplète.');
  end if;
  if jsonb_array_length(v_horaires) > 4000 or length(v_horaires::text) > 400000 then
    perform public.planning_refus('PLANNING_PROPOSITION_TROP_GRANDE', '54000', 'Cette opération est trop grande : faites-la en plusieurs fois.');
  end if;
  begin
    select count(*) into v_n from jsonb_to_recordset(v_horaires) h(id text, maj timestamptz);
  exception
    when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
      or invalid_parameter_value or data_exception then
      perform public.planning_refus('PLANNING_PARAMETRES_INVALIDES', '22023', 'Cette demande de planning est incomplète.');
  end;
  if exists (select 1 from jsonb_to_recordset(v_horaires) h(id text) where h.id is null)
     or v_n <> (select count(distinct h.id) from jsonb_to_recordset(v_horaires) h(id text)) then
    perform public.planning_refus('PLANNING_PARAMETRES_INVALIDES', '22023', 'Cette demande de planning est incomplète.');
  end if;

  -- 2. Qui appelle.
  perform public.planning_verifier_acteur(p_etablissement_id);

  v_demandes := array(select h.id from jsonb_to_recordset(v_horaires) h(id text));

  -- 3. Verrous : jours des horaires de la maison (consultatifs, dans
  -- l'ordre), puis lignes. Un horaire d'une autre maison ne reçoit aucun
  -- verrou ; un horaire passé dans une autre maison avant son verrou de
  -- ligne sort de la liste (condition relue sur la dernière version).
  for v_d in
    select distinct s.date from public.shifts s
     where s.id = any (v_demandes) and s.etablissement_id = p_etablissement_id
     order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('planning|' || p_etablissement_id || '|' || v_d::text, 0));
  end loop;

  select coalesce(array_agg(x.id order by x.id), '{}'::text[]) into v_ids
    from (select s.id from public.shifts s
           where s.id = any (v_demandes) and s.etablissement_id = p_etablissement_id
           order by s.id for update) x;

  -- 4. Versions : un horaire changé depuis sa lecture refuse tout.
  if exists (select 1 from jsonb_to_recordset(v_horaires) h(id text, maj timestamptz)
               join public.shifts s on s.id = h.id
              where s.id = any (v_ids) and h.maj is not null and s.updated_at is distinct from h.maj) then
    perform public.planning_refus('PLANNING_APERCU_PERIME', '40001', 'Un horaire a changé depuis que vous l''avez ouvert : relisez le planning avant de le supprimer.', 'modifie');
  end if;

  -- 5. Écriture.
  with partis as (
    delete from public.shifts s where s.id = any (v_ids) returning s.id
  )
  select coalesce(jsonb_agg(p.id order by p.id), '[]'::jsonb) into v_supprimes from partis p;

  return jsonb_build_object(
    'supprimes', v_supprimes,
    'ignores', cardinality(v_demandes) - jsonb_array_length(v_supprimes));
end;
$$;

revoke all on function public.planning_supprimer(text, jsonb) from public, anon, service_role;
grant execute on function public.planning_supprimer(text, jsonb) to authenticated;

comment on function public.planning_supprimer(text, jsonb) is
  'P0-B-E3 (E3-05, étape 1) : supprime des horaires d''une maison en une transaction, droits relus, sous verrou ; un horaire absent ou d''une autre maison est ignoré, un horaire changé depuis sa lecture refuse tout. Ne ferme aucune écriture directe.';

commit;
