import { nouvelId } from '../facturation/calculs.js';
import { calculer, ligneVide, majLigne, nettoyer, normaliser } from './gestes.js';

// ═══════════════════════════════════════════════════════════════════════════
// Options, variantes, acceptation et réglages du document (lot 5 des devis,
// plan du 01.12.2026, 2.2, 2.3 et 2.10) : fonctions pures sur le contenu
// riche, sans React, sans DOM, sans réseau. Le moteur (moteur.js) ne change
// pas : il sait déjà compter les options retenues et la variante retenue.
//
// Variantes. Une variante est une liste ordonnée d'ids de blocs ; un bloc peut
// appartenir à plusieurs variantes (bloc partagé) : le modifier change toutes
// celles qui le contiennent. L'écran travaille sur la vue d'une variante
// (vueDeVariante : un contenu à une variante, ses blocs dans son ordre), lui
// applique les gestes de gestes.js, puis la fusionne (fusionnerVue) :
//   - un bloc modifié l'est partout ;
//   - un bloc neuf entre dans la variante affichée seulement ;
//   - un bloc retiré de la vue est supprimé du devis, de toutes les variantes
//     (« Supprimer le bloc ») ; « Retirer de cette variante » est un geste à
//     part (retirerDeVariante), qui ne supprime rien.
// ═══════════════════════════════════════════════════════════════════════════

const liste = (v) => (Array.isArray(v) ? v : []);
const nouvelIdBloc = () => nouvelId().replace(/^l-/, 'b-');

// ── Variantes ──────────────────────────────────────────────────────────────
export const avecVariantes = (contenu) => normaliser(contenu).variantes.length > 1;

// Id de la variante à montrer : celle demandée si elle existe, sinon la
// variante retenue, sinon la première.
export function varianteAffichee(contenu, id) {
  const c = normaliser(contenu);
  if (c.variantes.some((v) => v.id === id)) return id;
  return c.varianteRetenue || c.variantes[0].id;
}

// Nombre de variantes qui contiennent le bloc.
export const nbVariantesDuBloc = (contenu, blocId) => normaliser(contenu).variantes.filter((v) => v.blocs.includes(blocId)).length;

export function vueDeVariante(contenu, id) {
  const c = normaliser(contenu);
  if (c.variantes.length < 2) return c;
  const v = c.variantes.find((x) => x.id === id) || c.variantes[0];
  const parId = new Map(c.blocs.map((b) => [b.id, b]));
  return normaliser({ ...c, blocs: v.blocs.map((b) => parId.get(b)), variantes: [{ id: v.id, nom: v.nom, blocs: v.blocs }], varianteRetenue: null });
}

export function fusionnerVue(contenu, id, vue) {
  const c = normaliser(contenu);
  const vn = normaliser(vue);
  if (c.variantes.length < 2) return normaliser({ ...vn, varianteRetenue: c.varianteRetenue });
  const v = c.variantes.find((x) => x.id === id) || c.variantes[0];
  const apres = vn.blocs.map((b) => b.id);
  const garde = new Set(apres);
  const supprimes = new Set(v.blocs.filter((b) => !garde.has(b)));
  const parId = new Map(vn.blocs.map((b) => [b.id, b]));
  const connus = new Set(c.blocs.map((b) => b.id));
  const blocs = [
    ...c.blocs.filter((b) => !supprimes.has(b.id)).map((b) => parId.get(b.id) || b),
    ...vn.blocs.filter((b) => !connus.has(b.id)),
  ];
  const variantes = c.variantes.map((x) => (x.id === v.id
    ? { ...x, blocs: apres }
    : { ...x, blocs: x.blocs.filter((b) => !supprimes.has(b)) }));
  return normaliser({ ...vn, blocs, variantes, varianteRetenue: c.varianteRetenue });
}

