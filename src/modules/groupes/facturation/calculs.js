import { convives, rubriquesDuChoix, tarif } from '../choixMenu.js';
import { libelleGroupe, metaType } from '../typesGroupe.js';

// ═══════════════════════════════════════════════════════════════════════════
// Devis, factures et paiements des groupes : calculs purs (ni React ni DOM),
// partagés par les écrans, les PDF et l'export.
//
// MONTANTS
// Une ligne vaut quantité x prix unitaire TTC, arrondi au centime (demi vers
// le haut, loin de zéro). La base pose la même somme (groupe_lignes_total,
// migration 20261123) : pour qu'elles tombent juste, la quantité garde au
// plus trois décimales et le prix deux, et tout se calcule en entiers.
//
// TVA
// Les prix sont TTC (usage suisse de la restauration). La TVA incluse se
// calcule par taux, sur la somme des lignes de ce taux.
// ═══════════════════════════════════════════════════════════════════════════

export const TAUX_TVA = [
  { taux: 8.1, label: '8,1 %', detail: 'restauration, boissons' },
  { taux: 3.8, label: '3,8 %', detail: 'hébergement' },
  { taux: 2.6, label: '2,6 %', detail: "à l'emporter" },
  { taux: 0, label: 'Hors TVA', detail: 'taxes, débours' },
];
export const TAUX_DEFAUT = 8.1;

export const MODES_PREVUS = [
  { id: 'virement', label: 'Virement' },
  { id: 'carte', label: 'Carte bancaire' },
  { id: 'especes', label: 'Espèces' },
  { id: 'twint', label: 'TWINT' },
  { id: 'autre', label: 'Autre' },
];
export const MODES_PAIEMENT = [
  ...MODES_PREVUS.slice(0, 4),
  { id: 'cheque', label: 'Chèque' },
  { id: 'autre', label: 'Autre' },
];
export const labelMode = (id) => MODES_PAIEMENT.find((m) => m.id === id)?.label || 'Autre';

export const STATUTS_DEVIS = {
  brouillon: { label: 'Brouillon' },
  envoye: { label: 'Envoyé' },
  accepte: { label: 'Accepté' },
  refuse: { label: 'Refusé' },
  expire: { label: 'Expiré' },
};

export const ETATS_FACTURE = {
  prevue: { label: 'Prévue' },
  a_payer: { label: 'À payer' },
  partiel: { label: 'Payée en partie' },
  payee: { label: 'Payée' },
  en_retard: { label: 'En retard' },
  annulee: { label: 'Annulée' },
};

export const TYPES_FACTURE = {
  acompte: 'Acompte',
  solde: 'Solde',
  totale: 'Facture',
};

// ── Nombres ────────────────────────────────────────────────────────────────
const entier = (x, decimales) => {
  const n = Number(x);
  return Number.isFinite(n) ? Math.round(n * 10 ** decimales) : 0;
};
// Centimes depuis des francs (montant déjà au centime).
export const centimes = (chf) => entier(chf, 2);
export const francs = (cts) => Math.round(cts) / 100;
export const arrondiLoinDeZero = (x) => Math.sign(x) * Math.round(Math.abs(x));

// TVA incluse dans une base TTC en centimes, arrondie au centime.
export const tvaIncluse = (baseCts, taux) => (taux ? arrondiLoinDeZero((baseCts * taux) / (100 + taux)) : 0);

// ── Mode de prix d'un document (lot 6) ─────────────────────────────────────
// ttc : prixUnitaire toutes taxes comprises (le mode d'avant) ; ht : hors
// taxe, la TVA s'ajoute par taux sur la somme des lignes du taux. Le total
// stocké reste le total TTC dû dans les deux modes. Les calculs du mode ht se
// font en décimaux exacts (BigInt), comme numeric en base : un nombre JSON
// est lu par son écriture décimale, celle que JSON.stringify envoie.
export const MODES_PRIX = ['ttc', 'ht'];
export const modePrix = (v) => (v === 'ht' ? 'ht' : 'ttc');

