// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive publique (/carte/<adresse>) : règles pures.
//
// Les allergènes d'un plat se calculent ici avec allergenesDuPlat, la règle de
// l'app et de la carte pour le client (toutes les recettes non archivées du
// plat, cachées comprises). La base ne rend que les identifiants et les
// allergènes des recettes : aucune seconde règle.
// ─────────────────────────────────────────────────────────────────────────────
import { allergenesDuPlat } from '../components/fiches/rangementFiches.js';
import { labelAllergene } from '../utils/allergenes.js';
import { prixCarte, PHRASE_ALLERGIES_CARTE } from '../modules/recettes/carteClient.js';

export { PHRASE_ALLERGIES_CARTE };

// La fiche porte le titre « Allergènes » : ses lignes n'ont pas de préfixe.
// Plat sans fiche : jamais une ligne vide, qui se lirait « aucun ».
export const AUCUN_ALLERGENE = 'Aucun allergène déclaré sur nos fiches.';
export const SANS_FICHE = 'Demandez à l\'équipe avant de commander.';

export const LIBELLES_ACCORD = {
  vin: 'Vin',
  cocktail: 'Cocktail',
  spiritueux: 'Spiritueux',
  the: 'Thé',
  sans_alcool: 'Sans alcool',
};

export function adresseDepuisChemin(chemin) {
  const m = /^\/carte\/([a-z0-9-]{3,40})\/?$/i.exec(String(chemin || ''));
  return m ? m[1].toLowerCase() : '';
}

export const estAdresseDemo = (a) => /^demo(-[a-z0-9-]+)?$/.test(String(a || ''));

// Fiche du plat pour le client, depuis la réponse de carte_publique.
export function ficheClient(plat, recettes, accordsParFiche, ficheId) {
  if (!plat) return null;
  const a = allergenesDuPlat(
    { recettes: (plat.recettes || []).map((id) => ({ recetteId: id })) },
    (recettes || []).map((r) => ({ id: r.id, allergenesIds: r.allergenes || [] })),
  );
  const libelles = [...a.ids.map(labelAllergene), ...a.libres.map((v) => String(v))];
  let allergenes = AUCUN_ALLERGENE;
  if (a.sansFiche) allergenes = SANS_FICHE;
  else if (libelles.length) allergenes = libelles.join(', ');
  const accords = ((ficheId && accordsParFiche?.[ficheId]) || [])
    .filter((x) => x && String(x.nom || '').trim())
    .map((x) => ({
      type: LIBELLES_ACCORD[x.type] || 'Accord',
      nom: String(x.nom).trim(),
      region: x.region ? String(x.region).trim() : '',
    }));
  return {
    id: plat.id,
    nom: String(plat.nom || '').trim(),
    description: String(plat.description || '').trim(),
    prix: prixCarte(plat.prix),
    photo: plat.photo || null,
    rupture: plat.rupture === true,
    allergenes,
    sansFiche: a.sansFiche,
    accords,
  };
}

// Plats dans l'ordre de lecture de la carte (page par page, zone par zone),
// chacun une fois : la version texte de la carte, pour les lecteurs d'écran
// et pour qui préfère une liste.
export function platsEnOrdre(donnees) {
  const parId = new Map((donnees?.plats || []).map((p) => [p.id, p]));
  const vus = new Set();
  const liste = [];
  (donnees?.pages || []).forEach((page) => {
    (page.zones || []).forEach((z) => {
      if (!z.plat || vus.has(z.plat) || !parId.has(z.plat)) return;
      vus.add(z.plat);
      liste.push({ plat: parId.get(z.plat), fiche: z.fiche || null });
    });
  });
  return liste;
}
