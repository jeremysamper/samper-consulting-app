import { lignesDepuisGroupe, nouvelId, normaliserPrix, normaliserQuantite } from '../facturation/calculs.js';
import { ligneServieLe, postesProduction, regleSection } from '../choixMenu.js';
import { postesDuDeroule } from '../deroule.js';
import { NUMERO_COMPLEMENTS, libelleDuGroupe, libelleGroupe, rangSection, typeMenu } from '../typesGroupe.js';
import { normaliser, valeurConvives } from './gestes.js';

// ═══════════════════════════════════════════════════════════════════════════
// Menus ajustés par devis (lot 3 des devis, 02.12.2026) : fonctions pures,
// ni React, ni DOM, ni réseau.
//
// Au devis, « Ajouter un menu » copie un menu modèle en bloc `type: 'menu'`
// (plan 2.2) : on y retire, rétablit, remplace ou ajoute des plats sans jamais
// écrire le modèle. À l'acceptation, le menu vendu (sans aucun montant) part
// dans groupe_evenements.menu_personnalise, au format du contrat commun :
//   { v: 1, devisId, devisNumero, source: { typeGroupe, numero },
//     menus: [{ id, nom, role: 'principal' | 'servi', quantiteLien, nombre,
//               regles, lignes: [{ ...ligne du modèle, retire, origine }] }] }
// La cuisine lit ensuite menuEffectif / productionEffective : le menu ajusté
// quand il correspond au menu du groupe, sinon le modèle comme avant.
// ═══════════════════════════════════════════════════════════════════════════

const nouvelIdBloc = () => nouvelId().replace(/^l-/, 'b-');
const nouvelIdPlat = () => nouvelId().replace(/^l-/, 'p-');
const copie = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const platsDe = (bloc) => (Array.isArray(bloc?.plats) ? bloc.plats : []);

// Ce qu'un plat garde de la copie sans être un champ du menu : le prix et le
// texte de prix du modèle (montants), et les marques de la copie.
const CHAMPS_MONTANT = ['prix', 'prixTexte', 'supplement'];
const CHAMPS_COPIE = ['retire', 'origine', 'remplace'];

// Nom d'un bloc menu copié d'un modèle.
export const titreMenu = (menu) => String(menu?.nom || '').trim() || libelleGroupe(menu?.typeGroupe, menu?.numero);

// ── Copie d'un modèle en bloc ──────────────────────────────────────────────
// Toute la ligne du modèle est gardée ; son texte de prix (« 12 CHF la
// pièce », stations) passe dans `prixTexte`, `prix` devient le prix du plat
// en mode détaillé (numérique, vide à la copie).
export function platDepuisLigne(ligne, extra = {}) {
  const { prix, ...reste } = copie(ligne || {});
  // Une ligne sans id (menu ancien) en reçoit un : les gestes visent un plat par son id.
  const plat = { ...reste, id: reste.id || nouvelId(), prix: null, retire: false, origine: 'modele' };
  if (prix !== undefined && prix !== null && prix !== '') plat.prixTexte = prix;
  return { ...plat, ...extra };
}

// Bloc menu copié d'un modèle : règles copiées, prix global au prix par
// personne du modèle, quantité liée aux adultes, taux de TVA à choisir.
export function blocDepuisMenu(menu, { convives = {}, copieLe = null } = {}) {
  const valeur = valeurConvives(convives, 'adultes');
  return {
    id: nouvelIdBloc(),
    type: 'menu',
    titre: titreMenu(menu),
    categorieId: 'restauration',
    source: {
      typeGroupe: menu?.typeGroupe || null,
      numero: Number.isFinite(Number(menu?.numero)) && menu?.numero !== null ? Number(menu.numero) : null,
      copieLe: copieLe || new Date().toISOString(),
      // Prix du modèle au moment de la copie : l'invite « Ajuster le prix »
      // s'efface dès que le prix du devis s'en écarte.
      prixModele: menu?.prixPax ?? null,
    },
    regles: copie(menu?.regles && typeof menu.regles === 'object' ? menu.regles : {}),
    prix: { mode: 'global', parPersonne: menu?.prixPax ?? null },
    quantite: { lien: 'adultes', valeur: valeur ?? 0 },
    tvaCode: null,
    tvaTaux: null,
    remise: null,
    offert: false,
    option: null,
    plats: (Array.isArray(menu?.lignes) ? menu.lignes : []).filter(Boolean).map((l) => platDepuisLigne(l)),
  };
}

