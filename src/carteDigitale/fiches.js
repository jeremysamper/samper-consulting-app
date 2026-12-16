// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 2 : ce que la carte doit aux fiches de la maison.
//
//   - C-11 : bâtir un contenu depuis une ou plusieurs cartes de Cartes &
//     Recettes (un volet par carte, une rubrique par catégorie de plat) ;
//   - C-12 : les écarts entre un article et la fiche de son plat (nom,
//     description, prix, photo), et leur reprise ligne par ligne ;
//   - C-14 : les régimes cochés à la main, contre les allergènes du jour.
//
// Seuls entrent dans le contenu le nom, la description, les prix et la
// photo d'un plat. Jamais ses notes, ses recettes, ses coûts, ses marges, ses
// fournisseurs ni ses stocks. Les allergènes ne sont jamais copiés : ils se
// lisent en direct (allergenesDuPlat de rangementFiches.js).
//
// Plats sous la forme de listPlats (camelCase : prixVente, photoUrl, actif,
// recettes) ; carte_plats et plat_formats tels que la base les rend.
// Util pur, testé par fiches.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────
import { grouperParCategorie } from '../utils/categoriesPlat.js';
import { LIMITES, arrondiChf, chfValide, idNeuf, photoNormalisee, articlesDe, copieContenu, LIBELLES_REGIMES } from './contenu.js';

const texte = (v) => String(v ?? '').trim();
// Coupé en caractères, jamais au milieu d'une paire UTF-16 (char_length de la base).
const coupe = (s, n) => [...s].slice(0, n).join('');
const actif = (p) => p && p.actif !== false;
const prixVenteDe = (p) => p?.prixVente ?? p?.prix_vente ?? null;
const photoDe = (p) => p?.photoUrl ?? p?.photo_url ?? null;

// Prix d'un plat pour la carte : ses formats dans leur ordre (6 au plus),
// sinon son prix de vente seul, sinon aucun prix.
export function prixDuPlat(plat, formats) {
  const siens = (formats || [])
    .filter((f) => f && f.plat_id === plat?.id)
    .sort((a, b) => (Number(a.ordre) || 0) - (Number(b.ordre) || 0) || texte(a.libelle).localeCompare(texte(b.libelle)))
    .map((f) => ({ libelle: coupe(texte(f.libelle), LIMITES.libelle), chf: arrondiChf(f.prix) }))
    .filter((p) => p.chf !== null && chfValide(p.chf))
    .slice(0, LIMITES.prix);
  if (siens.length) return siens;
  const pv = arrondiChf(prixVenteDe(plat));
  return pv !== null && pv > 0 && chfValide(pv) ? [{ libelle: '', chf: pv }] : [];
}

// Champs d'un article tirés d'une fiche de plat.
export function champsDuPlat(plat, formats) {
  const description = coupe(texte(plat?.description), LIMITES.description);
  const photo = photoDe(plat);
  return {
    nom: coupe(texte(plat?.nom), LIMITES.nom),
    description: description || null,
    prix: prixDuPlat(plat, formats),
    photo: photoNormalisee(photo),
  };
}

// Article neuf pour un plat de la maison.
export function articleDuPlat(plat, formats, nouvelId = idNeuf) {
  return { id: nouvelId(), plat_id: plat.id, ...champsDuPlat(plat, formats), regimes: [], en_avant: false };
}

// C-11. Contenu bâti depuis les cartes choisies (carteIds, dans l'ordre
// choisi). Une carte cachée ne sert qu'au consultant, comme useCartes.
// Un volet par carte, une rubrique par catégorie de plat dans l'ordre de
// CATEGORIES_PLAT, les articles dans l'ordre de carte_plats. Plats actifs
// seulement. Identifiants neufs.
export function contenuDepuisCartes({ cartes, carteIds, plats, cartePlats, formats, role, nouvelId = idNeuf } = {}) {
  const parId = new Map((cartes || []).filter(Boolean).map((c) => [c.id, c]));
  const platsParId = new Map((plats || []).filter(Boolean).map((p) => [p.id, p]));
  const choisies = (carteIds || [])
    .map((id) => parId.get(id))
    .filter((c) => c && c.archive !== true && (c.masquee !== true || role === 'consultant'))
    .slice(0, LIMITES.volets);
  const volets = choisies.map((carte) => {
    const liens = (cartePlats || [])
      .filter((l) => l && l.carte_id === carte.id)
      .map((l, i) => ({ l, i }))
      .sort((a, b) => (Number(a.l.ordre) || 0) - (Number(b.l.ordre) || 0) || a.i - b.i);
    const vus = new Set();
    const platsCarte = [];
    liens.forEach(({ l }) => {
      const p = platsParId.get(l.plat_id);
      if (!actif(p) || vus.has(p.id) || !texte(p.nom)) return;
      vus.add(p.id);
      platsCarte.push(p);
    });
    const rubriques = grouperParCategorie(platsCarte).slice(0, LIMITES.rubriques).map(([categorie, ps]) => ({
      id: nouvelId(),
      titre: coupe(texte(categorie), LIMITES.titre),
      articles: ps.slice(0, LIMITES.articles).map((p) => articleDuPlat(p, formats, nouvelId)),
    }));
    return { id: nouvelId(), titre: coupe(texte(carte.nom), LIMITES.titre) || 'La carte', du: null, au: null, rubriques };
  });
  return { volets };
}

const memePrix = (a, b) => a.length === b.length
  && a.every((p, i) => texte(p.libelle) === texte(b[i].libelle) && Number(p.chf) === Number(b[i].chf));

export const CHAMPS_ECART = { nom: 'Nom', description: 'Description', prix: 'Prix', photo: 'Photo' };

