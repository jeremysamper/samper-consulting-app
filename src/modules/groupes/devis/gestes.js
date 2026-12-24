import { centimes, convertirPrix, francs, nouvelId, normaliserPrix, normaliserQuantite } from '../facturation/calculs.js';
import { calculerDevis, contenuDepuisLignes, etatForfait } from './moteur.js';
import { natureDuCode, tauxEnVigueur } from './tauxTva.js';
import { FAMILLE_DEFAUT } from './referentiel.js';

// ═══════════════════════════════════════════════════════════════════════════
// Gestes de l'éditeur des devis v2 (lot 2) : fonctions pures sur le contenu
// riche (plan du 01.12.2026, 2.2), sans React, sans DOM, sans réseau. Chaque
// geste rend un nouveau contenu ; l'écran (DevisEcran.jsx) ne fait que les
// appeler et afficher ce que le moteur calcule.
//
// Le lot 2 édite des blocs de lignes. Avec une seule variante, elle est le
// miroir des blocs, refaite à chaque geste. Les variantes (lot 5) vivent dans
// variantes.js : l'écran applique ces gestes à la vue d'une variante, puis la
// fusionne dans le contenu complet.
// ═══════════════════════════════════════════════════════════════════════════

const nouvelIdBloc = () => nouvelId().replace(/^l-/, 'b-');

export function nouvelleLigne(partiel = {}) {
  return {
    id: nouvelId(),
    genre: 'prestation',
    libelle: '',
    detail: '',
    quantite: 1,
    quantiteLien: null,
    unite: null,
    prixUnitaire: 0,
    remise: null,
    offert: false,
    option: null,
    // Aucun taux par défaut : une ligne neuve part en « TVA à choisir ».
    tvaCode: null,
    tvaTaux: null,
    // La ligne hérite de la famille de son bloc (lue par le moteur).
    categorieId: null,
    ...partiel,
  };
}

export function nouveauBloc(partiel = {}) {
  return { id: nouvelIdBloc(), type: 'lignes', titre: '', categorieId: FAMILLE_DEFAUT, lignes: [], ...partiel };
}

// Forfait mixte (lot 6, D9) : un prix unique pour le client, fait de
// composants posés par l'établissement (moteur.js, etatForfait). Par personne,
// la quantité suit les convives (total par défaut) ; global, elle vaut 1.
export function nouveauForfait(partiel = {}) {
  return {
    id: nouvelIdBloc(),
    type: 'forfait',
    titre: 'Forfait',
    categorieId: FAMILLE_DEFAUT,
    prix: { mode: 'personne', montant: null },
    quantite: { lien: 'total', valeur: 1 },
    composants: [],
    option: null,
    ...partiel,
  };
}

export const nouveauComposant = (partiel = {}) => ({
  id: nouvelId().replace(/^l-/, 'c-'),
  libelle: '',
  part: { type: 'montant', valeur: null },
  tvaCode: null,
  tvaTaux: null,
  ...partiel,
});

// Contenu v2 propre : blocs lisibles. Une seule variante suit l'ordre des
// blocs ; deux variantes ou plus gardent chacune sa liste (blocs partagés),
// sans id introuvable ni doublon. Un bloc qu'aucune variante ne contient
// rejoint la première : rien ne se perd en silence. La variante retenue
// n'est gardée que si elle existe.
export function normaliser(contenu) {
  const blocs = (Array.isArray(contenu?.blocs) ? contenu.blocs : []).filter((b) => b && typeof b === 'object');
  const ids = new Set(blocs.map((b) => b.id));
  const vuesV = new Set();
  const saisies = (Array.isArray(contenu?.variantes) ? contenu.variantes : [])
    .filter((v) => v && v.id && !vuesV.has(v.id) && vuesV.add(v.id));
  let variantes;
  if (saisies.length < 2) {
    const premiere = saisies[0] || null;
    variantes = [{ id: premiere?.id || 'v1', nom: premiere?.nom || 'Proposition', blocs: blocs.map((b) => b.id) }];
  } else {
    variantes = saisies.map((v) => {
      const vus = new Set();
      return {
        id: v.id,
        nom: v.nom || '',
        blocs: (Array.isArray(v.blocs) ? v.blocs : []).filter((id) => ids.has(id) && !vus.has(id) && vus.add(id)),
      };
    });
    const ranges = new Set(variantes.flatMap((v) => v.blocs));
    const orphelins = blocs.map((b) => b.id).filter((id) => !ranges.has(id));
    if (orphelins.length) variantes[0] = { ...variantes[0], blocs: [...variantes[0].blocs, ...orphelins] };
  }
  const retenue = variantes.some((v) => v.id === contenu?.varianteRetenue) ? contenu.varianteRetenue : null;
  return {
    ...(contenu || {}),
    v: 2,
    prixMode: contenu?.prixMode || 'ttc',
    convives: contenu?.convives && typeof contenu.convives === 'object' ? contenu.convives : {},
    blocs,
    variantes,
    varianteRetenue: retenue,
    remiseGlobale: contenu?.remiseGlobale ?? null,
  };
}

const avecBlocs = (contenu, f) => normaliser({ ...contenu, blocs: f(contenu.blocs || []) });
const lignesDe = (bloc) => (Array.isArray(bloc?.lignes) ? bloc.lignes : []);

function position(contenu, ligneId) {
  const blocs = contenu.blocs || [];
  for (let bi = 0; bi < blocs.length; bi += 1) {
    const li = lignesDe(blocs[bi]).findIndex((l) => l.id === ligneId);
    if (li >= 0) return { bi, li };
  }
  return null;
}

export function trouverLigne(contenu, ligneId) {
  const p = position(contenu, ligneId);
  return p ? { ...p, bloc: contenu.blocs[p.bi], ligne: contenu.blocs[p.bi].lignes[p.li] } : null;
}

