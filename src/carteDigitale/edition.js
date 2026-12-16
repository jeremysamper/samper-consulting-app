// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 2 : gestes de l'éditeur sur un contenu (ranger, ajouter,
// retirer). Chaque geste rend un contenu neuf ; l'original ne bouge pas.
// Util pur, testé par edition.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────
import { copieContenu } from './contenu.js';

const borne = (i, n) => Math.max(0, Math.min(n, Number.isFinite(i) ? i : n));

// Déplace un élément d'une liste à l'index donné (index compté dans la liste
// sans l'élément déplacé).
export function deplacerDans(liste, id, index) {
  const i = liste.findIndex((x) => x.id === id);
  if (i < 0) return liste;
  const reste = liste.filter((_, k) => k !== i);
  reste.splice(borne(index, reste.length), 0, liste[i]);
  return reste;
}

export function deplacerVolet(contenu, voletId, index) {
  const c = copieContenu(contenu);
  c.volets = deplacerDans(c.volets, voletId, index);
  return c;
}

export function deplacerRubrique(contenu, voletId, rubriqueId, index) {
  const c = copieContenu(contenu);
  const v = c.volets.find((x) => x.id === voletId);
  if (v) v.rubriques = deplacerDans(v.rubriques, rubriqueId, index);
  return c;
}

// Déplace un article vers une rubrique (la sienne ou une autre), à l'index
// donné dans la rubrique d'arrivée, compté sans l'article déplacé.
export function deplacerArticle(contenu, articleId, rubriqueCibleId, index) {
  const c = copieContenu(contenu);
  let article = null;
  c.volets.forEach((v) => v.rubriques.forEach((r) => {
    const i = r.articles.findIndex((a) => a.id === articleId);
    if (i >= 0) [article] = r.articles.splice(i, 1);
  }));
  if (!article) return copieContenu(contenu);
  let pose = false;
  c.volets.forEach((v) => v.rubriques.forEach((r) => {
    if (r.id !== rubriqueCibleId || pose) return;
    r.articles.splice(borne(index, r.articles.length), 0, article);
    pose = true;
  }));
  return pose ? c : copieContenu(contenu);
}

// Avance ou recule d'un cran (clavier, flèches) : -1 ou +1.
export function decaler(liste, id, pas) {
  const i = liste.findIndex((x) => x.id === id);
  return i < 0 ? liste : deplacerDans(liste, id, i + pas);
}

// Applique fn à l'élément d'id donné (volet, rubrique ou article).
export function modifier(contenu, id, fn) {
  const c = copieContenu(contenu);
  c.volets.forEach((v, iv) => {
    if (v.id === id) c.volets[iv] = fn(v);
    v.rubriques.forEach((r, ir) => {
      if (r.id === id) v.rubriques[ir] = fn(r);
      r.articles.forEach((a, ia) => { if (a.id === id) r.articles[ia] = fn(a); });
    });
  });
  return c;
}

// Retire l'élément d'id donné (volet, rubrique ou article).
export function retirer(contenu, id) {
  const c = copieContenu(contenu);
  c.volets = c.volets.filter((v) => v.id !== id);
  c.volets.forEach((v) => {
    v.rubriques = v.rubriques.filter((r) => r.id !== id);
    v.rubriques.forEach((r) => { r.articles = r.articles.filter((a) => a.id !== id); });
  });
  return c;
}

export function ajouterVolet(contenu, volet) {
  const c = copieContenu(contenu);
  c.volets.push(volet);
  return c;
}

export function ajouterRubrique(contenu, voletId, rubrique) {
  return modifier(contenu, voletId, (v) => ({ ...v, rubriques: [...v.rubriques, rubrique] }));
}

export function ajouterArticles(contenu, rubriqueId, articles) {
  return modifier(contenu, rubriqueId, (r) => ({ ...r, articles: [...r.articles, ...articles] }));
}

// Plats déjà posés dans le contenu (pour ne pas les proposer deux fois).
export function platsPoses(contenu) {
  const ids = new Set();
  (contenu?.volets || []).forEach((v) => v.rubriques.forEach((r) => r.articles.forEach((a) => { if (a.plat_id) ids.add(a.plat_id); })));
  return ids;
}

// Contenus égaux (pour savoir s'il reste quelque chose à enregistrer).
export const memeContenu = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
