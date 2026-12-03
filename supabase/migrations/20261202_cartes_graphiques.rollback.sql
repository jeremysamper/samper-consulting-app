-- Inverse de 20261202_cartes_graphiques.sql : retire la fonction publique et
-- les trois tables de la carte interactive (avec leurs pages et leurs zones).
-- Les images déjà envoyées restent dans le stockage recette-photos.
drop function if exists public.carte_publique(text);
drop table if exists public.cartes_graphiques_zones;
drop table if exists public.cartes_graphiques_pages;
drop table if exists public.cartes_graphiques;
