// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive publique (/carte/<adresse>) : règles pures.
//
// Les allergènes d'un plat se calculent ici avec allergenesDuPlat, la règle de
// l'app et de la carte pour le client (toutes les recettes non archivées du
// plat, cachées comprises). La base ne rend que les identifiants et les
// allergènes des recettes : aucune seconde règle.
// ─────────────────────────────────────────────────────────────────────────────
import { allergenesDuPlat } from '../components/fiches/rangementFiches.js';
import { prixCarte, PHRASE_ALLERGIES_CARTE } from '../modules/recettes/carteClient.js';
import { jetonDepuisRecherche, jetonValide, libelleTable } from '../modules/recettes/carteGraphique/zones.js';
import { articlesDe, ouvertMaintenant } from '../commande/regles.js';
import { LANGUES, TEXTES, langueValide, libelleAllergene, textes } from './langues.js';

export { PHRASE_ALLERGIES_CARTE };

// La fiche porte le titre « Allergènes » : ses lignes n'ont pas de préfixe.
// Plat sans fiche : jamais une ligne vide, qui se lirait « aucun ».
// Le français vient du dictionnaire de la page (langues.js), source unique.
export const AUCUN_ALLERGENE = TEXTES.fr.aucunAllergene;
export const SANS_FICHE = TEXTES.fr.sansFiche;

export const LIBELLES_ACCORD = Object.fromEntries(Object.entries(TEXTES.fr.typesAccord).filter(([k]) => k !== 'autre'));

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
// langue : celle de la carte ; le nom et les descriptions arrivent déjà traduits.
// fichesParId (20.12.2026) : la description de la fiche salle posée sur la
// zone passe avant celle du plat ; sans elle, celle du plat reste.
export function ficheClient(plat, recettes, accordsParFiche, ficheId, langue = 'fr', fichesParId = null) {
  if (!plat) return null;
  const t = textes(langue);
  const a = allergenesDuPlat(
    { recettes: (plat.recettes || []).map((id) => ({ recetteId: id })) },
    (recettes || []).map((r) => ({ id: r.id, allergenesIds: r.allergenes || [] })),
  );
  const cases = [
    ...a.ids.map((id) => ({ id, libelle: libelleAllergene(id, langue) })),
    ...a.libres.map((v) => ({ id: '', libelle: String(v) })),
  ];
  let allergenes = t.aucunAllergene;
  if (a.sansFiche) allergenes = t.sansFiche;
  else if (cases.length) allergenes = cases.map((c) => c.libelle).join(', ');
  const accords = ((ficheId && accordsParFiche?.[ficheId]) || [])
    .filter((x) => x && String(x.nom || '').trim())
    .map((x) => ({
      type: (x.type !== 'autre' && t.typesAccord[x.type]) || t.typesAccord.autre,
      nom: String(x.nom).trim(),
      region: x.region ? String(x.region).trim() : '',
    }));
  return {
    id: plat.id,
    nom: String(plat.nom || '').trim(),
    description: String((ficheId && fichesParId?.[ficheId]?.description) || plat.description || '').trim(),
    prix: prixCarte(plat.prix),
    rupture: plat.rupture === true,
    allergenes,
    // Les mêmes, un par case du damier ; vide quand il n'y en a pas à montrer
    // (aucun déclaré, plat sans fiche) : la phrase le dit alors.
    cases: a.sansFiche ? [] : cases,
    sansFiche: a.sansFiche,
    accords,
  };
}

// Plats dans l'ordre de lecture de la carte (page par page, zone par zone),
// chacun une fois. Sans plat posé sur la carte, pas d'indice « Touchez un plat ».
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

export const articlesLibelle = (n, langue = 'fr') => textes(langue).articles(n);

// La carte à montrer à cette heure, miroir de carte_publique : la carte
// demandée quand elle n'a pas de plage, ou qu'une des siennes couvre l'heure ;
// sinon la première autre carte (dans l'ordre de la maison) dont une plage
// couvre l'heure ; sinon la carte demandée. Aucune plage ne veut pas dire « à
// toute heure » ici : une carte sans plage ne réclame aucun moment.
// Parmi les autres, celles de la langue de la carte demandée passent d'abord
// (lot 4) : la carte anglaise sert le midi anglais quand il existe.
// cartes : [{ adresse, plages, langue }] ; minutes : l'heure de Zurich depuis minuit.
export function carteServie({ demandee, cartes, minutes }) {
  const plages = (c) => (Array.isArray(c?.plages) ? c.plages : []);
  const liste = Array.isArray(cartes) ? cartes : [];
  const d = liste.find((c) => c.adresse === demandee);
  if (!d || !plages(d).length || ouvertMaintenant(plages(d), minutes)) return demandee;
  const langue = d.langue || 'fr';
  const ouvertes = liste.filter((c) => c.adresse !== demandee && plages(c).length && ouvertMaintenant(plages(c), minutes));
  const autre = ouvertes.find((c) => (c.langue || 'fr') === langue) || ouvertes[0];
  return autre ? autre.adresse : demandee;
}

// Les gestes de la table : libellés, question de confirmation, réponses.
// Le français ; textes(langue).gestes pour les autres langues.
export const GESTES = TEXTES.fr.gestes;

