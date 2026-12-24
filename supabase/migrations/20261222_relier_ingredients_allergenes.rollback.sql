-- Retour arrière de 20261222_relier_ingredients_allergenes.sql : la fonction telle qu'écrite par
-- 20261122b_lot4a_commande_base.sql. Les allergènes déjà ajoutés aux fiches
-- restent : rien ne dit d'où ils viennent, et en retirer un serait dangereux.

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
                or (e ? 'unite' and jsonb_typeof(e->'unite') not in ('string', 'null'))) then
    raise exception 'Chaque lien donne recette_id et ingredient_id ; prix_unit est un nombre, unite un texte.' using errcode = '22023';
  end if;

  select p.etablissement_id into v_etab from public.produits p where p.id = p_produit_id;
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
             count(*) filter (where jsonb_typeof(t.e) = 'object' and r.liens ? (t.e->>'id')) as n,
             jsonb_agg(
               case when jsonb_typeof(t.e) = 'object' and r.liens ? (t.e->>'id') then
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
       group by c.id
    )
    update public.recettes rc
       set ingredients = nv.ingredients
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
