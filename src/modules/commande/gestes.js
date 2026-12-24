import { AUTRES, classerProduit, trierRayons } from './classerProduit.js';
import { cleProduit } from './besoinsParCarte.js';
import { UNITES, cleSouple, lireMorceau, majuscule, uniteDuRayon, uniteRetenue } from './lireLigne.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les gestes de la commande, en fonctions pures : chacun lit les lignes en
// place et rend des changements `[{ id, apres }]` (apres null : la ligne
// s'efface), que l'écran applique et que la file écrit (useCommande.js).
//
// Un produit : { cle, nom, rayon, manuel }. Une ligne : commande_items. Un
// produit vaut pour toutes les cartes : même clé, ou même nom, « Échalote » et
// « échalotes » compris.
// ─────────────────────────────────────────────────────────────────────────────

export const memeProduit = (ligne, produit) => ligne.cle === produit.cle || cleSouple(ligne.nom) === cleSouple(produit.nom);

// Rayon d'une ligne : sa catégorie enregistrée, ou, si elle vaut « Autres »,
// celui que son nom laisse deviner.
export const rayonDe = (ligne) => classerProduit(ligne?.nom, null, ligne?.categorie);

// Unité affichée. Les anciennes lignes sans unité se lisent à la pièce.
export const uniteDe = (ligne) => (UNITES.includes(ligne?.unite) ? ligne.unite : 'pièce');

export const produitDe = (ligne) => ({ cle: ligne.cle, nom: ligne.nom, rayon: rayonDe(ligne), manuel: ligne.source === 'manual' });

// Un nom que rien ne connaît : un produit ajouté à la main.
export const produitEcrit = (nom) => {
  const propre = majuscule(nom.trim());
  return { cle: cleProduit(propre), nom: propre, rayon: classerProduit(propre), manuel: true };
};

const arrondi = (n) => Math.round(n * 100) / 100;
const rangSuivant = (lignes) => lignes.reduce((m, l) => (l.coche ? Math.max(m, l.ordre || 0) : m), 0) + 1;
let compteur = 0;
const idNeuf = () => { compteur += 1; return `cmd-${Date.now()}-${compteur}-${Math.random().toString(36).slice(2, 7)}`; };

export const ligneEnCours = (lignes, produit) => lignes.find(l => l.coche && memeProduit(l, produit)) || null;

// Met un produit dans la commande. Sans unité donnée : celle de la dernière
// commande, sinon celle passée en repli.
export function prendre(lignes, etabId, produit, { quantite, unite, repli, ordre }) {
  const cible = ligneEnCours(lignes, produit)
    || lignes.find(l => l.cle === produit.cle)
    || lignes.find(l => memeProduit(l, produit));
  const suite = {
    quantite,
    unite: unite || uniteRetenue(cible) || repli || uniteDuRayon(produit.rayon),
    ordre: ordre ?? (cible?.coche ? cible.ordre : rangSuivant(lignes)),
    coche: true,
  };
  if (cible) return { id: cible.id, apres: { ...cible, ...suite } };
  const id = idNeuf();
  return {
    id,
    apres: {
      id, etablissementId: etabId, cle: produit.cle, produitId: null, nom: produit.nom,
      categorie: produit.rayon || AUTRES, besoin: 0, source: produit.manuel ? 'manual' : 'auto', ...suite,
    },
  };
}

// Sortir de la commande : un produit d'une carte se décoche et garde son unité
// pour la fois suivante ; un produit ajouté à la main s'efface.
const sortir = (ligne) => ({ id: ligne.id, apres: ligne.source === 'manual' ? null : { ...ligne, coche: false, quantite: null } });
export const retirer = (lignes, produit) => lignes.filter(l => l.coche && memeProduit(l, produit)).map(sortir);

// Le pas d'un toucher : un, ou cent pour des grammes.
export const pasDe = (unite) => (unite === 'g' ? 100 : 1);

