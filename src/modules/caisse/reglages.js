import { CUISSONS } from './options.js';
import { lireSupplements } from './supplements.js';
import { lireReglePourboires } from './pourboires.js';
import { lirePlatsDetailles } from './platsDetailles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages de la caisse (caisse_reglages.config, migration v4).
//
// La base ne porte que ce que la maison a changé : le front fusionne config
// sur les défauts ci-dessous, une clé absente ou mal formée = défaut. Une
// maison sans aucun réglage voit donc une caisse complète.
//
//   modes           : { visibles, max, libelles }
//                     visibles = nombre de modes « à suivre » toujours affichés
//                     (0 à 8) ; max = jusqu'où le « + » peut aller ; libelles =
//                     noms maison, rang 0 = « En direct » (suite 1).
//   cuissons        : liste de textes
//   sans_rapides    : liste de textes (chips « sans ... » toujours proposées)
//   moyens_paiement : [{ cle: 'especes' | 'carte' | 'autre', libelle }]
//                     cle = la famille stockée en base (caisse_paiements.moyen),
//                     libelle = le nom que la maison lui donne.
//   grille          : 'large' | 'dense'
//   ouverture       : 'tout' | 'categorie' : l'onglet sur lequel la grille
//                     s'ouvre. « Tout » par défaut : tous les produits sur un
//                     écran, à un tap, comme avant les onglets ; une grande
//                     carte préférera s'ouvrir sur sa première catégorie.
//   delai_no_show_min : minutes après l'heure d'une réservation confirmée avant
//                     que la caisse la propose dans « Réservations sans
//                     ticket » (v5). Rien n'est jamais posé sans tap.
//   cartes_ids      : les cartes qui alimentent la caisse (v5). Absente ou
//                     vide = toutes les cartes actives, comme avant. Une carte
//                     archivée ou cachée ne vend jamais, même cochée ; un
//                     identifiant de carte disparue est ignoré.
//   tests_en_cuisine : true = les bons des tickets de test partent au KDS,
//                     « TEST » en tête, pour former la cuisine (v6). Absente
//                     ou autre valeur = rien en cuisine. La base lit la même
//                     clé (caisse_bon_interne) : seul le booléen true compte.
//   arrondi_especes : false = les espèces se règlent au centime (v7). Absente
//                     ou autre valeur = arrondi aux 5 centimes sur la part
//                     payée en espèces. La base lit la même clé.
//   especes_hors_ligne : true = sans réseau, un ticket ouvert s'encaisse en
//                     espèces et la vente est gardée sur l'appareil jusqu'au
//                     retour du réseau (lot 07 du panel, horsLigne.js). Absente
//                     ou autre valeur = la caisse n'encaisse pas hors ligne.
//                     Garde d'écran : la base ne lit pas cette clé.
//   ranger_tour_reclame : true = réclamer la suite range les alertes « prêt »
//                     du tour précédent quand tout ce tour était prêt
//                     (alertesPretes.js, lignesRangees). Aucune heure de
//                     service n'est posée. Absente ou autre valeur = éteint.
//                     Éteint en production jusqu'à validation du métier : la
//                     démo seule l'allume, aucun écran de réglage ne l'offre.
//   fin_journee     : 'HH:MM', l'heure où finit le jour d'exploitation (v7,
//                     04:00 par défaut, de 00:00 à 11:59). La base lit la même
//                     clé pour dater les tickets et les clôtures.
//   bascule_service : 'HH:MM', l'heure où le service passe de midi à soir
//                     (v7, 15:00 par défaut, de 10:00 à 19:00). Lue par la base.
//   legal           : { raison_sociale, adresse, localite, numero_tva } : les
//                     coordonnées de la maison imprimées sur la quittance
//                     (v7). Jamais inventées : un champ vide n'est pas imprimé.
//   all_inclusive   : true = maison en all-inclusive (03.12.2026, le Rucher
//                     d'Evolène) : les clients ont tout compris dans leur
//                     séjour, aucune quittance ne leur est remise, et
//                     l'encaissement ne demande pas les coordonnées légales.
//                     Absente ou autre valeur = éteint. Garde d'écran, comme
//                     le contrôle des coordonnées : la base ne lit pas cette
//                     clé. Seul le consultant la change à l'écran.
//   pourboires      : { mode, groupes: [{ id, part }] }, la règle de partage des
//                     pourboires (lot 11 du panel, pourboires.js). Absente ou
//                     mal formée = null : aucun partage, jamais une règle
//                     inventée.
//
// Les modes ne changent rien au schéma : le mode de rang n est la suite n de
// caisse_lignes (1 = En direct, 2 = À suivre, 3 = À suivre 2...).
// ─────────────────────────────────────────────────────────────────────────────

