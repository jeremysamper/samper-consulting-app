-- =============================================================================
-- Devis Groupes et Mariages, lot 6a (02.12.2026) : mode de prix par document.
--
--   groupe_devis.prix_mode      text not null default 'ttc', 'ttc' ou 'ht'.
--   groupe_factures.prix_mode   idem. Tous les documents existants restent
--                               'ttc' (défaut constant : aucune ligne réécrite,
--                               aucun déclencheur ne passe).
--   groupe_lignes_total(jsonb, text)
--                               total à deux modes, en centimes, arrondi demi
--                               loin de zéro (round de numeric) :
--                                 ttc : somme des round(quantite x prixUnitaire, 2),
--                                       exactement l'ancienne fonction ;
--                                 ht  : par taux (tvaTaux), base = somme des
--                                       round(quantite x prixUnitaire, 2) des
--                                       lignes du taux ; TVA = round(base x taux
--                                       / 100, 2) sur la somme du taux, jamais
--                                       ligne par ligne ; total = bases + TVA.
--                                       Une taxe ou un débours porte le taux 0 et
--                                       n'ajoute que sa base. Une ligne sans
--                                       tvaTaux numérique est refusée (23514,
--                                       « Taux de TVA manquant »).
--                               Le total stocké reste le total TTC dû dans les
--                               deux modes : QR-facture, paiements, états et
--                               rapports lisent total et montant sans changer.
--   groupe_lignes_total(jsonb)  inchangée (expand) : son corps n'est pas touché,
--                               plus aucune garde ne l'appelle. Retrait dans un
--                               lot de contract, plus tard. La neuve n'a pas de
--                               valeur par défaut pour p_mode : un appel à un
--                               seul argument ne peut viser que l'ancienne,
--                               jamais les deux (observation 0219).
--   groupe_devis_garde          new.total := groupe_lignes_total(new.lignes,
--                               new.prix_mode).
--   groupe_factures_garde       new.montant := groupe_lignes_total(new.lignes,
--                               new.prix_mode), aux deux endroits ; et une
--                               facture reliée à un devis porte le mode de ce
--                               devis (contrat commun du lot 6), sinon 23514.
--
-- Les deux gardes ne sont pas recopiées : on lit leur définition vivante, on
-- remplace l'appel (et on pose le contrôle du mode dans celle des factures)
-- après avoir compté chaque motif, on vérifie que rien d'autre n'a changé,
-- puis on les recrée (CREATE OR REPLACE garde propriétaire, droits et
-- déclencheurs). Corps lus le 02.12.2026 à 04:29 UTC : groupe_devis_garde
-- md5(prosrc) f0466c29 (20261202_devis_moteur_tva.sql), groupe_factures_garde
-- b53532ea (20261123_groupes_devis_factures.sql), identiques au dépôt.
-- prix_mode n'entre dans aucune liste de colonnes libres : changer le mode d'un
-- devis accepté, d'une facture émise ou annulée est refusé comme tout autre
-- changement de contenu (contrôlé ci-dessous avant la recréation).
-- Le figeage des versions (trg_groupe_devis_30_version) passe après la garde
-- et lit new.total : il suit sans changement.
--
-- Additive : le front déployé n'écrit pas prix_mode (le défaut 'ttc' s'applique
-- avant les déclencheurs) et ne crée que des documents 'ttc', dont le total ne
-- change pas d'un centime. Idempotente : rejouée, elle trouve les colonnes, les
-- contraintes et les gardes déjà modifiées, et ne change rien.
-- Hors service seulement (deux gardes modifiées) : avant 10 h ou après 23 h.
-- Retour arrière : 20261205_devis_prix_ht.rollback.sql.
-- =============================================================================

-- ALTER TABLE verrouille la table le temps de la transaction : si une requête
-- longue la tient déjà, on abandonne plutôt que de faire attendre l'équipe.
set local lock_timeout = '3s';