// Suppléments d'un groupe relié (emprunts, formules, stations), en lignes
// rendues par lignesDepuisGroupe, sans sa ligne de menu ni la ligne enfant à
// chiffrer : le menu, lui, entre en bloc.
export function lignesSupplements({ groupe, menu, complements, menus }) {
  if (!groupe || !menu) return [];
  const titre = groupe.menuNumero ? libelleDuGroupe(groupe) : '';
  const lignes = lignesDepuisGroupe({ groupe, menu: { ...menu, prixPax: null }, complements, menus });
  return lignes
    .filter((l) => !(l.quantiteLien === 'enfants' && l.libelle === 'Menu enfant'))
    .filter((l) => !(l.libelle === titre && normaliserPrix(l.prixUnitaire) === 0))
    .map((l) => ({ ...l, detail: l.detail === titre ? '' : l.detail }));
}

// ── Gestes sur un bloc menu ────────────────────────────────────────────────
const mapBloc = (contenu, blocId, f) => normaliser({
  ...contenu,
  blocs: (contenu.blocs || []).map((b) => (b.id === blocId && b.type === 'menu' ? f(b) : b)),
});
const mapPlat = (contenu, blocId, platId, f) => mapBloc(contenu, blocId, (b) => ({
  ...b, plats: platsDe(b).map((p) => (p.id === platId ? f(p) : p)),
}));

export function trouverPlat(contenu, blocId, platId) {
  const bloc = (contenu.blocs || []).find((b) => b.id === blocId && b.type === 'menu');
  const plat = platsDe(bloc).find((p) => p.id === platId) || null;
  return plat ? { bloc, plat } : null;
}

export const retirerPlat = (contenu, blocId, platId) => mapPlat(contenu, blocId, platId, (p) => ({ ...p, retire: true }));
export const retablirPlat = (contenu, blocId, platId) => mapPlat(contenu, blocId, platId, (p) => ({ ...p, retire: false }));

// Plat ajouté ou venu d'un remplacement : le supprimer, c'est annuler le
// geste (un remplacement rétablit le plat qu'il remplaçait).
export function supprimerPlat(contenu, blocId, platId) {
  const t = trouverPlat(contenu, blocId, platId);
  if (!t || t.plat.origine === 'modele' || !t.plat.origine) return contenu;
  return mapBloc(contenu, blocId, (b) => ({
    ...b,
    plats: platsDe(b)
      .filter((p) => p.id !== platId)
      .map((p) => (t.plat.origine === 'remplacement' && p.id === t.plat.remplace ? { ...p, retire: false } : p)),
  }));
}

// Champs repris d'une ligne choisie (autre menu ou fiche) pour un plat neuf.
function champsChoisis(choisi) {
  const c = copie(choisi || {});
  CHAMPS_MONTANT.forEach((k) => { delete c[k]; });
  CHAMPS_COPIE.forEach((k) => { delete c[k]; });
  delete c.id;
  delete c.section;
  return { ...c, libelle: String(c.libelle || '').trim(), platId: c.platId || null, recetteIds: Array.isArray(c.recetteIds) ? c.recetteIds.filter(Boolean) : [] };
}

// Remplacer : l'ancien plat est retiré (barré, gardé pour mémoire), le
// nouveau prend sa place juste après, avec un nouvel id, sa rubrique, sa
// saison et un lien vers lui. Rend { contenu, id }.
export function remplacerPlat(contenu, blocId, platId, choisi) {
  const t = trouverPlat(contenu, blocId, platId);
  if (!t) return { contenu, id: null };
  const ancien = t.plat;
  const nouveau = {
    ...champsChoisis(choisi),
    id: nouvelIdPlat(),
    section: ancien.section,
    prix: null,
    retire: false,
    origine: 'remplacement',
    remplace: ancien.id,
  };
  delete nouveau.saison; delete nouveau.moisDebut; delete nouveau.moisFin;
  if (ancien.saison) nouveau.saison = ancien.saison;
  if (ancien.moisDebut && ancien.moisFin) { nouveau.moisDebut = ancien.moisDebut; nouveau.moisFin = ancien.moisFin; }
  return {
    contenu: mapBloc(contenu, blocId, (b) => {
      const plats = platsDe(b).map((p) => (p.id === platId ? { ...p, retire: true } : p));
      const i = plats.findIndex((p) => p.id === platId);
      plats.splice(i + 1, 0, nouveau);
      return { ...b, plats };
    }),
    id: nouveau.id,
  };
}

