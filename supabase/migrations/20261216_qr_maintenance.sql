-- ============================================================================
-- QR permanents : mode maintenance d'un lien
--
-- Demande de Jérémy du 16.12.2026 (relayée à 08 h 55) : un mode activable et
-- désactivable « en cours de maintenance », qui affiche « en cours de
-- maintenance » sur la page au lieu de suivre le lien. Contrat M-1 à M-5,
-- partagé avec le front (lot 1b).
--
-- M-1 qr_liens.maintenance, par lien, pour toutes les maisons, faux par défaut.
-- M-2 qr_resoudre garde ses quatre arguments. Après le test « inactif », qui
--     garde la priorité, un lien en maintenance rend {"statut":"maintenance"},
--     avec « site » seulement s'il est connu. Aucun passage compté.
-- M-3 L'historique porte maintenance dans avant et apres ; un changement de
--     ce seul champ écrit une ligne « modification ».
-- M-4 Droits inchangés : la politique qr_liens_update (consultant et patron de
--     la maison) couvre la colonne ; le droit UPDATE d'authenticated est donné
--     sur la table entière.
-- M-5 Élargissement seulement, idempotente : une colonne ajoutée, deux corps
--     remplacés à signature égale (les droits d'exécution restent). Le front en
--     ligne ignore la colonne ; avant le front neuf, aucun lien n'est en
--     maintenance et qr_resoudre rend les mêmes réponses.
--
-- Retour arrière : 20261216_qr_maintenance.rollback.sql.
-- ============================================================================

alter table public.qr_liens
  add column if not exists maintenance boolean not null default false;

comment on column public.qr_liens.maintenance is
  'Mode maintenance du lien : vrai, la page publique affiche « en cours de maintenance » au lieu de suivre la cible ; aucun passage compté. Changé par le consultant ou le patron de la maison (politique qr_liens_update).';

-- Historique : maintenance s'ajoute aux champs suivis.
create or replace function public.qr_liens_journal()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_avant jsonb;
  v_apres jsonb;
begin
  v_apres := jsonb_build_object('nom', new.nom, 'type_cible', new.type_cible,
                                'cible_url', new.cible_url, 'actif', new.actif,
                                'maintenance', new.maintenance);
  if tg_op = 'UPDATE' then
    v_avant := jsonb_build_object('nom', old.nom, 'type_cible', old.type_cible,
                                  'cible_url', old.cible_url, 'actif', old.actif,
                                  'maintenance', old.maintenance);
    if v_avant = v_apres then
      return null;
    end if;
  end if;
  insert into public.qr_liens_historique (lien_id, etablissement_id, action, avant, apres, par)
  values (new.id, new.etablissement_id,
          case when tg_op = 'INSERT' then 'creation' else 'modification' end,
          v_avant, v_apres, auth.uid()::text);
  return null;
end;
$function$;

-- Résolution : le statut « maintenance » vient après « inactif ».
create or replace function public.qr_resoudre(
  p_espace  text,
  p_code    text,
  p_compter boolean default true,
  p_source  text default 'qr'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_espace text := lower(p_espace);
  v_code   text := lower(p_code);
  v_etab   text;
  v_site   text;
  v_actif  boolean;
  v_lien   public.qr_liens%rowtype;
begin
  if p_source is null or p_source not in ('qr', 'carte') then
    raise exception 'Source de passage inconnue' using errcode = '22023';
  end if;

  if not public.qr_mot_valide(v_espace) or not public.qr_mot_valide(v_code) then
    return jsonb_build_object('statut', 'introuvable');
  end if;

  select e.etablissement_id, e.site_officiel, coalesce(et.actif, true)
    into v_etab, v_site, v_actif
    from public.espaces_publics e
    join public.etablissements et on et.id = e.etablissement_id
   where e.espace = v_espace;
  if v_etab is null then
    return jsonb_build_object('statut', 'introuvable');
  end if;

  select l.* into v_lien
    from public.qr_liens l
   where l.etablissement_id = v_etab and l.code = v_code;
  if v_lien.id is null then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'introuvable', 'site', v_site));
  end if;

  if not v_lien.actif or not v_actif or v_lien.type_cible <> 'url' or v_lien.cible_url is null then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'inactif', 'site', v_site));
  end if;

  if v_lien.maintenance then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'maintenance', 'site', v_site));
  end if;

  if coalesce(p_compter, false) then
    insert into public.qr_passages as p (lien_id, etablissement_id, jour, source, nombre)
    values (v_lien.id, v_etab, public.qr_jour_zurich(now()), p_source, 1)
    on conflict (lien_id, etablissement_id, jour, source)
    do update set nombre = p.nombre + 1;
  end if;

  return jsonb_build_object('statut', 'ok', 'cible', v_lien.cible_url);
end;
$function$;

comment on function public.qr_resoudre(text, text, boolean, text) is
  'Résolution d''un lien permanent jouanet.com/q/<espace>/<code>, seule fonction exécutable par anon. Rend {statut: ok, cible} | {statut: inactif, site?} | {statut: maintenance, site?} | {statut: introuvable, site?}. Compte le passage (lien, jour de Zurich, source qr|carte) quand p_compter est vrai et le statut ok. Appel par POST.';
