-- Lecture seule. Attendu : une ligne d'espace, deux liens actifs, deux lignes
-- d'historique « creation », et les deux résolutions sans comptage.
select etablissement_id, espace, site_officiel from public.espaces_publics where etablissement_id = 'etab-2';

select code, nom, type_cible, cible_url, actif
  from public.qr_liens where etablissement_id = 'etab-2' order by code;

select l.code, h.action, h.par, h.apres
  from public.qr_liens_historique h join public.qr_liens l on l.id = h.lien_id
 where h.etablissement_id = 'etab-2' order by l.code, h.created_at;

select public.qr_resoudre('woodland', 'carte', false) as carte,
       public.qr_resoudre('woodland', 'reservation', false) as reservation;
-- carte       : {"cible": "https://woodlandvillage.ch/woodlandvillage-restaurant/", "statut": "ok"}
-- reservation : {"cible": "https://woodlandvillage.ch/woodlandvillage-restaurant/", "statut": "ok"}