const mapLigne = (contenu, ligneId, f) => avecBlocs(contenu, (blocs) => blocs.map((b) => (
  lignesDe(b).some((l) => l.id === ligneId) ? { ...b, lignes: b.lignes.map((l) => (l.id === ligneId ? f(l) : l)) } : b
)));
const mapBloc = (contenu, blocId, f) => avecBlocs(contenu, (blocs) => blocs.map((b) => (b.id === blocId ? f(b) : b)));
// Un bloc menu se compte comme une ligne (ligneDuMenu du moteur) : son taux
// de TVA se pose sur le bloc, sous l'id du bloc.
const estBlocMenu = (contenu, id) => (contenu.blocs || []).some((b) => b.id === id && b.type === 'menu');
const majCible = (contenu, id, champs) => (estBlocMenu(contenu, id)
  ? mapBloc(contenu, id, (b) => ({ ...b, ...champs }))
  : majLigne(contenu, id, champs));

// ── Convives et quantités liées ────────────────────────────────────────────
// Même règle que le moteur : « total » = adultes + enfants quand il n'est pas
// donné ; sans valeur lisible chez les convives, null (la saisie reste).
export function valeurConvives(convives, lien) {
  const c = convives || {};
  const lu = (cle) => (c[cle] === null || c[cle] === undefined || c[cle] === '' || !Number.isFinite(Number(c[cle])) ? null : Number(c[cle]));
  if (!lien) return null;
  let v = lu(lien);
  if (lien === 'total' && v === null && (lu('adultes') !== null || lu('enfants') !== null)) v = (lu('adultes') || 0) + (lu('enfants') || 0);
  return v;
}

export const quantiteEffective = (contenu, ligne) => normaliserQuantite(valeurConvives(contenu?.convives, ligne?.quantiteLien) ?? ligne?.quantite);

export function majConvives(contenu, champs) {
  const convives = { ...(contenu.convives || {}) };
  Object.entries(champs).forEach(([cle, v]) => {
    const n = v === '' || v === null || v === undefined ? null : Math.max(0, Math.round(Number(String(v).replace(/\D/g, '')) || 0));
    if (n === null) delete convives[cle]; else convives[cle] = n;
  });
  return normaliser({ ...contenu, convives });
}

// ── Lignes ─────────────────────────────────────────────────────────────────
export const majLigne = (contenu, ligneId, champs) => mapLigne(contenu, ligneId, (l) => ({ ...l, ...champs }));

// Saisir une quantité à la main détache la ligne de ses convives.
export const saisirQuantite = (contenu, ligneId, valeur) => mapLigne(contenu, ligneId, (l) => ({ ...l, quantite: valeur, quantiteLien: null }));

// Lier : la quantité suit les convives (et garde leur valeur, qui reste si la
// ligne est détachée plus tard). Délier : la ligne garde la quantité qu'elle
// affichait.
export function lierQuantite(contenu, ligneId, lien) {
  return mapLigne(contenu, ligneId, (l) => {
    if (!lien) return { ...l, quantite: quantiteEffective(contenu, l), quantiteLien: null };
    const v = valeurConvives(contenu.convives, lien);
    return { ...l, quantiteLien: lien, quantite: v ?? normaliserQuantite(l.quantite) };
  });
}

// Ajoute une ligne au bloc (au dernier bloc sans bloc donné ; un bloc naît
// s'il n'y en a aucun). Rend { contenu, id }.
export function ajouterLigne(contenu, blocId = null, partiel = {}) {
  const ligne = nouvelleLigne(partiel);
  let base = contenu;
  // Une ligne ne va que dans un bloc de lignes (un menu porte des plats, un
  // forfait des composants).
  const deLignes = (b) => b.type === 'lignes';
  if (!(base.blocs || []).some(deLignes)) base = ajouterBloc(base, { titre: 'Prestations' }).contenu;
  const cible = blocId && base.blocs.some((b) => b.id === blocId && deLignes(b)) ? blocId : base.blocs.filter(deLignes).at(-1).id;
  return { contenu: mapBloc(base, cible, (b) => ({ ...b, lignes: [...lignesDe(b), ligne] })), id: ligne.id };
}

export function dupliquerLigne(contenu, ligneId) {
  const t = trouverLigne(contenu, ligneId);
  if (!t) return { contenu, id: null };
  const copie = { ...JSON.parse(JSON.stringify(t.ligne)), id: nouvelId() };
  return {
    contenu: mapBloc(contenu, t.bloc.id, (b) => {
      const lignes = [...b.lignes];
      lignes.splice(t.li + 1, 0, copie);
      return { ...b, lignes };
    }),
    id: copie.id,
  };
}

export function retirerLigne(contenu, ligneId) {
  return avecBlocs(contenu, (blocs) => blocs.map((b) => (b.type !== 'lignes' ? b : { ...b, lignes: lignesDe(b).filter((l) => l.id !== ligneId) })));
}

// Pose la ligne dans le bloc donné, avant la ligne `avantId` (à la fin sans
// elle). La ligne retirée d'abord, l'ordre des autres ne bouge pas.
export function deplacerLigneAvant(contenu, ligneId, blocId, avantId = null) {
  const t = trouverLigne(contenu, ligneId);
  if (!t || !(contenu.blocs || []).some((b) => b.id === blocId && b.type === 'lignes') || avantId === ligneId) return contenu;
  const sans = retirerLigne(contenu, ligneId);
  return mapBloc(sans, blocId, (b) => {
    const lignes = [...lignesDe(b)];
    const i = avantId ? lignes.findIndex((l) => l.id === avantId) : -1;
    lignes.splice(i >= 0 ? i : lignes.length, 0, t.ligne);
    return { ...b, lignes };
  });
}

export const passerDansBloc = (contenu, ligneId, blocId) => deplacerLigneAvant(contenu, ligneId, blocId, null);