// Une variante neuve copie la liste de blocs de la variante affichée : tous
// ses blocs sont partagés. Rend { contenu, id }.
export function ajouterVariante(contenu, depuisId, nom = '') {
  const c = normaliser(contenu);
  const source = c.variantes.find((v) => v.id === depuisId) || c.variantes[0];
  const pris = new Set(c.variantes.map((v) => v.id));
  let n = c.variantes.length + 1;
  while (pris.has(`v${n}`)) n += 1;
  const id = `v${n}`;
  const variante = { id, nom: String(nom || '').trim() || `Proposition ${c.variantes.length + 1}`, blocs: [...source.blocs] };
  return { contenu: normaliser({ ...c, variantes: [...c.variantes, variante] }), id };
}

export const renommerVariante = (contenu, id, nom) => {
  const c = normaliser(contenu);
  return normaliser({ ...c, variantes: c.variantes.map((v) => (v.id === id ? { ...v, nom: String(nom ?? '') } : v)) });
};

// Supprimer une variante : ses blocs propres partent avec elle, les blocs
// partagés restent aux autres. La dernière variante ne se supprime pas ; seule,
// elle redonne son ordre aux blocs.
export function supprimerVariante(contenu, id) {
  const c = normaliser(contenu);
  if (c.variantes.length < 2 || !c.variantes.some((v) => v.id === id)) return c;
  const variantes = c.variantes.filter((v) => v.id !== id);
  const gardes = new Set(variantes.flatMap((v) => v.blocs));
  const parId = new Map(c.blocs.map((b) => [b.id, b]));
  const blocs = variantes.length === 1
    ? variantes[0].blocs.map((b) => parId.get(b))
    : c.blocs.filter((b) => gardes.has(b.id));
  return normaliser({ ...c, blocs, variantes, varianteRetenue: c.varianteRetenue === id ? null : c.varianteRetenue });
}

// « Dupliquer pour cette variante » : une copie propre à la variante prend la
// place du bloc partagé, les autres variantes gardent l'original. Rend
// { contenu, id }.
export function dupliquerPourVariante(contenu, varianteId, blocId) {
  const c = normaliser(contenu);
  const v = c.variantes.find((x) => x.id === varianteId);
  const i = c.blocs.findIndex((b) => b.id === blocId);
  if (!v || i < 0 || !v.blocs.includes(blocId)) return { contenu: c, id: null };
  const source = JSON.parse(JSON.stringify(c.blocs[i]));
  const copie = source.type === 'lignes'
    ? { ...source, id: nouvelIdBloc(), lignes: liste(source.lignes).map((l) => ({ ...l, id: nouvelId() })) }
    : { ...source, id: nouvelIdBloc() };
  const blocs = [...c.blocs];
  blocs.splice(i + 1, 0, copie);
  const variantes = c.variantes.map((x) => (x.id === varianteId ? { ...x, blocs: x.blocs.map((b) => (b === blocId ? copie.id : b)) } : x));
  return { contenu: normaliser({ ...c, blocs, variantes }), id: copie.id };
}

// « Retirer de cette variante » : seulement pour un bloc partagé (retiré de sa
// dernière variante, il serait perdu ; c'est alors « Supprimer le bloc »).
export function retirerDeVariante(contenu, varianteId, blocId) {
  const c = normaliser(contenu);
  if (nbVariantesDuBloc(c, blocId) < 2) return c;
  return normaliser({ ...c, variantes: c.variantes.map((v) => (v.id === varianteId ? { ...v, blocs: v.blocs.filter((b) => b !== blocId) } : v)) });
}

// ── Options ────────────────────────────────────────────────────────────────
// Une option porte un état : proposée (par défaut), retenue, refusée. Seules
// les retenues comptent (moteur). Une ligne ou un bloc menu (sous l'id du
// bloc, comme dans le moteur) peut être une option ; pour un bloc de lignes,
// « Passer en option » vaut pour chacune de ses lignes remplies.
export const ETATS_OPTION = [
  { id: 'proposee', label: 'Proposée' },
  { id: 'retenue', label: 'Retenue' },
  { id: 'refusee', label: 'Refusée' },
];
const etatLu = (o) => (ETATS_OPTION.some((e) => e.id === o?.etat) ? o.etat : 'proposee');