// Ajouter un plat au pied de sa rubrique. Rend { contenu, id }.
export function ajouterPlat(contenu, blocId, section, choisi) {
  const plat = {
    ...champsChoisis(choisi),
    id: nouvelIdPlat(),
    section: section || 'plat',
    parPersonne: Number(choisi?.parPersonne) > 0 ? Number(choisi.parPersonne) : 1,
    prix: null,
    retire: false,
    origine: 'ajout',
  };
  delete plat.saison; delete plat.moisDebut; delete plat.moisFin;
  if (!(contenu.blocs || []).some((b) => b.id === blocId && b.type === 'menu')) return { contenu, id: null };
  return {
    contenu: mapBloc(contenu, blocId, (b) => {
      const plats = [...platsDe(b)];
      let fin = -1;
      plats.forEach((p, i) => { if (p.section === plat.section) fin = i; });
      if (fin < 0) {
        // Rubrique neuve : à sa place dans l'ordre du service.
        const rang = rangSection(plat.section);
        const apres = plats.findIndex((p) => rangSection(p.section) > rang);
        plats.splice(apres < 0 ? plats.length : apres, 0, plat);
      } else plats.splice(fin + 1, 0, plat);
      return { ...b, plats };
    }),
    id: plat.id,
  };
}

// Monter (-1) ou descendre (+1) dans sa rubrique.
export function deplacerPlat(contenu, blocId, platId, sens) {
  return mapBloc(contenu, blocId, (b) => {
    const plats = [...platsDe(b)];
    const i = plats.findIndex((p) => p.id === platId);
    if (i < 0 || !sens) return b;
    const memes = plats.map((p, j) => (p.section === plats[i].section ? j : -1)).filter((j) => j >= 0);
    const k = memes.indexOf(i) + (sens < 0 ? -1 : 1);
    if (k < 0 || k >= memes.length) return b;
    const j = memes[k];
    [plats[i], plats[j]] = [plats[j], plats[i]];
    return { ...b, plats };
  });
}

export const prixPlat = (contenu, blocId, platId, prix) => mapPlat(contenu, blocId, platId, (p) => ({ ...p, prix }));

export const changerModePrix = (contenu, blocId, mode) => mapBloc(contenu, blocId, (b) => ({
  ...b, prix: { ...(b.prix || {}), mode: mode === 'detaille' ? 'detaille' : 'global' },
}));
export const poserPrixMenu = (contenu, blocId, parPersonne) => mapBloc(contenu, blocId, (b) => ({
  ...b, prix: { ...(b.prix || {}), mode: b.prix?.mode || 'global', parPersonne },
}));

// La quantité d'un bloc menu suit toujours des convives (adultes au départ).
// Sans lien, la quantité garde la valeur qu'elle affichait.
export const lierQuantiteMenu = (contenu, blocId, lien) => mapBloc(contenu, blocId, (b) => {
  const actuelle = valeurConvives(contenu.convives, b.quantite?.lien) ?? normaliserQuantite(b.quantite?.valeur);
  return { ...b, quantite: { lien: lien || null, valeur: (lien ? valeurConvives(contenu.convives, lien) : null) ?? actuelle } };
});

export const majBlocMenu = (contenu, blocId, champs) => mapBloc(contenu, blocId, (b) => ({ ...b, ...champs }));

// En prix global, un plat du modèle retiré ne change pas le prix : l'écran
// propose « Ajuster le prix » (plan 2.3, règle 6).
export const prixAAjuster = (bloc) => bloc?.type === 'menu' && (bloc.prix?.mode || 'global') === 'global'
  && platsDe(bloc).some((p) => p.retire && (p.origine || 'modele') === 'modele')
  && (bloc.source?.prixModele === undefined
    || normaliserPrix(bloc.prix?.parPersonne) === normaliserPrix(bloc.source.prixModele));

// ── Valeur écrite dans le groupe à l'acceptation ───────────────────────────
function blocsCompte(contenu) {
  const blocs = (Array.isArray(contenu?.blocs) ? contenu.blocs : []).filter((b) => b && typeof b === 'object');
  const variantes = (Array.isArray(contenu?.variantes) ? contenu.variantes : []).filter((v) => v && v.id);
  const v = variantes.find((x) => x.id === contenu?.varianteRetenue) || variantes[0];
  if (!v) return blocs;
  const vus = new Set();
  return (Array.isArray(v.blocs) ? v.blocs : []).reduce((acc, id) => {
    const b = blocs.find((x) => x.id === id);
    if (b && !vus.has(id)) { vus.add(id); acc.push(b); }
    return acc;
  }, []);
}