// Monter (-1) ou descendre (+1) d'un rang ; au bord d'un bloc, la ligne passe
// à la fin du bloc précédent ou en tête du suivant.
export function deplacerLigne(contenu, ligneId, sens) {
  const t = trouverLigne(contenu, ligneId);
  if (!t || !sens) return contenu;
  const blocs = contenu.blocs;
  const lignes = t.bloc.lignes;
  const j = t.li + (sens < 0 ? -1 : 1);
  if (j >= 0 && j < lignes.length) {
    return mapBloc(contenu, t.bloc.id, (b) => {
      const l = [...b.lignes];
      [l[t.li], l[j]] = [l[j], l[t.li]];
      return { ...b, lignes: l };
    });
  }
  // Au bord, le bloc de lignes voisin ; un bloc menu ou forfait se saute.
  const voisin = sens < 0
    ? blocs.slice(0, t.bi).filter((b) => b.type === 'lignes').at(-1)
    : blocs.slice(t.bi + 1).find((b) => b.type === 'lignes');
  if (!voisin) return contenu;
  if (sens < 0) return deplacerLigneAvant(contenu, ligneId, voisin.id, null);
  return deplacerLigneAvant(contenu, ligneId, voisin.id, lignesDe(voisin)[0]?.id || null);
}

// Remise de ligne : { type: 'pct' | 'montant', valeur }, ou null pour la retirer.
export const poserRemise = (contenu, ligneId, remise) => majLigne(contenu, ligneId, { remise: remise || null });
export const basculerOffert = (contenu, ligneId) => mapLigne(contenu, ligneId, (l) => ({ ...l, offert: !l.offert }));

// ── Blocs ──────────────────────────────────────────────────────────────────
export function ajouterBloc(contenu, partiel = {}) {
  const bloc = nouveauBloc(partiel);
  return { contenu: avecBlocs(contenu, (blocs) => [...blocs, bloc]), id: bloc.id };
}

export const renommerBloc = (contenu, blocId, titre) => mapBloc(contenu, blocId, (b) => ({ ...b, titre }));
export const changerFamille = (contenu, blocId, categorieId) => mapBloc(contenu, blocId, (b) => ({ ...b, categorieId }));

export function deplacerBloc(contenu, blocId, sens) {
  return avecBlocs(contenu, (blocs) => {
    const i = blocs.findIndex((b) => b.id === blocId);
    const j = i + (sens < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= blocs.length) return blocs;
    const l = [...blocs];
    [l[i], l[j]] = [l[j], l[i]];
    return l;
  });
}

export function dupliquerBloc(contenu, blocId) {
  const i = (contenu.blocs || []).findIndex((b) => b.id === blocId);
  if (i < 0) return { contenu, id: null };
  const source = JSON.parse(JSON.stringify(contenu.blocs[i]));
  let copie = { ...source, id: nouvelIdBloc() };
  if (source.type === 'lignes') copie = { ...copie, lignes: lignesDe(source).map((l) => ({ ...l, id: nouvelId() })) };
  // Un forfait copié a ses composants à lui (ids neufs).
  if (source.type === 'forfait') copie = { ...copie, composants: composantsDe(source).map((c) => ({ ...c, id: nouveauComposant().id })) };
  return {
    contenu: avecBlocs(contenu, (blocs) => { const l = [...blocs]; l.splice(i + 1, 0, copie); return l; }),
    id: copie.id,
  };
}

export const retirerBloc = (contenu, blocId) => avecBlocs(contenu, (blocs) => blocs.filter((b) => b.id !== blocId));

// Remise globale : { type, valeur, libelle }, ou null.
export const poserRemiseGlobale = (contenu, remise) => normaliser({ ...contenu, remiseGlobale: remise || null });

// ── Forfaits mixtes (lot 6) ────────────────────────────────────────────────
const mapForfait = (contenu, blocId, f) => mapBloc(contenu, blocId, (b) => (b.type === 'forfait' ? f(b) : b));
const composantsDe = (b) => (Array.isArray(b?.composants) ? b.composants : []);
// Un composant sans libellé ni part ne compte pas (comme une ligne vide).
export const composantVide = (c) => !String(c?.libelle || '').trim() && !String(c?.part?.valeur ?? '').trim();

export function ajouterForfait(contenu, partiel = {}) {
  const bloc = nouveauForfait(partiel);
  return { contenu: avecBlocs(contenu, (blocs) => [...blocs, bloc]), id: bloc.id };
}

// champs : titre, prix ({ mode, montant }), quantite ({ lien, valeur }), option.
export const majForfait = (contenu, blocId, champs) => mapForfait(contenu, blocId, (b) => ({ ...b, ...champs }));

// Lier ou délier la quantité d'un forfait par personne, comme une ligne.
export function lierQuantiteForfait(contenu, blocId, lien) {
  return mapForfait(contenu, blocId, (b) => {
    const q = b.quantite && typeof b.quantite === 'object' ? b.quantite : { lien: null, valeur: b.quantite };
    if (!lien) return { ...b, quantite: { lien: null, valeur: normaliserQuantite(valeurConvives(contenu.convives, q.lien) ?? q.valeur) } };
    return { ...b, quantite: { lien, valeur: valeurConvives(contenu.convives, lien) ?? normaliserQuantite(q.valeur) } };
  });
}

export function ajouterComposant(contenu, blocId, partiel = {}) {
  const c = nouveauComposant(partiel);
  return { contenu: mapForfait(contenu, blocId, (b) => ({ ...b, composants: [...composantsDe(b), c] })), id: c.id };
}

export const majComposant = (contenu, blocId, composantId, champs) => mapForfait(contenu, blocId, (b) => ({
  ...b, composants: composantsDe(b).map((c) => (c.id === composantId ? { ...c, ...champs } : c)),
}));

