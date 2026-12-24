-- Relier un ingrédient à un produit ajoute les allergènes du produit à la fiche.
--
-- L'éditeur de fiches, le chiffrage et l'outil de liaison en masse le font déjà.
-- Le geste « Ingrédients à relier » du catalogue passe par cette fonction, qui
-- reliait la ligne sans rien dire de l'allergène : la fiche restait muette.
--
-- Un lien peut aussi porter `nom`, le nom que la personne a lu : la ligne n'est
-- reliée que si elle le porte encore. Renommée entre-temps sur un autre appareil,
-- elle prenait le produit de son ancien nom.
--
-- Même signature, même réponse et mêmes droits que 20261122b : le front en ligne,
-- qui n'envoie pas `nom`, continue de marcher sans changement. Un allergène est ajouté, jamais retiré.
-- INVOKER, comme avant : la RLS de l'appelant s'applique. Rejouable.
-- Les fiches reliées avant cette date ne sont pas reprises.
-- Retour arrière : 20261222_relier_ingredients_allergenes.rollback.sql

create or replace function public.recettes_relier_ingredients(
  p_produit_id text,
  p_liens      jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $fn$
declare
  v_etab     text;
  v_allergenes text[];
  v_relies   integer := 0;
  v_attendus integer;
  v_n        integer;
  r          record;
begin
  if jsonb_typeof(p_liens) is distinct from 'array' or jsonb_array_length(p_liens) > 5000 then
    raise exception 'Liens invalides.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_liens) e
             where jsonb_typeof(e) <> 'object'
                or coalesce(e->>'recette_id', '') = ''
                or coalesce(e->>'ingredient_id', '') = ''
                or (e ? 'prix_unit' and jsonb_typeof(e->'prix_unit') not in ('number', 'null'))
                or (e ? 'unite' and jsonb_typeof(e->'unite') not in ('string', 'null'))
                or (e ? 'nom' and jsonb_typeof(e->'nom') not in ('string', 'null'))) then
    raise exception 'Chaque lien donne recette_id et ingredient_id ; prix_unit est un nombre, unite et nom des textes.' using errcode = '22023';
  end if;

  select p.etablissement_id,
         array(select distinct a from unnest(p.allergenes) a where btrim(a) <> '' order by a)
    into v_etab, v_allergenes
    from public.produits p where p.id = p_produit_id;
  if not found then
    raise exception 'Produit introuvable.' using errcode = 'P0002';
  end if;

  select count(distinct (e->>'recette_id', e->>'ingredient_id')) into v_attendus
    from jsonb_array_elements(p_liens) e;

  for r in
    select e->>'recette_id' as recette_id,
           jsonb_object_agg(e->>'ingredient_id', e) as liens
      from jsonb_array_elements(p_liens) e
     group by e->>'recette_id'
  loop
    with cible as (
      select rc.id, rc.ingredients
        from public.recettes rc
       where rc.id = r.recette_id
         and rc.etablissement_id = v_etab
         and jsonb_typeof(rc.ingredients) = 'array'
       for update
    ),
    nouveau as (
      select c.id,
             count(*) filter (where v.vise) as n,
             jsonb_agg(
               case when v.vise then
                 (t.e - 'needsReview' - 'matchSuggestions')
                   || jsonb_build_object('produitId', p_produit_id)
                   || case when jsonb_typeof(r.liens->(t.e->>'id')->'prix_unit') = 'number'
                           then jsonb_build_object('prixUnit', r.liens->(t.e->>'id')->'prix_unit') else '{}'::jsonb end
                   || case when jsonb_typeof(r.liens->(t.e->>'id')->'unite') = 'string'
                           then jsonb_build_object('unite', r.liens->(t.e->>'id')->'unite') else '{}'::jsonb end
               else t.e end
               order by t.ord) as ingredients
        from cible c
        cross join lateral jsonb_array_elements(c.ingredients) with ordinality as t(e, ord)
        cross join lateral (
          select jsonb_typeof(t.e) = 'object'
             and r.liens ? (t.e->>'id')
             and btrim(coalesce(r.liens->(t.e->>'id')->>'nom', t.e->>'nom', '')) = btrim(coalesce(t.e->>'nom', '')) as vise
        ) v
       group by c.id
    )
    update public.recettes rc
       set ingredients = nv.ingredients,
           -- Union : un allergène déjà coché sur la fiche n'est ni retiré ni doublé.
           allergenes_ids = coalesce(rc.allergenes_ids, '{}'::text[])
             || array(select a from unnest(v_allergenes) a
                       where a <> all (coalesce(rc.allergenes_ids, '{}'::text[])))
      from nouveau nv
     where rc.id = nv.id
       and nv.n > 0
    returning nv.n into v_n;
    v_relies := v_relies + coalesce(v_n, 0);
    v_n := null;
  end loop;

  return jsonb_build_object('relies', v_relies, 'attendus', v_attendus);
end;
$fn$;

revoke all on function public.recettes_relier_ingredients(text, jsonb) from public, anon, authenticated;
grant execute on function public.recettes_relier_ingredients(text, jsonb) to authenticated;