const blocDe = (contenu, id) => liste(contenu?.blocs).find((b) => b.id === id) || null;
// Un menu ou un forfait (lot 6) porte son option sur le bloc entier, sous
// l'id du bloc, comme dans le moteur.
const optionDuBloc = (bloc) => bloc?.type === 'menu' || bloc?.type === 'forfait';
const estBlocMenu = (contenu, id) => optionDuBloc(blocDe(contenu, id));
const mapBloc = (contenu, id, f) => normaliser({ ...contenu, blocs: liste(contenu.blocs).map((b) => (b.id === id ? f(b) : b)) });

// Pose (ou retire, avec null) l'option d'une ligne, d'un bloc menu ou d'un forfait.
function poserOption(contenu, id, option) {
  const c = normaliser(contenu);
  return estBlocMenu(c, id) ? mapBloc(c, id, (b) => ({ ...b, option })) : majLigne(c, id, { option });
}

export const passerEnOption = (contenu, id) => poserOption(contenu, id, { etat: 'proposee' });
export const retirerOption = (contenu, id) => poserOption(contenu, id, null);
export const etatOption = (contenu, id, etat) => poserOption(contenu, id, { etat: etatLu({ etat }) });

// Un bloc est en option quand c'est un menu ou un forfait en option, ou un
// bloc de lignes dont toutes les lignes remplies sont des options.
export function blocEnOption(bloc) {
  if (!bloc) return false;
  if (optionDuBloc(bloc)) return Boolean(bloc.option);
  const remplies = liste(bloc.lignes).filter((l) => !ligneVide(l));
  return remplies.length > 0 && remplies.every((l) => l.option);
}
export const blocAUneOption = (bloc) => (optionDuBloc(bloc) ? Boolean(bloc.option) : liste(bloc?.lignes).some((l) => l.option));

export function passerBlocEnOption(contenu, blocId) {
  const c = normaliser(contenu);
  if (estBlocMenu(c, blocId)) return passerEnOption(c, blocId);
  return mapBloc(c, blocId, (b) => ({
    ...b, lignes: liste(b.lignes).map((l) => (ligneVide(l) || l.option ? l : { ...l, option: { etat: 'proposee' } })),
  }));
}

export function retirerOptionsDuBloc(contenu, blocId) {
  const c = normaliser(contenu);
  if (estBlocMenu(c, blocId)) return retirerOption(c, blocId);
  return mapBloc(c, blocId, (b) => ({ ...b, lignes: liste(b.lignes).map((l) => (l.option ? { ...l, option: null } : l)) }));
}

// ── Acceptation ────────────────────────────────────────────────────────────
// État proposé pour chaque option de la variante retenue : une option
// retenue le reste, une refusée aussi ; une option encore proposée est
// refusée par défaut (l'écran le dit avant de valider).
export const etatALAcceptation = (etat) => (etat === 'retenue' ? 'retenue' : 'refusee');

export function etatsInitiaux(options) {
  return Object.fromEntries(liste(options).map((o) => [o.ligneId, etatALAcceptation(o.etat)]));
}

// Contenu définitif : variante retenue posée (avec deux variantes ou plus),
// options de cette variante tranchées (une « proposée » devient refusée).
// Les options des autres variantes ne bougent pas.
export function contenuAccepte(contenu, { varianteRetenue = null, etats = {} } = {}) {
  const c = normaliser(contenu);
  const plusieurs = c.variantes.length > 1;
  const vid = plusieurs ? varianteAffichee(c, varianteRetenue) : null;
  const dansVariante = new Set((plusieurs ? c.variantes.find((v) => v.id === vid) : c.variantes[0]).blocs);
  const trancher = (o, id) => (o ? { ...o, etat: etats[id] === 'retenue' || etats[id] === 'refusee' ? etats[id] : etatALAcceptation(o.etat) } : o);
  const blocs = c.blocs.map((b) => {
    if (!dansVariante.has(b.id)) return b;
    if (optionDuBloc(b)) return b.option ? { ...b, option: trancher(b.option, b.id) } : b;
    return { ...b, lignes: liste(b.lignes).map((l) => (l.option ? { ...l, option: trancher(l.option, l.id) } : l)) };
  });
  return normaliser({ ...c, blocs, varianteRetenue: plusieurs ? vid : c.varianteRetenue });
}