export const retirerComposant = (contenu, blocId, composantId) => mapForfait(contenu, blocId, (b) => ({
  ...b, composants: composantsDe(b).filter((c) => c.id !== composantId),
}));

// Le code de TVA d'un composant fige le taux en vigueur à la date ; '' le
// remet à choisir. Un composant est toujours une prestation.
export function choisirTauxComposant(contenu, blocId, composantId, valeur, { taux, date }) {
  if (String(valeur || '').startsWith('code:')) {
    const code = valeur.slice(5);
    const t = tauxEnVigueur(taux, code, date);
    return majComposant(contenu, blocId, composantId, { tvaCode: code, tvaTaux: t ? Number(t.taux) : null });
  }
  return majComposant(contenu, blocId, composantId, { tvaCode: null, tvaTaux: null });
}

// Ce qui manque ou dépasse pour une unité du forfait, en francs (0 : juste).
export function resteForfait(bloc, convives) {
  const e = etatForfait({ ...bloc, composants: composantsDe(bloc).filter((c) => !composantVide(c)) }, convives);
  if (e.sommeParts === null) return null;
  return francs(centimes(e.prix) - centimes(e.sommeParts));
}

// ── Taux de TVA ────────────────────────────────────────────────────────────
const pourcent = (t) => String(Number(t)).replace('.', ',');

// « 8,1 %, taux normal » ; un taux à 0 % garde son libellé (« Exonéré »).
export function libelleCode(t) {
  if (!t) return '';
  if (t.nature !== 'imposable') return t.libelle;
  const lib = String(t.libelle || '');
  return `${pourcent(t.taux)} %, ${lib.charAt(0).toLowerCase()}${lib.slice(1)}`;
}

const RANG_NATURE = { imposable: 0, exonere: 1, exclu: 2 };

// Les codes en vigueur à la date, chacun avec son taux de ce jour-là.
export function codesALaDate(taux, date) {
  const codes = [...new Set((Array.isArray(taux) ? taux : []).map((t) => t && t.code).filter(Boolean))];
  return codes
    .map((code) => tauxEnVigueur(taux, code, date))
    .filter(Boolean)
    .sort((a, b) => (RANG_NATURE[a.nature] ?? 3) - (RANG_NATURE[b.nature] ?? 3) || Number(b.taux) - Number(a.taux))
    .map((t) => ({ code: t.code, taux: Number(t.taux), nature: t.nature, libelle: t.libelle, label: libelleCode(t) }));
}

// Valeur du choix de TVA d'une ligne, telle que la liste de l'écran la lit.
export function valeurTaux(ligne) {
  if (ligne?.genre === 'taxe' || ligne?.genre === 'debours') return `genre:${ligne.genre}`;
  if (ligne?.tvaCode) return `code:${ligne.tvaCode}`;
  if (ligne?.tvaTaux !== null && ligne?.tvaTaux !== undefined && ligne?.tvaTaux !== '') return 'fige';
  return '';
}

// Libellé court du choix de TVA, montré dans le champ fermé (« 8,1 % »,
// « Exclu », « Taxe », « À choisir ») ; la liste ouverte garde les libellés
// longs de codesALaDate.
export function libelleCourtTaux(ligne, { taux = [], date = null } = {}) {
  const v = valeurTaux(ligne);
  if (v === 'genre:taxe') return 'Taxe';
  if (v === 'genre:debours') return 'Débours';
  if (v === '') return 'À choisir';
  if (v.startsWith('code:')) {
    const nature = natureDuCode(taux, ligne.tvaCode);
    if (nature === 'exclu') return 'Exclu';
    if (nature === 'exonere') return 'Exonéré';
  }
  let t = Number(ligne.tvaTaux);
  if (ligne.tvaTaux === null || ligne.tvaTaux === undefined || ligne.tvaTaux === '') {
    const enVigueur = tauxEnVigueur(taux, ligne.tvaCode, date);
    if (!enVigueur) return 'À choisir';
    t = Number(enVigueur.taux);
  }
  return Number.isFinite(t) && t > 0 ? `${pourcent(t)} %` : 'Hors TVA';
}

// Applique un choix de la liste : un code fige le taux en vigueur à la date ;
// taxe et débours ne portent jamais de TVA ; '' remet « TVA à choisir ».
export function choisirTaux(contenu, ligneId, valeur, { taux, date }) {
  if (valeur === 'fige') return contenu;
  if (valeur === 'genre:taxe' || valeur === 'genre:debours') {
    // Un menu est toujours une prestation : ni taxe ni débours.
    if (estBlocMenu(contenu, ligneId)) return contenu;
    return resoudrePrixEn(majLigne(contenu, ligneId, { genre: valeur.slice(6), tvaCode: null, tvaTaux: 0 }), [ligneId], { taux, date });
  }
  if (valeur.startsWith('code:')) {
    const code = valeur.slice(5);
    const t = tauxEnVigueur(taux, code, date);
    return resoudrePrixEn(majCible(contenu, ligneId, { genre: 'prestation', tvaCode: code, tvaTaux: t ? Number(t.taux) : null }), [ligneId], { taux, date });
  }
  return majCible(contenu, ligneId, { genre: 'prestation', tvaCode: null, tvaTaux: null });
}

// ── Prix venus dans l'autre mode (lot 6) ───────────────────────────────────
// Le prix indicatif du catalogue et le prix des menus sont TTC ; un modèle a
// son mode. Dans un devis de l'autre mode, un tel prix est converti au taux
// de sa ligne (convertirPrix, au centime). Sans taux, il garde son montant et
// la marque prixEn ('ttc' ou 'ht') : il se convertit au choix du taux.

