import {
  arrondiLoinDeZero, centimes, centimesLigne, francs, libelleTaux, normaliserPrix, normaliserQuantite,
  repartirPlusFortsRestes, tvaIncluse,
} from '../facturation/calculs.js';
import { natureDuCode, tauxEnVigueur } from './tauxTva.js';

// ═══════════════════════════════════════════════════════════════════════════
// Moteur des devis v2 (plan du 01.12.2026, 2.2 et 2.3) : pur, ni React, ni
// DOM, ni réseau.
//
// calculerDevis(contenu, { taux, date })
//   contenu : le contenu riche d'un devis (v: 2), blocs, variantes, options.
//   taux    : liste au format du contrat (tauxTva.js), lue dans tva_taux.
//   date    : date de l'événement, sinon date du devis ('AAAA-MM-JJ').
// Rend les montants (en francs, calculés en centimes entiers) et `lignes`,
// la projection plate que la base totalise (groupe_lignes_total) et que les
// factures reprennent ; `lignes` vaut null tant qu'une erreur existe.
//
// Règles :
//   - brut d'une ligne = quantité x prix, arrondi au centime, demi loin de zéro ;
//   - remise de ligne en pourcentage du brut (arrondie) ou en montant ;
//     offert = moins le net ; chacune devient une ligne négative au même taux ;
//   - remise globale répartie sur les taux au prorata des bases nettes (plus
//     forts restes), jamais sur les taxes ni les débours ;
//   - TVA incluse par taux, sur la somme du taux, jamais ligne par ligne ;
//   - aucun taux deviné : taux figé dans la ligne, sinon taux du code en
//     vigueur à la date, sinon « TVA à choisir » (erreur) ;
//   - seules les options retenues comptent ; seule la variante retenue (sinon
//     la première) fait le total contractuel ;
//   - prix TTC seulement (le mode HT viendra au lot 6).
// ═══════════════════════════════════════════════════════════════════════════

const GENRES = ['prestation', 'taxe', 'debours'];
const ETATS_OPTION = ['proposee', 'retenue', 'refusee'];
const NATURES_ZERO = ['exclu', 'exonere'];

const vide = (erreurs) => ({
  total: 0, tva: 0, totalHt: 0, parTaux: [],
  exclu: 0, exonere: 0, horsTva: 0, tvaAChoisir: 0, taxes: 0, debours: 0, taxesEtDebours: 0,
  brut: 0, remiseLignes: 0, offerts: 0, remiseGlobale: 0, repartitionRemise: [],
  blocs: [], categories: [], options: [], optionsHorsTotal: [], lignesCalculees: [],
  variantes: [], varianteContractuelle: null, ecartsTaux: [], erreurs, lignes: null,
});

// Taux figé dans la ligne : un nombre, ou une chaîne qui en est un. Absent,
// nul ou vide : pas de taux (jamais 0 par défaut).
const tauxFige = (v) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const pourcent = (v) => String(v).replace('.', ',');

// Quantité liée aux convives ; « total » = adultes + enfants quand il n'est
// pas donné (prestataires et hébergés ne sont pas des couverts). Sans valeur
// lisible chez les convives, la quantité saisie reste.
function quantiteLiee(lien, convives, saisie) {
  const c = convives || {};
  const lu = (cle) => (c[cle] === null || c[cle] === undefined || c[cle] === '' || !Number.isFinite(Number(c[cle])) ? null : Number(c[cle]));
  let v = lien ? lu(lien) : null;
  if (lien === 'total' && v === null && (lu('adultes') !== null || lu('enfants') !== null)) v = (lu('adultes') || 0) + (lu('enfants') || 0);
  return normaliserQuantite(v ?? saisie);
}