// { m, e } vaut m x 10^-e ; null pour ce qui n'est pas un nombre fini.
function decimalExact(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const r = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(n));
  if (!r) return null;
  const [, signe, ent, frac = '', exp = '0'] = r;
  let m = BigInt(`${signe}${ent}${frac}`);
  let e = frac.length - Number(exp);
  if (e < 0) { m *= 10n ** BigInt(-e); e = 0; }
  return { m, e };
}
const DIX = (e) => 10n ** BigInt(e);
// Quotient entier arrondi demi loin de zéro (den > 0), comme round de numeric.
function quotientArrondi(num, den) {
  const q = num / den;
  const r = num % den;
  const abs = r < 0n ? -r : r;
  return 2n * abs >= den ? q + (num < 0n ? -1n : 1n) : q;
}
// round(q x p, 2) en centimes (BigInt), exact pour tout nombre fini.
function centimesExacts(quantite, prix) {
  const q = decimalExact(quantite);
  const p = decimalExact(prix);
  if (!q || !p) return 0n;
  const m = q.m * p.m;
  const e = q.e + p.e;
  return e <= 2 ? m * DIX(2 - e) : quotientArrondi(m, DIX(e - 2));
}
// TVA hors taxe d'une base en centimes : round(base x taux / 100, 2).
function tvaHorsTaxeExacte(baseCts, taux) {
  const t = decimalExact(Number(taux));
  if (!t || t.m === 0n) return 0n;
  return quotientArrondi(baseCts * t.m, 100n * DIX(t.e));
}
export const tvaHorsTaxe = (baseCts, taux) => Number(tvaHorsTaxeExacte(BigInt(Math.round(baseCts)), taux));

const erreurTotal = (code, message) => Object.assign(new Error(message), { code });

/**
 * Total TTC dû des lignes d'un devis ou d'une facture, en francs, selon son
 * mode : exactement groupe_lignes_total(p_lignes, p_mode) de la base
 * (migration 20261205). Un champ qui n'est pas un nombre JSON vaut 0. En ht,
 * une ligne sans tvaTaux numérique lève l'erreur 23514 ; un mode inconnu,
 * 22023 (le front n'envoie que ttc ou ht).
 */
export function totalLignes(lignes, mode = 'ttc') {
  const liste = (Array.isArray(lignes) ? lignes : []).filter((l) => l && typeof l === 'object');
  const nombre = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  if (mode === 'ttc') {
    return francs(Number(liste.reduce((s, l) => s + centimesExacts(nombre(l.quantite), nombre(l.prixUnitaire)), 0n)));
  }
  if (mode !== 'ht') throw erreurTotal('22023', `Mode de prix inconnu : ${mode ?? 'nul'}`);
  if (liste.some((l) => typeof l.tvaTaux !== 'number' || !Number.isFinite(l.tvaTaux))) {
    throw erreurTotal('23514', 'Taux de TVA manquant');
  }
  const bases = new Map();
  liste.forEach((l) => {
    const cle = String(l.tvaTaux);
    bases.set(cle, (bases.get(cle) || 0n) + centimesExacts(nombre(l.quantite), nombre(l.prixUnitaire)));
  });
  let total = 0n;
  bases.forEach((base, cle) => { total += base + tvaHorsTaxeExacte(base, Number(cle)); });
  return francs(Number(total));
}

// Prix converti d'un mode à l'autre par son taux, au centime, demi loin de
// zéro : vers 'ht', prix x 100 / (100 + taux) ; vers 'ttc', prix x (100 +
// taux) / 100. Un taux nul rend le prix tel quel.
export function convertirPrix(prix, taux, vers) {
  const p = decimalExact(Number(prix));
  const t = decimalExact(Number(taux));
  if (!p) return 0;
  if (!t || t.m === 0n) return normaliserPrix(prix);
  const cent = 100n * DIX(t.e);
  const cts = vers === 'ht'
    ? quotientArrondi(p.m * 100n * cent, DIX(p.e) * (cent + t.m))
    : quotientArrondi(p.m * (cent + t.m), DIX(p.e) * DIX(t.e));
  return francs(Number(cts));
}

