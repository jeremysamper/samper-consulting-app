import test from 'node:test';
import assert from 'node:assert/strict';
import { fautes, remarques, textesDe } from './check-textes.mjs';

test('les fautes du lot du 26.12.2026 sont refusées', () => {
  for (const t of ['Il manque raison sociale.', 'non renseigné', "Créer l'établissement", 'Réessayez.', 'Suppression impossible', 'Veuillez patienter',
    'Réservé à la direction', 'On ouvre la caisse', 'Le nom ; la date', `Midi ${String.fromCharCode(0x2013)} soir`, 'Trois au plus', 'Les réglages de la maison']) {
    assert.ok(fautes(t).length > 0, t);
  }
});

test('une phrase de plus de 25 mots est refusée', () => {
  const long = Array.from({ length: 26 }, () => 'mot').join(' ');
  assert.equal(fautes(long).length, 1);
  assert.equal(fautes(`${long.slice(4)}. ${long.slice(4)}.`).length, 0, 'deux phrases de 25 mots passent');
});

test('un texte bien écrit passe', () => {
  for (const t of ['Il manque la localité.', 'Il manque l’adresse e-mail.', 'Réessayez dans un instant.', 'Nous n’avons pas pu enregistrer la fiche. Vérifiez votre saisie.',
    'Merci de régler au plus tard le 2 février.', 'Seule la direction peut modifier ces coordonnées.', 'Avions, pions et ronds']) {
    assert.deepEqual(fautes(t), [], t);
  }
});

test('un pronom en tête et un deux-points sont signalés, sans refus', () => {
  assert.equal(remarques('Elles viennent de la fiche.').length, 1);
  assert.equal(remarques('Vous la retrouvez sur vos factures.').length, 1);
  assert.equal(remarques('Clé refusée : vérifiez-la.').length, 1);
  assert.equal(remarques('Ces informations figurent sur vos factures.').length, 0);
});

test('seuls les textes affichés sont lus', () => {
  const lus = textesDe(`
    import x from './Un chemin.js';
    // Un commentaire n'est pas un texte.
    const a = { motsCles: 'adresse iban', style: 'Un style', libelle: 'Nom affiché' };
    export default () => <p className="Une classe" title="Une infobulle">Un texte <b>\`fixe\`</b>{\`Table \${a} ouverte\`}</p>;
  `).map((t) => t.texte);
  assert.deepEqual(lus.filter((t) => /classe|chemin|commentaire|style|iban/.test(t)), []);
  for (const t of ['Nom affiché', 'Une infobulle', 'Un texte', 'Table 0 ouverte']) assert.ok(lus.includes(t), t);
});