-- -----------------------------------------------------------------------------
-- 1. Colonnes
-- -----------------------------------------------------------------------------
alter table public.groupe_devis    add column if not exists prix_mode text not null default 'ttc';
alter table public.groupe_factures add column if not exists prix_mode text not null default 'ttc';

do $migration$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.groupe_devis'::regclass and conname = 'groupe_devis_prix_mode_valide') then
    alter table public.groupe_devis
      add constraint groupe_devis_prix_mode_valide check (prix_mode in ('ttc', 'ht'));
  end if;
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.groupe_factures'::regclass and conname = 'groupe_factures_prix_mode_valide') then
    alter table public.groupe_factures
      add constraint groupe_factures_prix_mode_valide check (prix_mode in ('ttc', 'ht'));
  end if;
end
$migration$;

comment on column public.groupe_devis.prix_mode is
  'Mode de prix du devis (lot 6) : ttc, prixUnitaire des lignes toutes taxes comprises ; ht, hors taxe, la TVA se calcule par taux sur la somme des lignes du taux. total reste le total TTC dû dans les deux modes.';
comment on column public.groupe_factures.prix_mode is
  'Mode de prix de la facture (lot 6), celui de son devis quand elle en est issue : ttc ou ht. montant reste le total TTC dû dans les deux modes.';

-- -----------------------------------------------------------------------------
-- 2. Total à deux modes
-- -----------------------------------------------------------------------------
create or replace function public.groupe_lignes_total(p_lignes jsonb, p_mode text)
returns numeric
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_lignes jsonb := case when jsonb_typeof(p_lignes) = 'array' then p_lignes else '[]'::jsonb end;
  v_total  numeric;
begin
  if p_mode = 'ttc' then
    select coalesce(sum(round(
             case when jsonb_typeof(l -> 'quantite') = 'number' then (l ->> 'quantite')::numeric else 0 end
           * case when jsonb_typeof(l -> 'prixUnitaire') = 'number' then (l ->> 'prixUnitaire')::numeric else 0 end
           , 2)), 0)
      into v_total
      from jsonb_array_elements(v_lignes) as l;
  elsif p_mode = 'ht' then
    if exists (select 1 from jsonb_array_elements(v_lignes) as l
               where jsonb_typeof(l -> 'tvaTaux') is distinct from 'number') then
      raise exception 'Taux de TVA manquant' using errcode = '23514';
    end if;
    select coalesce(sum(t.base + round(t.base * t.taux / 100, 2)), 0)
      into v_total
      from (
        select (l ->> 'tvaTaux')::numeric as taux,
               sum(round(
                   case when jsonb_typeof(l -> 'quantite') = 'number' then (l ->> 'quantite')::numeric else 0 end
                 * case when jsonb_typeof(l -> 'prixUnitaire') = 'number' then (l ->> 'prixUnitaire')::numeric else 0 end
                 , 2)) as base
          from jsonb_array_elements(v_lignes) as l
         group by 1
      ) as t;
  else
    raise exception 'Mode de prix inconnu : %', coalesce(p_mode, 'nul') using errcode = '22023';
  end if;
  return v_total::numeric(12,2);
end;
$$;

comment on function public.groupe_lignes_total(jsonb, text) is
  'Total TTC dû des lignes d''un devis ou d''une facture selon son mode de prix (ttc ou ht), au centime, arrondi demi loin de zéro. En ht, TVA par taux sur la somme des lignes du taux ; ligne sans tvaTaux numérique refusée (23514). Lot 6 des devis ; le moteur du front (totalLignes) reproduit la même règle.';

-- -----------------------------------------------------------------------------
-- 3. Garde des devis : le total suit le mode.
-- -----------------------------------------------------------------------------
do $migration$
declare
  c_ancien constant text := 'new.total := public.groupe_lignes_total(new.lignes);';
  c_neuf   constant text := 'new.total := public.groupe_lignes_total(new.lignes, new.prix_mode);';
  v_def     text;
  v_nouveau text;
  v_anc     int;
  v_neu     int;
