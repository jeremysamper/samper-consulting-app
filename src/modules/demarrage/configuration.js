import {
  alwaysOnModuleKeys, defaultEtabModuleKeys, etabToggleableModules, isModuleActiveForEtab, MODULES_SPA, navItems, estTypeHotel, estTypeSpa,
} from '../moduleConfig.js';
import { construireEspaces, dernierAccesRetire, espacesDuModule, groupesEspaces, IDS_ESPACES, libelleEspace, MODULES_GLOBAUX } from '../../utils/espaces.js';

// ─────────────────────────────────────────────────────────────────────────────
// Première configuration d'un établissement (22.12.2026), la part pure : ce que
// le parcours propose, le brouillon, et ce qui change à la confirmation. Rien
// ici ne lit ni n'écrit la base (configurationService.js).
//
//   type, style, pays     l'établissement
//   priorités             trois proposées, à changer librement ou à passer
//   modules retenus       un raccourci dans un ou plusieurs espaces. Ne pas
//                         retenir un module ne l'éteint pas et ne change aucun
//                         droit ; retenir un module éteint propose de l'allumer
//                         (etablissements.modules_actifs, consultant seulement)
//   choix                 { module: true | false }, posé à la main : il passe
//                         avant toute proposition, même recalculée
// ─────────────────────────────────────────────────────────────────────────────

export const VERSION_CONFIGURATION = 1;
export const ETAPES_PARCOURS = [
  { id: 'maison', label: 'Établissement' },
  { id: 'priorites', label: 'Priorités' },
  { id: 'modules', label: 'Modules' },
  { id: 'recapitulatif', label: 'Récapitulatif' },
];

// ── Établissement ───────────────────────────────────────────────────────────

const STYLES_TABLE = ['Cuisine de saison', 'Cuisine traditionnelle', 'Cuisine du monde', 'Pizzeria'];
export const STYLES_DU_TYPE = {
  Restaurant: STYLES_TABLE,
  'Restaurant gastronomique': ['Menu dégustation', 'Cuisine de saison', "Cuisine d'auteur"],
  Brasserie: ['Service continu', 'Cuisine traditionnelle', 'Bar et restauration'],
  Bistrot: ['Ardoise du jour', 'Cuisine de saison', 'Bar à vins'],
  'Hôtel-Restaurant': ['Demi-pension', 'Restaurant ouvert à tous', 'Séminaires et mariages'],
  Hôtel: ['Petit-déjeuner', 'Demi-pension', 'Séjours courts'],
  'Café-Restaurant': ['Service continu', 'Plat du jour', 'Vente au comptoir'],
  Traiteur: ['Événements', 'Vente à emporter', 'Livraison de repas'],
  Collectivité: ['Restaurant scolaire', "Restaurant d'entreprise", 'Établissement de soins'],
  Spa: ['Spa de jour', "Spa d'hôtel"],
  Autre: ['Cuisine de saison', 'Vente au comptoir', 'Événements'],
};
export const stylesProposes = (type) => STYLES_DU_TYPE[type] || STYLES_DU_TYPE.Autre;

