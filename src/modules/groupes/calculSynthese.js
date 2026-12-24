import { periodeDe, periodeLibre } from '../caisse/rapports/periodesCaisse.js';
import {
  choixEstVide, cleLibelle, convives, metaSaison, normaliserChoix, saisonDeDate,
} from './choixMenu.js';
import { menuEcrit } from './deroule.js';
import { productionEffective } from './devis/menuPersonnalise.js';
import { plurielSection, rangSection } from './typesGroupe.js';

// ═══════════════════════════════════════════════════════════════════════════
// Synthèse des plats (onglet du module Groupes) : sur une période, ce que la
// cuisine produit pour tous les groupes réservés, plat par plat, avec son
// total. Util pur (ni React ni DOM).
//
// Rien n'est recalculé ici : chaque groupe passe par productionEffective, la
// seule entrée de la production (fiche, liste de courses, PDF). La synthèse
// additionne donc exactement ce que chaque fiche annonce, menu ajusté au
// devis compris.
//
// CE QUI EST COMPTÉ
//   les groupes non annulés dont la date tombe dans la période, bornes
//   comprises ; pour chacun, les plats retenus (choix du client) ou servis à
//   tous. Un groupe sans menu, sans choix ou aux choix incomplets va dans
//   `aCompleter` : ce qui lui manque n'est jamais compté ni inventé.
//
// UN MÊME PLAT
//   dans une rubrique, deux lignes sont le même plat quand elles visent la
//   même fiche (platId, sinon recetteIds) : un plat écrit de deux façons d'un
//   menu à l'autre (« chou fleur », « chou-fleur ») n'a qu'une ligne. Sans
//   fiche reliée, la clé est celle des liaisons (cleLiaison) : même libellé ET
//   même saison, un libellé identique pouvant viser deux plats selon la saison.
//
// LE TOTAL D'UN PLAT
//   dans la mesure de ses postes (couverts, pièces, ou l'unité d'une station) ;
//   si elles diffèrent d'un groupe à l'autre, en portions. `estimation` : au
//   moins un groupe attend encore ses quantités par plat (répartition estimée).
// ═══════════════════════════════════════════════════════════════════════════

// ── Période ────────────────────────────────────────────────────────────────
// La période est celle des rapports de la caisse ({ type, debut, fin },
// periodesCaisse.js) : une semaine, un mois ou des dates choisies, et les
// flèches passent à la période voisine (periodeVoisine). Ici, seulement ce
// que l'onglet ajoute : ses trois types, et la saisie des deux dates.
export const TYPES_PERIODE = [
  { id: 'semaine', label: 'Semaine' },
  { id: 'mois', label: 'Mois' },
  { id: 'libre', label: 'Dates choisies' },
];

// À l'ouverture : le mois en cours.
export const periodeParDefaut = (aujourdhui) => periodeDe('mois', aujourdhui);

// Changer de type sans perdre sa place : la semaine ou le mois d'aujourd'hui
// si la période le contient, sinon de son premier jour ; des dates choisies
// reprennent les bornes affichées.
export function periodeDuType(type, periode, aujourdhui) {
  if (type === 'libre') return periodeLibre(periode.debut, periode.fin) || periode;
  if (!TYPES_PERIODE.some((t) => t.id === type)) return periode;
  const jour = periode.debut <= aujourdhui && periode.fin >= aujourdhui ? aujourdhui : periode.debut;
  return periodeDe(type, jour);
}

const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

// Date complète, réelle et plausible. Un champ date rend « 0002-01-01 »
// pendant que l'on tape l'année : ce n'est pas encore une période, et la
// lire ferait relire tous les groupes de la maison.
export function datePlausible(v) {
  if (!DATE_ISO.test(v || '')) return false;
  const [a, m, j] = v.split('-').map(Number);
  if (a < 2000 || a > 2100) return false;
  return new Date(Date.UTC(a, m - 1, j)).toISOString().slice(0, 10) === v;
}

// Une des deux dates change : l'autre suit si elle se retrouve du mauvais
// côté, pour que la date tapée reste celle que l'on voit. Une date pas encore
// plausible ne change rien.
export function periodeAvecDate(periode, champ, valeur) {
  if (!datePlausible(valeur)) return periode;
  const { debut, fin } = periode;
  if (champ === 'debut') return { type: 'libre', debut: valeur, fin: valeur > fin ? valeur : fin };
  return { type: 'libre', debut: valeur < debut ? valeur : debut, fin: valeur };
}