// C-12. Écarts entre chaque article lié à un plat et la fiche de ce plat.
// Rend [{ cle, articleId, platId, nomArticle, champ, avant, apres }] ; un plat
// lié qui n'existe plus ou n'est plus actif donne une ligne champ 'plat'
// (rien à reprendre).
export function ecartsAvecFiches(contenu, plats, formats) {
  const parId = new Map((plats || []).filter(Boolean).map((p) => [p.id, p]));
  const ecarts = [];
  articlesDe(contenu).forEach(({ article }) => {
    if (!article?.plat_id) return;
    const plat = parId.get(article.plat_id);
    const base = { articleId: article.id, platId: article.plat_id, nomArticle: texte(article.nom) };
    if (!actif(plat)) {
      ecarts.push({ ...base, cle: `${article.id}:plat`, champ: 'plat', avant: null, apres: null });
      return;
    }
    const fiche = champsDuPlat(plat, formats);
    if (texte(article.nom) !== fiche.nom) ecarts.push({ ...base, cle: `${article.id}:nom`, champ: 'nom', avant: article.nom, apres: fiche.nom });
    if ((texte(article.description) || null) !== fiche.description) {
      ecarts.push({ ...base, cle: `${article.id}:description`, champ: 'description', avant: article.description ?? null, apres: fiche.description });
    }
    if (!memePrix(article.prix || [], fiche.prix)) ecarts.push({ ...base, cle: `${article.id}:prix`, champ: 'prix', avant: article.prix || [], apres: fiche.prix });
    if ((article.photo || null) !== fiche.photo) ecarts.push({ ...base, cle: `${article.id}:photo`, champ: 'photo', avant: article.photo ?? null, apres: fiche.photo });
  });
  return ecarts;
}

// Articles dont le prix diffère de celui de la fiche (le prix affiché doit
// être le prix encaissé) : Set d'identifiants d'articles.
export function articlesAuPrixDifferent(contenu, plats, formats) {
  return new Set(ecartsAvecFiches(contenu, plats, formats).filter((e) => e.champ === 'prix').map((e) => e.articleId));
}

// Reprend les écarts choisis (par leur `cle`) : rend un contenu neuf.
export function reprendreEcarts(contenu, ecarts, cles) {
  const choisis = new Set(cles || []);
  const copie = copieContenu(contenu);
  const parArticle = new Map();
  (ecarts || []).filter((e) => choisis.has(e.cle) && e.champ !== 'plat').forEach((e) => {
    if (!parArticle.has(e.articleId)) parArticle.set(e.articleId, []);
    parArticle.get(e.articleId).push(e);
  });
  articlesDe(copie).forEach(({ article }) => {
    (parArticle.get(article.id) || []).forEach((e) => { article[e.champ] = JSON.parse(JSON.stringify(e.apres)); });
  });
  return copie;
}

// C-14. Allergènes qui contredisent un régime. Ids du référentiel
// (src/utils/allergenes.js : 'lactose' pour le lait).
export const CONTRADICTIONS = {
  sans_gluten: ['gluten'],
  vegetalien: ['lactose', 'oeufs', 'poissons', 'crustaces', 'mollusques'],
  vegetarien: ['poissons', 'crustaces', 'mollusques'],
};

// Allergènes d'une liste qui contredisent un régime.
export function allergenesContraires(regime, allergeneIds) {
  const interdits = CONTRADICTIONS[regime] || [];
  return (allergeneIds || []).filter((a) => interdits.includes(a));
}

// Contradictions d'un contenu entier : [{ articleId, nom, regime, allergenes }].
// allergenesParPlat : Map ou objet plat_id -> { ids } (allergenesDuPlat).
// Un article sans plat lié n'a pas d'allergènes connus : rien à contredire.
export function contradictionsDuContenu(contenu, allergenesParPlat) {
  const lire = (id) => (allergenesParPlat instanceof Map ? allergenesParPlat.get(id) : allergenesParPlat?.[id]);
  const sortie = [];
  articlesDe(contenu).forEach(({ article }) => {
    if (!article?.plat_id) return;
    const ids = lire(article.plat_id)?.ids || [];
    (article.regimes || []).forEach((regime) => {
      const contraires = allergenesContraires(regime, ids);
      if (contraires.length) sortie.push({ articleId: article.id, nom: texte(article.nom), regime, allergenes: contraires });
    });
  });
  return sortie;
}

// Phrase d'une contradiction, nommant l'article (labelAllergene vient de l'appelant).
export function phraseContradiction(c, labelAllergene = (x) => x) {
  return `« ${c.nom} » est coché ${LIBELLES_REGIMES[c.regime].toLowerCase()}, mais sa fiche contient : ${c.allergenes.map(labelAllergene).join(', ').toLowerCase()}.`;
}

// Préparations d'un plat à vérifier avant de cocher un régime : toutes ses
// recettes liées (plat_recettes est une liste plate), cachées comprises, dans
// l'ordre de composition. Observation 0321 : une base mouillée au fond de
// volaille sous un plat végétarien. Rend [{ id, nom }].
export function preparationsAVerifier(plat, recettes) {
  const parId = new Map((recettes || []).filter(Boolean).map((r) => [r.id, r]));
  const vues = new Set();
  return (plat?.recettes || [])
    .map((pr, i) => ({ pr, i }))
    .sort((a, b) => (a.pr.ordre || 0) - (b.pr.ordre || 0) || (a.pr.role === 'principal' ? 0 : 1) - (b.pr.role === 'principal' ? 0 : 1) || a.i - b.i)
    .map(({ pr }) => parId.get(pr.recetteId))
    .filter((r) => r && !vues.has(r.id) && vues.add(r.id))
    .map((r) => ({ id: r.id, nom: texte(r.nom) }));
}