// Langue : celles que l'app affiche. Devise et fuseau : du pays, à changer.
export const PAYS = [
  { id: 'CH', label: 'Suisse', langue: 'fr', devise: 'CHF', fuseau: 'Europe/Zurich' },
  { id: 'FR', label: 'France', langue: 'fr', devise: 'EUR', fuseau: 'Europe/Paris' },
  { id: 'BE', label: 'Belgique', langue: 'fr', devise: 'EUR', fuseau: 'Europe/Brussels' },
  { id: 'LU', label: 'Luxembourg', langue: 'fr', devise: 'EUR', fuseau: 'Europe/Luxembourg' },
  { id: 'DE', label: 'Allemagne', langue: 'de', devise: 'EUR', fuseau: 'Europe/Berlin' },
  { id: 'AT', label: 'Autriche', langue: 'de', devise: 'EUR', fuseau: 'Europe/Vienna' },
  { id: 'IT', label: 'Italie', langue: 'it', devise: 'EUR', fuseau: 'Europe/Rome' },
  { id: 'ES', label: 'Espagne', langue: 'es', devise: 'EUR', fuseau: 'Europe/Madrid' },
  { id: 'PT', label: 'Portugal', langue: 'pt', devise: 'EUR', fuseau: 'Europe/Lisbon' },
  { id: 'GB', label: 'Royaume-Uni', langue: 'en', devise: 'GBP', fuseau: 'Europe/London' },
];
export const LANGUES = [
  { id: 'fr', label: 'Français' }, { id: 'en', label: 'English' }, { id: 'es', label: 'Español' },
  { id: 'de', label: 'Deutsch' }, { id: 'it', label: 'Italiano' }, { id: 'pt', label: 'Português' },
];
export const DEVISES = ['CHF', 'EUR', 'GBP', 'USD'];
export const FUSEAUX = [...new Set(PAYS.map((p) => p.fuseau))];
export const libellePays = (id) => PAYS.find((p) => p.id === id)?.label || '';
// Ce que l'app applique aujourd'hui partout ; un autre choix est gardé avec
// l'établissement et l'écran le dit.
export const DEVISE_APP = 'CHF';
export const FUSEAU_APP = 'Europe/Zurich';

