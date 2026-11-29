// ─────────────────────────────────────────────────────────────────────────────
// Plats vendus en détail (29.11.2026, demandé par Jérémy pour le « Plateau à
// table » du Rucher) : un plat qui regroupe plusieurs recettes se vend à la
// caisse recette par recette, un produit par recette, sans rien changer à la
// carte. La carte garde le plat ; la caisse montre ses recettes à sa place.
//
// Chaque recette y est vendue par un vrai plat : une ligne de caisse pointe
// toujours vers un plat de la base (clé étrangère), que la cuisine, la mise en
// place, les rapports et le taux de TVA lisent. Ce plat est créé à la demande
// depuis les réglages de la caisse, avec cette seule recette, sur aucune carte.
//
// Réglage de la maison, caisse_reglages.config.plats_detailles :
//   { [id du plat détaillé]: { [id de recette]: id du plat de cette recette } }
// Fonctions pures, testées par platsDetailles.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

const ID_MAX = 80;
const PLATS_MAX = 40;
const RECETTES_MAX = 40;

const idValable = (x) => typeof x === 'string' && x.trim() !== '' && x.length <= ID_MAX;
const objet = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// Lecture prudente du réglage : une valeur illisible ne détaille rien.
export function lirePlatsDetailles(v) {
  if (!objet(v)) return {};
  const sortie = {};
  Object.entries(v).slice(0, PLATS_MAX).forEach(([platId, recettes]) => {
    if (!idValable(platId) || !objet(recettes)) return;
    const m = {};
    Object.entries(recettes).slice(0, RECETTES_MAX).forEach(([rid, pid]) => {
      if (idValable(rid) && idValable(pid)) m[rid] = pid;
    });
    sortie[platId] = m;
  });
  return sortie;
}

// Les recettes d'un plat dans l'ordre de sa fiche (ordre, puis ordre de
// lecture), chacune une fois.
export function recettesDuPlat(plat) {
  const vues = new Set();
  return (plat?.recettes || [])
    .map((r, i) => ({ id: r?.recetteId, ordre: Number(r?.ordre) || 0, i }))
    .filter((r) => r.id && !vues.has(r.id) && vues.add(r.id))
    .sort((a, b) => a.ordre - b.ordre || a.i - b.i)
    .map((r) => r.id);
}

// Les plats qu'on peut vendre en détail : au moins deux recettes, hors
// boissons. Ceux déjà détaillés restent listés même sortis de la vente, pour
// qu'on puisse revenir en arrière.
export function platsDetaillables(articles, tous, detailles) {
  const regle = detailles || {};
  const vus = new Set();
  const sortie = [];
  (articles || []).forEach((a) => {
    if (!a || a.boisson || vus.has(a.id) || recettesDuPlat(a).length < 2) return;
    vus.add(a.id); sortie.push(a);
  });
  (tous || []).forEach((p) => {
    if (p && regle[p.id] && !vus.has(p.id)) { vus.add(p.id); sortie.push(p); }
  });
  return sortie;
}

// Le plat qui vend déjà une recette seule : cette seule recette, sur aucune
// carte, actif. Repris plutôt que recréé quand on détaille à nouveau.
export function platDeLaRecette(tous, recetteId) {
  return (tous || []).find((p) => (
    p && p.actif !== false
    && (p.recettes || []).length === 1 && p.recettes[0]?.recetteId === recetteId
    && !(p.carteIds || []).length
  )) || null;
}

// Les recettes d'un plat détaillé qui n'ont pas encore leur plat en base.
export function recettesSansPlat(plat, recettes, tous) {
  const ids = new Set((tous || []).map((p) => p?.id));
  return recettesDuPlat(plat).filter((rid) => !(recettes?.[rid] && ids.has(recettes[rid])));
}

// Les articles en vente, chaque plat détaillé remplacé par le plat de chacune
// de ses recettes, à sa place. `tous` : tous les plats habillés pour la caisse
// (articlesDeCaisse), où se trouvent les plats des recettes, qui ne sont sur
// aucune carte. Le plat de recette prend les cartes et le rang de boisson du
// plat détaillé (l'onglet d'une carte le montre). Un plat dont aucune recette
// n'a de plat lisible reste vendu entier.
export function detaillerArticles(articles, tous, detailles) {
  const regle = detailles || {};
  if (!Object.keys(regle).length) return articles || [];
  const parId = new Map((tous || []).filter(Boolean).map((p) => [p.id, p]));
  const vus = new Set();
  const sortie = [];
  const poser = (a) => { if (a && !vus.has(a.id)) { vus.add(a.id); sortie.push(a); } };
  (articles || []).forEach((a) => {
    const recettes = a && regle[a.id];
    if (!recettes) { poser(a); return; }
    const pieces = recettesDuPlat(a)
      .map((rid) => parId.get(recettes[rid]))
      .filter((p) => p && p.actif !== false && p.id !== a.id);
    if (!pieces.length) { poser(a); return; }
    pieces.forEach((p) => poser({
      ...p, carteIds: a.carteIds || [], boisson: Boolean(a.boisson), formats: p.formats || [], detailDe: a.id,
    }));
  });
  return sortie;
}