// Répartit `cible` centimes au prorata de poids entiers positifs, sans perdre
// un centime (plus forts restes, l'ordre départage les égalités). Rend un
// tableau de centimes dans l'ordre des poids, ou null sans poids positif.
export function repartirPlusFortsRestes(cible, poids) {
  const total = poids.reduce((s, p) => s + p, 0);
  if (!poids.length || total <= 0) return null;
  const parts = poids.map((p) => {
    const exact = (cible * p) / total;
    return { cts: Math.floor(exact), reste: exact - Math.floor(exact) };
  });
  let manque = cible - parts.reduce((s, p) => s + p.cts, 0);
  [...parts].sort((a, b) => b.reste - a.reste).forEach((p) => {
    if (manque > 0) { p.cts += 1; manque -= 1; }
  });
  return parts.map((p) => p.cts);
}

// Saisie : quantité à trois décimales, prix à deux, nombres (jamais de chaîne :
// la base ignore une valeur qui n'est pas un nombre JSON).
export const normaliserQuantite = (v) => {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
};
export const normaliserPrix = (v) => {
  const n = Number(String(v ?? '').replace(/['\s]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

// Montant d'une ligne, en centimes.
export function centimesLigne(l) {
  const q = entier(l?.quantite, 3);
  const p = entier(l?.prixUnitaire, 2);
  return arrondiLoinDeZero((q * p) / 1000);
}
export const montantLigne = (l) => francs(centimesLigne(l));

// « 1'394.85 » ; signe moins devant.
export function chf(n) {
  const v = Number(n) || 0;
  const [ent, dec] = Math.abs(v).toFixed(2).split('.');
  return `${v < 0 ? '-' : ''}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, "'")}.${dec}`;
}
export const chfLong = (n) => `CHF ${chf(n)}`;

export const libelleTaux = (taux) => {
  const t = Number(taux) || 0;
  return t ? `${String(t).replace('.', ',')} %` : 'Hors TVA';
};

// ── Lignes ─────────────────────────────────────────────────────────────────
let compteurId = 0;
export const nouvelId = () => {
  compteurId += 1;
  const alea = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `l-${alea}-${compteurId}`;
};

export function nouvelleLigne(partiel = {}) {
  return {
    id: nouvelId(),
    libelle: '',
    detail: '',
    quantite: 1,
    prixUnitaire: 0,
    tvaTaux: TAUX_DEFAUT,
    ...partiel,
  };
}

// Ligne propre à l'enregistrement : nombres normalisés, champs inconnus
// retirés sauf la marque de déduction d'un acompte et, quand ils sont là, le
// genre, le code de TVA et la catégorie que porte une ligne projetée d'un
// devis v2 (rapport du lot 0, 4.5). Une ligne v1 sort inchangée.
// Lot 6 : une ligne d'un forfait mixte porte aussi son forfait (id, libellé,
// quantité et prix), pour que les documents la montrent en une ligne.
const CHAMPS_V2 = ['genre', 'tvaCode', 'categorieId', 'forfaitId', 'forfaitLibelle', 'forfaitQuantite', 'forfaitPrix'];
export function ligneEnregistrable(l) {
  const sortie = {
    id: l?.id || nouvelId(),
    libelle: String(l?.libelle || '').trim(),
    detail: String(l?.detail || '').trim(),
    quantite: normaliserQuantite(l?.quantite),
    prixUnitaire: normaliserPrix(l?.prixUnitaire),
    tvaTaux: Number.isFinite(Number(l?.tvaTaux)) ? Number(l.tvaTaux) : TAUX_DEFAUT,
  };
  if (l?.deduction) sortie.deduction = String(l.deduction);
  CHAMPS_V2.forEach((k) => { if (l && l[k] !== undefined) sortie[k] = l[k]; });
  return sortie;
}

export const lignesEnregistrables = (lignes) => (Array.isArray(lignes) ? lignes : [])
  .filter((l) => String(l?.libelle || '').trim() || centimesLigne(l) !== 0)
  .map(ligneEnregistrable);

// Total et TVA incluse par taux. parTaux trié du plus fort au plus faible.
// En mode ht (lot 6) : TVA ajoutée à la base hors taxe de chaque taux ; par
// taux, `base` reste le montant TTC (comme en ttc) et `ht` la base hors taxe ;
// total = total TTC dû (celui de totalLignes), totalHt = somme des bases. Le
// mode ttc rend exactement ce qu'il rendait.
export function totaux(lignes, mode = 'ttc') {
  if (mode === 'ht') return totauxHt(lignes);
  const groupes = new Map();
  let total = 0;
  (Array.isArray(lignes) ? lignes : []).forEach((l) => {
    const c = centimesLigne(l);
    total += c;
    const taux = Number(l?.tvaTaux) || 0;
    groupes.set(taux, (groupes.get(taux) || 0) + c);
  });
  const parTaux = [...groupes.entries()]
    .filter(([, base]) => base !== 0)
    .sort((a, b) => b[0] - a[0])
    .map(([taux, base]) => ({
      taux,
      base: francs(base),
      tva: taux ? francs(tvaIncluse(base, taux)) : 0,
    }));
  const tva = francs(parTaux.reduce((s, g) => s + centimes(g.tva), 0));
  return { total: francs(total), tva, parTaux };
}

function basesHt(lignes) {
  const groupes = new Map();
  (Array.isArray(lignes) ? lignes : []).forEach((l) => {
    const taux = Number(l?.tvaTaux) || 0;
    const q = Number(l?.quantite);
    const p = Number(l?.prixUnitaire);
    groupes.set(taux, (groupes.get(taux) || 0n) + centimesExacts(Number.isFinite(q) ? q : 0, Number.isFinite(p) ? p : 0));
  });
  return groupes;
}

function totauxHt(lignes) {
  let total = 0n;
  let tva = 0n;
  let ht = 0n;
  const parTaux = [];
  [...basesHt(lignes).entries()].sort((a, b) => b[0] - a[0]).forEach(([taux, base]) => {
    const t = tvaHorsTaxeExacte(base, taux);
    total += base + t;
    tva += t;
    ht += base;
    if (base !== 0n) parTaux.push({ taux, base: francs(Number(base + t)), tva: francs(Number(t)), ht: francs(Number(base)) });
  });
  return { total: francs(Number(total)), tva: francs(Number(tva)), totalHt: francs(Number(ht)), parTaux };
}

// Écart d'arrondi de TVA d'une facture de solde en mode ht, en francs : la
// TVA de chaque acompte (calculée sur sa propre base) plus celle du solde,
// moins la TVA des lignes du devis reprises au solde, taux par taux. C'est
// ce que la somme des factures diffère du total du devis à cause des seuls
// arrondis ; borné à un centime par taux et par acompte. Nul en ttc.
export function ecartArrondiTva(lignes, mode = 'ttc') {
  if (mode !== 'ht') return 0;
  const parTaux = new Map();
  (Array.isArray(lignes) ? lignes : []).forEach((l) => {
    const taux = Number(l?.tvaTaux) || 0;
    if (!taux) return;
    const cts = centimesExacts(Number(l?.quantite) || 0, Number(l?.prixUnitaire) || 0);
    const g = parTaux.get(taux) || { devis: 0n, acomptes: new Map() };
    if (l.deduction) {
      const cle = String(l.deduction);
      g.acomptes.set(cle, (g.acomptes.get(cle) || 0n) - cts);
    } else g.devis += cts;
    parTaux.set(taux, g);
  });
  let ecart = 0n;
  parTaux.forEach((g, taux) => {
    let deduits = 0n;
    g.acomptes.forEach((a) => { ecart += tvaHorsTaxeExacte(a, taux); deduits += a; });
    ecart += tvaHorsTaxeExacte(g.devis - deduits, taux) - tvaHorsTaxeExacte(g.devis, taux);
  });
  return francs(Number(ecart));
}

// ── Devis depuis un groupe ─────────────────────────────────────────────────
// Lignes de départ d'un devis fait pour un groupe : le menu pour les adultes,
// une ligne enfant à chiffrer, les suppléments et formules par personne, les
// stations au montant. Tout reste modifiable dans le devis. `quantiteLien`
// dit quels convives une ligne suit : lu par l'éditeur v2, retiré à
// l'enregistrement d'une ligne v1 (ligneEnregistrable).
export function lignesDepuisGroupe({ groupe, menu, complements, menus }) {
  const ctx = convives(groupe || {});
  const lignes = [];
  const titreMenu = groupe?.menuNumero ? libelleGroupe(groupe.typeGroupe, groupe.menuNumero) : metaType(groupe?.typeGroupe)?.label || 'Groupe';
  if (!menu) {
    lignes.push(nouvelleLigne({ libelle: titreMenu, quantite: ctx.total || 1, prixUnitaire: 0 }));
    return lignes;
  }
  const rubriques = rubriquesDuChoix({
    menu, complements, typeGroupe: groupe?.typeGroupe, dateISO: groupe?.dateEvenement,
  });
  const t = tarif({ menu, rubriques, choix: groupe?.choix, menus });
  const parPersonne = ctx.enfants > 0 ? ctx.adultes : ctx.total;
  const lien = parPersonne ? (ctx.enfants > 0 ? 'adultes' : 'total') : null;
  t.lignes.forEach((l, i) => {
    lignes.push(nouvelleLigne({
      libelle: l.label,
      detail: i === 0 ? titreMenu : '',
      quantite: parPersonne || 1,
      quantiteLien: lien,
      prixUnitaire: normaliserPrix(l.prix),
    }));
  });
  if (!t.lignes.length) lignes.push(nouvelleLigne({ libelle: titreMenu, quantite: parPersonne || 1, quantiteLien: lien }));
  if (ctx.enfants > 0) lignes.push(nouvelleLigne({ libelle: 'Menu enfant', quantite: ctx.enfants, quantiteLien: 'enfants', prixUnitaire: 0 }));
  if (t.stations > 0) lignes.push(nouvelleLigne({ libelle: 'Stations et animations', quantite: 1, prixUnitaire: normaliserPrix(t.stations) }));
  // Lignes libres au total (demandes spéciales) : une ligne chacune, au montant.
  (t.forfaits || []).forEach((f) => {
    lignes.push(nouvelleLigne({ libelle: f.label, quantite: 1, prixUnitaire: normaliserPrix(f.prix) }));
  });
  return lignes;
}

// ── Tranches de facturation ────────────────────────────────────────────────
// Arrondi d'une tranche intermédiaire aux 5 centimes (payable en espèces) ;
// la dernière prend le reste exact.
const cinqCentimes = (cts) => arrondiLoinDeZero(cts / 5) * 5;

// mode : 'une_fois' | 'acompte_solde' | 'echeances'
// params : { pct } pour acompte_solde ; { parts: [{ pct } | { montant }] }
// pour echeances (la dernière part prend le reste, sa valeur est ignorée).
// Rend [{ type, libelle, montant }] ; somme = total.
export function planTranches(mode, total, params = {}) {
  const totalCts = centimes(total);
  if (mode === 'acompte_solde') {
    const pct = Math.min(100, Math.max(0, Number(params.pct) || 0));
    const acompte = cinqCentimes((totalCts * pct) / 100);
    return [
      { type: 'acompte', libelle: `Acompte ${String(pct).replace('.', ',')} %`, montant: francs(acompte) },
      { type: 'solde', libelle: 'Solde', montant: francs(totalCts - acompte) },
    ];
  }
  if (mode === 'echeances') {
    const parts = Array.isArray(params.parts) && params.parts.length ? params.parts : [{}];
    const sortie = [];
    let reste = totalCts;
    parts.forEach((p, i) => {
      const derniere = i === parts.length - 1;
      let cts;
      if (derniere) cts = reste;
      else if (p.montant != null && p.montant !== '') cts = centimes(normaliserPrix(p.montant));
      else cts = cinqCentimes((totalCts * (Number(p.pct) || 0)) / 100);
      reste -= cts;
      sortie.push({
        type: derniere ? 'solde' : 'acompte',
        libelle: derniere ? 'Solde' : `Acompte ${i + 1}`,
        montant: francs(cts),
      });
    });
    return sortie;
  }
  return [{ type: 'totale', libelle: 'Facture', montant: francs(totalCts) }];
}

// Répartit un montant sur les taux du devis, au prorata de leur base, sans
// perdre un centime (plus forts restes). Une ligne par taux : la TVA d'un
// acompte suit celle de ce qu'il paie.
//
// Mode ht (lot 6) : le montant dû reste un montant TTC (tranche arrondie aux
// 5 centimes), réparti au prorata des bases TTC du devis ; chaque part est
// ensuite exprimée hors taxe par son taux. Le total de la facture est celui
// que pose la base sur ces lignes (à un centime près par taux).
export function lignesAcompte(lignesDevis, montant, libelle = 'Acompte', reference = '', mode = 'ttc') {
  const ht = mode === 'ht';
  const { parTaux } = totaux(lignesDevis, ht ? 'ht' : 'ttc');
  const cible = centimes(montant);
  const poids = (g) => centimes(g.base);
  const bases = parTaux.filter((g) => poids(g) > 0);
  const totalBases = bases.reduce((s, g) => s + poids(g), 0);
  const suffixe = reference ? ` sur ${reference}` : '';
  const exprime = (cts, taux) => (ht ? convertirPrix(francs(cts), taux, 'ht') : francs(cts));
  if (!bases.length || totalBases <= 0) {
    return [nouvelleLigne({ libelle: `${libelle}${suffixe}`, quantite: 1, prixUnitaire: exprime(cible, TAUX_DEFAUT), tvaTaux: TAUX_DEFAUT })];
  }
  const montants = repartirPlusFortsRestes(cible, bases.map(poids));
  const parts = bases.map((g, i) => ({ taux: g.taux, cts: montants[i] }));
  const plusieurs = parts.length > 1;
  return parts.filter((p) => p.cts !== 0).map((p) => nouvelleLigne({
    libelle: `${libelle}${suffixe}${plusieurs ? (p.taux ? `, part à ${libelleTaux(p.taux)}` : ', part hors TVA') : ''}`,
    quantite: 1,
    prixUnitaire: exprime(p.cts, p.taux),
    tvaTaux: p.taux,
  }));
}

// Lignes de déduction des acomptes (émis ou prévus, jamais annulés) : une par
// ligne d'acompte, au même taux, en négatif. Marquées `deduction` pour être
// recalculées sans toucher aux lignes saisies.
export function lignesDeduction(acomptes) {
  const sortie = [];
  (acomptes || []).filter((f) => f && f.statut !== 'annulee').forEach((f) => {
    const nom = f.numero ? `Acompte ${f.numero}` : (f.libelle || 'Acompte');
    (f.lignes || []).forEach((l) => {
      const c = centimesLigne(l);
      if (!c) return;
      sortie.push(nouvelleLigne({
        libelle: `${nom} déduit`,
        quantite: 1,
        prixUnitaire: francs(-c),
        tvaTaux: Number(l.tvaTaux) || 0,
        deduction: f.id || nom,
      }));
    });
  });
  return sortie;
}

// Solde : les lignes du devis (à ajuster : pax final, boissons du jour) moins
// les acomptes.
export function lignesSolde(lignesDevis, acomptes) {
  const base = (lignesDevis || []).filter((l) => !l.deduction).map((l) => ({ ...l, id: nouvelId() }));
  return [...base, ...lignesDeduction(acomptes)];
}

// Remplace les déductions d'une facture de solde par celles des acomptes
// actuels (un acompte prévu a reçu son numéro, un autre a été annulé).
export function rafraichirDeductions(lignes, acomptes) {
  return [...(lignes || []).filter((l) => !l.deduction), ...lignesDeduction(acomptes)];
}

// ── États ──────────────────────────────────────────────────────────────────
export function paiementsDe(factureId, paiements) {
  return (paiements || []).filter((p) => p.factureId === factureId);
}

export function etatFacture(facture, paiements, aujourdhui) {
  const montant = centimes(facture?.montant);
  if (!facture || facture.statut === 'prevue') return { etat: 'prevue', paye: 0, reste: francs(montant) };
  const paye = paiementsDe(facture.id, paiements).reduce((s, p) => s + centimes(p.montant), 0);
  if (facture.statut === 'annulee') return { etat: 'annulee', paye: francs(paye), reste: 0 };
  const reste = montant - paye;
  let etat;
  if (reste <= 0) etat = 'payee';
  else if (facture.echeance && aujourdhui && facture.echeance < aujourdhui) etat = 'en_retard';
  else if (paye > 0) etat = 'partiel';
  else etat = 'a_payer';
  return { etat, paye: francs(paye), reste: francs(Math.max(0, reste)), tropPercu: reste < 0 ? francs(-reste) : 0 };
}

export function etatDevis(devis, aujourdhui) {
  const statut = devis?.statut || 'brouillon';
  if ((statut === 'brouillon' || statut === 'envoye') && devis?.valideJusqu && aujourdhui && devis.valideJusqu < aujourdhui) {
    return 'expire';
  }
  return statut;
}

// Ce qu'un devis a déjà fait naître : facturé (émis), prévu, encaissé.
export function suiviDevis(devis, factures, paiements) {
  const siennes = (factures || []).filter((f) => f.devisId === devis?.id && f.statut !== 'annulee');
  const emises = siennes.filter((f) => f.statut === 'emise');
  const facture = emises.reduce((s, f) => s + centimes(f.montant), 0);
  const prevu = siennes.filter((f) => f.statut === 'prevue').reduce((s, f) => s + centimes(f.montant), 0);
  const encaisse = emises.reduce((s, f) => s + paiementsDe(f.id, paiements).reduce((t, p) => t + centimes(p.montant), 0), 0);
  return {
    factures: siennes,
    facture: francs(facture),
    prevu: francs(prevu),
    encaisse: francs(encaisse),
    resteAFacturer: francs(centimes(devis?.total) - facture - prevu),
  };
}

// Repères du suivi : devis en cours, à encaisser, en retard, encaissé du mois.
export function reperesFacturation({ devis, factures, paiements }, aujourdhui) {
  const enCours = (devis || []).filter((d) => ['brouillon', 'envoye'].includes(etatDevis(d, aujourdhui)));
  let aEncaisser = 0;
  let nbAEncaisser = 0;
  let enRetard = 0;
  let nbEnRetard = 0;
  (factures || []).forEach((f) => {
    const e = etatFacture(f, paiements, aujourdhui);
    if (['a_payer', 'partiel', 'en_retard'].includes(e.etat)) {
      aEncaisser += centimes(e.reste);
      nbAEncaisser += 1;
    }
    if (e.etat === 'en_retard') {
      enRetard += centimes(e.reste);
      nbEnRetard += 1;
    }
  });
  const mois = String(aujourdhui || '').slice(0, 7);
  const encaisseMois = (paiements || [])
    .filter((p) => mois && String(p.datePaiement || '').startsWith(mois))
    .reduce((s, p) => s + centimes(p.montant), 0);
  return {
    devisEnCours: enCours.length,
    montantDevisEnCours: francs(enCours.reduce((s, d) => s + centimes(d.total), 0)),
    aEncaisser: francs(aEncaisser),
    nbAEncaisser,
    enRetard: francs(enRetard),
    nbEnRetard,
    encaisseMois: francs(encaisseMois),
  };
}

// Les encaissements des derniers mois, du plus ancien au mois en cours :
// [{ mois: 'AAAA-MM', montant }].
export function encaisseParMois(paiements, aujourdhui, combien = 6) {
  const [annee, mois] = String(aujourdhui || '').slice(0, 7).split('-').map(Number);
  if (!annee || !mois) return [];
  return Array.from({ length: combien }, (_, i) => {
    const rang = annee * 12 + (mois - 1) - (combien - 1 - i);
    const cle = `${Math.floor(rang / 12)}-${String((rang % 12) + 1).padStart(2, '0')}`;
    const total = (paiements || [])
      .filter((p) => String(p.datePaiement || '').startsWith(cle))
      .reduce((s, p) => s + centimes(p.montant), 0);
    return { mois: cle, montant: francs(total) };
  });
}

// ── Dates ──────────────────────────────────────────────────────────────────
export function ajouterJours(dateISO, n) {
  if (!dateISO) return '';
  const [a, m, j] = String(dateISO).split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + (Number(n) || 0)));
  return d.toISOString().slice(0, 10);
}
export function joursEntre(debutISO, finISO) {
  if (!debutISO || !finISO) return null;
  const t = (iso) => { const [a, m, j] = String(iso).slice(0, 10).split('-').map(Number); return Date.UTC(a, m - 1, j); };
  return Math.round((t(finISO) - t(debutISO)) / 86400000);
}
export const dateFr = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('.') : '');

// ── Export CSV pour la fiduciaire ──────────────────────────────────────────
// Un texte qui commence par =, +, -, @, une tabulation ou un retour devient
// une formule à l'ouverture dans Excel (nom de client saisi) : une apostrophe
// le garde en texte. Les montants (« -12.00 ») restent des nombres.
const champCsv = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const nombreCsv = (n) => (Number(n) || 0).toFixed(2);

// Une ligne par facture émise ou annulée, avec la TVA par taux ; puis une
// ligne par paiement. Séparateur point-virgule (Excel suisse).
export function csvFacturation({ factures, paiements }, aujourdhui) {
  const taux = TAUX_TVA.map((t) => t.taux);
  const entete = ['Numéro', 'Date', 'Échéance', 'Client', 'Objet', 'Type', 'État', 'Montant TTC',
    ...taux.flatMap((t) => [`Base ${libelleTaux(t)}`, `TVA ${libelleTaux(t)}`]), 'Payé', 'Reste'];
  const lignes = [entete.map(champCsv).join(';')];
  (factures || []).filter((f) => f.statut !== 'prevue')
    .sort((a, b) => String(a.numero || '').localeCompare(String(b.numero || '')))
    .forEach((f) => {
      // Base TTC par taux dans les deux modes (lot 6 : une facture HT y
      // ajoute sa TVA, comme le total stocké).
      const t = totaux(f.lignes, modePrix(f.prixMode));
      const e = etatFacture(f, paiements, aujourdhui);
      const parTaux = taux.flatMap((tx) => {
        const g = t.parTaux.find((x) => x.taux === tx);
        return [nombreCsv(g?.base), nombreCsv(g?.tva)];
      });
      lignes.push([
        f.numero, dateFr(f.dateFacture), dateFr(f.echeance), f.clientNom, f.titre, TYPES_FACTURE[f.type] || f.type,
        ETATS_FACTURE[e.etat]?.label || e.etat, nombreCsv(f.montant), ...parTaux, nombreCsv(e.paye), nombreCsv(e.reste),
      ].map(champCsv).join(';'));
    });
  lignes.push('');
  lignes.push(['Paiement', 'Date', 'Facture', 'Client', 'Mode', 'Référence', 'Montant'].map(champCsv).join(';'));
  const parId = new Map((factures || []).map((f) => [f.id, f]));
  (paiements || []).slice().sort((a, b) => String(a.datePaiement).localeCompare(String(b.datePaiement))).forEach((p, i) => {
    const f = parId.get(p.factureId);
    lignes.push([i + 1, dateFr(p.datePaiement), f?.numero || '', f?.clientNom || '', labelMode(p.mode), p.reference || '', nombreCsv(p.montant)]
      .map(champCsv).join(';'));
  });
  return `﻿${lignes.join('\r\n')}\r\n`;
}