// Un toucher : un de plus, un de moins. À zéro, le produit sort.
export function toucher(lignes, etabId, produit, sens = 1) {
  const ligne = ligneEnCours(lignes, produit);
  if (!ligne) return sens > 0 ? [prendre(lignes, etabId, produit, { quantite: 1 })] : [];
  const quantite = arrondi((ligne.quantite || 0) + sens * pasDe(uniteDe(ligne)));
  return quantite > 0 ? [{ id: ligne.id, apres: { ...ligne, quantite, unite: uniteDe(ligne) } }] : retirer(lignes, produit);
}

export const regler = (ligne, suite) => [{ id: ligne.id, apres: { ...ligne, ...suite } }];

// Applique des changements à une liste. Deux changements d'une même ligne : le
// dernier compte.
export function appliquer(lignes, changements) {
  const suite = new Map(changements.map(c => [c.id, c.apres]));
  const gardees = lignes.filter(l => suite.get(l.id) !== null).map(l => suite.get(l.id) || l);
  const connues = new Set(lignes.map(l => l.id));
  return [...gardees, ...[...suite].filter(([id, apres]) => apres && !connues.has(id)).map(([, apres]) => apres)];
}

// Écrire des produits. rendus : { changements, faits } ; un fait dit ce qui a
// changé pour chaque produit : 'neuf', 'remplace' (avec sa ligne d'avant) ou
// 'deja' (nommé sans quantité, il y était).
export function ecrire(lignes, etabId, lues, trouver) {
  let suite = lignes;
  const changements = [];
  const faits = [];
  lues.forEach(({ nom, quantite, unite }) => {
    const produit = trouver(nom);
    const avant = ligneEnCours(suite, produit);
    if (avant && quantite == null) { faits.push({ quoi: 'deja', id: avant.id, avant }); return; }
    // Un nombre seul (« 5 oignons ») compte des pièces, sauf unité déjà prise.
    const c = prendre(suite, etabId, produit, { quantite, unite, repli: quantite == null ? null : 'pièce' });
    suite = appliquer(suite, [c]);
    changements.push(c);
    const change = avant && avant.quantite != null && (avant.quantite !== quantite || uniteDe(avant) !== c.apres.unite);
    faits.push({ quoi: change ? 'remplace' : 'neuf', id: c.id, avant });
  });
  return { changements: [...new Map(changements.map(c => [c.id, c])).values()], faits };
}

// Corriger une ligne en toutes lettres : sa quantité, son unité, ou le produit
// lui-même, qui laisse alors sa place au nouveau. null : rien à lire.
export function corriger(lignes, etabId, ligne, texte, trouver) {
  const lu = lireMorceau(texte)[0];
  if (!lu?.nom) return null;
  if (cleSouple(lu.nom) === cleSouple(ligne.nom)) {
    if (lu.quantite === (ligne.quantite ?? null) && (!lu.unite || lu.unite === uniteDe(ligne))) return [];
    return regler(ligne, { quantite: lu.quantite, unite: lu.unite || uniteDe(ligne) });
  }
  const sorties = retirer(lignes, produitDe(ligne));
  return [...sorties, prendre(appliquer(lignes, sorties), etabId, trouver(lu.nom), {
    quantite: lu.quantite, unite: lu.unite, repli: uniteDe(ligne), ordre: ligne.ordre,
  })];
}

// La commande est passée : tout sort. Un produit ajouté à la main garde son nom
// et son unité, il se propose à la commande suivante.
export const vider = (lignes) => lignes.filter(l => l.coche).map(l => ({ id: l.id, apres: { ...l, coche: false, quantite: null } }));

// Par rayon, dans l'ordre d'une tournée de réception (cf. RAYONS).
export function parRayon(lignes) {
  const m = new Map();
  lignes.forEach(l => {
    const r = rayonDe(l);
    if (!m.has(r)) m.set(r, []);
    m.get(r).push(l);
  });
  return [...m.keys()].sort(trierRayons).map(categorie => ({
    categorie,
    items: m.get(categorie).slice().sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr')),
  }));
}
