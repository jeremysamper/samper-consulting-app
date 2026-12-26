// node --test : formats et regroupements de la messagerie (conversations.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupConversations, initialesDe, poleDe, premierNonLu, rangerAnnuaire, rangerDiscussions, rangerFil } from './conversations.js';

const c = (id, prenom, nom, role, etablissements, ouvert = true) => ({ id, prenom, nom, role, etablissements, ouvert });
const contacts = [
  c('z', 'Zoé', 'Extra', 'cuisinier', ['A']),
  c('e', 'Émile', 'Salle', 'serveur', ['A', 'B']),
  c('a', 'Anne', 'Patron', 'patron', ['A']),
  c('b', 'Basile', 'Ailleurs', 'cuisinier', ['B']),
  c('x', 'Paul', 'Parti', 'cuisinier', [], false),
  c('f', 'Flore', 'Fermée', 'cuisinier', ['A'], false),
  c('n', 'Noé', 'Salle', 'serveur', ['A']),
];
const m = (id, de, a, heure, lu = true) => ({ id, senderId: de, recipientId: a, message: id, createdAt: `2026-11-11T${heure}:00Z`, readAt: lu ? `2026-11-11T${heure}:30Z` : null });
const messages = [
  m('5', 'masque', 'moi', '15:00', false),
  m('4', 'b', 'moi', '14:00', false),
  m('3', 'z', 'moi', '12:00', false),
  m('2', 'moi', 'n', '11:00'),
  m('1', 'x', 'moi', '10:00'),
];
const ranger = (options = {}) => rangerDiscussions({ contacts, conversations: groupConversations(messages, 'moi'), userId: 'moi', etabId: 'A', ...options });

test('discussions : les conversations récentes d\'abord, les autres personnes ensuite par nom', () => {
  const r = ranger();
  assert.deepEqual(r.conversations.map((x) => [x.id, x.unread]), [['z', 1], ['n', 0], ['x', 0]]);
  assert.deepEqual(r.nouvelles.map((x) => x.id), ['a', 'e']);
});

test('discussions : une personne absente de la liste de la base ne se montre jamais, même avec un message non lu', () => {
  const r = ranger();
  assert.ok(![...r.conversations, ...r.nouvelles].some((x) => x.id === 'masque'));
  assert.deepEqual(r.ailleurs, [{ id: 'B', nonLus: 1 }], 'et son message ne compte nulle part');
});

test('discussions : une personne d\'un autre établissement ne se voit que là-bas', () => {
  assert.ok(!ranger().nouvelles.some((x) => x.id === 'b'));
  const la = ranger({ etabId: 'B' });
  assert.deepEqual(la.conversations.map((x) => x.id), ['b', 'x']);
  assert.deepEqual(la.nouvelles.map((x) => x.id), ['e']);
  assert.deepEqual(la.ailleurs, [{ id: 'A', nonLus: 1 }]);
});

test('discussions : à qui l\'on ne peut plus écrire, seule une conversation commencée se relit', () => {
  const r = ranger();
  assert.ok(r.conversations.some((x) => x.id === 'x'));
  assert.ok(![...r.conversations, ...r.nouvelles].some((x) => x.id === 'f'));
});

test('recherche : par mots, sans accents, dans les deux vues', () => {
  assert.deepEqual(ranger({ search: 'emile' }).nouvelles.map((x) => x.id), ['e']);
  assert.deepEqual(ranger({ search: 'extra zoe' }).conversations.map((x) => x.id), ['z']);
  assert.deepEqual(rangerAnnuaire({ contacts, etabId: 'A', search: 'salle' }).flatMap((g) => g.personnes.map((p) => p.id)), ['e', 'n']);
});

test('annuaire : par pôle, la direction en tête, sans pôle vide ni personne à relire', () => {
  assert.deepEqual(
    rangerAnnuaire({ contacts, etabId: 'A' }).map((g) => [g.label, g.personnes.map((p) => p.id)]),
    [['Direction', ['a']], ['Cuisine', ['z']], ['Salle', ['e', 'n']]],
  );
});

test('pôle : chaque rôle a le sien, un rôle inconnu va dans Autres', () => {
  assert.equal(poleDe('consultant'), 'direction');
  assert.equal(poleDe('gouvernante'), 'chambres');
  assert.equal(poleDe('hote'), 'salle');
  assert.equal(poleDe('metier_neuf'), 'autres');
});

test('initiales : prénom et nom, un seul mot, accents', () => {
  assert.equal(initialesDe({ prenom: 'Émile', nom: 'garnier' }), 'ÉG');
  assert.equal(initialesDe({ prenom: 'Woodland' }), 'W');
  assert.equal(initialesDe(null), '?');
});

const auteurDe = (x) => x.senderId;
const court = (lignes) => lignes.map((l) => (l.type === 'message' ? `${l.cle}${l.debut ? ' debut' : ''}${l.fin ? ' fin' : ''}` : l.type));

test('fil : des messages rapprochés d\'une même personne forment un groupe', () => {
  const fil = [m('a', 'moi', 'z', '10:00'), m('b', 'moi', 'z', '10:03'), m('c', 'moi', 'z', '10:09'), m('d', 'z', 'moi', '10:10')];
  assert.deepEqual(court(rangerFil(fil, { auteurDe })), ['jour', 'a debut', 'b fin', 'c debut fin', 'd debut fin']);
});

test('fil : le repère des nouveaux messages coupe un groupe', () => {
  const fil = [m('a', 'z', 'moi', '10:00'), m('b', 'z', 'moi', '10:01', false), m('c', 'z', 'moi', '10:02', false)];
  const repere = premierNonLu(fil, 'moi');
  assert.equal(repere, 'b');
  assert.deepEqual(court(rangerFil(fil, { auteurDe, repere })), ['jour', 'a debut fin', 'nouveaux', 'b debut', 'c fin']);
  assert.equal(premierNonLu(fil, 'z'), null);
});

test('fil : un jour nouveau coupe un groupe', () => {
  const fil = [{ ...m('a', 'z', 'moi', '10:00'), createdAt: '2026-11-10T10:00:00Z' }, m('b', 'z', 'moi', '10:00')];
  assert.deepEqual(court(rangerFil(fil, { auteurDe })), ['jour', 'a debut fin', 'jour', 'b debut fin']);
});
