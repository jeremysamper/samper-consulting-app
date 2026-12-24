// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 3 (D-7) : les langues de la page publique.
//
// La table carte_traductions (maison, langue, source, cible) sert telle quelle,
// la même que la carte interactive. Une langue s'affiche quand chaque texte de
// la version et des suggestions du jour a sa traduction ; sinon son lien
// n'apparaît pas et /en ou /de rend le français.
//
// Textes d'une version : titres des volets et des rubriques, nom, description
// et libellés de prix des articles. Le titre de la version n'en est pas : la
// lecture publique (carte_digitale_publique) ne rend pas sa traduction, la
// page ne l'affiche pas hors du français. Textes d'une
// suggestion : titre et description. Les régimes et les libellés de la page
// sont traduits par la page elle-même, jamais par la table.
//
// Util pur, partagé par l'éditeur (panneau « Langues ») et le rendu de la
// page. Testé par langues.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

export const LANGUES_CARTE = ['fr', 'en', 'de'];
export const LANGUES_TRADUITES = ['en', 'de'];
export const NOMS_LANGUES_CARTE = { fr: 'Français', en: 'English', de: 'Deutsch' };

// Les blancs de bord retirés comme par la base (btrim sur espace, tabulation,
// retour chariot et saut de ligne) : la clé de carte_traductions.source.
const texte = (v) => (typeof v === 'string' ? v.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '') : '');
export const cleSource = texte;

function ajouter(liste, vus, v) {
  const t = texte(v);
  if (t && !vus.has(t)) { vus.add(t); liste.push(t); }
}

// Textes d'une version (contenu C-5), dans l'ordre de lecture, sans doublon.
export function textesDeVersion(version) {
  const liste = [];
  const vus = new Set();
  (version?.contenu?.volets || []).forEach((volet) => {
    ajouter(liste, vus, volet?.titre);
    (volet?.rubriques || []).forEach((rubrique) => {
      ajouter(liste, vus, rubrique?.titre);
      (rubrique?.articles || []).forEach((a) => {
        ajouter(liste, vus, a?.nom);
        ajouter(liste, vus, a?.description);
        (a?.prix || []).forEach((p) => ajouter(liste, vus, p?.libelle));
      });
    });
  });
  return liste;
}

// Textes des suggestions données (titre, description), sans doublon.
export function textesDeSuggestions(suggestions) {
  const liste = [];
  const vus = new Set();
  (suggestions || []).forEach((s) => { ajouter(liste, vus, s?.titre); ajouter(liste, vus, s?.description); });
  return liste;
}

// Les suggestions à traduire depuis l'éditeur : celles du jour et à venir.
export const suggestionsATraduire = (suggestions, jourZurich) => (suggestions || [])
  .filter((s) => s && s.au && String(s.au) >= String(jourZurich || ''));

// Tous les textes à traduire, version d'abord, sans doublon.
export function textesATraduire(version, suggestions) {
  const vus = new Set();
  const liste = [];
  [...textesDeVersion(version), ...textesDeSuggestions(suggestions)].forEach((t) => ajouter(liste, vus, t));
  return liste;
}

const lire = (paires, source) => {
  if (!paires) return '';
  const v = paires instanceof Map ? paires.get(source) : paires[source];
  return texte(v);
};

// Couverture d'une langue : { total, traduits, manquants, complete }.
// Une liste vide n'est jamais complète : il n'y a rien à montrer.
export function couverture(textes, paires) {
  const liste = [...new Set((textes || []).map(texte).filter(Boolean))];
  const manquants = liste.filter((s) => !lire(paires, s));
  return { total: liste.length, traduits: liste.length - manquants.length, manquants, complete: liste.length > 0 && manquants.length === 0 };
}

// Phrase de couverture pour le panneau.
export function phraseCouverture({ total, traduits }) {
  if (!total) return 'Vous n’avez aucun texte à traduire.';
  if (traduits === total) return total > 1 ? `Les ${total} textes sont traduits.` : 'Le texte est traduit.';
  if (!traduits) return total > 1 ? `Sur les ${total} textes, aucun n’est encore traduit.` : "Le texte n’est pas traduit.";
  // Singulier pour 0 et 1, pluriel à partir de 2.
  return traduits < 2 ? `${traduits} texte traduit sur ${total}.` : `${traduits} textes traduits sur ${total}.`;
}

// Traduction d'un texte, ou le texte lui-même.
export function traduireTexte(source, paires) {
  const t = texte(source);
  return lire(paires, t) || t;
}
