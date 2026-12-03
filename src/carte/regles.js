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
import { jetonDepuisRecherche, jetonValide, libelleTable } from '../modules/recettes/carteGraphique/zones.js';
import { articlesDe, ouvertMaintenant } from '../commande/regles.js';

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

// ── Lot 2 : la table, le widget du site, la commande ──

export { jetonDepuisRecherche, libelleTable };

// Affichage demandé par widget-carte.js : fenêtre par-dessus le site (modal)
// ou carte posée dans la page (integre). Sinon la page seule.
export function modeDepuisRecherche(recherche) {
  let m = '';
  try { m = new URLSearchParams(String(recherche || '')).get('mode') || ''; } catch { m = ''; }
  return m === 'modal' || m === 'integre' ? m : 'page';
}

// « Commander » mène à la commande par QR de la maison, la table déjà connue
// par le jeton quand la carte la connaît.
export function lienCommande(slug, jeton) {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(String(slug || ''))) return '';
  return `/commande/${slug}${jetonValide(jeton) ? `?t=${jeton}` : ''}`;
}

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

// ── Lot 3 : commander depuis la carte, appeler, la carte selon l'heure ──

// Les produits de la commande par QR, rangés par plat : la fiche d'un plat ne
// propose « Ajouter » que si le plat est parmi eux (catégorie ouverte au QR,
// pas en rupture). Le prix reste celui de la base : l'envoi ne porte que des
// identifiants et des quantités (chargeLignes).
export function produitsParPlat(produits) {
  return new Map((produits || []).filter((p) => p && p.id).map((p) => [p.id, p]));
}

// Les articles d'un plat pour sa fiche : un sans format, un par format sinon.
export function articlesDuPlat(produit) {
  return produit ? articlesDe([produit]) : [];
}

export const articlesLibelle = (n) => `${n} article${n > 1 ? 's' : ''}`;

// La carte à montrer à cette heure, miroir de carte_publique : la carte
// demandée quand elle n'a pas de plage, ou qu'une des siennes couvre l'heure ;
// sinon la première autre carte (dans l'ordre de la maison) dont une plage
// couvre l'heure ; sinon la carte demandée. Aucune plage ne veut pas dire « à
// toute heure » ici : une carte sans plage ne réclame aucun moment.
// cartes : [{ adresse, plages }] ; minutes : l'heure de Zurich depuis minuit.
export function carteServie({ demandee, cartes, minutes }) {
  const plages = (c) => (Array.isArray(c?.plages) ? c.plages : []);
  const liste = Array.isArray(cartes) ? cartes : [];
  const d = liste.find((c) => c.adresse === demandee);
  if (!d || !plages(d).length || ouvertMaintenant(plages(d), minutes)) return demandee;
  const autre = liste.find((c) => c.adresse !== demandee && plages(c).length && ouvertMaintenant(plages(c), minutes));
  return autre ? autre.adresse : demandee;
}

// Les gestes de la table : libellés, question de confirmation, réponses.
export const GESTES = {
  serveur: {
    libelle: 'Appeler le serveur',
    question: (table) => `Voulez-vous appeler le serveur${table ? ` à la ${table.toLowerCase()}` : ''} ?`,
    oui: "Oui, l'appeler",
    fait: 'Le serveur est prévenu. Il arrive à votre table.',
    deja: 'Le serveur est déjà prévenu. Il arrive à votre table.',
  },
  addition: {
    libelle: "Demander l'addition",
    question: (table) => `Voulez-vous demander l'addition${table ? ` pour la ${table.toLowerCase()}` : ''} ?`,
    oui: 'Oui, la demander',
    fait: "L'addition est demandée. Le serveur vous l'apporte.",
    deja: "L'addition est déjà demandée. Le serveur vous l'apporte.",
  },
};

const ERREURS_APPEL = {
  indisponible: "Ce service n'est pas disponible depuis la carte. Faites signe à l'équipe.",
  trop_vite: 'Un appel vient de partir de ce téléphone. Patientez une minute avant de rappeler.',
  occupe: "L'équipe reçoit beaucoup d'appels. Faites signe à l'équipe.",
  reseau: "L'appel n'est pas parti. Vérifiez la connexion, puis réessayez.",
};

// Gestes permis par la réponse de carte_publique (avec le jeton d'une table).
export function gestesPermis(donnees) {
  if (!donnees?.table || !donnees.appels) return [];
  return ['serveur', 'addition'].filter((type) => donnees.appels[type] === true);
}

// La réponse de carte_appeler, en phrase pour le client.
// Rend { ok, texte } : ok faux garde le geste ouvert pour réessayer.
export function reponseAppel(type, r) {
  const g = GESTES[type];
  if (r?.ok) return { ok: true, texte: r.deja ? g.deja : g.fait };
  return { ok: false, texte: ERREURS_APPEL[r?.erreur] || ERREURS_APPEL.reseau };
}