// ── Mesures ────────────────────────────────────────────────────────────────
// Mesure d'un poste, comme mentionPoste la dit : quantité dans son unité
// (station), pièces (plusieurs par personne) ou couverts.
export function mesurePoste(p) {
  if (p.quantite != null) {
    return { sorte: 'unite', nombre: Number(p.quantite) || 0, unite: String(p.unite || '').trim(), estimation: false, vege: false };
  }
  const pieces = p.parPersonne > 1;
  return {
    sorte: pieces ? 'pieces' : 'couverts',
    nombre: pieces ? p.portions : (p.couverts ?? p.portions),
    unite: '',
    estimation: Boolean(p.estimation),
    vege: Boolean(p.vege),
  };
}

// Mot qui suit le nombre : « couverts », « pièces », « portions », ou l'unité
// de la station au pluriel (« douzaines »). Vide pour une station sans unité.
export function motMesure(sorte, nombre, unite = '') {
  if (sorte === 'unite') return unite ? `${unite}${nombre > 1 && !/s$/.test(unite) ? 's' : ''}` : '';
  if (sorte === 'pieces') return 'pièces';
  if (sorte === 'portions') return nombre > 1 ? 'portions' : 'portion';
  return nombre > 1 ? 'couverts' : 'couvert';
}

const arrondi = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Deux écritures d'une même unité (« douzaine », « Douzaines ») ne font qu'une
// mesure : la casse, les accents et la marque du pluriel sont ignorés.
const cleUnite = (unite) => {
  const cle = cleLibelle(unite);
  return cle.length > 2 ? cle.replace(/[sx]$/, '') : cle;
};

// « 1 250 », « 5,5 » : milliers séparés par une espace fine insécable.
export function formatNombre(n) {
  const [entier, decimales] = String(arrondi(n)).split('.');
  const groupe = entier.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return decimales ? `${groupe},${decimales}` : groupe;
}

// ── Synthèse ───────────────────────────────────────────────────────────────
const jourDe = (g) => String(g?.dateEvenement || '').slice(0, 10);

const dansPeriode = (g, debut, fin) => {
  const d = jourDe(g);
  return d >= debut && d <= fin;
};

const parDate = (a, b) => jourDe(a).localeCompare(jourDe(b))
  || String(a.heure || '').localeCompare(String(b.heure || ''))
  || String(a.nom || '').localeCompare(String(b.nom || ''), 'fr');

// Saison de chaque ligne produite, par id de poste : lignes du menu, menus
// servis à part et plats empruntés (lus dans leur menu d'origine).
function saisonsDesLignes(groupe, production, menus) {
  const saisons = new Map();
  (production.rubriques || []).forEach((rub) => {
    [...(rub.lignes || []), ...(rub.puisees || []), ...(rub.horsFenetre || [])]
      .forEach((l) => { if (l?.id) saisons.set(l.id, l.saison || ''); });
  });
  (production.effectif?.servis || []).forEach((m) => {
    (m.lignes || []).forEach((l) => { if (l?.id) saisons.set(`${m.id}:${l.id}`, l.saison || ''); });
  });
  normaliserChoix(groupe?.choix).emprunts.forEach((e) => {
    if (!e.source) return;
    const menu = (menus || []).find((m) => m.typeGroupe === e.source.typeGroupe && m.numero === Number(e.source.numero));
    const ligne = (menu?.lignes || []).find((l) => l?.id === e.source.ligneId);
    if (ligne) saisons.set(e.id, ligne.saison || '');
  });
  return saisons;
}

// Clé d'un plat dans sa rubrique (voir l'en-tête : « un même plat »). Une ligne
// sans libellé ni fiche n'a que sa place pour la reconnaître : elle ne rejoint
// que la même ligne du même menu, d'un groupe à l'autre.
function clePlat(poste, saison, groupe) {
  if (poste.platId) return `plat:${poste.platId}`;
  const fiches = (poste.recetteIds || []).filter(Boolean);
  if (fiches.length) return `fiches:${[...fiches].sort().join('+')}`;
  const libelle = cleLibelle(poste.libelle);
  if (libelle) return `texte:${libelle}|${saison || ''}`;
  return `ligne:${groupe.typeGroupe || ''}:${groupe.menuNumero ?? ''}:${poste.ligneId}`;
}

// `aChoisir` nomme une version végétarienne attendue par « Rubrique, version
// végétarienne » (postesProduction). La rubrique et la précision sont rendues
// à part, chacune étant une entrée du glossaire.
const SUFFIXE_VEGE = ', version végétarienne';
const manqueDe = (texte) => (texte.endsWith(SUFFIXE_VEGE)
  ? { rubrique: texte.slice(0, -SUFFIXE_VEGE.length), vege: true }
  : { rubrique: texte, vege: false });

