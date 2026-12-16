-- Retour arrière de 20261216_qr_maintenance.sql : les deux corps reprennent
-- ceux de 20261216_qr_permanents.sql (recopiés de ce fichier), puis la colonne
-- part. À jouer après le retour du front à une version qui ne lit plus
-- qr_liens.maintenance ni le statut « maintenance ». Les lignes d'historique
-- écrites entre-temps gardent la clé maintenance dans avant et apres.
-- Idempotent.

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
                                'cible_url', new.cible_url, 'actif', new.actif);
  if tg_op = 'UPDATE' then
    v_avant := jsonb_build_object('nom', old.nom, 'type_cible', old.type_cible,
                                  'cible_url', old.cible_url, 'actif', old.actif);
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
  'Résolution d''un lien permanent jouanet.com/q/<espace>/<code>, seule fonction exécutable par anon. Rend {statut: ok, cible} | {statut: inactif, site?} | {statut: introuvable, site?}. Compte le passage (lien, jour de Zurich, source qr|carte) quand p_compter est vrai et le statut ok. Appel par POST.';

alter table public.qr_liens drop column if exists maintenance;
