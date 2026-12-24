// ─────────────────────────────────────────────────────────────────────────────
// Animaux de la carte : chaque plat rangé selon ce qu'il vend et ce qu'il
// rapporte. Sans React ni service (testé par node --test,
// animauxCarte.test.mjs).
//
// Méthode de Kasavana et Smith (1982), le « menu engineering » :
//   se vend bien  : sa part des ventes de sa catégorie atteint 70 % d'une part
//                   égale (dix plats : 7 %) ;
//   rapporte bien : sa marge par portion atteint la marge moyenne de sa
//                   catégorie, chaque plat comptant pour ce qu'il a vendu.
// Un plat se compare aux plats de sa catégorie : une entrée avec les entrées.
//
// Les ventes sont celles de la caisse (plats vendus de calculRapports.js), le
// coût, le prix et la marge ceux des Marges (chiffrerPlat de
// utils/chiffrage.js) : aucun chiffre n'est recalculé ici autrement. Un plat
// sans coût ou sans prix n'est jamais deviné : il reste à part, avec ce qui
// lui manque.
// ─────────────────────────────────────────────────────────────────────────────

// Les quatre familles, dans l'ordre de lecture : en haut ce qui se vend bien,
// à gauche ce qui rapporte bien. Noms et conseils ne sont écrits qu'ici.
export const ANIMAUX = [
  { id: 'etoile', nom: 'Étoiles', ton: 'soleil', conseil: 'Bien vendus, bonne marge. À garder en vue sur la carte.' },
  { id: 'vache', nom: 'Vaches à lait', ton: '', conseil: 'Bien vendus, faible marge. Revoyez le prix, la portion ou la garniture.' },
  { id: 'enigme', nom: 'Énigmes', ton: 'ciel', conseil: 'Bonne marge, peu vendus. À faire conseiller par la salle.' },
  { id: 'chien', nom: 'Chiens', ton: 'nuit', conseil: 'Peu vendus, faible marge. À refaire ou à retirer de la carte.' },
];

// Ce qui manque aux plats laissés à part, dans l'ordre où l'écran les range :
// d'abord ce que la maison peut compléter.
export const RAISONS = {
  prix: 'Sans prix de vente',
  fiche: 'Sans fiche recette',
  ventes: 'Vous n’avez aucune vente dans leur catégorie.',
  seul: 'Seuls dans leur catégorie',
};

export const SEUIL_POPULARITE = 0.7;
const MARGE_CALCUL = 1e-9;

const nombre = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Portions vendues par plat. La clé d'une ligne du rapport porte le plat, et
// son format pour une boisson (« p:<plat>|f:<format> ») : tous les formats
// d'un plat font une seule vente. Un article libre n'est pas un plat.
export function ventesParPlat(lignes) {
  const par = new Map();
  (lignes || []).forEach((l) => {
    const cle = String(l?.cle || '');
    if (!cle.startsWith('p:')) return;
    const id = cle.slice(2).split('|')[0];
    par.set(id, (par.get(id) || 0) + nombre(l.qte));
  });
  return par;
}

const chiffre = (p) => p.marge != null;
export const estBoissons = (carte) => carte?.genre === 'boissons';

// Cartes à proposer : celles des mets, et une carte de boissons seulement si
// deux de ses articles au moins ont un coût.
export const cartesAComparer = (cartes) => (cartes || []).filter((x) => x.calcul.plats.length && (!estBoissons(x.carte) || x.calcul.plats.filter(chiffre).length > 1));

// Les plats d'une carte, ou de toutes les cartes de mets (chacun une fois).
export function platsDeCarte(cartes, carteId = '') {
  const vus = new Map();
  (cartes || [])
    .filter((x) => (carteId ? x.carte.id === carteId : !estBoissons(x.carte)))
    .forEach((x) => x.calcul.plats.forEach((p) => { if (!vus.has(p.plat.id)) vus.set(p.plat.id, p); }));
  return [...vus.values()];
}