// Égalité au sens de jsonb : l'ordre des clés ne compte pas.
const trie = (v) => {
  if (Array.isArray(v)) return v.map(trie);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, trie(v[k])]));
  return v;
};
export const memeContenu = (a, b) => JSON.stringify(trie(a ?? null)) === JSON.stringify(trie(b ?? null));

// Ce que l'acceptation écrit. Rend { erreur } ou { contenu, lignes, total,
// change } ; `change` faux : le contenu enregistré est déjà le définitif,
// seul le statut change (la dernière version envoyée passe en acceptée).
// Un devis v1 (sans contenu) ne porte ni variante ni option : statut seul.
export function preparerAcceptation(devis, { varianteRetenue = null, etats = {}, taux, date }) {
  if (!devis?.contenu || devis.contenu.v !== 2) return { contenu: null, lignes: null, total: devis?.total ?? 0, change: false };
  const avant = nettoyer(devis.contenu);
  const definitif = nettoyer(contenuAccepte(avant, { varianteRetenue, etats }));
  const calcul = calculer(definitif, { taux, date });
  if (!calcul) return { erreur: 'Les taux de TVA ne sont pas lus : le devis ne peut pas être accepté.' };
  if (calcul.erreurs.length) return { erreur: "Le devis contient une ligne qui ne se calcule pas : ouvrez-le et corrigez-la avant de l'accepter." };
  return { contenu: definitif, lignes: calcul.lignes, total: calcul.total, change: !memeContenu(definitif, avant) };
}

// Contenu lu pour écrire le groupe : un bloc menu en option non retenue ne
// part pas en cuisine (il est retiré de la variante comptée).
export function contenuPourGroupe(contenu) {
  if (!contenu || contenu.v !== 2) return contenu;
  const c = normaliser(contenu);
  const horsCompte = new Set(c.blocs.filter((b) => b.type === 'menu' && b.option && b.option.etat !== 'retenue').map((b) => b.id));
  if (!horsCompte.size) return contenu;
  const vid = c.varianteRetenue || c.variantes[0].id;
  return {
    ...c,
    varianteRetenue: vid,
    variantes: c.variantes.map((v) => (v.id === vid ? { ...v, blocs: v.blocs.filter((b) => !horsCompte.has(b)) } : v)),
  };
}

// ── Réglages du document client (contenu.affichage) ────────────────────────
export const AFFICHAGE_DEFAUT = { prixUnitaires: true, detailMenus: true, tvaParLigne: false, sousTotaux: true };
export const REGLAGES_AFFICHAGE = [
  { id: 'prixUnitaires', label: 'Prix unitaires' },
  { id: 'detailMenus', label: 'Détail des menus' },
  { id: 'tvaParLigne', label: 'TVA par ligne' },
  { id: 'sousTotaux', label: 'Sous-totaux' },
];

export function affichageDe(contenu) {
  const a = contenu?.affichage && typeof contenu.affichage === 'object' ? contenu.affichage : {};
  return Object.fromEntries(Object.entries(AFFICHAGE_DEFAUT).map(([k, d]) => [k, typeof a[k] === 'boolean' ? a[k] : d]));
}

export const poserAffichage = (contenu, champs) => normaliser({ ...contenu, affichage: { ...affichageDe(contenu), ...champs } });

// Notes pour le client : imprimées sur le PDF (les notes internes, jamais).
export const poserNotesClient = (contenu, texte) => normaliser({ ...contenu, notesClient: String(texte ?? '') });