// Taux connu d'une ligne ou d'un menu : taxe et débours à 0, taux figé, taux
// du code à la date ; null tant qu'il est à choisir.
function tauxConnu(o, { taux = [], date = null } = {}) {
  if ((o?.genre ?? 'prestation') !== 'prestation') return 0;
  const fige = o?.tvaTaux;
  if (fige !== null && fige !== undefined && fige !== '' && Number.isFinite(Number(fige))) return Number(fige);
  const t = o?.tvaCode ? tauxEnVigueur(taux, o.tvaCode, date) : null;
  return t ? Number(t.taux) : null;
}

const prixVers = (prix, t, de, vers) => {
  if (de === vers || prix === null || prix === undefined || prix === '') return prix;
  return convertirPrix(normaliserPrix(prix), t, vers);
};
const remiseVers = (r, t, de, vers) => (r && r.type === 'montant' ? { ...r, valeur: prixVers(r.valeur, t, de, vers) } : r);

/**
 * Une ligne (forme de nouvelleLigne) dont le prix est exprimé en `de`, pour un
 * devis en `vers` : prix et remise en montant convertis au taux de la ligne,
 * ou marqués prixEn tant que le taux est à choisir.
 */
export function ligneAuMode(ligne, de, vers, ctx = {}) {
  if (!ligne || !de || de === vers) return ligne;
  const { prixEn, ...l } = ligne;
  const t = tauxConnu(l, ctx);
  if (t === null) return normaliserPrix(l.prixUnitaire) || l.remise ? { ...l, prixEn: de } : l;
  return { ...l, prixUnitaire: prixVers(l.prixUnitaire, t, de, vers), remise: remiseVers(l.remise, t, de, vers) };
}

// Même chose pour un bloc menu : prix par personne, prix des plats, remise.
export function menuAuMode(bloc, de, vers, ctx = {}) {
  if (!bloc || !de || de === vers) return bloc;
  const { prixEn, ...b } = bloc;
  const t = tauxConnu(b, ctx);
  if (t === null) return { ...b, prixEn: de };
  return {
    ...b,
    prix: { ...(b.prix || {}), parPersonne: prixVers(b.prix?.parPersonne, t, de, vers) },
    plats: (Array.isArray(b.plats) ? b.plats : []).map((p) => (p ? { ...p, prix: prixVers(p.prix, t, de, vers) } : p)),
    remise: remiseVers(b.remise, t, de, vers),
  };
}

// Après un choix de taux : les cibles marquées prixEn se convertissent vers
// le mode du devis et perdent leur marque.
function resoudrePrixEn(contenu, ids, ctx) {
  const cibles = new Set(ids);
  const mode = contenu.prixMode === 'ht' ? 'ht' : 'ttc';
  const marque = (o) => cibles.has(o.id) && o.prixEn;
  if (!(contenu.blocs || []).some((b) => (b.type === 'menu' ? marque(b) : lignesDe(b).some(marque)))) return contenu;
  return avecBlocs(contenu, (blocs) => blocs.map((b) => {
    if (b.type === 'menu') return marque(b) ? menuAuMode(b, b.prixEn, mode, ctx) : b;
    if (b.type !== 'lignes') return b;
    return { ...b, lignes: lignesDe(b).map((l) => (marque(l) ? ligneAuMode(l, l.prixEn, mode, ctx) : l)) };
  }));
}

// Des blocs (d'un modèle) exprimés en `de`, pour un devis en `vers`.
export function blocsAuMode(blocs, de, vers, ctx = {}) {
  if (!de || de === vers) return blocs;
  return (Array.isArray(blocs) ? blocs : []).map((b) => {
    if (b?.type === 'menu') return menuAuMode(b, de, vers, ctx);
    if (b?.type === 'lignes') return { ...b, lignes: lignesDe(b).map((l) => ligneAuMode(l, de, vers, ctx)) };
    if (b?.type === 'forfait') {
      // Un forfait dont un composant est sans taux garde ses montants : le
      // forfait est alors à revoir (prixEn sur le bloc, dit par l'écran).
      const comps = composantsDe(b);
      const taux = comps.map((c) => tauxConnu(c, ctx));
      if (taux.some((t) => t === null) || !etatForfait(b, {}).complet) return { ...b, prixEn: de };
      const e = etatForfait(b, {});
      const parts = comps.map((c, i) => prixVers(francs(Math.round(e.poids[i] / 10000)), taux[i], de, vers));
      return {
        ...b,
        prix: { ...(b.prix || {}), montant: francs(parts.reduce((s, p) => s + centimes(p), 0)) },
        composants: comps.map((c, i) => ({ ...c, part: { type: 'montant', valeur: parts[i] } })),
      };
    }
    return b;
  });
}

// Une ligne vide (ni désignation, ni détail, ni prix) n'est pas une ligne du
// devis : elle ne compte pas, ne bloque rien et part à l'enregistrement.
export const ligneVide = (l) => !String(l?.libelle || '').trim() && !String(l?.detail || '').trim() && normaliserPrix(l?.prixUnitaire) === 0;

const sansTaux = (l) => (l.genre ?? 'prestation') === 'prestation' && !l.tvaCode
  && (l.tvaTaux === null || l.tvaTaux === undefined || l.tvaTaux === '') && !ligneVide(l);

const menuSansTaux = (b) => !b.tvaCode && (b.tvaTaux === null || b.tvaTaux === undefined || b.tvaTaux === '');

// Ids des lignes sans taux, des blocs menu sans taux (sous l'id du bloc) et
// des composants de forfait sans taux (sous l'id que leur donne le moteur).
export function lignesSansTaux(contenu) {
  return (contenu.blocs || []).flatMap((b) => {
    if (b.type === 'menu') return menuSansTaux(b) ? [b.id] : [];
    if (b.type === 'forfait') return composantsDe(b).filter((c) => !composantVide(c) && menuSansTaux(c)).map((c) => `${b.id}-${c.id}`);
    return lignesDe(b).filter(sansTaux).map((l) => l.id);
  });
}

