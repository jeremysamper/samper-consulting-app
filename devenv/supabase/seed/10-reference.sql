-- Lignes de référence sans donnée personnelle, écrites à la main (lot P0-A).
-- Taux de TVA suisses publics en vigueur depuis le 01.01.2024.
insert into public.tva_taux (pays, code, libelle, taux, nature, valable_du) values
  ('CH', 'normal', 'Taux normal', 8.10, 'imposable', '2024-01-01'),
  ('CH', 'reduit', 'Taux réduit', 2.60, 'imposable', '2024-01-01'),
  ('CH', 'hebergement', 'Taux spécial hébergement', 3.80, 'imposable', '2024-01-01'),
  ('CH', 'exonere', 'Exonéré', 0.00, 'exonere', '2024-01-01');
insert into public.pos_providers (slug, label) values ('lightspeed', 'Lightspeed');
-- permissions, permissions_utilisateurs, app_settings et module_labels restent vides :
-- l'app et user_peut_gerer retombent sur les droits par défaut de moduleConfig.
