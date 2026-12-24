import test from 'node:test';
import assert from 'node:assert/strict';
import { phraseBase, phraseHotel } from './messagesBase.js';
import { messageTpe } from '../modules/caisse/tpe/ecranTpe.js';
import { estRefusBorne } from '../modules/planning/borne/borneLogique.js';
import { messageErreur as messageDevis } from '../services/devisCatalogue.js';

test('un message à code de la base est dit en clair', () => {
  assert.equal(phraseBase('note: ticket non encaissé'), 'Ce ticket n’a pas encore été encaissé.');
  assert.equal(phraseBase("DROIT_EPUISE: 2 déjà pris sur 2 aujourd'hui"), 'Vous avez déjà utilisé 2 sur 2 aujourd’hui.');
  assert.equal(phraseBase('SEJOUR_CHEVAUCHEMENT: la chambre est déjà prise du 2026-12-24 au 2026-12-26 (Rey)'), 'La chambre est déjà occupée du 2026-12-24 au 2026-12-26 (Rey).');
  assert.equal(phraseBase('caisse: paiements insuffisants (12.00 sur 20.00)'), 'Il reste une partie du ticket à régler. Les paiements couvrent 12.00 sur 20.00.');
});

test('un message inconnu reste à la charge de l’appelant', () => {
  assert.equal(phraseBase('caisse: message neuf'), null);
  assert.equal(phraseBase('constructor'), null);
  assert.equal(phraseBase(null), null);
  assert.equal(messageTpe('caisse: message neuf'), 'Message neuf');
});

test('les refus reconnus par leur texte le sont avant et après la migration des messages', () => {
  assert.ok(estRefusBorne(new Error("Le pointage se fait sur la borne de l'établissement.")));
  assert.ok(estRefusBorne(new Error('Vous pouvez pointer sur la borne de votre établissement.')));
  for (const message of [
    "Cette catégorie n'appartient pas à l'établissement de la prestation",
    'La catégorie et la prestation doivent appartenir au même établissement.',
    'Code de TVA inconnu : x',
    'Nous ne reconnaissons pas le code de TVA « x ».',
    "L'établissement d'une catégorie de devis ne se modifie pas",
    'Vous ne pouvez pas attribuer une catégorie de devis à un autre établissement.',
  ]) assert.equal(messageDevis({ code: '23514', message }), message);
});

test("un refus de l'hôtel se lit sur sa raison, quel que soit son code", () => {
  const dite = 'Cette personne ne fait pas partie de votre établissement.';
  for (const code of ['ASSIGNE_INCONNU', 'RESPONSABLE_INCONNU', 'DEMANDE_ASSIGNE_HORS_ETABLISSEMENT']) {
    assert.equal(phraseHotel(`${code}: la personne n'appartient pas à cet établissement`), dite);
  }
  assert.equal(phraseHotel('COMMANDE_NON_LIVREE: une commande se porte sur la note une fois livrée'), 'Une fois la commande livrée, vous pouvez la porter sur la note.');
  assert.equal(phraseHotel('MOTIF_NEUF: une raison inconnue'), null);
  assert.equal(phraseHotel(null), null);
});