// Ce qui manque à un groupe pour que tous ses plats soient comptés, ou null.
//   menu_a_definir   le groupe n'a ni menu, ni repas écrit dans son déroulé
//   menu_a_composer  son menu n'existe pas encore, ou n'a aucun plat rangé
//                    dans une rubrique
//   choix_a_cocher   aucun choix du client n'est saisi : des rubriques
//                    l'attendent, ou tout y est facultatif et rien n'est retenu
//   choix_a_finir    des rubriques restent à choisir (`manque` les nomme, la
//                    version végétarienne à part)
//   aucun_plat       rien à produire à cette date : plats hors saison, ou
//                    choix saisis sans rien retenir
function ceQuiManque(groupe, production) {
  const principal = production.effectif?.principal || null;
  // Menus vendus au devis et servis à part : ils tiennent lieu de menu.
  const servis = (production.effectif?.servis || []).some((m) => m.nombre > 0);
  // Un menu écrit plat par plat dans le déroulé est un menu.
  if (!groupe.menuNumero && !servis && menuEcrit(groupe)) return null;
  if (!principal && !servis) {
    return { raison: groupe.menuNumero ? 'menu_a_composer' : 'menu_a_definir', manque: [] };
  }
  const sansChoix = choixEstVide(groupe.choix);
  if (production.aChoisir.length) {
    return { raison: sansChoix ? 'choix_a_cocher' : 'choix_a_finir', manque: production.aChoisir.map(manqueDe) };
  }
  // Un amuse-bouche écrit dans le déroulé ne remplace pas un menu qui ne produit
  // rien.
  if (production.postes.some((p) => !p.moment)) return null;
  const range = !principal
    || (principal.lignes || []).some((l) => l && l.section && (String(l.libelle || '').trim() || l.platId));
  if (!range) return { raison: 'menu_a_composer', manque: [] };
  // Rien de produit, rien d'exigé : tant qu'aucun choix n'est saisi, les
  // rubriques au choix (facultatives, stations) l'attendent, comme le dit la
  // fiche du groupe.
  const aCocher = sansChoix && (production.rubriques || []).some((rub) => (
    rub.regle?.mode !== 'servi' && ((rub.lignes || []).length > 0 || (rub.puisees || []).length > 0)
  ));
  return { raison: aCocher ? 'choix_a_cocher' : 'aucun_plat', manque: [] };
}