// Un choix, un toucher : le taux pour toutes les lignes qui n'en ont pas.
export function appliquerTauxSansTaux(contenu, code, { taux, date }) {
  const t = tauxEnVigueur(taux, code, date);
  if (!t) return { contenu, n: 0 };
  const ids = new Set(lignesSansTaux(contenu));
  if (!ids.size) return { contenu, n: 0 };
  const suivant = avecBlocs(contenu, (blocs) => blocs.map((b) => {
    if (b.type === 'menu') return ids.has(b.id) ? { ...b, tvaCode: code, tvaTaux: Number(t.taux) } : b;
    if (b.type === 'forfait') {
      return { ...b, composants: composantsDe(b).map((c) => (ids.has(`${b.id}-${c.id}`) ? { ...c, tvaCode: code, tvaTaux: Number(t.taux) } : c)) };
    }
    return { ...b, lignes: lignesDe(b).map((l) => (ids.has(l.id) ? { ...l, tvaCode: code, tvaTaux: Number(t.taux) } : l)) };
  }));
  return { contenu: resoudrePrixEn(suivant, [...ids], { taux, date }), n: ids.size };
}

// Taux figés qui ne sont plus ceux du code à la date : on les remet à jour.
export function mettreAJourTaux(contenu, { taux, date }) {
  let n = 0;
  const ajuster = (l) => {
    if (!l.tvaCode || (l.genre ?? 'prestation') !== 'prestation') return l;
    const t = tauxEnVigueur(taux, l.tvaCode, date);
    if (!t || (l.tvaTaux !== null && l.tvaTaux !== undefined && centimes(l.tvaTaux) === centimes(t.taux))) return l;
    n += 1;
    return { ...l, tvaTaux: Number(t.taux) };
  };
  const suivant = avecBlocs(contenu, (blocs) => blocs.map((b) => {
    if (b.type === 'menu') return ajuster(b);
    if (b.type === 'forfait') return { ...b, composants: composantsDe(b).map(ajuster) };
    return { ...b, lignes: lignesDe(b).map(ajuster) };
  }));
  return { contenu: suivant, n };
}

// ── Mode de prix (lot 6, D7) ───────────────────────────────────────────────
// Taux d'un prix : figé dans la ligne, sinon celui du code à la date ; une
// taxe, un débours et un taux nul ne changent pas.
function tauxDuPrix(o, { taux, date }) {
  if ((o?.genre ?? 'prestation') !== 'prestation') return 0;
  const fige = o?.tvaTaux;
  if (fige !== null && fige !== undefined && fige !== '' && Number.isFinite(Number(fige))) return Number(fige);
  const t = o?.tvaCode ? tauxEnVigueur(taux, o.tvaCode, date) : null;
  return t ? Number(t.taux) : 0;
}

/**
 * Passer le devis en prix TTC ou en prix HT : chaque prix est converti par
 * son taux, au centime, demi loin de zéro (convertirPrix). Prix des lignes et
 * remises en montant, prix des menus et de leurs plats, parts des forfaits
 * (exprimées en montants, le prix du forfait devient leur somme). Refusé tant
 * qu'une ligne est « TVA à choisir » ou qu'un forfait est incomplet. La remise
 * globale en montant porte sur plusieurs taux : elle ne se convertit pas, et
 * le résultat le dit (remiseGardee).
 * Rend { contenu, n } (n : prix changés) ou { erreur }.
 */
export function convertirMode(contenu, vers, ctx) {
  const base = normaliser(contenu);
  if (vers !== 'ttc' && vers !== 'ht') return { erreur: 'Nous n’avons pas reconnu ce mode de prix.' };
  if ((base.prixMode === 'ht' ? 'ht' : 'ttc') === vers) return { contenu: base, n: 0, remiseGardee: false };
  const sans = lignesSansTaux(base).length;
  if (sans) {
    return { erreur: sans > 1
      ? `Il manque le taux de TVA sur ${sans} lignes. Choisissez le taux de chaque ligne avant de changer de mode.`
      : 'Il manque le taux de TVA sur une ligne. Choisissez son taux avant de changer de mode.' };
  }
  if (base.blocs.some((b) => b.type === 'forfait' && !etatForfait(b, base.convives).complet)) {
    return { erreur: 'Vérifiez la répartition de votre forfait. Le total des parts doit correspondre à son prix.' };
  }
  let n = 0;
  const conv = (prix, t) => {
    if (prix === null || prix === undefined || prix === '') return prix;
    const p = normaliserPrix(prix);
    const r = convertirPrix(p, t, vers);
    if (r !== p) n += 1;
    return r;
  };
  const remiseConvertie = (r, t) => (r && r.type === 'montant' ? { ...r, valeur: conv(r.valeur, t) } : r);
  const blocs = base.blocs.map((b) => {
    if (b.type === 'menu') {
      const t = tauxDuPrix(b, ctx);
      return {
        ...b,
        prix: { ...(b.prix || {}), parPersonne: conv(b.prix?.parPersonne, t) },
        plats: (Array.isArray(b.plats) ? b.plats : []).map((p) => (p ? { ...p, prix: conv(p.prix, t) } : p)),
        remise: remiseConvertie(b.remise, t),
      };
    }
    if (b.type === 'forfait') {
      const e = etatForfait(b, base.convives);
      const parts = composantsDe(b).map((c, i) => conv(francs(Math.round(e.poids[i] / 10000)), tauxDuPrix(c, ctx)));
      return {
        ...b,
        prix: { ...(b.prix || {}), montant: francs(parts.reduce((s, p) => s + centimes(p), 0)) },
        composants: composantsDe(b).map((c, i) => ({ ...c, part: { type: 'montant', valeur: parts[i] } })),
      };
    }
    if (b.type !== 'lignes') return b;
    return {
      ...b,
      lignes: lignesDe(b).map((l) => {
        const t = tauxDuPrix(l, ctx);
        return { ...l, prixUnitaire: conv(l.prixUnitaire, t), remise: remiseConvertie(l.remise, t) };
      }),
    };
  });
  const remiseGardee = base.remiseGlobale?.type === 'montant' && Boolean(Number(base.remiseGlobale.valeur));
  return { contenu: normaliser({ ...base, prixMode: vers, blocs }), n, remiseGardee };
}

