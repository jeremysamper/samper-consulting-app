// Tests node des règles Brevo : node --test supabase/functions/_shared/brevoLogique.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  choisirExpediteur, cleFin, creditsSms, expediteursActifs, messageBrevo, mobileAdmisBrevo, nomPropre, numeroBrevo,
  verifierCle, verifierReglages,
} from './brevoLogique.js';

const CLE = 'xkeysib-' + 'a'.repeat(56) + '-AbCd1234';

test('verifierCle : forme d\'une clé API', () => {
  assert.equal(verifierCle(`  ${CLE}  `).cle, CLE);
  assert.match(verifierCle('').erreur, /Collez/);
  assert.match(verifierCle('xkeysib-abc def ghi jkl mno').erreur, /espace/);
  assert.match(verifierCle('xsmtpsib-' + 'a'.repeat(40)).erreur, /clé SMTP/);
  assert.match(verifierCle('court').erreur, /longueur/);
});

test('cleFin : quatre derniers caractères, rien pour une clé courte', () => {
  assert.equal(cleFin(CLE), '1234');
  assert.equal(cleFin('abc'), null);
});

test('expediteursActifs : actifs, minuscules, sans doublon', () => {
  const liste = [
    { email: 'Info@Maison.ch', name: 'La Maison', active: true },
    { email: 'info@maison.ch', name: 'Doublon', active: true },
    { email: 'off@maison.ch', name: 'Inactif', active: false },
    { email: 'pas-une-adresse', name: 'X', active: true },
  ];
  assert.deepEqual(expediteursActifs(liste), [{ email: 'info@maison.ch', nom: 'La Maison' }]);
  assert.deepEqual(expediteursActifs(null), []);
});

test('choisirExpediteur : le voulu s\'il est actif, sinon le premier', () => {
  const actifs = [{ email: 'a@m.ch' }, { email: 'b@m.ch' }];
  assert.equal(choisirExpediteur(actifs, 'B@m.ch'), 'b@m.ch');
  assert.equal(choisirExpediteur(actifs, 'z@m.ch'), 'a@m.ch');
  assert.equal(choisirExpediteur([], 'a@m.ch'), null);
});

test('verifierReglages : adresse validée et nom des SMS', () => {
  const actifs = [{ email: 'info@maison.ch' }];
  assert.deepEqual(verifierReglages({ expediteurEmail: 'INFO@maison.ch', expediteurNom: ' La "Maison" ', smsExpediteur: 'LaMaison' }, actifs),
    { expediteurEmail: 'info@maison.ch', expediteurNom: 'La Maison', smsExpediteur: 'LaMaison' });
  assert.match(verifierReglages({ expediteurEmail: 'autre@x.ch' }, actifs).erreur, /expéditeur validé/);
  assert.match(verifierReglages({ smsExpediteur: 'La Maison' }, actifs).erreur, /11 lettres/);
  assert.match(verifierReglages({ smsExpediteur: 'Café' }, actifs).erreur, /accent/);
  assert.match(verifierReglages({ smsExpediteur: 'NomBeaucoupTropLong' }, actifs).erreur, /11 lettres/);
  assert.equal(verifierReglages({ smsExpediteur: '41791234567' }, actifs).smsExpediteur, '41791234567');
  assert.deepEqual(verifierReglages({}, actifs), { expediteurEmail: null, expediteurNom: null, smsExpediteur: null });
});

test('nomPropre : sans guillemets ni chevrons, borné', () => {
  assert.equal(nomPropre('<b>"Chez nous"</b>'), 'bChez nous/b');
  assert.equal(nomPropre('   '), null);
  assert.equal(nomPropre('x'.repeat(100)).length, 70);
});

test('numeroBrevo : indicatif et numéro, chiffres seulement', () => {
  assert.equal(numeroBrevo('+41791234567'), '41791234567');
  assert.equal(numeroBrevo('0791234567'), null);
  assert.equal(numeroBrevo(null), null);
});

test('mobileAdmisBrevo : portables suisses et du Liechtenstein seulement', () => {
  assert.equal(mobileAdmisBrevo('+41791234567'), true);
  assert.equal(mobileAdmisBrevo('+41751234567'), true);
  assert.equal(mobileAdmisBrevo('+41221234567'), false);
  assert.equal(mobileAdmisBrevo('+4237912345'), true);
  assert.equal(mobileAdmisBrevo('+33612345678'), false);
  assert.equal(mobileAdmisBrevo('+882123456789'), false);
  assert.equal(mobileAdmisBrevo(null), false);
});

test('creditsSms : somme des lignes sms du plan', () => {
  assert.equal(creditsSms([{ type: 'free', credits: 300 }, { type: 'sms', credits: 42.5 }]), 42.5);
  assert.equal(creditsSms([{ type: 'free', credits: 300 }]), null);
  assert.equal(creditsSms(undefined), null);
});

test('messageBrevo : une phrase par refus', () => {
  assert.match(messageBrevo({ statut: 401 }), /n’a pas accepté votre clé/);
  assert.match(messageBrevo({ statut: 402 }), /crédits/);
  assert.match(messageBrevo({ statut: 400, code: 'not_enough_credits' }), /crédits/);
  assert.match(messageBrevo({ statut: 403, motif: 'We have detected you are using an unrecognised IP address' }), /adresse IP/);
  assert.match(messageBrevo({ statut: 403, motif: 'Unable to send email. Your SMTP account is not yet activated' }), /not yet activated/);
  assert.match(messageBrevo({ statut: 0, code: 'delai' }), /à temps/);
  assert.match(messageBrevo({ statut: 0, code: 'reseau' }), /pas à joindre Brevo/);
  assert.match(messageBrevo({ statut: 500, motif: 'boom' }), /500 : boom/);
});
