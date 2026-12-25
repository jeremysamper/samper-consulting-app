import { getRolePermissions } from '../../data/demoData.js';
import { horsDuPole } from '../../utils/poles.js';
import { droitsAction, getDefaultManageRoles, manageableModules, rolesEcritureBase } from '../moduleConfig.js';

// ─────────────────────────────────────────────────────────────────────────────
// Rôles et accès, le calcul des droits d'une personne (25.12.2026). Deux choses
// seulement à l'écran : un interrupteur met le module dans son menu, et des
// cases disent en clair ce qu'elle peut y faire de plus. « Modifier » ne voulait
// pas dire la même chose d'un module à l'autre (demande de Jérémy) : chaque
// geste porte maintenant sa phrase (`permet` et `label` dans moduleConfig).
//
// Rien ne change en base : un geste garde sa clé `manage:<id>`, et seul l'écart
// d'une personne à son rôle s'enregistre (table permissions_utilisateurs).
// `depart` : les droits de départ du rôle, rendus par departDuRole.
// ─────────────────────────────────────────────────────────────────────────────

const GERABLES = new Map(manageableModules.map((m) => [m.id, m]));

// Gardes dures par rôle dans LegacyModuleHost : ces modules ne s'ouvrent qu'à
// ces rôles, quel que soit le réglage.
const ACCES_RESERVE = {
  kds: ['consultant', 'resp_cuisine', 'cuisinier'],
  journal: ['consultant', 'patron'],
};
export const estReserveAUnAutreRole = (role, permKey) => Boolean(ACCES_RESERVE[permKey] && !ACCES_RESERVE[permKey].includes(role));

// Les droits de départ d'un rôle : base, défauts du code et règle des pôles, la
// même lecture que le menu de la personne.
export const departDuRole = (role, enregistres) => getRolePermissions(role, enregistres);

const aCle = (obj, cle) => Object.prototype.hasOwnProperty.call(obj || {}, cle);
const cleGerer = (id) => 'manage:' + id;

// La valeur du rôle pour une clé : un accès, ou un geste (manage:<id>).
function valeurDuRole(role, depart, cle) {
  if (!cle.startsWith('manage:')) return depart[cle] !== false;
  return aCle(depart, cle) ? Boolean(depart[cle]) : getDefaultManageRoles(cle.slice(7)).includes(role);
}
const valeur = (role, depart, ecarts, cle) => (aCle(ecarts, cle) ? Boolean(ecarts[cle]) : valeurDuRole(role, depart, cle));

// Les gestes d'un module, dans l'ordre de l'écran. `apres` : le geste dont
// celui-ci a besoin. Une seule case pour deux clés quand l'une ne fait rien sans
// l'autre (uneCase : la carte des boissons). La base refuse certains gestes à un
// rôle (rolesEcritureBase) : pas de case, plutôt qu'une case grisée.
export function gestesDuModule(role, permKey) {
  const m = GERABLES.get(permKey);
  const ecriture = rolesEcritureBase[permKey];
  const refuse = Boolean(ecriture && !ecriture.includes(role));
  const actions = droitsAction.filter((d) => d.module === permKey);
  const unis = actions.filter((d) => d.uneCase);
  const premier = m && !refuse ? [{ id: permKey, texte: m.permet, cles: [permKey, ...unis.map((d) => d.id)].map(cleGerer), apres: null }] : [];
  return [
    ...premier,
    ...actions.filter((d) => !d.uneCase && !(refuse && d.requiertGerer))
      .map((d) => ({ id: d.id, texte: d.label, cles: [cleGerer(d.id)], apres: d.requiertGerer ? permKey : null })),
  ];
}

const clesDesGestes = (role, permKey) => gestesDuModule(role, permKey).flatMap((g) => g.cles);