// ── Ouverture ──────────────────────────────────────────────────────────────
// Lignes rendues par lignesDepuisGroupe (« Remplir depuis le menu ») : un
// bloc neuf, jamais à la place des lignes saisies. Elles partent en « TVA à
// choisir », comme toute ligne neuve ; leur lien aux convives est gardé.
export function blocDepuisLignesMenu(lignes, { titre = 'Menu', categorieId = 'restauration' } = {}) {
  return nouveauBloc({
    titre,
    categorieId,
    lignes: (Array.isArray(lignes) ? lignes : []).filter(Boolean).map((l) => nouvelleLigne({
      libelle: String(l.libelle || ''),
      detail: String(l.detail || ''),
      quantite: normaliserQuantite(l.quantite),
      quantiteLien: l.quantiteLien || null,
      unite: l.quantiteLien ? 'personne' : null,
      prixUnitaire: normaliserPrix(l.prixUnitaire),
    })),
  });
}

// Le contenu que l'écran édite, pour un devis enregistré (v2 tel quel, v1 par
// contenuDepuisLignes) ou un devis neuf (lignes du menu en bloc, convives du
// groupe).
export function contenuALOuverture(devis) {
  if (devis?.contenu && devis.contenu.v === 2) return normaliser(devis.contenu);
  const pax = Number(devis?.nbPax) > 0 ? Math.round(Number(devis.nbPax)) : null;
  if (devis?.id) {
    const c = contenuDepuisLignes(devis.lignes);
    return normaliser({
      ...c,
      convives: pax ? { adultes: pax } : {},
      blocs: c.blocs.map((b) => ({ ...b, categorieId: b.categorieId || FAMILLE_DEFAUT })),
    });
  }
  const convives = devis?.convives && typeof devis.convives === 'object'
    ? Object.fromEntries(Object.entries(devis.convives).filter(([, v]) => Number(v) > 0))
    : (pax ? { adultes: pax } : {});
  const blocs = Array.isArray(devis?.lignes) && devis.lignes.length
    ? [blocDepuisLignesMenu(devis.lignes, { titre: 'Menu' })]
    : [nouveauBloc({ titre: 'Restauration', categorieId: 'restauration' })];
  return normaliser({ convives, blocs, remiseGlobale: null });
}

// ── Enregistrement ─────────────────────────────────────────────────────────
// Contenu tel qu'il s'enregistre : nombres normalisés, quantités liées à
// jour, lignes vides retirées, remise vide effacée.
export function nettoyer(contenu) {
  const remiseLue = (r) => {
    if (!r || (r.type !== 'pct' && r.type !== 'montant')) return null;
    const valeur = r.type === 'pct' ? normaliserQuantite(r.valeur) : normaliserPrix(r.valeur);
    return valeur ? { ...r, valeur } : null;
  };
  const base = normaliser(contenu);
  const remiseGlobale = remiseLue(base.remiseGlobale);
  const prixOuNul = (v) => (v === null || v === undefined || v === '' ? null : normaliserPrix(v));
  // Bloc menu : quantité liée à jour, prix lus, plats sans libellé retirés.
  const menuPropre = (b) => {
    const q = b.quantite && typeof b.quantite === 'object' ? b.quantite : { lien: null, valeur: b.quantite };
    return {
      ...b,
      titre: String(b.titre || '').trim(),
      quantite: { ...q, valeur: normaliserQuantite(valeurConvives(base.convives, q.lien) ?? q.valeur) },
      prix: { ...(b.prix || {}), mode: b.prix?.mode === 'detaille' ? 'detaille' : 'global', parPersonne: prixOuNul(b.prix?.parPersonne) },
      remise: remiseLue(b.remise),
      offert: Boolean(b.offert),
      plats: (Array.isArray(b.plats) ? b.plats : []).filter((p) => p && String(p.libelle || '').trim()).map((p) => ({
        ...p, libelle: String(p.libelle || '').trim(), prix: prixOuNul(p.prix), retire: Boolean(p.retire),
      })),
    };
  };
  // Forfait (lot 6) : quantité liée à jour, prix lu, parts lues (pourcentage
  // à deux décimales), composants vides retirés.
  const partLue = (p) => {
    const type = p?.type === 'pct' ? 'pct' : 'montant';
    const brut = String(p?.valeur ?? '').trim().replace(',', '.');
    if (!brut || !Number.isFinite(Number(brut))) return { type, valeur: null };
    return { type, valeur: type === 'pct' ? Math.round(Number(brut) * 100) / 100 : normaliserPrix(brut) };
  };
  const forfaitPropre = (b) => {
    const q = b.quantite && typeof b.quantite === 'object' ? b.quantite : { lien: null, valeur: b.quantite };
    return {
      ...b,
      titre: String(b.titre || '').trim(),
      prix: { mode: b.prix?.mode === 'global' ? 'global' : 'personne', montant: prixOuNul(b.prix?.montant) },
      quantite: { ...q, valeur: normaliserQuantite(valeurConvives(base.convives, q.lien) ?? q.valeur) },
      composants: composantsDe(b)
        .filter((c) => c && !composantVide(c))
        .map((c) => ({ ...c, libelle: String(c.libelle || '').trim(), part: partLue(c.part) })),
    };
  };
  // Notes pour le client (lot 5) : sans texte, la clé part, pour qu'un devis
  // qui n'en a jamais eu garde le même contenu (aucune version neuve).
  const { notesClient, ...sansNotes } = base;
  const notes = String(notesClient ?? '').trim();
  // La marque prixEn (lot 6) ne sert qu'à l'écran : jamais enregistrée.
  const sansMarque = (o) => {
    if (!o || typeof o !== 'object' || !('prixEn' in o)) return o;
    const { prixEn, ...reste } = o;
    return reste;
  };
  return normaliser({
    ...sansNotes,
    ...(notes ? { notesClient: notes } : {}),
    blocs: base.blocs.map(sansMarque).map((b) => (b.type === 'menu' ? menuPropre(b) : b.type === 'forfait' ? forfaitPropre(b) : b.type !== 'lignes' ? b : {
      ...b,
      titre: String(b.titre || '').trim(),
      lignes: lignesDe(b).filter((l) => !ligneVide(l)).map(sansMarque).map((l) => ({
        ...l,
        libelle: String(l.libelle || '').trim(),
        detail: String(l.detail || '').trim(),
        quantite: quantiteEffective(base, l),
        prixUnitaire: normaliserPrix(l.prixUnitaire),
        remise: remiseLue(l.remise),
        offert: Boolean(l.offert),
      })),
    })),
    remiseGlobale: remiseGlobale ? { ...remiseGlobale, libelle: String(base.remiseGlobale.libelle || '').trim() } : null,
  });
}

