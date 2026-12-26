// Messagerie privée : formats et regroupements partagés par la page Messages
// et la messagerie déroulante de la barre du haut. Fonctions pures.
import { makeSearchMatcher } from '../../utils/searchText.js';
import { polesDuRole, travaillePartout } from '../../utils/poles.js';
import { ESPACES } from '../../utils/espaces.js';

export const MAX_LENGTH = 4000;

export function formatTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' });
}

export function formatDay(iso) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Aujourd'hui";
  if (d.toDateString() === yesterday.toDateString()) return 'Hier';
  return d.toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
}

// Date courte pour la liste : heure si aujourd'hui, sinon jour.
export function formatListDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return formatTime(iso);
  return d.toLocaleDateString('fr-CH', { day: 'numeric', month: 'short' });
}

// Les initiales d'une personne, pour son rond : « IG ». Un compte d'un seul mot
// n'en a qu'une.
export function initialesDe(profile) {
  const p = [...(profile?.prenom || '').trim()][0] || '';
  const n = [...(profile?.nom || '').trim()][0] || '';
  return (p + n).toUpperCase() || '?';
}

export function fullName(profile) {
  if (!profile) return 'Nous n’avons pas reconnu ce compte.';
  return `${profile.prenom || ''} ${profile.nom || ''}`.trim() || profile.email || 'Nous n’avons pas reconnu ce compte.';
}

// Conversations : messages regroupés par interlocuteur, du plus récent au plus ancien.
export function groupConversations(messages, userId) {
  const map = new Map();
  for (const m of messages) {
    const otherId = m.senderId === userId ? m.recipientId : m.senderId;
    if (!map.has(otherId)) map.set(otherId, []);
    map.get(otherId).push(m);
  }
  return map;
}

const parNom = (a, b) => fullName(a).localeCompare(fullName(b), 'fr');
const nonLusDe = (messages, userId) => messages.filter((m) => m.recipientId === userId && !m.readAt).length;

// Un contact est d'ici quand l'établissement ouvert est de ceux qu'il partage
// avec moi. Sans aucun en commun (il est parti), sa conversation reste lisible
// de partout.
export const estDIci = (contact, etabId) => !etabId || !contact.etablissements?.length || contact.etablissements.includes(etabId);

// Les Discussions, dans l'établissement ouvert. `contacts` vient de la base
// (messagerie_contacts) : ni personne masquée, ni autre établissement. Une
// conversation avec quelqu'un qui n'y figure pas ne se montre donc jamais.
//   conversations  les personnes à qui l'on a déjà écrit, la plus récente d'abord
//   nouvelles      les autres, par ordre alphabétique
//   ailleurs       les messages non lus venus de mes autres établissements
export function rangerDiscussions({ contacts, conversations, userId, etabId, search = '' }) {
  const trouve = makeSearchMatcher(search);
  const rangees = [];
  const nouvelles = [];
  const autres = new Map();
  for (const contact of contacts || []) {
    const messages = conversations.get(contact.id) || [];
    const unread = nonLusDe(messages, userId);
    if (!estDIci(contact, etabId)) {
      if (unread) autres.set(contact.etablissements[0], (autres.get(contact.etablissements[0]) || 0) + unread);
    } else if (trouve(fullName(contact))) {
      if (messages.length) rangees.push({ id: contact.id, profile: contact, last: messages[0], unread });
      else if (contact.ouvert) nouvelles.push({ id: contact.id, profile: contact, last: null, unread: 0 });
    }
  }
  rangees.sort((a, b) => new Date(b.last.createdAt) - new Date(a.last.createdAt));
  nouvelles.sort((a, b) => parNom(a.profile, b.profile));
  return { conversations: rangees, nouvelles, ailleurs: [...autres].map(([id, nonLus]) => ({ id, nonLus })) };
}

// Le pôle sous lequel une personne se range dans Contacts : la direction
// d'abord, puis les espaces de l'app.
const DIRECTION = { id: 'direction', label: 'Direction' };
const AUTRES = { id: 'autres', label: 'Autres' };
const ROLES_DIRECTION = ['consultant', 'patron'];
export function poleDe(role) {
  if (ROLES_DIRECTION.includes(role)) return DIRECTION.id;
  return travaillePartout(role) ? AUTRES.id : polesDuRole(role)[0];
}

// Annuaire (vue Contacts) : les personnes à qui l'on peut écrire ici, par pôle,
// puis par ordre alphabétique. Un pôle sans personne ne se montre pas.
export function rangerAnnuaire({ contacts, etabId, search = '' }) {
  const trouve = makeSearchMatcher(search);
  const ici = (contacts || []).filter((c) => c.ouvert && estDIci(c, etabId) && trouve(fullName(c))).sort(parNom);
  return [DIRECTION, ...ESPACES, AUTRES]
    .map(({ id, label }) => ({ id, label, personnes: ici.filter((c) => poleDe(c.role) === id) }))
    .filter((g) => g.personnes.length > 0);
}

// ── Fil ─────────────────────────────────────────────────────────────────────

// Premier message reçu et pas encore lu : le repère « Nouveaux messages » se
// pose au-dessus.
export const premierNonLu = (thread, userId) => thread.find((m) => m.recipientId === userId && !m.readAt)?.id || null;

const SUITE_MS = 5 * 60 * 1000;

// Le fil prêt à afficher, du plus ancien au plus récent : les jours, le repère
// des nouveaux messages, et les messages groupés. Des messages d'une même
// personne envoyés à moins de cinq minutes d'écart forment un groupe : le nom
// au premier (`debut`), l'heure au dernier (`fin`).
export function rangerFil(messages, { auteurDe, repere = null }) {
  const lignes = [];
  let avant = null;
  messages.forEach((m) => {
    const jour = formatDay(m.createdAt);
    const nouveauJour = !avant || jour !== avant.jour;
    const nouveau = m.id === repere;
    if (nouveauJour) lignes.push({ type: 'jour', cle: `jour-${m.id}`, jour });
    if (nouveau) lignes.push({ type: 'nouveaux', cle: 'nouveaux' });
    const suite = Boolean(avant) && !nouveauJour && !nouveau
      && avant.auteur === auteurDe(m) && new Date(m.createdAt) - new Date(avant.m.createdAt) < SUITE_MS;
    if (suite) avant.ligne.fin = false;
    const ligne = { type: 'message', cle: m.id, message: m, debut: !suite, fin: true };
    lignes.push(ligne);
    avant = { m, jour, auteur: auteurDe(m), ligne };
  });
  return lignes;
}