begin
  v_def := pg_get_functiondef('public.groupe_devis_garde()'::regprocedure);
  v_anc := (length(v_def) - length(replace(v_def, c_ancien, ''))) / length(c_ancien);
  v_neu := (length(v_def) - length(replace(v_def, c_neuf, ''))) / length(c_neuf);

  if v_anc = 0 and v_neu = 1 then
    return; -- déjà modifiée
  elsif not (v_anc = 1 and v_neu = 0) then
    raise exception 'devis_prix_ht: groupe_devis_garde porte % appel(s) à un argument et % à deux, 1 et 0 attendus', v_anc, v_neu;
  end if;
  -- prix_mode hors des colonnes libres : figé sur un devis accepté.
  if position('prix_mode' in v_def) > 0 then
    raise exception 'devis_prix_ht: groupe_devis_garde mentionne déjà prix_mode';
  end if;

  v_nouveau := replace(v_def, c_ancien, c_neuf);
  if replace(v_nouveau, c_neuf, c_ancien) <> v_def then
    raise exception 'devis_prix_ht: la garde des devis recréée ne diffère pas seulement par l''appel';
  end if;

  execute v_nouveau;

  if pg_get_functiondef('public.groupe_devis_garde()'::regprocedure) <> v_nouveau then
    raise exception 'devis_prix_ht: la garde des devis relue après recréation ne correspond pas';
  end if;
end
$migration$;

-- -----------------------------------------------------------------------------
-- 4. Garde des factures : le montant suit le mode, et une facture reliée à un
--    devis porte le mode de ce devis. Le contrôle passe après celui de
--    l'établissement du devis, à la création, au changement de devis ou de
--    mode ; un document émis ou annulé a déjà son mode figé plus haut.
-- -----------------------------------------------------------------------------
do $migration$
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
  v_nouveau text;
  v_anc     int;
  v_neu     int;
  v_ancre   int;
  v_ctrl    int;
begin
  v_def := pg_get_functiondef('public.groupe_factures_garde()'::regprocedure);
  v_anc   := (length(v_def) - length(replace(v_def, c_ancien, ''))) / length(c_ancien);
  v_neu   := (length(v_def) - length(replace(v_def, c_neuf, ''))) / length(c_neuf);
  v_ancre := (length(v_def) - length(replace(v_def, c_ancre, ''))) / length(c_ancre);
  v_ctrl  := (length(v_def) - length(replace(v_def, c_controle, ''))) / length(c_controle);

  if v_anc = 0 and v_neu = 2 and v_ancre = 1 and v_ctrl = 1 then
    return; -- déjà modifiée
  elsif not (v_anc = 2 and v_neu = 0 and v_ancre = 1 and v_ctrl = 0) then
    raise exception 'devis_prix_ht: groupe_factures_garde porte % appel(s) à un argument, % à deux, % ancre(s), % contrôle(s) ; 2, 0, 1, 0 attendus',
      v_anc, v_neu, v_ancre, v_ctrl;
  end if;
  -- prix_mode hors des colonnes libres : figé sur une facture émise ou annulée.
  if position('prix_mode' in v_def) > 0 then
    raise exception 'devis_prix_ht: groupe_factures_garde mentionne déjà prix_mode';
  end if;

  v_nouveau := replace(replace(v_def, c_ancien, c_neuf), c_ancre, c_ancre || E'\n' || c_controle);
  if replace(replace(v_nouveau, c_ancre || E'\n' || c_controle, c_ancre), c_neuf, c_ancien) <> v_def then
    raise exception 'devis_prix_ht: la garde des factures recréée ne diffère pas seulement par les appels et le contrôle du mode';
  end if;

  execute v_nouveau;

  if pg_get_functiondef('public.groupe_factures_garde()'::regprocedure) <> v_nouveau then
    raise exception 'devis_prix_ht: la garde des factures relue après recréation ne correspond pas';
  end if;
end
$migration$;