export const SUITE_MAX = 9;
export const DELAI_NO_SHOW_MIN = 5;
export const DELAI_NO_SHOW_MAX = 240;
export const DELAIS_NO_SHOW = [15, 30, 45, 60];
export const MODES_SUIVRE_MAX = SUITE_MAX - 1;
export const FAMILLES_PAIEMENT = ['especes', 'carte', 'autre'];
export const LIBELLES_FAMILLES = { especes: 'Espèces', carte: 'Carte bancaire', autre: 'Autre' };
export const GRILLES = ['large', 'dense'];
export const OUVERTURES = ['tout', 'categorie'];

export const REGLAGES_DEFAUT = {
  modes: { visibles: 2, max: 2, libelles: [] },
  cuissons: CUISSONS,
  sans_rapides: [],
  moyens_paiement: FAMILLES_PAIEMENT.map((cle) => ({ cle, libelle: LIBELLES_FAMILLES[cle] })),
  grille: 'large',
  ouverture: 'tout',
  delai_no_show_min: 30,
  cartes_ids: [],
  tests_en_cuisine: false,
  arrondi_especes: true,
  especes_hors_ligne: false,
  ranger_tour_reclame: false,
  fin_journee: '04:00',
  bascule_service: '15:00',
  legal: { raison_sociale: '', adresse: '', localite: '', numero_tva: '' },
  all_inclusive: false,
  // Suppléments proposés dans la fiche d'une ligne (supplements.js).
  supplements: [],
  // Règle de partage des pourboires (pourboires.js) : aucune par défaut.
  pourboires: null,
  // Plats vendus recette par recette (platsDetailles.js) : aucun par défaut.
  plats_detailles: {},
};

export const HEURES_FIN_JOURNEE = ['02:00', '03:00', '04:00', '05:00', '06:00'];
export const HEURES_BASCULE = ['14:00', '15:00', '16:00', '17:00'];
// Numéro de TVA suisse : CHE-123.456.789 TVA (ou MWST, IVA).
export const FORMAT_NUMERO_TVA = /^CHE-\d{3}\.\d{3}\.\d{3} (TVA|MWST|IVA)$/;

// Le numéro tel que la personne le tape (casse, espaces, points ou tirets
// absents), remis à la forme officielle ; null s'il ne se lit pas.
export function normaliserNumeroTva(texte) {
  const m = String(texte ?? '').toUpperCase().trim()
    .match(/^CHE[\s.-]*(\d{3})[\s.]*(\d{3})[\s.]*(\d{3})\s*(TVA|MWST|IVA)$/);
  return m ? `CHE-${m[1]}.${m[2]}.${m[3]} ${m[4]}` : null;
}

// Le neuvième chiffre du numéro IDE est une clé modulo 11 sur les huit
// premiers (poids 5 4 3 2 7 6 5 4) ; une clé de 10 n'est jamais attribuée.
const POIDS_IDE = [5, 4, 3, 2, 7, 6, 5, 4];
export function numeroTvaValable(texte) {
  const n = normaliserNumeroTva(texte);
  if (!n) return false;
  const chiffres = n.replace(/\D/g, '');
  const somme = POIDS_IDE.reduce((s, p, i) => s + p * Number(chiffres[i]), 0);
  const cle = 11 - (somme % 11);
  if (cle === 10) return false;
  return (cle === 11 ? 0 : cle) === Number(chiffres[8]);
}