// Date de résolution des taux : celle de l'événement, sinon celle du devis.
export const dateDesTaux = (form, aujourdhui = null) => form?.dateEvenement || form?.dateDevis || aujourdhui;

// Calcul affiché par l'écran et calcul enregistré : le même, sur le contenu
// nettoyé. Sans liste de taux, aucun calcul (jamais de taux supposé).
export function calculer(contenu, { taux, date }) {
  if (!Array.isArray(taux) || !taux.length) return null;
  return calculerDevis(nettoyer(contenu), { taux, date });
}

// Première variante (deux ou plus) dont le calcul porte une erreur, ou null.
export function varianteEnErreur(contenu, { taux, date }) {
  const c = normaliser(contenu);
  if (c.variantes.length < 2) return null;
  for (const v of c.variantes) {
    const r = calculer({ ...c, varianteRetenue: v.id }, { taux, date });
    if (r && r.erreurs.length) return { id: v.id, nom: v.nom, erreurs: r.erreurs };
  }
  return null;
}

export function raisonErreurs(erreurs) {
  const liste = Array.isArray(erreurs) ? erreurs : [];
  const n = liste.filter((e) => e.motif === 'tva_a_choisir').length;
  if (n) return n > 1 ? `${n} lignes sans taux de TVA : choisissez un taux pour chacune.` : 'Une ligne est sans taux de TVA : choisissez son taux.';
  const f = liste.filter((e) => e.motif === 'forfait_incomplet').length;
  if (f) return f > 1 ? `Vérifiez ces ${f} forfaits. Pour chacun, la somme des parts doit égaler son prix.` : 'Un forfait est incomplet : la somme de ses parts doit égaler son prix.';
  if (liste.some((e) => e.motif === 'remise_illisible')) return 'Nous n’avons pas pu lire cette remise de ligne.';
  if (liste.some((e) => /^remise_globale/.test(e.motif))) return 'Vérifiez la remise globale. Nous ne pouvons pas la lire ou elle dépasse le montant du devis.';
  if (liste.length) return "Le devis contient un élément que cette version de l’application ne sait pas calculer.";
  return '';
}

// Ce que l'écran envoie à la base : les champs du devis, le contenu v2 et les
// lignes projetées par le moteur, en une écriture ; nb_pax = adultes +
// enfants. Rend { erreur } ou { donnees, total }.
export function preparerEnregistrement({ form, contenu, taux, date }) {
  if (!String(form?.clientNom || '').trim()) return { erreur: 'Indiquez le nom du client pour continuer.' };
  const calcul = calculer(contenu, { taux, date });
  if (!calcul) return { erreur: 'Nous n’avons pas pu récupérer les taux de TVA nécessaires au calcul de votre devis.' };
  if (calcul.erreurs.length) return { erreur: raisonErreurs(calcul.erreurs) };
  // Chaque variante doit se calculer : elle peut être retenue à l'acceptation.
  const enErreur = varianteEnErreur(contenu, { taux, date });
  if (enErreur) {
    const r = raisonErreurs(enErreur.erreurs);
    return { erreur: `Dans la variante « ${enErreur.nom || 'sans nom'} » : ${r.charAt(0).toLowerCase()}${r.slice(1)}`, varianteId: enErreur.id };
  }
  const propre = nettoyer(contenu);
  const pax = (Number(propre.convives.adultes) || 0) + (Number(propre.convives.enfants) || 0);
  return {
    // prixMode : la colonne prix_mode suit le contenu à chaque écriture (la
    // base ne lit que la colonne).
    donnees: { ...form, contenu: propre, lignes: calcul.lignes, nbPax: pax > 0 ? pax : null, prixMode: propre.prixMode === 'ht' ? 'ht' : 'ttc' },
    total: calcul.total,
  };
}

// Le total rendu par la base (groupe_lignes_total) doit être celui du moteur.
export const memeTotal = (totalBase, totalMoteur) => centimes(totalBase) === centimes(totalMoteur);

// ── Brouillon local ────────────────────────────────────────────────────────
export const cleBrouillon = (etablissementId, devisId) => `sc_devis_brouillon:${etablissementId || 'sans-etab'}:${devisId || 'nouveau'}`;

// Un brouillon se propose s'il est plus récent que la version enregistrée.
export function brouillonAProposer(brouillon, devis) {
  if (!brouillon || !Number(brouillon.ts) || !brouillon.contenu || !brouillon.form) return false;
  if (!devis?.id) return true;
  const ref = Date.parse(devis.updatedAt || devis.createdAt || '') || 0;
  return Number(brouillon.ts) > ref;
}