// Règles sans aucun montant (prix des formules retiré).
function reglesSansMontant(regles) {
  const r = copie(regles && typeof regles === 'object' && !Array.isArray(regles) ? regles : {});
  Object.values(r.sections && typeof r.sections === 'object' ? r.sections : {}).forEach((s) => {
    if (s && Array.isArray(s.formules)) s.formules = s.formules.map((f) => { const { prix, ...reste } = f || {}; return reste; });
  });
  return r;
}

const ligneSansMontant = (p) => {
  const l = copie(p);
  CHAMPS_MONTANT.forEach((k) => { delete l[k]; });
  return { ...l, retire: Boolean(l.retire), origine: l.origine || 'modele' };
};

const estPrincipalPossible = (b) => ['adultes', 'total'].includes(b?.quantite?.lien);

// Ligne comparable au modèle : sans montant ni marque de copie.
const comparable = (l) => {
  const c = copie(l || {});
  [...CHAMPS_MONTANT, ...CHAMPS_COPIE].forEach((k) => { delete c[k]; });
  Object.keys(c).forEach((k) => { if (c[k] === undefined) delete c[k]; });
  return c;
};
const trie = (v) => (Array.isArray(v) ? v.map(trie)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, trie(v[k])])) : v);
const meme = (a, b) => JSON.stringify(trie(a)) === JSON.stringify(trie(b));

function identiqueAuModele(bloc, modele) {
  if (!modele) return false;
  const plats = platsDe(bloc);
  if (plats.some((p) => p.retire || (p.origine && p.origine !== 'modele'))) return false;
  if (String(bloc.titre || '').trim() !== titreMenu(modele)) return false;
  if (!meme(reglesSansMontant(bloc.regles), reglesSansMontant(modele.regles))) return false;
  const lignes = (modele.lignes || []).filter(Boolean);
  return plats.length === lignes.length && plats.every((p, i) => meme(comparable(p), comparable(lignes[i])));
}

// Menu principal d'un contenu : le premier bloc menu lié aux adultes ou au
// total de la variante comptée, sinon aucun.
export function blocPrincipal(contenu) {
  return blocsCompte(contenu).filter((b) => b.type === 'menu').find(estPrincipalPossible) || null;
}

// Valeur de menu_personnalise depuis les blocs menu de la variante comptée ;
// null sans bloc menu, ou quand le seul bloc menu est le principal, identique
// à son modèle (un groupe prêt ne repasse pas en rouge sans raison).
export function menuPersonnaliseDepuisDevis(contenu, { devis = {}, menuDe = () => null, groupe = null } = {}) {
  const blocs = blocsCompte(contenu).filter((b) => b.type === 'menu');
  if (!blocs.length) return null;
  const principal = blocs.find(estPrincipalPossible) || null;
  if (blocs.length === 1 && principal && identiqueAuModele(principal, menuDe(principal.source?.typeGroupe, principal.source?.numero))) {
    return null;
  }
  const source = principal
    ? { typeGroupe: principal.source?.typeGroupe || devis.typeGroupe || null, numero: principal.source?.numero ?? null }
    // Sans menu principal, les menus servis s'ajoutent au menu du groupe.
    : groupe
      ? { typeGroupe: typeMenu(groupe) || null, numero: groupe.menuNumero != null ? Number(groupe.menuNumero) : null }
      : { typeGroupe: devis.typeGroupe || null, numero: Number(devis.menuNumero) > 0 ? Number(devis.menuNumero) : null };
  return {
    v: 1,
    devisId: devis.id || null,
    devisNumero: devis.numero || '',
    source,
    menus: blocs.map((b) => {
      const lien = b.quantite?.lien || null;
      return {
        id: b.id,
        nom: String(b.titre || '').trim(),
        role: b === principal ? 'principal' : 'servi',
        quantiteLien: lien,
        nombre: Math.max(0, Math.round(valeurConvives(contenu?.convives, lien) ?? normaliserQuantite(b.quantite?.valeur))),
        regles: reglesSansMontant(b.regles),
        lignes: platsDe(b).map(ligneSansMontant),
      };
    }),
  };
}