// Un bloc menu devient une ligne : prix global par personne, ou détaillé
// (somme des plats non retirés). Retirer un plat d'un menu à prix global ne
// change pas son prix : la renégociation est un geste explicite.
function ligneDuMenu(bloc) {
  const prix = bloc.prix || {};
  const parPersonne = prix.mode === 'detaille'
    ? francs((bloc.plats || []).filter((p) => p && !p.retire).reduce((s, p) => s + centimes(normaliserPrix(p.prix)), 0))
    : prix.parPersonne;
  const q = bloc.quantite;
  return {
    id: bloc.id,
    genre: 'prestation',
    libelle: bloc.titre,
    detail: bloc.detail || '',
    quantite: q && typeof q === 'object' ? q.valeur : q,
    quantiteLien: q && typeof q === 'object' ? q.lien : null,
    prixUnitaire: parPersonne,
    remise: bloc.remise,
    offert: bloc.offert,
    option: bloc.option,
    tvaCode: bloc.tvaCode,
    tvaTaux: bloc.tvaTaux,
    categorieId: bloc.categorieId ?? null,
  };
}

// Remise d'une ligne en centimes (négative pour une remise), ou une erreur.
function remiseDeLigne(remise, brut) {
  if (!remise) return { cts: 0 };
  const valeur = Number(remise.valeur);
  if (!Number.isFinite(valeur)) return { erreur: 'remise_illisible' };
  if (remise.type === 'pct') return { cts: -arrondiLoinDeZero((brut * valeur) / 100), libelle: `Remise ${pourcent(valeur)} %` };
  if (remise.type === 'montant') return { cts: -centimes(normaliserPrix(valeur)), libelle: 'Remise' };
  return { erreur: 'remise_illisible' };
}

// Montants, taux et nature d'une ligne.
function calculerLigne(l, bloc, ctx, erreurs, ecartsTaux) {
  const id = l.id;
  const genre = l.genre ?? 'prestation';
  if (!GENRES.includes(genre)) erreurs.push({ ligneId: id, motif: 'genre_inconnu' });
  const quantite = quantiteLiee(l.quantiteLien, ctx.convives, l.quantite);
  const prixUnitaire = normaliserPrix(l.prixUnitaire);
  const brut = centimesLigne({ quantite, prixUnitaire });
  const remise = remiseDeLigne(l.remise, brut);
  if (remise.erreur) erreurs.push({ ligneId: id, motif: remise.erreur });
  const remiseCts = remise.cts || 0;
  const offert = l.offert ? -(brut + remiseCts) : 0;
  const net = brut + remiseCts + offert;
  const option = l.option ? (ETATS_OPTION.includes(l.option.etat) ? l.option.etat : 'proposee') : null;
  const compte = !option || option === 'retenue';

  let taux = 0;
  let nature = genre;
  if (genre === 'prestation') {
    const fige = tauxFige(l.tvaTaux);
    const enVigueur = l.tvaCode ? tauxEnVigueur(ctx.taux, l.tvaCode, ctx.date) : null;
    const tauxDuCode = enVigueur ? Number(enVigueur.taux) : null;
    if (fige !== null && tauxDuCode !== null && centimes(fige) !== centimes(tauxDuCode)) {
      ecartsTaux.push({ ligneId: id, tvaCode: l.tvaCode, tauxFige: fige, tauxEnVigueur: tauxDuCode });
    }
    taux = fige ?? tauxDuCode;
    if (taux === null) {
      nature = 'a_choisir';
      if (compte) erreurs.push({ ligneId: id, motif: 'tva_a_choisir' });
    } else if (taux > 0) {
      nature = 'imposable';
    } else {
      const n = enVigueur?.nature || natureDuCode(ctx.taux, l.tvaCode);
      nature = NATURES_ZERO.includes(n) ? n : 'horsTva';
    }
  }

  return {
    ligneId: id,
    blocId: bloc.id,
    libelle: String(l.libelle || '').trim(),
    detail: String(l.detail || '').trim(),
    genre,
    quantite,
    prixUnitaire,
    brut,
    remise: remiseCts,
    libelleRemise: remise.libelle,
    offert,
    net,
    tvaTaux: taux,
    nature,
    tvaCode: l.tvaCode ?? null,
    categorieId: l.categorieId ?? bloc.categorieId ?? null,
    deduction: l.deduction ? String(l.deduction) : null,
    option,
    compte,
  };
}

