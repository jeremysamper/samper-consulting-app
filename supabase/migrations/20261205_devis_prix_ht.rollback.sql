-- =============================================================================
-- Retour arrière de 20261205_devis_prix_ht.sql (lot 6a des devis).
--
-- Rend aux deux gardes leur appel à un argument (et retire le contrôle du mode
-- de la garde des factures) sur leur définition vivante, avec les mêmes
-- comptages que la migration, puis retire la fonction à deux modes et les deux
-- colonnes. Refusé tant qu'un devis ou une facture est en mode 'ht' : ses
-- lignes sont hors taxe, et l'ancienne fonction les totaliserait comme des
-- prix TTC à la prochaine écriture. Le front qui écrit prix_mode (lot 6b) se
-- retire d'abord (Instant Rollback de Vercel).
-- Idempotent. Hors service seulement (deux gardes modifiées).
-- =============================================================================

set local lock_timeout = '3s';

do $rollback$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'groupe_devis' and column_name = 'prix_mode') then
    if exists (select 1 from public.groupe_devis where prix_mode <> 'ttc') then
      raise exception 'devis_prix_ht (retour): des devis sont en mode ht, retour refusé';
    end if;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'groupe_factures' and column_name = 'prix_mode') then
    if exists (select 1 from public.groupe_factures where prix_mode <> 'ttc') then
      raise exception 'devis_prix_ht (retour): des factures sont en mode ht, retour refusé';
    end if;
  end if;
end
$rollback$;

-- Garde des devis.
do $rollback$
declare
  c_ancien constant text := 'new.total := public.groupe_lignes_total(new.lignes);';
  c_neuf   constant text := 'new.total := public.groupe_lignes_total(new.lignes, new.prix_mode);';
  v_def     text;
  v_ancien  text;
  v_anc     int;
  v_neu     int;
begin
  v_def := pg_get_functiondef('public.groupe_devis_garde()'::regprocedure);
  v_anc := (length(v_def) - length(replace(v_def, c_ancien, ''))) / length(c_ancien);
  v_neu := (length(v_def) - length(replace(v_def, c_neuf, ''))) / length(c_neuf);

  if v_anc = 1 and v_neu = 0 then
    return; -- déjà rendue
  elsif not (v_anc = 0 and v_neu = 1) then
    raise exception 'devis_prix_ht (retour): groupe_devis_garde porte % appel(s) à un argument et % à deux, 0 et 1 attendus', v_anc, v_neu;
  end if;

  v_ancien := replace(v_def, c_neuf, c_ancien);
  execute v_ancien;
  if pg_get_functiondef('public.groupe_devis_garde()'::regprocedure) <> v_ancien then
    raise exception 'devis_prix_ht (retour): la garde des devis relue ne correspond pas';
  end if;
end
$rollback$;

-- Garde des factures.
do $rollback$
declare
  c_ancien  constant text := 'new.montant := public.groupe_lignes_total(new.lignes);';
  c_neuf    constant text := 'new.montant := public.groupe_lignes_total(new.lignes, new.prix_mode);';
  c_ancre   constant text := E'      raise exception ''Devis introuvable dans cet établissement'' using errcode = ''42501'';\n'
                          || E'    end if;\n'
                          || E'  end if;\n';
  c_controle constant text := E'  -- Mode de prix : celui du devis dont la facture est issue (lot 6a).\n'
                          || E'  if new.devis_id is not null\n'
                          || E'     and (tg_op = ''INSERT'' or new.devis_id is distinct from old.devis_id\n'
                          || E'          or new.prix_mode is distinct from old.prix_mode)\n'
                          || E'     and exists (select 1 from public.groupe_devis d\n'
                          || E'                 where d.id = new.devis_id and d.prix_mode is distinct from new.prix_mode) then\n'
                          || E'    raise exception ''Le mode de prix d''''une facture est celui de son devis'' using errcode = ''23514'';\n'
                          || E'  end if;\n';
  v_def     text;
  v_ancien  text;
  v_anc     int;
  v_neu     int;
  v_ctrl    int;
begin
  v_def := pg_get_functiondef('public.groupe_factures_garde()'::regprocedure);
  v_anc  := (length(v_def) - length(replace(v_def, c_ancien, ''))) / length(c_ancien);
  v_neu  := (length(v_def) - length(replace(v_def, c_neuf, ''))) / length(c_neuf);
  v_ctrl := (length(v_def) - length(replace(v_def, c_ancre || E'\n' || c_controle, ''))) / length(c_ancre || E'\n' || c_controle);

  if v_anc = 2 and v_neu = 0 and v_ctrl = 0 then
    return; -- déjà rendue
  elsif not (v_anc = 0 and v_neu = 2 and v_ctrl = 1) then
    raise exception 'devis_prix_ht (retour): groupe_factures_garde porte % appel(s) à un argument, % à deux, % contrôle(s) ; 0, 2, 1 attendus',
      v_anc, v_neu, v_ctrl;
  end if;

  v_ancien := replace(replace(v_def, c_ancre || E'\n' || c_controle, c_ancre), c_neuf, c_ancien);
  if position('prix_mode' in v_ancien) > 0 then
    raise exception 'devis_prix_ht (retour): la garde des factures rendue mentionne encore prix_mode';
  end if;
  execute v_ancien;
  if pg_get_functiondef('public.groupe_factures_garde()'::regprocedure) <> v_ancien then
    raise exception 'devis_prix_ht (retour): la garde des factures relue ne correspond pas';
  end if;
end
$rollback$;

drop function if exists public.groupe_lignes_total(jsonb, text);

alter table public.groupe_factures drop column if exists prix_mode;
alter table public.groupe_devis    drop column if exists prix_mode;