const entierPositif = (v) => (Number(v) > 0 ? Math.round(Number(v)) : 0);

// Ce que l'acceptation écrit dans le groupe (D10) : seulement ce qui change.
// `groupe` : le groupe relié (absent pour une création). Rend { champs, menu }
// où `champs` est au format de l'app (menuPersonnalise, menuNumero,
// typeGroupe, nbPax, nbEnfants, nbVegetariens), vide si rien ne change.
export function ecritureGroupeDepuisDevis(devis, { menuDe = () => null, groupe = null } = {}) {
  const contenu = devis?.contenu && devis.contenu.v === 2 ? devis.contenu : null;
  const champs = {};
  const menu = contenu ? menuPersonnaliseDepuisDevis(contenu, { devis, menuDe, groupe }) : null;
  const principal = contenu ? blocPrincipal(contenu) : null;

  if (menu) champs.menuPersonnalise = menu;
  else if (groupe?.menuPersonnalise && groupe.menuPersonnalise.devisId && groupe.menuPersonnalise.devisId === devis?.id) {
    champs.menuPersonnalise = null;
  }
  // Menu du groupe : celui du menu principal ; à la création sans bloc menu,
  // celui du devis, comme avant. Un groupe relié garde le sien sans principal.
  if (principal) {
    // Le menu vendu peut venir d'un autre type : le groupe garde le sien.
    champs.menuNumero = principal.source?.numero ?? null;
    champs.typeGroupe = groupe?.typeGroupe || devis?.typeGroupe || principal.source?.typeGroupe || null;
    champs.menuType = champs.menuNumero && principal.source?.typeGroupe && principal.source.typeGroupe !== champs.typeGroupe
      ? principal.source.typeGroupe : null;
    // Rien à écrire quand le groupe n'a jamais eu de menu d'un autre type.
    if (!champs.menuType && !groupe?.menuType) delete champs.menuType;
  } else if (!groupe) {
    champs.menuNumero = Number(devis?.menuNumero) > 0 ? Number(devis.menuNumero) : null;
    champs.typeGroupe = devis?.typeGroupe || null;
  }
  // Couverts de salle : adultes et enfants ; prestataires et hébergés n'en
  // sont pas. Lus dans le contenu v2 seulement.
  const c = contenu?.convives || {};
  const adultes = entierPositif(c.adultes);
  const enfants = entierPositif(c.enfants);
  if (adultes + enfants > 0) {
    champs.nbPax = adultes + enfants;
    champs.nbEnfants = enfants;
    champs.nbVegetariens = Math.min(adultes, entierPositif(c.vegetariens));
  }
  if (!groupe) return { champs, menu };

  // Groupe relié : on retire ce qui ne change pas.
  const actuel = {
    menuPersonnalise: groupe.menuPersonnalise ?? null,
    menuNumero: groupe.menuNumero ?? null,
    typeGroupe: groupe.typeGroupe ?? null,
    menuType: groupe.menuType ?? null,
    nbPax: Number(groupe.nbPax) || 0,
    nbEnfants: Number(groupe.nbEnfants) || 0,
    nbVegetariens: Number(groupe.nbVegetariens) || 0,
  };
  // Le menu s'écrit en bloc (menuVersDB, hooks/useGroupes.js) : son numéro, son
  // type et celui du groupe partent ensemble dès que l'un des trois change.
  const bloc = ['menuNumero', 'typeGroupe', 'menuType'];
  const autreMenu = bloc.some((k) => k in champs && (actuel[k] ?? null) !== (champs[k] ?? null));
  Object.keys(champs).forEach((k) => {
    if (autreMenu && bloc.includes(k)) return;
    const a = actuel[k];
    const n = champs[k];
    if (k === 'menuPersonnalise' ? meme(a, n) : (a ?? null) === (n ?? null)) delete champs[k];
  });
  return { champs, menu };
}

// ── Ce que la cuisine lit ──────────────────────────────────────────────────
const valide = (mp) => mp && typeof mp === 'object' && !Array.isArray(mp) && Array.isArray(mp.menus) && mp.source;

const sansRetires = (lignes) => (Array.isArray(lignes) ? lignes : []).filter((l) => l && !l.retire);