// Ligne plate au format de la base : les champs de ligneEnregistrable, plus
// genre, tvaCode et categorieId ; nombres JSON.
const plate = (c, id, libelle, quantite, prixUnitaire) => {
  const ligne = { id, libelle, detail: id === c.ligneId ? c.detail : '', quantite, prixUnitaire, tvaTaux: c.tvaTaux };
  if (c.deduction && id === c.ligneId) ligne.deduction = c.deduction;
  ligne.genre = c.genre;
  ligne.tvaCode = c.tvaCode;
  ligne.categorieId = c.categorieId;
  return ligne;
};

const cleBucket = (c) => (c.nature === 'imposable' ? `t${c.tvaTaux}` : c.nature);
const PRESTATIONS = ['imposable', 'exclu', 'exonere', 'horsTva', 'a_choisir'];

// Calcul d'une liste de blocs (une variante).
function calculerBlocs(blocs, remiseGlobale, ctx) {
  const erreurs = [];
  const ecartsTaux = [];
  const calculees = [];
  const parBloc = [];
  blocs.forEach((bloc) => {
    let lignes;
    if (bloc.type === 'menu') lignes = [ligneDuMenu(bloc)];
    else if (bloc.type === 'lignes') lignes = (Array.isArray(bloc.lignes) ? bloc.lignes : []).filter(Boolean);
    else {
      erreurs.push({ blocId: bloc.id, motif: 'bloc_inconnu' });
      return;
    }
    const siennes = lignes.map((l) => calculerLigne(l, bloc, ctx, erreurs, ecartsTaux));
    calculees.push(...siennes);
    parBloc.push({
      id: bloc.id, type: bloc.type, titre: bloc.titre || '',
      total: siennes.filter((c) => c.compte).reduce((s, c) => s + c.net, 0),
    });
  });

  const comptees = calculees.filter((c) => c.compte);
  const buckets = new Map();
  comptees.forEach((c) => {
    const cle = cleBucket(c);
    const b = buckets.get(cle) || { cle, taux: c.tvaTaux, nature: c.nature, base: 0, codes: new Set() };
    b.base += c.net;
    if (c.tvaCode) b.codes.add(c.tvaCode);
    buckets.set(cle, b);
  });
  // Ordre fixe (taux décroissant, puis nature) : il départage les égalités de
  // la répartition, comme lignesAcompte.
  const ordre = (b) => [PRESTATIONS.includes(b.nature) ? 0 : 1, -(b.taux ?? -1), String(b.nature)];
  const tries = [...buckets.values()].sort((a, b) => {
    const [x, y] = [ordre(a), ordre(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]);
  });

  // Remise globale : sur les bases nettes positives des prestations.
  const eligibles = tries.filter((b) => PRESTATIONS.includes(b.nature) && b.base > 0);
  const baseRemise = eligibles.reduce((s, b) => s + b.base, 0);
  let remiseCts = 0;
  const parts = new Map();
  if (remiseGlobale) {
    const valeur = Number(remiseGlobale.valeur);
    if (remiseGlobale.type === 'pct' && Number.isFinite(valeur)) remiseCts = arrondiLoinDeZero((baseRemise * valeur) / 100);
    else if (remiseGlobale.type === 'montant' && Number.isFinite(valeur)) remiseCts = centimes(normaliserPrix(valeur));
    else erreurs.push({ motif: 'remise_globale_illisible' });
    if (remiseCts < 0 || remiseCts > baseRemise) {
      erreurs.push({ motif: 'remise_globale_invalide' });
      remiseCts = 0;
    }
    if (remiseCts > 0) {
      const montants = repartirPlusFortsRestes(remiseCts, eligibles.map((b) => b.base));
      eligibles.forEach((b, i) => { if (montants[i]) parts.set(b.cle, -montants[i]); });
    }
  }
  parts.forEach((cts, cle) => { buckets.get(cle).base += cts; });

  const somme = (pred) => tries.filter(pred).reduce((s, b) => s + b.base, 0);
  const parTaux = tries.filter((b) => b.nature === 'imposable' && b.base !== 0).map((b) => {
    const tva = tvaIncluse(b.base, b.taux);
    return { taux: b.taux, base: francs(b.base), tva: francs(tva), ht: francs(b.base - tva) };
  });
  const total = comptees.reduce((s, c) => s + c.net, 0) - remiseCts;
  const tva = parTaux.reduce((s, g) => s + centimes(g.tva), 0);
  const taxes = somme((b) => b.nature === 'taxe');
  const debours = somme((b) => b.nature === 'debours');

  // Projection : ligne brute, remise et offert au même taux, puis une ligne
  // de remise globale par taux (à 0 %, une par nature).
  let lignes = null;
  if (!erreurs.length) {
    lignes = [];
    comptees.forEach((c) => {
      if (!c.libelle && c.brut === 0) return;
      lignes.push(plate(c, c.ligneId, c.libelle, c.quantite, c.prixUnitaire));
      if (c.remise) lignes.push(plate(c, `${c.ligneId}-remise`, `${c.libelleRemise} sur ${c.libelle}`, 1, francs(c.remise)));
      if (c.offert) lignes.push(plate(c, `${c.ligneId}-offert`, `Offert : ${c.libelle}`, 1, francs(c.offert)));
    });
    const libelle = String(remiseGlobale?.libelle || '').trim() || 'Remise globale';
    tries.filter((b) => parts.has(b.cle)).forEach((b) => {
      const suffixe = parts.size > 1 ? (b.taux ? `, part à ${libelleTaux(b.taux)}` : ', part hors TVA') : '';
      lignes.push({
        id: `remise-globale-${b.cle}`,
        libelle: `${libelle}${suffixe}`,
        detail: '',
        quantite: 1,
        prixUnitaire: francs(parts.get(b.cle)),
        tvaTaux: b.taux,
        genre: 'prestation',
        tvaCode: b.codes.size === 1 ? [...b.codes][0] : null,
        categorieId: null,
      });
    });
  }

  const categories = new Map();
  comptees.forEach((c) => categories.set(c.categorieId, (categories.get(c.categorieId) || 0) + c.net));
  const options = calculees.filter((c) => c.option).map((c) => ({
    ligneId: c.ligneId, blocId: c.blocId, libelle: c.libelle, montant: francs(c.net), etat: c.option,
  }));

  return {
    total: francs(total),
    tva: francs(tva),
    totalHt: francs(total - tva),
    parTaux,
    exclu: francs(somme((b) => b.nature === 'exclu')),
    exonere: francs(somme((b) => b.nature === 'exonere')),
    horsTva: francs(somme((b) => b.nature === 'horsTva')),
    tvaAChoisir: francs(somme((b) => b.nature === 'a_choisir')),
    taxes: francs(taxes),
    debours: francs(debours),
    taxesEtDebours: francs(taxes + debours),
    brut: francs(comptees.reduce((s, c) => s + c.brut, 0)),
    remiseLignes: francs(comptees.reduce((s, c) => s + c.remise, 0)),
    offerts: francs(comptees.reduce((s, c) => s + c.offert, 0)),
    remiseGlobale: francs(-remiseCts),
    repartitionRemise: tries.filter((b) => parts.has(b.cle)).map((b) => ({
      taux: b.taux, nature: b.nature, montant: francs(parts.get(b.cle)),
    })),
    blocs: parBloc.map((b) => ({ ...b, total: francs(b.total) })),
    categories: [...categories.entries()].map(([categorieId, cts]) => ({ categorieId, total: francs(cts) })),
    options,
    optionsHorsTotal: options.filter((o) => o.etat !== 'retenue'),
    lignesCalculees: calculees.map((c) => ({
      ligneId: c.ligneId, blocId: c.blocId, quantite: c.quantite, prixUnitaire: c.prixUnitaire,
      brut: francs(c.brut), remise: francs(c.remise), offert: francs(c.offert), net: francs(c.net),
      tvaTaux: c.tvaTaux, nature: c.nature, option: c.option, compte: c.compte,
    })),
    ecartsTaux,
    erreurs,
    lignes,
  };
}

