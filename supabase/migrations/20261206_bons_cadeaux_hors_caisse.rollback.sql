-- Retour arrière de 20261206_bons_cadeaux_hors_caisse.sql (à jouer à la main,
-- jamais par supabase db push). Remet caisse_bon_cadeau_annuler du 20261119
-- (texte repris de 20261119_caisse_bons_cadeaux.sql, section 4.2) et la
-- lecture par le droit caisse seul, retire les RPC hors caisse, les helpers,
-- les index, les contraintes et les trois colonnes du registre.
-- Refuse de tourner s'il existe un mouvement hors caisse : les bons vendus ou
-- débités hors caisse perdraient leur trace (soldes déjà débités). Sortir le
-- registre d'abord et décider avec Jérémy.
begin;

do $garde$
declare
  v_externes boolean := false;
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'caisse_bons_cadeaux_mouvements' and column_name = 'externe') then
    execute 'select exists (select 1 from public.caisse_bons_cadeaux_mouvements where externe)' into v_externes;
  end if;
  if v_externes then
    raise exception 'REFUS : des mouvements hors caisse existent, le retour arriere effacerait leur trace';
  end if;
end $garde$;

drop function if exists public.bon_cadeau_annuler_utilisation(uuid, text);
drop function if exists public.bon_cadeau_utiliser_hors_caisse(uuid, numeric, text);
drop function if exists public.bon_cadeau_vendre_hors_caisse(text, numeric, text, text, text, date, text);

-- Lecture : le droit caisse de l'appelant (20261119_caisse_bons_cadeaux_gardes.sql).
drop policy if exists caisse_bons_cadeaux_select on public.caisse_bons_cadeaux;
create policy caisse_bons_cadeaux_select on public.caisse_bons_cadeaux
  for select to authenticated
  using (public.caisse_tpe_lecteur(etablissement_id));

drop policy if exists caisse_bons_cadeaux_mouvements_select on public.caisse_bons_cadeaux_mouvements;
create policy caisse_bons_cadeaux_mouvements_select on public.caisse_bons_cadeaux_mouvements
  for select to authenticated
  using (public.caisse_tpe_lecteur(etablissement_id));

drop function if exists public.bons_cadeaux_lecteur(text);
drop function if exists public.bons_cadeaux_hors_caisse(text);
drop function if exists public.bons_cadeaux_peut_utiliser(text);

-- caisse_bon_cadeau_annuler du 20261119 (section 4.2).
create or replace function public.caisse_bon_cadeau_annuler(
  p_bon_id  uuid,
  p_motif   text,
  p_moyen   text default null,
  p_libelle text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     text := auth.uid()::text;
  v_role    text;
  v_bon     public.caisse_bons_cadeaux%rowtype;
  v_vente   public.caisse_bons_cadeaux_mouvements%rowtype;
  v_motif   text := btrim(coalesce(p_motif, ''));
  v_moyen   text;
  v_libelle text;
  v_jour    date;
begin
  select * into v_bon from public.caisse_bons_cadeaux where id = p_bon_id for update;
  if not found then
    raise exception 'caisse: bon cadeau introuvable';
  end if;
  v_role := public.caisse_role_actif(v_bon.etablissement_id);
  if v_role is null or not (v_role = any(array['consultant', 'patron'])) then
    raise exception 'caisse: acces refuse' using errcode = '42501';
  end if;
  if char_length(v_motif) < 3 or char_length(v_motif) > 300 then
    raise exception 'caisse: motif invalide (3 a 300 caracteres)';
  end if;
  if v_bon.statut = 'annule' then
    raise exception 'caisse: bon cadeau deja annule';
  end if;
  if v_bon.solde <> v_bon.montant_initial
     or exists (select 1 from public.caisse_bons_cadeaux_mouvements m
                 where m.bon_id = v_bon.id and m.genre = 'utilisation') then
    raise exception 'caisse: bon cadeau deja utilise, il ne s''annule plus';
  end if;

  select * into v_vente from public.caisse_bons_cadeaux_mouvements m
   where m.bon_id = v_bon.id and m.genre = 'emission' order by m.created_at limit 1;
  v_moyen := coalesce(p_moyen, v_vente.moyen, 'especes');
  v_libelle := case when p_moyen is null then v_vente.libelle else nullif(btrim(coalesce(p_libelle, '')), '') end;
  if v_moyen not in ('especes', 'carte', 'autre') then
    raise exception 'caisse: moyen de paiement inconnu';
  end if;
  if char_length(coalesce(v_libelle, '')) > 40 then
    raise exception 'caisse: nom du moyen de paiement trop long';
  end if;

  v_jour := public.caisse_bon_cadeau_jour(v_bon.etablissement_id);

  update public.caisse_bons_cadeaux
     set statut = 'annule', solde = 0, annule_par = v_uid, annule_at = now(), annule_motif = v_motif
   where id = v_bon.id
  returning * into v_bon;

  insert into public.caisse_bons_cadeaux_mouvements
    (bon_id, etablissement_id, genre, montant, moyen, libelle, jour_exploitation, detail, par)
  values
    (v_bon.id, v_bon.etablissement_id, 'annulation', v_bon.montant_initial, v_moyen, v_libelle, v_jour, v_motif, v_uid);

  return to_jsonb(v_bon);
end;
$$;

revoke all on function public.caisse_bon_cadeau_annuler(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.caisse_bon_cadeau_annuler(uuid, text, text, text) to authenticated;

drop index if exists public.idx_caisse_bons_mvt_etab_cree;
drop index if exists public.uq_caisse_bons_mvt_origine;
alter table public.caisse_bons_cadeaux_mouvements
  drop constraint if exists caisse_bons_mvt_origine,
  drop constraint if exists caisse_bons_mvt_externe,
  drop constraint if exists caisse_bons_mvt_ref_externe;
alter table public.caisse_bons_cadeaux_mouvements
  drop column if exists origine_id,
  drop column if exists ref_externe,
  drop column if exists externe;

commit;