// Ce qui manque pour encaisser un vrai ticket. La quittance d'un assujetti
// porte son nom, sa localité et son numéro de TVA (LTVA art. 26, OTVA
// art. 57) ; le nom de l'établissement n'en tient pas lieu. Un ticket de test
// ne demande rien.
export function manquesLegaux(legal) {
  const l = legal || {};
  const manques = [];
  if (!String(l.raison_sociale ?? '').trim()) manques.push('raison sociale');
  if (!String(l.localite ?? '').trim()) manques.push('localité');
  if (!String(l.numero_tva ?? '').trim()) manques.push('numéro de TVA');
  else if (!numeroTvaValable(l.numero_tva)) manques.push('numéro de TVA valable');
  return manques;
}

// Ce qui manque pour encaisser un vrai ticket dans cette maison (réglages
// complets, fusionnerReglages). Une maison en all-inclusive ne remet aucune
// quittance : rien n'est demandé.
export function manquesLegauxCaisse(reglages) {
  if (reglages?.all_inclusive === true) return [];
  return manquesLegaux(reglages?.legal);
}

// Une heure 'HH:MM' entre deux bornes, sinon le défaut (même règle que la base).
function heureBornee(v, min, max, defaut) {
  const t = String(v ?? '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t) || t < min || t > max) return defaut;
  return t;
}

const borne = (n, min, max, defaut) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : defaut;
};

// Liste de textes propre : sans vide, sans doublon, bornée.
function listeTextes(v, longueur = 30, taille = 24) {
  if (!Array.isArray(v)) return null;
  const vus = [];
  v.forEach((x) => {
    const t = String(x ?? '').trim().slice(0, longueur);
    if (t && !vus.includes(t)) vus.push(t);
  });
  return vus.slice(0, taille);
}

// config (jsonb de la base, ou null) -> réglages complets. `perso` dit quelles
// listes viennent de la maison : leurs libellés sont alors des données
// (data-no-translate), ceux des défauts restent des textes d'interface.
export function fusionnerReglages(config) {
  const c = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  const m = c.modes && typeof c.modes === 'object' ? c.modes : {};
  const visibles = borne(m.visibles, 0, MODES_SUIVRE_MAX, REGLAGES_DEFAUT.modes.visibles);
  const max = Math.max(visibles, borne(m.max, 0, MODES_SUIVRE_MAX, Math.max(visibles, REGLAGES_DEFAUT.modes.max)));
  const libelles = Array.isArray(m.libelles)
    ? m.libelles.slice(0, SUITE_MAX).map((x) => String(x ?? '').trim().slice(0, 24))
    : [];

  const cuissons = listeTextes(c.cuissons);
  const sans = listeTextes(c.sans_rapides);
  const moyens = Array.isArray(c.moyens_paiement)
    ? c.moyens_paiement
      .map((x) => ({
        cle: FAMILLES_PAIEMENT.includes(x?.cle) ? x.cle : 'autre',
        libelle: String(x?.libelle ?? '').trim().slice(0, 40),
      }))
      .filter((x) => x.libelle)
      .slice(0, 8)
    : null;

  return {
    modes: { visibles, max, libelles },
    cuissons: cuissons && cuissons.length ? cuissons : REGLAGES_DEFAUT.cuissons,
    sans_rapides: sans || REGLAGES_DEFAUT.sans_rapides,
    // Une liste de moyens vidée par erreur ne bloque pas l'encaissement.
    moyens_paiement: moyens && moyens.length ? moyens : REGLAGES_DEFAUT.moyens_paiement,
    grille: GRILLES.includes(c.grille) ? c.grille : REGLAGES_DEFAUT.grille,
    ouverture: OUVERTURES.includes(c.ouverture) ? c.ouverture : REGLAGES_DEFAUT.ouverture,
    delai_no_show_min: borne(c.delai_no_show_min, DELAI_NO_SHOW_MIN, DELAI_NO_SHOW_MAX, REGLAGES_DEFAUT.delai_no_show_min),
    cartes_ids: listeTextes(c.cartes_ids, 80, 60) || [],
    tests_en_cuisine: c.tests_en_cuisine === true,
    arrondi_especes: c.arrondi_especes !== false,
    especes_hors_ligne: c.especes_hors_ligne === true,
    ranger_tour_reclame: c.ranger_tour_reclame === true,
    fin_journee: heureBornee(c.fin_journee, '00:00', '11:59', REGLAGES_DEFAUT.fin_journee),
    bascule_service: heureBornee(c.bascule_service, '10:00', '19:00', REGLAGES_DEFAUT.bascule_service),
    legal: {
      raison_sociale: String(c.legal?.raison_sociale ?? '').trim().slice(0, 120),
      adresse: String(c.legal?.adresse ?? '').trim().slice(0, 160),
      localite: String(c.legal?.localite ?? '').trim().slice(0, 80),
      numero_tva: String(c.legal?.numero_tva ?? '').trim().slice(0, 24),
    },
    all_inclusive: c.all_inclusive === true,
    supplements: lireSupplements(c.supplements),
    pourboires: lireReglePourboires(c.pourboires),
    plats_detailles: lirePlatsDetailles(c.plats_detailles),
    perso: {
      cuissons: Boolean(cuissons && cuissons.length),
      moyens_paiement: Boolean(moyens && moyens.length),
    },
  };
}

