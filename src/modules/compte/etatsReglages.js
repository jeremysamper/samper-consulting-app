import { periodeDe } from '../../utils/reglagesMaison.js';
import { lireReglagesModule } from '../../utils/reglagesModules.js';
import { volet } from '../demarrage/fiscalite.js';

// ─────────────────────────────────────────────────────────────────────────────
// Ce que la page des réglages sait dire d'elle-même, sans React ni base (le
// crochet useEtatsReglages.js lit, ce fichier conclut) :
//
//   etatsDe(lu)      où en est chaque réglage, en deux ou trois mots, posés au
//                    bout de sa ligne : « Fermé lundi », « 24 tables ».
//   conseilsDe(lu)   ce qui manque à la maison et empêche l'app de faire son
//                    travail. Des faits seulement, jamais une suggestion : un
//                    conseil disparaît quand la chose est faite.
//
// `lu` : une clé par lecture, null quand elle n'a pas été faite ou a échoué. Ce
// qui n'est pas lu ne se dit pas : jamais « aucun » par défaut.
//
// Un état est une liste de mots, chacun dans son nœud pour le traducteur :
//   'tables'          un mot de l'app, traduit
//   { brut: '24' }    une donnée, jamais traduite
//   ','               une virgule, sans espace avant
// ─────────────────────────────────────────────────────────────────────────────

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const dateCH = (iso) => iso.split('-').reverse().join('.');
const n = (valeur) => ({ brut: String(valeur) });
const accord = (nombre, un, plusieurs) => [n(nombre), nombre > 1 ? plusieurs : un];

// Les étapes de la mise en route que l'app constate, dans l'ordre où elles se
// font, avec le geste qui les termine.
export const ETAPES_A_FAIRE = [
  { id: 'etablissement', geste: "Vérifiez les informations de l'établissement." },
  { id: 'recettes', geste: 'Ajoutez vos recettes.' },
  { id: 'catalogue', geste: 'Ajoutez vos produits.' },
  { id: 'planning', geste: "Faites la première semaine de l'équipe." },
];

function etatFermetures(fermetures, aujourdhui) {
  const enCours = periodeDe(fermetures, aujourdhui);
  if (enCours) return { mots: ["Fermé jusqu'au", { brut: dateCH(enCours.au) }], ton: 'info' };
  const jours = fermetures.joursFermes || [];
  if (!jours.length) return { mots: ['7 jours sur 7'] };
  return { mots: ['Fermé', ...jours.flatMap((j, i) => (i ? [',', JOURS[j - 1]] : [JOURS[j - 1]]))] };
}

function etatObjectifs(o) {
  const mots = [];
  if (o.matierePct != null) mots.push('Matière', n(`${String(o.matierePct).replace('.', ',')} %`));
  if (o.personnelPct != null) mots.push(...(mots.length ? [',', 'personnel'] : ['Personnel']), n(`${String(o.personnelPct).replace('.', ',')} %`));
  if (!mots.length && o.caMensuelHt != null) mots.push("Chiffre d'affaires visé");
  return { mots: mots.length ? mots : ['Aucun objectif'] };
}

// Une personne a un contrat quand l'un des siens n'est pas terminé (celui de
// la semaine prochaine compte : il est saisi).
export function sansContrat(equipe, contrats, aujourdhui) {
  const couverts = new Set(contrats.filter((c) => !c.fin || c.fin >= aujourdhui).map((c) => c.profileId));
  return equipe.filter((id) => !couverts.has(id));
}