// Blocs d'une variante, dans son ordre, sans doublon ni bloc introuvable.
function blocsDeVariante(variante, blocs) {
  const vus = new Set();
  return (Array.isArray(variante.blocs) ? variante.blocs : []).reduce((acc, id) => {
    const bloc = blocs.find((b) => b.id === id);
    if (bloc && !vus.has(id)) { vus.add(id); acc.push(bloc); }
    return acc;
  }, []);
}

export function calculerDevis(contenu, { taux = [], date = null } = {}) {
  if (!contenu || typeof contenu !== 'object') return vide([{ motif: 'contenu_illisible' }]);
  if (contenu.v !== 2) return vide([{ motif: 'version_non_prise_en_charge' }]);
  if ((contenu.prixMode ?? 'ttc') !== 'ttc') return vide([{ motif: 'mode_non_pris_en_charge' }]);

  const blocs = (Array.isArray(contenu.blocs) ? contenu.blocs : []).filter((b) => b && typeof b === 'object');
  const ctx = { taux, date, convives: contenu.convives || {} };
  const saisies = (Array.isArray(contenu.variantes) ? contenu.variantes : []).filter((v) => v && v.id);
  const variantes = saisies.length
    ? saisies.map((v) => ({ id: v.id, nom: v.nom || '', blocs: blocsDeVariante(v, blocs) }))
    : [{ id: null, nom: '', blocs }];
  const calculs = variantes.map((v) => ({ v, r: calculerBlocs(v.blocs, contenu.remiseGlobale, ctx) }));
  const retenue = calculs.find((c) => c.v.id && c.v.id === contenu.varianteRetenue) || calculs[0];
  return {
    ...retenue.r,
    varianteContractuelle: retenue.v.id,
    variantes: calculs.filter((c) => c.v.id).map((c) => ({ id: c.v.id, nom: c.v.nom, total: c.r.total, tva: c.r.tva })),
  };
}