function lire(role, depart, ecarts, permKey) {
  const acces = !estReserveAUnAutreRole(role, permKey) && valeur(role, depart, ecarts, permKey);
  if (!acces) return { acces, gestes: [] };
  const faits = new Set();
  const gestes = gestesDuModule(role, permKey).map((g) => {
    const actif = g.cles.every((cle) => valeur(role, depart, ecarts, cle)) && (!g.apres || faits.has(g.apres));
    if (actif) faits.add(g.id);
    return { ...g, actif };
  });
  return { acces, gestes };
}

// Les gestes donnés à la personne en plus de son rôle, et que l'écran ne montre
// pas cochés : leur parent est décoché, ou leur module est fermé.
const restes = (role, depart, ecarts, gestes) => gestes.filter((g) => !g.actif).flatMap((g) => g.cles)
  .filter((cle) => ecarts[cle] === true && !valeurDuRole(role, depart, cle));

// Un module pour une personne : ouvert ou non, ses gestes, et « ajuste » quand
// elle n'a pas ce que donne son rôle. Un ancien écart qui dit la même chose que
// le rôle n'ajuste plus rien. Un geste donné que l'écran montre décoché compte :
// la base le lit sans regarder ni le module, ni le geste dont il dépend
// (user_peut_gerer).
export function etatModule(role, depart, ecarts, permKey) {
  const etat = lire(role, depart, ecarts, permKey);
  const duRole = lire(role, depart, {}, permKey);
  const reste = restes(role, depart, ecarts, etat.acces ? etat.gestes : gestesDuModule(role, permKey)).length > 0;
  const ajuste = reste || etat.acces !== duRole.acces || etat.gestes.some((g, i) => etat.acces && duRole.acces && g.actif !== duRole.gestes[i].actif);
  return { ...etat, ajuste };
}

export const estAjustee = (role, depart, ecarts, modules) => modules.some((m) => etatModule(role, depart, ecarts, m.permKey).ajuste);

// Écrit des valeurs dans les écarts. Une valeur égale à celle du rôle n'est plus
// un écart : la clé part, et la personne suit son rôle. Sauf un refus hors de son
// pôle : la base ne connaît pas la règle des pôles et rouvrirait le module (la
// Caisse à un responsable de cuisine), le refus reste donc écrit.
function poser(role, depart, ecarts, valeurs) {
  const suite = { ...ecarts };
  for (const [cle, v] of Object.entries(valeurs)) {
    if (v === valeurDuRole(role, depart, cle) && (v || !horsDuPole(role, cle))) delete suite[cle]; else suite[cle] = v;
  }
  return suite;
}

// Fermer un module retire aussi ses gestes, que la base juge à part. Le rouvrir
// repart des gestes du rôle.
export function reglerAcces(role, depart, ecarts, permKey, ouvert) {
  const gestes = clesDesGestes(role, permKey).map((cle) => [cle, ouvert && valeurDuRole(role, depart, cle)]);
  return poser(role, depart, ecarts, Object.fromEntries([[permKey, ouvert], ...gestes]));
}

// « Revenir aux droits du rôle » : plus aucun écart, sauf les refus hors du pôle
// (même raison que dans poser).
export const ecartsDuRole = (role, ecarts) => Object.fromEntries(Object.keys(ecarts || {}).filter((cle) => horsDuPole(role, cle)).map((cle) => [cle, false]));

// Cocher un geste coche celui dont il a besoin ; décocher un geste décoche ceux
// qui en dépendent, même déjà montrés décochés. Aucune case ne reste grisée à
// attendre une autre, et aucun geste caché ne se rallume avec son parent.
export function reglerGeste(role, depart, ecarts, permKey, gesteId, coche) {
  const { gestes } = lire(role, depart, ecarts, permKey);
  const geste = gestes.find((g) => g.id === gesteId);
  if (!geste) return ecarts;
  const suivent = coche ? gestes.filter((g) => g.id === geste.apres) : gestes.filter((g) => g.apres === gesteId);
  const caches = restes(role, depart, ecarts, gestes).map((cle) => [cle, false]);
  const valeurs = Object.fromEntries([...caches, ...[geste, ...suivent].flatMap((g) => g.cles).map((cle) => [cle, coche])]);
  return poser(role, depart, ecarts, valeurs);
}