// Gestes permis par la réponse de carte_publique (avec le jeton d'une table).
export function gestesPermis(donnees) {
  if (!donnees?.table || !donnees.appels) return [];
  return ['serveur', 'addition'].filter((type) => donnees.appels[type] === true);
}

// La réponse de carte_appeler, en phrase pour le client.
// Rend { ok, texte } : ok faux garde le geste ouvert pour réessayer.
export function reponseAppel(type, r, langue = 'fr') {
  const t = textes(langue);
  const g = t.gestes[type];
  if (r?.ok) return { ok: true, texte: r.deja ? g.deja : g.fait };
  return { ok: false, texte: t.erreursAppel[r?.erreur] || t.erreursAppel.reseau };
}

// ── Lot 4 : les langues de la carte ──

// Le libellé de la table dans la langue de la carte : « Table 7 » devient
// « Tisch 7 » ; un nom choisi par la maison (« Table du chef ») reste tel quel.
export function libelleTableLangue(nom, langue = 'fr') {
  const fr = libelleTable(nom);
  if (!fr || !langueValide(langue) || langue === 'fr') return fr;
  const m = /^table\s+(\S+)$/i.exec(fr);
  return m && /\d/.test(m[1]) ? `${textes(langue).table} ${m[1]}` : fr;
}

// La langue demandée par l'adresse (?l=en), si elle est connue.
export function langueDepuisRecherche(recherche) {
  let l = '';
  try { l = new URLSearchParams(String(recherche || '')).get('l') || ''; } catch { l = ''; }
  l = l.trim().toLowerCase();
  return langueValide(l) ? l : '';
}

// La langue du téléphone, la première de sa liste seulement (« de-CH » : de).
export function langueAppareil(langues) {
  const premiere = Array.isArray(langues) ? langues[0] : langues;
  const l = String(premiere || '').trim().toLowerCase().split(/[-_]/)[0];
  return langueValide(l) ? l : '';
}

// Les versions d'une carte dans d'autres langues : les cartes publiées du même
// groupe, une par langue, dans l'ordre des langues de la page.
export function versionsDuGroupe(cartes, groupe) {
  if (!groupe) return [];
  const vues = new Set();
  return (Array.isArray(cartes) ? cartes : [])
    .filter((c) => c && c.groupe === groupe && langueValide(c.langue || 'fr'))
    .filter((c) => {
      const l = c.langue || 'fr';
      if (vues.has(l)) return false;
      vues.add(l);
      return true;
    })
    .sort((a, b) => LANGUES.indexOf(a.langue || 'fr') - LANGUES.indexOf(b.langue || 'fr'));
}

// La version à montrer au premier chargement : la langue de l'adresse, sinon
// celle du téléphone si le groupe l'a, sinon le français. Rend l'adresse de la
// version, ou '' quand la carte chargée convient. Rien n'est gardé sur
// l'appareil : la page relit l'adresse et le téléphone à chaque visite.
export function versionVoulue({ donnees, langueAdresse, langueTelephone }) {
  const versions = versionsDuGroupe(donnees?.cartes, donnees?.groupe);
  if (versions.length < 2) return '';
  const actuelle = donnees.langue || 'fr';
  const trouver = (l) => (l ? versions.find((v) => (v.langue || 'fr') === l) : null);
  const voulue = trouver(langueAdresse) || trouver(langueTelephone) || trouver('fr');
  return voulue && (voulue.langue || 'fr') !== actuelle ? voulue.adresse : '';
}

// Les cartes à choisir, en haut de la page : une par groupe, dans la langue de la
// carte ouverte quand elle existe, sinon en français, sinon la première.
export function cartesAffichees(cartes, langue = 'fr') {
  const liste = Array.isArray(cartes) ? cartes : [];
  const vus = new Set();
  const rendu = [];
  liste.forEach((c) => {
    if (!c) return;
    if (!c.groupe) { rendu.push(c); return; }
    if (vus.has(c.groupe)) return;
    vus.add(c.groupe);
    const meme = liste.filter((x) => x && x.groupe === c.groupe);
    rendu.push(meme.find((x) => (x.langue || 'fr') === langue) || meme.find((x) => (x.langue || 'fr') === 'fr') || c);
  });
  return rendu;
}

// Le zoom du téléphone (pincement) agrandit aussi ce qui est fixé à l'écran :
// une fiche ouverte sur une carte zoomée s'afficherait agrandie, en partie
// hors de l'écran. Ce cadre pose le voile sur la zone visible (visualViewport)
// et le ramène à l'échelle 1 : la fiche se lit comme sans zoom, et la carte
// garde le sien. Sans zoom (ou sans visualViewport), rien ne change.
// Le cadre est pris à l'ouverture : un pincement sur la fiche ouverte
// l'agrandit comme le reste de la page.
export function cadreVueZoomee(vue) {
  const echelle = Number(vue?.scale);
  const largeur = Number(vue?.width);
  const hauteur = Number(vue?.height);
  if (!Number.isFinite(echelle) || echelle <= 1.01) return null;
  if (!(largeur > 0) || !(hauteur > 0)) return null;
  return {
    left: Number(vue.offsetLeft) || 0,
    top: Number(vue.offsetTop) || 0,
    right: 'auto',
    bottom: 'auto',
    width: largeur * echelle,
    height: hauteur * echelle,
    transform: `scale(${1 / echelle})`,
    transformOrigin: '0 0',
  };
}