// Menu effectif d'un groupe : { principal, servis, complements, ajuste, ecart }.
//   principal   forme d'un menu modèle, sans les lignes retirées (le modèle
//               quand le groupe n'a pas de menu ajusté) ;
//   servis      les autres menus vendus, chacun avec son nombre ;
//   complements la carte des compléments du type (n°0), toujours le modèle ;
//   ajuste      null, ou { devisId, devisNumero, menu, retires, ajouts } ;
//   ecart       'menu_change' quand le menu ajusté ne correspond plus au menu
//               du groupe (un ancien bundle a pu changer le numéro).
export function menuEffectif(groupe, menuDe = () => null) {
  const lire = typeof menuDe === 'function' ? menuDe : () => null;
  const type = typeMenu(groupe);
  const modele = groupe?.menuNumero ? lire(type, groupe.menuNumero) : null;
  const complements = lire(type, NUMERO_COMPLEMENTS);
  const mp = groupe?.menuPersonnalise;
  const base = { principal: modele, servis: [], complements, ajuste: null, ecart: null };
  if (!valide(mp)) return base;
  const correspond = (mp.source.typeGroupe === type || mp.source.numero == null)
    && (mp.source.numero ?? null) === (groupe?.menuNumero != null ? Number(groupe.menuNumero) : null);
  if (!correspond) return { ...base, ecart: 'menu_change' };

  const menuP = mp.menus.find((m) => m && m.role === 'principal') || null;
  const principal = menuP ? {
    id: menuP.id,
    typeGroupe: type,
    numero: groupe.menuNumero ?? null,
    nom: menuP.nom || modele?.nom || '',
    prixPax: null,
    description: modele?.description || '',
    regles: menuP.regles && typeof menuP.regles === 'object' ? menuP.regles : {},
    lignes: sansRetires(menuP.lignes),
  } : modele;
  const servis = mp.menus.filter((m) => m && m.role !== 'principal').map((m) => ({
    id: m.id,
    nom: m.nom || 'Menu',
    quantiteLien: m.quantiteLien || null,
    nombre: Math.max(0, Math.round(Number(m.nombre) || 0)),
    regles: m.regles && typeof m.regles === 'object' ? m.regles : {},
    lignes: sansRetires(m.lignes),
  }));
  const toutes = Array.isArray(menuP?.lignes) ? menuP.lignes.filter(Boolean) : [];
  return {
    principal,
    servis,
    complements,
    ajuste: {
      devisId: mp.devisId || null,
      devisNumero: mp.devisNumero || '',
      menu: menuP,
      retires: toutes.filter((l) => l.retire),
      ajouts: toutes.filter((l) => !l.retire && (l.origine === 'ajout' || l.origine === 'remplacement')),
    },
    ecart: null,
  };
}

const parPersonneDe = (regle, ligne) => (
  Number(regle?.parPersonne) > 0 ? Number(regle.parPersonne)
    : Number(ligne?.parPersonne) > 0 ? Number(ligne.parPersonne) : 1
);

// Production d'un groupe : postesProduction sur le menu principal (choix du
// client et convives comme avant), puis chaque menu servi produit pour son
// nombre, sans choix, et enfin les plats écrits dans le déroulé, chacun pour le
// nombre de son moment. Seule entrée de la production, de la liste de courses,
// des allergènes en conflit et du PDF de la fiche.
export function productionEffective({ groupe, menuDe, menus }) {
  const effectif = menuEffectif(groupe, menuDe);
  const base = postesProduction({ groupe, menu: effectif.principal, complements: effectif.complements, menus });
  const servis = [];
  effectif.servis.forEach((m) => {
    if (!(m.nombre > 0)) return;
    m.lignes.filter((l) => ligneServieLe(l, groupe?.dateEvenement)).forEach((l) => {
      const regle = regleSection(l.section, { menu: m, complements: null, typeGroupe: typeMenu(groupe) });
      const pp = parPersonneDe(regle, l);
      const portions = Math.ceil(m.nombre * pp);
      if (!(portions > 0)) return;
      servis.push({
        section: l.section,
        sectionLabel: m.nom,
        ligneId: `${m.id}:${l.id}`,
        libelle: String(l.libelle || '').trim(),
        platId: l.platId || null,
        recetteIds: Array.isArray(l.recetteIds) ? l.recetteIds : [],
        parPersonne: pp,
        portions,
        couverts: m.nombre,
        emprunt: false,
        menuServi: m.nom,
      });
    });
  });
  return { ...base, postes: [...base.postes, ...servis, ...postesDuDeroule(groupe)], effectif };
}