// Les cartes qui alimentent la caisse, et les articles qu'elles portent.
// Fermé par défaut : seule une carte ni archivée ni cachée vend, cochée ou
// non. Sans réglage (cartes_ids vide), toutes les cartes actives vendent et,
// si la maison n'a relié aucun plat à une carte, tous les plats actifs (le
// comportement d'avant la v5). Avec un réglage, seuls les plats des cartes
// cochées encore actives vendent : si plus aucune ne l'est, la grille est vide
// (l'article libre reste), jamais rouverte en grand toute seule.
export function cartesEtArticlesEnVente({ plats, cartes, cartesIds }) {
  const actives = (cartes || []).filter((c) => c && !c.archive && !c.masquee);
  const choisies = Array.isArray(cartesIds) ? cartesIds : [];
  const regle = choisies.length > 0;
  const enVente = regle ? actives.filter((c) => choisies.includes(c.id)) : actives;
  const ids = new Set(enVente.map((c) => c.id));
  const platsActifs = (plats || []).filter((p) => p.actif !== false);
  const surCarte = platsActifs.filter((p) => (p.carteIds || []).some((id) => ids.has(id)));
  const articles = regle || surCarte.length ? surCarte : platsActifs;
  return { cartesActives: actives, cartesEnVente: enVente, articles, regle };
}

// Les plats lus, habillés pour la caisse (Carte des boissons, 22.11.2026) :
//   formats : les formats de vente du plat (plat_id -> formats), [] sans format ;
//   boisson : vrai quand le plat est sur une carte de boissons (cartes.genre),
//             ce qui le range parmi les boissons de la grille (categories.js).
export function articlesDeCaisse({ plats, cartes, formats }) {
  const idsBoissons = new Set((cartes || []).filter((c) => c?.genre === 'boissons').map((c) => c.id));
  return (plats || []).map((p) => ({
    ...p,
    formats: formats?.get?.(p.id) || [],
    boisson: (p.carteIds || []).some((id) => idsBoissons.has(id)),
  }));
}

// Nom d'un mode. suite 1 = En direct, 2 = À suivre, 3 = À suivre 2...
export function libelleModeDefaut(suite) {
  if (suite <= 1) return 'En direct';
  return suite === 2 ? 'À suivre' : `À suivre ${suite - 1}`;
}

export function libelleMode(reglages, suite) {
  return reglages?.modes?.libelles?.[suite - 1] || libelleModeDefaut(suite);
}

// Les suites proposées dans la barre de modes : En direct, les « à suivre »
// réglés, celles que le « + » a ouvertes pendant ce ticket, et toute suite
// qui porte déjà une ligne (une ligne n'est jamais dans un mode invisible).
export function suitesVisibles(reglages, lignes, ouvertes = 0) {
  const base = 1 + Math.max(reglages?.modes?.visibles ?? 0, ouvertes);
  const portees = (lignes || []).map((l) => Number(l.suite) || 1);
  const haut = Math.min(SUITE_MAX, Math.max(base, ...portees, 1));
  return Array.from({ length: haut }, (_, i) => i + 1);
}

// Le « + » existe tant que la maison autorise un mode de plus.
export function peutOuvrirMode(reglages, suites) {
  const dernier = suites[suites.length - 1] || 1;
  return dernier < 1 + (reglages?.modes?.max ?? 0) && dernier < SUITE_MAX;
}
