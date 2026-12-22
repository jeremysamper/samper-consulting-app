import {
  alwaysOnModuleKeys, defaultEtabModuleKeys, etabToggleableModules, isModuleActiveForEtab, MODULES_SPA, navItems, estTypeHotel, estTypeSpa,
} from '../moduleConfig.js';
import { construireEspaces, dernierAccesRetire, groupesEspaces, IDS_ESPACES, libelleEspace, MODULES_GLOBAUX } from '../../utils/espaces.js';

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

export const PRIORITES = [
  { id: 'cuisine', label: 'Organiser la cuisine', modules: { cartes: 'Vos fiches et vos cartes au même endroit', mep: 'La mise en place, poste par poste', haccp: 'Les relevés et les contrôles du jour', commande: 'Les produits à commander, par fournisseur' } },
  { id: 'diner', label: 'Servir le dîner', modules: { previsions: 'Les réservations et les couverts attendus', mep: 'Préparer selon les couverts attendus', fiches_salle: 'Présenter les plats aux clients' } },
  { id: 'table', label: 'Servir à table', modules: { caisse: 'Prendre les commandes à table', kds: 'Envoyer les plats en cuisine', previsions: 'Les réservations et le plan de salle', fiches_salle: 'Présenter les plats aux clients' } },
  { id: 'comptoir', label: 'Vendre au comptoir', modules: { caisse: 'Vendre au comptoir et à emporter', catalogue: 'Vos produits et leurs prix' } },
  { id: 'evenements', label: 'Accueillir des événements', modules: { groupes: 'Les groupes, leurs menus et leurs devis', previsions: 'Les événements à côté des réservations' } },
  { id: 'sejours', label: 'Gérer les séjours', modules: { hebergement: 'Les arrivées, les départs et les chambres', etages: 'Le ménage et la remise des chambres', demandes: 'Les demandes des hôtes', passations: 'Les consignes entre deux équipes', technique: 'Les pannes et les réparations' } },
  { id: 'spa', label: 'Faire vivre le spa', modules: { spa: 'Les soins et les rendez-vous', planning: "Les horaires et le pointage de l'équipe" } },
  { id: 'equipes', label: "Organiser l'équipe", modules: { planning: "Les horaires et le pointage de l'équipe", sop: "Les gestes à suivre, pour toute l'équipe", documents: 'Les documents utiles à portée de main' } },
  { id: 'cout_matiere', label: 'Suivre le coût matière', modules: { cartes: 'Le coût de chaque fiche', catalogue: 'Vos produits et leurs prix', inventaire: 'Ce que vous avez en stock', pertes: 'Ce qui part à la poubelle', statistiques: 'Vos chiffres dans le temps' } },
  { id: 'achats', label: 'Suivre les achats', modules: { achats: 'Vos factures et leurs prix', commande: 'Les produits à commander, par fournisseur', catalogue: 'Vos produits et leurs prix', inventaire: 'Ce que vous avez en stock' } },
  { id: 'gestion', label: 'Piloter la gestion', modules: { comptabilite: 'Les entrées, les sorties et la TVA', statistiques: 'Vos chiffres dans le temps', notes_frais: "Les frais avancés par l'équipe" } },
];
export const IDS_PRIORITES = PRIORITES.map((p) => p.id);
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
  const proposer = (id, motif, pour = null) => {
    if (!parId.has(id) || motifs.has(id)) return;
    if (caisse === 'externe' && CAISSE_EXTERNE_ECARTE.includes(id)) return;
    motifs.set(id, { id, motif, pour });
  };
  PRIORITES.filter((p) => priorites.includes(p.id))
    .sort((a, b) => priorites.indexOf(a.id) - priorites.indexOf(b.id))
    .forEach((p) => Object.entries(p.modules).forEach(([id, motif]) => proposer(id, motif, p.id)));
  if (questionsUtiles({ type, priorites }).pensions && pensions === true) proposer('repas', 'Les pensions et les repas des hôtes', 'sejours');
  if (estTypeSpa(type)) MODULES_SPA.forEach((id) => proposer(id, id === 'spa' ? 'Les soins et les rendez-vous' : "Les horaires et le pointage de l'équipe"));
  // Le planning porte le pointage : chaque équipe en a besoin.
  if (type || priorites.length) proposer('planning', "Les horaires et le pointage de l'équipe");
  // Ce dont un module proposé a besoin vient avec lui.
  for (let ajout = true; ajout;) {
    ajout = false;
    [...motifs.keys()].forEach((id) => (DEPENDANCES[id] || []).forEach((besoin) => {
      if (motifs.has(besoin)) return;
      proposer(besoin, null, null);
      if (motifs.has(besoin)) { motifs.get(besoin).pourModule = id; ajout = true; }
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
export function basculerEspace(groupes, module, espace) {
  return groupes.map((g) => {
    if (g.id !== espace) return g;
    return { ...g, ids: g.ids.includes(module) ? g.ids.filter((m) => m !== module) : [...g.ids, module] };
  });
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
    presentation: neuf ? 'espaces' : null, // null : ne change pas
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
    menu?.configuration || null, e.liste || [], e.horsMenu || [], e.depart || null, e.actif === true,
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
  if (avant.actif !== apres.actif) lignes.push({ type: 'presentation', actif: apres.actif });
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