export function etatsDe(lu) {
  const e = {};
  const jour = lu.aujourdhui;
  if (lu.fermetures) e.horaires_fermetures = etatFermetures(lu.fermetures, jour);
  if (lu.pointage) e.planning_pointage = { mots: [lu.pointage.borneSeulement ? 'À la borne seulement' : 'À la borne ou depuis son compte'] };
  if (lu.objectifs) e.objectifs = etatObjectifs(lu.objectifs);
  if (lu.fiscalite) {
    const { statut } = volet(lu.fiscalite.valeur, lu.fiscalite.pays || 'CH');
    e.taxes_maison = statut === 'assujetti' ? { mots: ['Assujetti'] }
      : statut === 'non_assujetti' ? { mots: ['Non assujetti'] }
        : { mots: ['À renseigner'] };
  }
  if (lu.modulesOuverts != null) e.parametres = { mots: accord(lu.modulesOuverts, 'module ouvert', 'modules ouverts') };
  if (lu.personnes) e.roles = { mots: accord(lu.personnes, 'personne', 'personnes') };
  if (lu.contrats && lu.equipe?.length) {
    const sans = sansContrat(lu.equipe, lu.contrats, jour).length;
    e.planning_contrats = sans ? { mots: [n(sans), 'sans contrat'], ton: 'warning' } : { mots: ['Toute l\'équipe en a un'] };
  }
  if (lu.appareils != null) e.haccp = lu.appareils ? { mots: accord(lu.appareils, 'appareil', 'appareils') } : { mots: ['Aucun appareil'], ton: 'warning' };
  if (lu.tables != null) e.plan_salle = lu.tables ? { mots: accord(lu.tables, 'table', 'tables') } : { mots: ['Aucune table'], ton: 'warning' };
  if (lu.enLigne) {
    e.reservation_en_ligne = !lu.enLigne.reglee ? { mots: ['Pas encore réglée'] }
      : lu.enLigne.ouverte ? { mots: ['Ouverte'], ton: 'success' } : { mots: ['Fermée'] };
  }
  if (lu.modules) {
    const de = (module) => lireReglagesModule(module, lu.modules[module]);
    e.pertes = { mots: accord(de('pertes').motifs.length, 'motif', 'motifs') };
    e.groupes = { mots: ['Alerte', n(de('groupes').delai_alerte_jours), 'jours avant'] };
    const postes = de('mep').postes.length;
    e.mep = { mots: postes ? accord(postes, 'poste', 'postes') : ['Aucun poste'] };
    e.kds = { mots: ['En retard après', n(`${de('kds').retard_minutes} min`)] };
    e.previsions_couverts = { mots: [de('previsions').sources.pension ? 'Pension comptée' : 'Éteinte'] };
    const rayons = de('catalogue').categories.length;
    if (rayons) e.catalogue = { mots: accord(rayons, 'catégorie', 'catégories') };
  }
  if (lu.notifications === 'actif') e.notifications = { mots: ['Allumées'], ton: 'success' };
  if (lu.notifications === 'inactif') e.notifications = { mots: ['Éteintes'] };
  if (lu.notifications === 'refuse') e.notifications = { mots: ["Bloquées par l'appareil"], ton: 'warning' };
  if (lu.logo != null) e.logo = { mots: [lu.logo ? "Logo de l'établissement" : 'Logo Jouanet'] };
  if (lu.menuPerso != null) e.menu_perso = { mots: [lu.menuPerso ? 'Rangé par vous' : "Comme l'équipe"] };
  if (lu.tablettePartagee) e.tablette_partagee = { mots: ['Ouverte sur cet appareil'], ton: 'success' };
  if (lu.etapes) {
    const faites = ETAPES_A_FAIRE.filter((x) => lu.etapes.includes(x.id)).length;
    e.premiere_configuration = lu.etapes.includes('termine') || faites === ETAPES_A_FAIRE.length
      ? { mots: ['Terminée'] }
      : { mots: [n(faites), faites > 1 ? 'étapes faites sur' : 'étape faite sur', n(ETAPES_A_FAIRE.length)], ton: 'warning' };
  }
  return e;
}

// Ce qui manque, du plus gênant au moins gênant. `dest` : la ligne à ouvrir.
export function conseilsDe(lu) {
  const c = [];
  const manquants = lu.enLigne?.ouverte ? lu.enLigne.manquants : 0;
  if (manquants) {
    c.push({
      id: 'fermetures_en_ligne', dest: 'horaires_fermetures', titre: 'Fermer ces jours à la réservation en ligne',
      detail: [n(manquants), manquants > 1 ? 'jours de fermeture encore proposés aux clients.' : 'jour de fermeture encore proposé aux clients.'],
    });
  }
  const etape = lu.etapes && !lu.etapes.includes('termine') ? ETAPES_A_FAIRE.find((x) => !lu.etapes.includes(x.id)) : null;
  if (etape) c.push({ id: 'mise_en_route', dest: 'premiere_configuration', titre: 'Finir la mise en route', detail: [etape.geste] });
  if (lu.appareils === 0) c.push({ id: 'appareils', dest: 'haccp', titre: 'Ajouter les frigos et les appareils', detail: ['Sans eux, aucun relevé de température.'] });
  if (lu.tables === 0) c.push({ id: 'tables', dest: 'plan_salle', titre: 'Dessiner le plan de salle', detail: ['Aucune table pour le moment.'] });
  if (lu.contrats && lu.equipe?.length) {
    const sans = sansContrat(lu.equipe, lu.contrats, lu.aujourdhui).length;
    if (sans) {
      c.push({
        id: 'contrats', dest: 'planning_contrats', titre: 'Compléter les contrats',
        detail: [n(sans), sans > 1 ? "personnes sans contrat : leur solde d'heures ne se calcule pas." : "personne sans contrat : son solde d'heures ne se calcule pas."],
      });
    }
  }
  return c;
}

// Accès rapide : les derniers réglages ouverts, complétés par ceux que l'on
// ouvre le plus souvent, dans la limite de ce que la personne peut ouvrir.
export const SOUVENT = [
  'horaires_fermetures', 'planning_modeles', 'haccp', 'caisse', 'reservation_en_ligne', 'plan_salle',
  'cartes', 'roles', 'parametres', 'menu_perso', 'mon_compte_code', 'demarrage_gestes',
];
export function accesRapide(recents, visible, combien) {
  const ids = [...new Set([...(Array.isArray(recents) ? recents : []), ...SOUVENT])];
  return ids.filter((id) => visible(id)).slice(0, combien);
}

// Le dernier ouvert passe en tête ; la liste garde de quoi survivre à un
// changement de maison ou de droits.
export const GARDES_RECENTS = 12;
export const ajouterRecent = (recents, id) => [id, ...(Array.isArray(recents) ? recents : []).filter((x) => x !== id)].slice(0, GARDES_RECENTS);