// Un nom d'essai ne se préremplit pas.
const NOMS_D_ESSAI = /^(nouve(l|au|lle)|mon|ma|test|essai|sans nom|établissement|etablissement|restaurant|hôtel|hotel)( |$|\d|\()/i;
export const nomFiable = (nom) => {
  const n = String(nom || '').trim();
  return n.length >= 2 && !(NOMS_D_ESSAI.test(n) && n.split(/\s+/).length <= 2) ? n : '';
};

// Changer de pays propose sa langue, sa devise et son fuseau ; ce que la
// personne a choisi elle-même (`touches`) reste.
export function poserPays(maison, id) {
  const pays = PAYS.find((p) => p.id === id);
  const touches = maison.touches || [];
  const garde = (cle, propose) => (touches.includes(cle) ? maison[cle] : propose);
  return {
    ...maison, pays: pays ? id : '',
    langue: garde('langue', pays?.langue || maison.langue),
    devise: garde('devise', pays?.devise || maison.devise),
    fuseau: garde('fuseau', pays?.fuseau || maison.fuseau),
  };
}

// ── Priorités et modules recommandés ────────────────────────────────────────

// À quoi sert chaque module, en une ligne. Une priorité peut le dire à sa façon
// (`motifs`) : la même page ne sert pas à la même chose partout.
export const DESCRIPTION_MODULE = {
  cartes: 'Créez vos fiches techniques et composez vos cartes.',
  mep: 'Retrouvez les préparations du jour pour chaque poste.',
  kds: 'Suivez les commandes qui arrivent en cuisine.',
  haccp: 'Retrouvez les relevés et les contrôles à faire aujourd’hui.',
  commande: 'Préparez vos commandes par fournisseur.',
  catalogue: 'Retrouvez vos produits et leurs prix d’achat.',
  inventaire: 'Consultez les quantités en stock et leur valeur.',
  pertes: 'Notez ce que vous jetez et suivez le coût de vos pertes.',
  previsions: 'Voyez qui a réservé et combien de couverts prévoir.',
  groupes: 'Préparez les menus et les devis de vos groupes.',
  caisse: 'Prenez les commandes et encaissez les clients.',
  bons_cadeaux: 'Retrouvez les bons vendus et le solde de chacun.',
  boissons: 'Gérez vos vins, vos autres boissons et leurs prix.',
  fiches_salle: 'Retrouvez de quoi présenter chaque plat à vos clients.',
  planning: "Gérez les horaires et le pointage de votre équipe.",
  documents: 'Retrouvez les documents de votre établissement.',
  sop: "Partagez les procédures avec votre équipe.",
  achats: 'Retrouvez vos factures et suivez les prix d’achat.',
  comptabilite: 'Suivez vos entrées, vos sorties et la TVA.',
  notes_frais: "Retrouvez les frais avancés par votre équipe.",
  statistiques: 'Suivez l’évolution de vos chiffres.',
  journal: 'Retrouvez qui a fait quoi et à quel moment.',
  points: "Suivez les points de votre équipe et les cadeaux proposés.",
  hebergement: 'Suivez les arrivées, les départs et l’état des chambres.',
  etages: 'Organisez le ménage et la remise des chambres.',
  demandes: 'Retrouvez les demandes de vos hôtes.',
  activites: 'Consultez le programme et gérez les inscriptions.',
  passations: 'Passez vos consignes à l’équipe qui prend le relais.',
  repas: 'Retrouvez les formules de pension et les repas à prévoir.',
  technique: 'Signalez les pannes et suivez les réparations.',
  spa: 'Organisez les soins et les rendez-vous de vos clients.',
};

export const PRIORITES = [
  { id: 'cuisine', espace: 'cuisine', label: 'Organiser la cuisine', description: "Retrouvez vos fiches, la mise en place, les contrôles d’hygiène et les commandes.", modules: ['cartes', 'mep', 'haccp', 'commande'] },
  { id: 'diner', espace: 'salle', label: 'Servir le dîner', description: 'Adaptez vos préparations au nombre de couverts réservés.', modules: ['previsions', 'mep', 'fiches_salle'], motifs: { mep: 'Ajustez la mise en place au nombre de couverts.' } },
  { id: 'table', espace: 'salle', label: 'Servir à table', description: 'Prenez la commande à table, envoyez-la en cuisine et encaissez.', modules: ['caisse', 'kds', 'previsions', 'fiches_salle'], motifs: { caisse: 'Prenez les commandes directement à table.', previsions: 'Retrouvez vos réservations et votre plan de salle.' } },
  { id: 'comptoir', espace: 'salle', label: 'Vendre au comptoir', description: 'Encaissez au comptoir, y compris pour les ventes à emporter.', modules: ['caisse', 'catalogue'], motifs: { caisse: 'Gérez les ventes au comptoir et à emporter.' } },
  { id: 'evenements', espace: 'salle', label: 'Accueillir des événements', description: 'Préparez les menus et devis des groupes, mariages et séminaires.', modules: ['groupes', 'previsions'], motifs: { previsions: 'Suivez vos événements et vos réservations.' } },
  { id: 'sejours', espace: 'chambres', label: 'Gérer les séjours', description: 'Suivez les arrivées, le ménage, les demandes et les réparations.', modules: ['hebergement', 'etages', 'demandes', 'passations', 'technique'] },
  { id: 'spa', espace: 'chambres', label: 'Gérer le spa', description: "Organisez les soins, les rendez-vous et les horaires de l’équipe.", modules: ['spa', 'planning'] },
  { id: 'equipes', espace: 'administratif', label: "Organiser l'équipe", description: "Retrouvez les horaires, les pointages et les documents de l’équipe.", modules: ['planning', 'sop', 'documents'] },
  { id: 'cout_matiere', espace: 'cuisine', label: 'Suivre le coût matière', description: 'Suivez le coût de vos plats, vos stocks et vos pertes.', modules: ['cartes', 'catalogue', 'inventaire', 'pertes', 'statistiques'], motifs: { cartes: 'Retrouvez le coût de chaque recette sur sa fiche.' } },
  { id: 'achats', espace: 'administratif', label: 'Suivre les achats', description: 'Comparez les prix de vos produits, de la commande à la facture.', modules: ['achats', 'commande', 'catalogue', 'inventaire'] },
  { id: 'gestion', espace: 'administratif', label: 'Piloter la gestion', description: 'Suivez les entrées, les sorties, la TVA et les notes de frais.', modules: ['comptabilite', 'statistiques', 'notes_frais'] },
];
export const IDS_PRIORITES = PRIORITES.map((p) => p.id);
// Les priorités sous les mêmes catégories que les modules.
export const PRIORITES_PAR_ESPACE = IDS_ESPACES.map((id) => ({ id, label: libelleEspace(id), priorites: PRIORITES.filter((p) => p.espace === id) }));
export const libellePriorite = (id) => PRIORITES.find((p) => p.id === id)?.label || '';

const PRIORITES_DU_TYPE = {
  Restaurant: ['cuisine', 'diner', 'equipes'],
  'Restaurant gastronomique': ['cuisine', 'diner', 'cout_matiere'],
  Brasserie: ['table', 'cuisine', 'equipes'],
  Bistrot: ['cuisine', 'table', 'cout_matiere'],
  'Hôtel-Restaurant': ['sejours', 'cuisine', 'diner'],
  Hôtel: ['sejours', 'equipes', 'gestion'],
  'Café-Restaurant': ['comptoir', 'cuisine', 'achats'],
  Traiteur: ['evenements', 'cuisine', 'achats'],
  Collectivité: ['cuisine', 'achats', 'equipes'],
  Spa: ['spa', 'equipes', 'gestion'],
};
// Un mot du style passe devant les priorités du type.
const PRIORITES_DU_STYLE = [
  [/séminaire|mariage|événement|banquet/i, 'evenements'],
  [/comptoir|emporter|livraison/i, 'comptoir'],
  [/dégustation|auteur/i, 'cout_matiere'],
  [/service continu|bar /i, 'table'],
  [/pension|séjour/i, 'sejours'],
];
export function suggererPriorites(type, style = '') {
  const duType = PRIORITES_DU_TYPE[type] || PRIORITES_DU_TYPE.Restaurant;
  const duStyle = PRIORITES_DU_STYLE.filter(([mot, id]) => mot.test(style) && (id !== 'sejours' || estTypeHotel(type))).map(([, id]) => id);
  // La première priorité du type reste en tête : c'est le métier.
  return [...new Set([duType[0], ...duStyle, ...duType])].slice(0, 3);
}

// Questions posées seulement quand elles changent la proposition.
export function questionsUtiles({ type, priorites = [] }) {
  return {
    pensions: estTypeHotel(type) || priorites.includes('sejours'),
    caisse: priorites.includes('table') || priorites.includes('comptoir'),
  };
}

// Ce qu'un module lit chez un autre : sans lui, il s'ouvre, mais reste vide.
export const DEPENDANCES = {
  mep: ['cartes'], fiches_salle: ['cartes'], commande: ['cartes', 'catalogue'],
  inventaire: ['catalogue'], achats: ['inventaire'], pertes: ['catalogue'],
  kds: ['caisse'], etages: ['hebergement'], repas: ['hebergement'],
};
const CAISSE_EXTERNE_ECARTE = ['caisse', 'kds'];

const parId = new Map(navItems.map((i) => [i.id, i]));
export const MODULES_A_RANGER = navItems.filter((i) => !MODULES_GLOBAUX.includes(i.id) && i.id !== 'faq');

// Modules proposés, le motif de chacun, dans l'ordre des priorités.
//   caisse : 'externe' (la caisse d'aujourd'hui reste) | 'jouanet' | ''
//   actif(id) : déjà allumé dans l'établissement
export function recommander({ type, priorites = [], pensions = null, caisse = '' }) {
  const motifs = new Map();
  const proposer = (id, motif = DESCRIPTION_MODULE[id]) => {
    if (!parId.has(id) || motifs.has(id)) return;
    if (caisse === 'externe' && CAISSE_EXTERNE_ECARTE.includes(id)) return;
    motifs.set(id, { id, motif });
  };
  PRIORITES.filter((p) => priorites.includes(p.id))
    .sort((a, b) => priorites.indexOf(a.id) - priorites.indexOf(b.id))
    .forEach((p) => p.modules.forEach((id) => proposer(id, p.motifs?.[id])));
  if (questionsUtiles({ type, priorites }).pensions && pensions === true) proposer('repas');
  if (estTypeSpa(type)) MODULES_SPA.forEach((id) => proposer(id));
  // Le planning porte le pointage : chaque équipe en a besoin.
  if (type || priorites.length) proposer('planning');
  // Ce dont un module proposé a besoin vient avec lui.
  for (let ajout = true; ajout;) {
    ajout = false;
    [...motifs.keys()].forEach((id) => (DEPENDANCES[id] || []).forEach((besoin) => {
      if (motifs.has(besoin)) return;
      proposer(besoin);
      if (motifs.has(besoin)) ajout = true;
    }));
  }
  return [...motifs.values()];
}

// Les modules retenus : ce qui est déjà en place, ce qui est proposé, puis le
// choix fait à la main, qui passe avant.
export function modulesRetenus({ recommandes = [], enPlace = [], choix = {} }) {
  const voulus = new Set([...enPlace, ...recommandes.map((r) => r.id), ...Object.keys(choix).filter((id) => choix[id] === true)]);
  return MODULES_A_RANGER.map((i) => i.id).filter((id) => voulus.has(id) && choix[id] !== false);
}
export function dependancesManquantes(retenus, { caisse = '' } = {}) {
  const la = new Set(retenus);
  return retenus.flatMap((id) => (DEPENDANCES[id] || [])
    .filter((besoin) => !la.has(besoin) && !(caisse === 'externe' && besoin === 'caisse'))
    .map((besoin) => ({ id, besoin })));
}

// ── Répartition dans les espaces ────────────────────────────────────────────

const groupesDeDepart = (ids, config) => groupesEspaces(construireEspaces(ids.map((id) => parId.get(id)).filter(Boolean), config, { tous: true }));

// Les espaces du brouillon, accordés aux modules retenus : un rangement fait à
// la main garde sa place, un module neuf prend la sienne, un module écarté sort.
export function accorderGroupes(groupes, retenus, config = null, retires = []) {
  const propose = groupesDeDepart(retenus, config);
  if (!groupes?.length) return propose;
  const poses = new Set(groupes.flatMap((g) => g.ids));
  const la = new Set(retenus);
  return IDS_ESPACES.map((id) => {
    const garde = (groupes.find((g) => g.id === id)?.ids || []).filter((m) => la.has(m));
    const neufs = (propose.find((g) => g.id === id)?.ids || []).filter((m) => !poses.has(m) && !retires.includes(m));
    return { id, label: libelleEspace(id), ids: [...garde, ...neufs] };
  });
}
export const espacesDe = (groupes, module) => groupes.filter((g) => g.ids.includes(module)).map((g) => g.id);
// L'espace sous lequel l'étape des modules range chacun : son espace d'origine
// s'il y est encore, sinon le premier où on l'a mis. Un module, une seule ligne.
export function modulesParEspace(modules, groupes) {
  const principal = (item) => {
    const origine = espacesDuModule(item);
    const places = espacesDe(groupes, item.id);
    return origine.find((e) => places.includes(e)) || places[0] || origine[0];
  };
  return IDS_ESPACES.map((id) => ({ id, label: libelleEspace(id), modules: modules.filter((i) => principal(i) === id) })).filter((e) => e.modules.length);
}

// ── Activation (etablissements.modules_actifs) ──────────────────────────────

const activables = new Set(etabToggleableModules.map((i) => i.permKey));
// Les clés à allumer pour que les modules retenus s'ouvrent. Rien ne s'éteint.
export function activation(etablissement, retenus) {
  const ajouts = [...new Set(retenus.map((id) => parId.get(id)?.permKey)
    .filter((cle) => cle && !alwaysOnModuleKeys.includes(cle) && activables.has(cle) && !isModuleActiveForEtab(etablissement, cle)))];
  const avant = Array.isArray(etablissement?.modulesActifs) ? etablissement.modulesActifs : null;
  return { ajouts, valeur: ajouts.length ? [...new Set([...(avant || defaultEtabModuleKeys), ...ajouts])] : avant };
}

// ── Brouillon ───────────────────────────────────────────────────────────────

export function brouillonNeuf({ etablissement, configuration = null, fiscalite = null, neuf = true }) {
  const garde = configuration || {};
  const type = garde.type || etablissement?.type || '';
  const maison = poserPays({
    nom: garde.nom || nomFiable(etablissement?.nom), type, style: garde.style || '',
    pays: garde.pays || 'CH', langue: garde.langue || 'fr', devise: garde.devise || DEVISE_APP, fuseau: garde.fuseau || FUSEAU_APP,
    touches: configuration ? ['langue', 'devise', 'fuseau'] : [],
  }, garde.pays || 'CH');
  return {
    v: VERSION_CONFIGURATION, etape: 'maison', vues: ['maison'], maj: 0,
    maison,
    priorites: garde.priorites || null, // null : les trois proposées
    pensions: garde.pensions ?? null,
    caisse: garde.caisse || '',
    choix: garde.choix || {},
    groupes: null,
    depart: garde.depart || null,
    fiscalite: fiscalite || garde.fiscalite || null,
  };
}

// Lecture prudente : un brouillon illisible ou d'une autre version repart de
// zéro plutôt que de casser l'écran.
export function lireBrouillon(valeur) {
  if (!valeur || typeof valeur !== 'object' || valeur.v !== VERSION_CONFIGURATION || !valeur.maison || valeur.fini) return null;
  const etape = ETAPES_PARCOURS.some((e) => e.id === valeur.etape) ? valeur.etape : 'maison';
  return { ...valeur, etape, vues: Array.isArray(valeur.vues) ? valeur.vues : [etape], choix: valeur.choix || {} };
}
// Le plus récent des deux : celui du poste, celui du compte.
export const plusRecent = (a, b) => ((a?.maj || 0) >= (b?.maj || 0) ? a || b : b);

export const prioritesDe = (b) => b.priorites || suggererPriorites(b.maison.type, b.maison.style);

export function etapeValide(b, etape) {
  if (etape === 'maison') return Boolean(b.maison.nom.trim() && b.maison.type && b.maison.pays);
  if (etape === 'modules') return b.groupes ? b.groupes.some((g) => g.ids.length) : true;
  return true;
}

// Aller à une étape. Corriger depuis le récapitulatif y ramène d'un geste.
export function allerA(b, etape, { depuisRecap = false } = {}) {
  return { ...b, etape, vues: [...new Set([...b.vues, etape])], retour: depuisRecap ? 'recapitulatif' : (etape === 'recapitulatif' ? null : b.retour || null) };
}

// ── Conflits et changements ─────────────────────────────────────────────────

// Ce que la confirmation remplace, tel que lu en base : si l'empreinte a bougé
// depuis l'ouverture du parcours, quelqu'un d'autre a enregistré entre-temps.
export function empreinte({ menu, etablissement }) {
  const e = menu?.espaces || {};
  return JSON.stringify([
    menu?.configuration || null, e.liste || [], e.horsMenu || [], e.depart || null,
    [...(etablissement?.modulesActifs || ['*'])].sort(), etablissement?.nom || '', etablissement?.type || '',
  ]);
}

// Ce qui change pour l'équipe, avant de confirmer.
export function changements({ avant, apres, activationProposee, peutActiver }) {
  const lignes = [];
  IDS_ESPACES.forEach((id) => {
    const a = avant.groupes.find((g) => g.id === id)?.ids || [];
    const b = apres.groupes.find((g) => g.id === id)?.ids || [];
    const entres = b.filter((m) => !a.includes(m));
    const sortis = a.filter((m) => !b.includes(m));
    if (entres.length || sortis.length) lignes.push({ type: 'espace', id, entres, sortis });
  });
  if (activationProposee.ajouts.length) lignes.push({ type: peutActiver ? 'activation' : 'demande', modules: activationProposee.ajouts });
  const perdus = dernierAccesRetire(avant.groupes, apres.groupes);
  return { lignes, perdus };
}

// Le bloc gardé avec l'établissement (reglages_maison.menu.configuration).
export function configurationAEcrire(b, { le, activationEnAttente = [] }) {
  const { touches: _touches, ...maison } = b.maison;
  return {
    v: VERSION_CONFIGURATION, le, ...maison, nom: maison.nom.trim(), style: maison.style.trim(),
    priorites: prioritesDe(b), pensions: b.pensions, caisse: b.caisse, choix: b.choix, depart: b.depart,
    fiscalite: b.fiscalite || null, activationEnAttente,
  };
}