// Ventes de plus qu'il faut à un plat pour atteindre le seuil, les autres
// ventes ne bougeant pas : chacune agrandit aussi le total.
const ventesManquantes = (seuil, total, qte) => Math.max(1, Math.ceil((seuil * total - qte) / (1 - seuil) - MARGE_CALCUL));
// Marge de plus qu'il faut par portion : la moyenne comprend le plat lui-même,
// il doit donc rejoindre celle des autres. Arrondie aux cinq centimes du dessus.
const margeManquante = (marge, qte, somme, portions) => Math.max(0.05, Math.ceil(((somme - marge * qte) / (portions - qte) - marge) * 20 - MARGE_CALCUL) / 20);

//   plats  : lignes de chiffrerCarte ({ plat, cout, prix, marge, nonChiffrees })
//   ventes : Map plat -> portions vendues (ventesParPlat)
//   rend { familles: { etoile, vache, enigme, chien }, aPart, portions, marge,
//          classes, incomplets }
export function classerPlats(plats, ventes) {
  const familles = Object.fromEntries(ANIMAUX.map((a) => [a.id, []]));
  const aPart = [];
  const parCategorie = new Map();
  (plats || []).forEach((p) => {
    const nom = p.plat.categorie || 'Plats';
    if (!parCategorie.has(nom)) parCategorie.set(nom, []);
    parCategorie.get(nom).push({ ...p, qte: Math.max(0, nombre(ventes?.get(p.plat.id))) });
  });

  parCategorie.forEach((liste, categorie) => {
    const base = (p) => ({ id: p.plat.id, nom: p.plat.nom, categorie, qte: p.qte });
    const total = liste.reduce((s, p) => s + p.qte, 0);
    const chiffres = liste.filter(chiffre);
    const portions = chiffres.reduce((s, p) => s + p.qte, 0);
    liste.filter((p) => !chiffre(p)).forEach((p) => aPart.push({ ...base(p), raison: p.cout == null ? 'fiche' : 'prix' }));
    if (chiffres.length < 2 || portions <= 0) {
      chiffres.forEach((p) => aPart.push({ ...base(p), raison: portions <= 0 ? 'ventes' : 'seul' }));
      return;
    }
    const somme = chiffres.reduce((s, p) => s + p.marge * p.qte, 0);
    const seuilPart = SEUIL_POPULARITE / liste.length;
    const seuilMarge = somme / portions;
    chiffres.forEach((p) => {
      const seVend = p.qte / total >= seuilPart - MARGE_CALCUL;
      const rapporte = p.marge >= seuilMarge - MARGE_CALCUL;
      const famille = seVend ? (rapporte ? 'etoile' : 'vache') : (rapporte ? 'enigme' : 'chien');
      familles[famille].push({
        ...base(p),
        prix: p.prix,
        cout: p.cout,
        marge: p.marge,
        apport: p.marge * p.qte,
        // Ingrédients sans prix : le coût, donc la marge, n'est pas complet.
        incomplet: p.nonChiffrees || 0,
        ventesManquantes: famille === 'enigme' ? ventesManquantes(seuilPart, total, p.qte) : null,
        margeManquante: famille === 'vache' ? margeManquante(p.marge, p.qte, somme, portions) : null,
      });
    });
  });

  const parNom = (a, b) => String(a.nom).localeCompare(String(b.nom), 'fr');
  familles.etoile.sort((a, b) => b.apport - a.apport || parNom(a, b));
  familles.vache.sort((a, b) => b.qte - a.qte || parNom(a, b));
  familles.enigme.sort((a, b) => b.marge - a.marge || parNom(a, b));
  familles.chien.sort((a, b) => a.apport - b.apport || parNom(a, b));
  aPart.sort((a, b) => b.qte - a.qte || parNom(a, b));

  const classes = Object.values(familles).flat();
  return {
    familles,
    aPart,
    classes: classes.length,
    portions: classes.reduce((s, p) => s + p.qte, 0),
    marge: classes.reduce((s, p) => s + p.apport, 0),
    incomplets: classes.filter((p) => p.incomplet > 0).length,
  };
}

// Les plats à part, rangés par ce qui leur manque : une ligne par raison.
export const groupesAPart = (aPart) => Object.keys(RAISONS)
  .map((raison) => ({ raison, plats: (aPart || []).filter((p) => p.raison === raison) }))
  .filter((g) => g.plats.length);

// Part de la marge que porte une famille, ou null sans marge à partager.
export const partDeMarge = (resultat, id) => (resultat.marge > 0 ? resultat.familles[id].reduce((s, p) => s + p.apport, 0) / resultat.marge : null);