// Synthèse d'une période. `menuDe(typeGroupe, numero)` lit un menu ; sans
// lui, la liste `menus` sert. Rend :
//   { debut, fin,
//     rubriques: [{ id, label, plats: [{ cle, libelle, precision: [saison], mesure,
//       nombre, unite, portions, estimation, nbGroupes, details: [{ cle,
//       groupeId, date, heure, nom, typeGroupe, menuNumero, libelle, sorte,
//       nombre, unite, estimation, vege, menuServi }] }] }],
//     aCompleter: [{ id, date, heure, nom, typeGroupe, menuNumero, nbPax,
//       raison, manque: [{ rubrique, vege }] }],
//     compte: { groupes, couverts, enfants, plats, aCompleter, estimes, annules } }
// `couverts` compte tous les convives ; `enfants` ceux qui ont leur propre
// menu et ne sont donc dans aucun plat du menu (convives, choixMenu.js).
export function calculerSynthese({ groupes, menus = [], menuDe = null, debut, fin }) {
  const lire = typeof menuDe === 'function'
    ? menuDe
    : (type, numero) => (menus || []).find((m) => m.typeGroupe === type && m.numero === Number(numero)) || null;
  const duMoment = (Array.isArray(groupes) ? groupes : []).filter((g) => g && dansPeriode(g, debut, fin));
  const actifs = duMoment.filter((g) => !g.annule).sort(parDate);

  const parRubrique = new Map();
  const aCompleter = [];
  let couverts = 0;
  let enfants = 0;
  let estimes = 0;

  actifs.forEach((g) => {
    couverts += Math.max(0, Number(g.nbPax) || 0);
    if (g.menuNumero || !menuEcrit(g)) enfants += convives(g).enfants;
    const production = productionEffective({ groupe: g, menuDe: lire, menus });
    const manque = ceQuiManque(g, production);
    if (manque) {
      aCompleter.push({
        id: g.id, date: jourDe(g), heure: g.heure || '', nom: g.nom || '',
        typeGroupe: g.typeGroupe, menuNumero: g.menuNumero ?? null, nbPax: Number(g.nbPax) || 0, ...manque,
      });
    }
    if (production.postes.some((p) => p.estimation)) estimes += 1;

    const saisons = saisonsDesLignes(g, production, menus);
    const saisonDuJour = saisonDeDate(jourDe(g)) || '';
    production.postes.forEach((p, rang) => {
      const section = p.section || 'autre';
      if (!parRubrique.has(section)) parRubrique.set(section, new Map());
      const plats = parRubrique.get(section);
      const cle = clePlat(p, saisons.get(p.ligneId), g);
      if (!plats.has(cle)) {
        plats.set(cle, {
          cle, libelles: new Map(), mesures: new Map(), portions: 0, estimation: false,
          saisons: new Set(), groupes: new Set(), details: [],
        });
      }
      const plat = plats.get(cle);
      const m = mesurePoste(p);
      const libelle = String(p.libelle || '').trim();
      plat.portions += p.portions;
      plat.libelles.set(libelle, (plat.libelles.get(libelle) || 0) + p.portions);
      const sorte = m.sorte === 'unite' ? `unite:${cleUnite(m.unite)}` : m.sorte;
      const dejaLa = plat.mesures.get(sorte);
      // Unité montrée : l'écriture la plus courte (le singulier), que motMesure accorde.
      const unite = dejaLa && dejaLa.unite.length <= m.unite.length ? dejaLa.unite : m.unite;
      plat.mesures.set(sorte, { sorte: m.sorte, unite, nombre: (dejaLa?.nombre || 0) + m.nombre });
      if (m.estimation) plat.estimation = true;
      plat.saisons.add(saisonDuJour);
      plat.groupes.add(g.id);
      plat.details.push({
        cle: `${g.id}:${rang}`,
        groupeId: g.id, date: jourDe(g), heure: g.heure || '', nom: g.nom || '',
        typeGroupe: g.typeGroupe, menuNumero: g.menuNumero ?? null,
        libelle, ...m, nombre: arrondi(m.nombre), menuServi: p.menuServi || '',
      });
    });
  });

  const rubriques = [...parRubrique.entries()]
    .sort((a, b) => rangSection(a[0]) - rangSection(b[0]) || String(a[0]).localeCompare(String(b[0])))
    .map(([id, plats]) => {
      const saisonsDe = new Map();
      const liste = [...plats.values()].map((plat) => {
        // Libellé montré : celui qui porte le plus de portions, le premier
        // rencontré à égalité.
        let libelle = '';
        let poids = -1;
        plat.libelles.forEach((n, l) => { if (n > poids) { poids = n; libelle = l; } });
        const mesures = [...plat.mesures.values()];
        const seule = mesures.length === 1 ? mesures[0] : null;
        const sortie = {
          cle: plat.cle,
          libelle,
          precision: [],
          mesure: seule ? seule.sorte : 'portions',
          nombre: arrondi(seule ? seule.nombre : plat.portions),
          unite: seule ? seule.unite : '',
          portions: plat.portions,
          estimation: plat.estimation,
          nbGroupes: plat.groupes.size,
          details: plat.details,
        };
        saisonsDe.set(sortie, [...plat.saisons].sort());
        return sortie;
      }).sort((a, b) => b.portions - a.portions || a.libelle.localeCompare(b.libelle, 'fr'));

      // Deux plats différents au même libellé (un par saison) : la saison les
      // distingue, quand elle le peut.
      const homonymes = new Map();
      liste.forEach((plat) => {
        const k = cleLibelle(plat.libelle);
        if (!homonymes.has(k)) homonymes.set(k, []);
        homonymes.get(k).push(plat);
      });
      homonymes.forEach((memes) => {
        if (memes.length < 2) return;
        if (new Set(memes.map((plat) => saisonsDe.get(plat).join('+'))).size < 2) return;
        memes.forEach((plat) => {
          plat.precision = saisonsDe.get(plat).map((saison) => metaSaison(saison).label);
        });
      });

      return { id, label: plurielSection(id), plats: liste };
    });

  return {
    debut,
    fin,
    rubriques,
    aCompleter,
    compte: {
      groupes: actifs.length,
      couverts,
      enfants,
      plats: rubriques.reduce((n, r) => n + r.plats.length, 0),
      aCompleter: aCompleter.length,
      estimes,
      annules: duMoment.length - actifs.length,
    },
  };
}
