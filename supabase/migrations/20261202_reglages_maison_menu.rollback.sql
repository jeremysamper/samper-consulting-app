-- Inverse de 20261202_reglages_maison_menu.sql.
-- À jouer seulement quand plus aucun front déployé ne lit reglages_maison.menu
-- (sinon la lecture du menu de l'établissement échoue et chacun retombe sur le
-- menu par défaut). Les menus rangés par les maisons sont perdus.

alter table public.reglages_maison drop constraint if exists reglages_maison_menu_objet;
alter table public.reglages_maison drop column if exists menu;