// Un devis v1 (lignes plates) devient un contenu v2 à un bloc « Lignes »,
// taux conservés tels quels : un taux absent reste absent (TVA à choisir).
export function contenuDepuisLignes(lignes) {
  const liste = (Array.isArray(lignes) ? lignes : []).filter(Boolean).map((l, i) => {
    const ligne = {
      id: l.id || `l-${i + 1}`,
      genre: 'prestation',
      libelle: String(l.libelle || ''),
      detail: String(l.detail || ''),
      quantite: normaliserQuantite(l.quantite),
      quantiteLien: null,
      unite: null,
      prixUnitaire: normaliserPrix(l.prixUnitaire),
      remise: null,
      offert: false,
      option: null,
      tvaCode: null,
      tvaTaux: tauxFige(l.tvaTaux),
      categorieId: null,
    };
    if (l.deduction) ligne.deduction = String(l.deduction);
    return ligne;
  });
  return {
    v: 2,
    prixMode: 'ttc',
    convives: {},
    variantes: [{ id: 'v1', nom: 'Proposition', blocs: ['b-lignes'] }],
    varianteRetenue: null,
    blocs: [{ id: 'b-lignes', type: 'lignes', titre: 'Lignes', lignes: liste }],
    remiseGlobale: null,
  };
}
