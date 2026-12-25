import { navItems } from '../modules/moduleConfig.js';
import { IDS_ESPACES, MODULES_DE_CHACUN, MODULES_GLOBAUX, espacesDuModule } from './espaces.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les pôles d'un rôle (demande de Jérémy, 25.12.2026) : la cuisine ouvre les
// modules de la cuisine, la salle ceux de la salle. Un pôle est un espace de
// l'app (utils/espaces.js) ; un module partagé vit dans plusieurs espaces et
// reste ouvert à chacun d'eux.
//
// La règle vaut pour les droits de DÉPART d'un rôle, y compris ceux enregistrés
// dans la table `permissions` avant les quatre espaces (le Spa y était ouvert
// aux cuisiniers). Un module de plus se donne à une personne, dans Rôles et
// accès : son écart passe toujours avant (getPermissionsForRole).
//
// Garde d'écran : la base garde ses propres règles, plus larges pour la Caisse,
// les Bons cadeaux et les Notes de frais (responsable de cuisine).
// ─────────────────────────────────────────────────────────────────────────────

// Le premier pôle est celui sous lequel la personne se range. Un rôle absent de
// cette liste (consultant, patron) travaille dans tous.
const POLES_DU_ROLE = {
  resp_cuisine: ['cuisine'],
  cuisinier: ['cuisine'],
  serveur: ['salle'],
  // Hôte / Réception : l'accueil du restaurant et celui de l'hôtel.
  hote: ['salle', 'chambres'],
  praticien_spa: ['chambres'],
  receptionniste: ['chambres'],
  gouvernante: ['chambres'],
  femme_de_chambre: ['chambres'],
  technicien: ['chambres'],
};

export const polesDuRole = (role) => POLES_DU_ROLE[role] || IDS_ESPACES;
export const travaillePartout = (role) => !POLES_DU_ROLE[role];

// Hors des pôles : ce qui sert à chacun. Points & boutique ne se montre qu'à
// qui participe (points/bareme.js).
const DE_CHACUN = [...MODULES_GLOBAUX, ...MODULES_DE_CHACUN];

export const espacesDuDroit = (permKey) => [...new Set(
  navItems.filter((m) => m.permKey === permKey).flatMap((m) => (DE_CHACUN.includes(m.id) ? IDS_ESPACES : espacesDuModule(m))),
)];

// Un module des quatre espaces, ou de chacun.
export const estDeTousLesPoles = (permKey) => espacesDuDroit(permKey).length === IDS_ESPACES.length;

export function horsDuPole(role, permKey) {
  if (travaillePartout(role)) return false;
  const espaces = espacesDuDroit(permKey);
  // Une clé sans module dans le menu (ancienne, ou pas encore connue) ne se juge pas.
  return espaces.length > 0 && !espaces.some((e) => polesDuRole(role).includes(e));
}

const CLES = [...new Set(navItems.map((m) => m.permKey))];

// Les droits de départ d'un rôle, les modules des autres pôles fermés.
export function fermerHorsDuPole(role, perms) {
  if (travaillePartout(role)) return perms;
  const fermes = CLES.filter((cle) => horsDuPole(role, cle)).map((cle) => [cle, false]);
  return { ...perms, ...Object.fromEntries(fermes) };
}
