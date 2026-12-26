-- Retour arrière de 20261226b_fiche_etablissement.sql.
-- Remettre D'ABORD en ligne la version de l'app d'avant : la fiche Établissement
-- de la nouvelle appelle les deux fonctions retirées ici.
-- Les coordonnées, les identités légales et les heures enregistrées restent.
-- Les notes reviennent dans etablissements.notes, où toute l'équipe peut de
-- nouveau les lire.
drop function if exists public.etablissement_fiche_enregistrer(text, jsonb);
drop function if exists public.etablissement_fiche_lire(text);
drop function if exists public.etablissement_fiche_role(text);
drop function if exists public.etablissement_fiche_texte(jsonb, text, integer);

drop trigger if exists trg_caisse_reglages_identite on public.caisse_reglages;
drop function if exists public.caisse_reglages_identite();
drop function if exists public.identite_legale(text, jsonb);

drop trigger if exists trg_etablissements_notes_a_part on public.etablissements;
drop function if exists public.etablissement_notes_a_part();
do $notes$
begin
  if to_regclass('public.etablissement_notes') is not null then
    update public.etablissements e set notes = n.notes
      from public.etablissement_notes n
     where n.etablissement_id = e.id;
  end if;
end
$notes$;
drop table if exists public.etablissement_notes;
