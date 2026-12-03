-- ─────────────────────────────────────────────────────────────────────────────
-- Menu de l'établissement (02.12.2026)
--
--   reglages_maison.menu  ordre des modules et catégories du menu, propres à
--                         l'établissement : { v: 2, categories: [{ id, label,
--                         icone, modules: [ids] }] }. Objet vide = le menu
--                         par défaut (catégories du code, ancien ordre global
--                         app_settings.nav_order).
--
-- Lue par toute l'équipe de l'établissement, écrite par consultant et patron :
-- les politiques de reglages_maison (20261118_reglages_maison.sql) couvrent la
-- colonne sans changement. Le menu personnel d'un compte vit dans
-- user_settings (clé menu_perso:<etablissement_id>), aucune table touchée.
--
-- Ajout seul (expand) : le front déployé lit la table par colonnes nommées
-- (fermetures, pointage), une colonne de plus ne le gêne pas. Défaut constant :
-- pas de réécriture de la table. Idempotente.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.reglages_maison
  add column if not exists menu jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'reglages_maison_menu_objet'
      and conrelid = 'public.reglages_maison'::regclass
  ) then
    alter table public.reglages_maison
      add constraint reglages_maison_menu_objet check (jsonb_typeof(menu) = 'object');
  end if;
end $$;

comment on column public.reglages_maison.menu is
  'Menu de l''établissement : { v: 2, categories: [{ id, label, icone, modules }] } ; {} = menu par défaut. Écrit par consultant et patron (RLS de la table).';
