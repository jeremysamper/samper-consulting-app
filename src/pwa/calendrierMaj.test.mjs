import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABSENCE_MS, ARRIVEE_MS, CALME_MS, REESSAI_MS, decider, demandeATraiter, dernierPassage, estLaNuit, nomDeVersion, passagesManques, saisieRetient,
  scriptDeDepart,
} from './calendrierMaj.js';

const LONGTEMPS = 60 * 60 * 1000;
const base = {
  jour: '2026-12-23', minutes: 4 * 60 + 2, fait: '2026-12-22', prete: true, enLigne: true, envoi: false, saisieMs: null,
  calmeMs: LONGTEMPS, arriveeMs: null, rechercheMs: LONGTEMPS, urgence: false,
};
const que = (plus) => decider({ ...base, ...plus });

test('le passage du jour sonne à 4 h, pas avant', () => {
  assert.equal(dernierPassage('2026-12-23', 3 * 60 + 59), '2026-12-22');
  assert.equal(dernierPassage('2026-12-23', 4 * 60), '2026-12-23');
  assert.equal(dernierPassage('2026-03-01', 0), '2026-02-28');
  assert.equal(dernierPassage('2027-01-01', 10), '2026-12-31');
  assert.equal(estLaNuit(3 * 60 + 59), false);
  assert.equal(estLaNuit(4 * 60), true);
  assert.equal(estLaNuit(5 * 60 + 59), true);
  assert.equal(estLaNuit(6 * 60), false);
});

test('à 4 h, un appareil au repos cherche puis installe', () => {
  assert.equal(que({ prete: false }), 'chercher');
  assert.equal(que(), 'installer');
});

test('à 4 h, un appareil qui sert attend le calme', () => {
  assert.equal(que({ calmeMs: CALME_MS - 1 }), 'attendre');
  assert.equal(que({ calmeMs: CALME_MS }), 'installer');
});

test('chercher ne dérange personne : même si quelqu\'un travaille', () => {
  assert.equal(que({ prete: false, calmeMs: 0, envoi: true, saisieMs: 0 }), 'chercher');
  assert.equal(que({ prete: false, rechercheMs: REESSAI_MS - 1 }), 'attendre');
});

test('une saisie, un envoi en attente ou pas de réseau retiennent tout', () => {
  assert.equal(que({ envoi: true }), 'attendre');
  assert.equal(que({ saisieMs: 6 * 60 * 60 * 1000 }), 'attendre');
  assert.equal(que({ enLigne: false }), 'attendre');
  assert.equal(que({ enLigne: false, prete: false }), 'attendre');
  assert.equal(que({ envoi: true, urgence: true }), 'attendre');
  assert.equal(que({ saisieMs: 1000, urgence: true }), 'attendre');
});

test('un texte du soir est gardé toute la journée du lendemain', () => {
  const H = 60 * 60 * 1000;
  assert.equal(saisieRetient(null, 1), false);
  assert.equal(saisieRetient(0, 1), true);
  assert.equal(saisieRetient(19 * H, 1), true);
  assert.equal(saisieRetient(20 * H, 1), false);
  // La nuit suivante, personne n'y est revenu : la mise à jour passe.
  assert.equal(que({ saisieMs: 29 * H }), 'installer');
});

test('un appareil où l\'on écrit chaque soir finit par se mettre à jour', () => {
  const H = 60 * 60 * 1000;
  assert.equal(passagesManques('2026-12-23', '2026-12-23', 500), 0);
  assert.equal(passagesManques('2026-12-22', '2026-12-23', 500), 1);
  assert.equal(passagesManques('2026-12-22', '2026-12-23', 100), 0);
  assert.equal(passagesManques('2026-12-24', '2026-12-23', 500), 0);
  assert.equal(passagesManques(null, '2026-12-23', 500), 1);
  assert.equal(passagesManques('2030-01-01', '2026-12-23', 500), 1);
  assert.equal(passagesManques('2026-12-30', '2027-01-02', 500), 3);
  assert.equal(que({ fait: '2026-12-21', saisieMs: 6 * H }), 'attendre');
  assert.equal(que({ fait: '2026-12-20', saisieMs: 6 * H }), 'installer');
  assert.equal(que({ fait: '2026-12-20', saisieMs: 3 * H }), 'attendre');
});

test('le passage réglé, plus rien ne bouge jusqu\'à 4 h le lendemain', () => {
  const fait = '2026-12-23';
  for (const minutes of [4 * 60 + 2, 9 * 60, 14 * 60, 23 * 60 + 59]) {
    assert.equal(que({ fait, minutes }), 'attendre');
    assert.equal(que({ fait, minutes, prete: false }), 'attendre');
    assert.equal(que({ fait, minutes, arriveeMs: 0 }), 'attendre');
  }
  assert.equal(que({ fait, jour: '2026-12-24', minutes: 3 * 60 + 59 }), 'attendre');
  assert.equal(que({ fait, jour: '2026-12-24', minutes: 4 * 60 }), 'installer');
});

test('la journée, un écran allumé que personne ne touche n\'est pas libre', () => {
  assert.equal(que({ minutes: 12 * 60 }), 'attendre');
  assert.equal(que({ minutes: 6 * 60 }), 'attendre');
});

test('un appareil éteint à 4 h rattrape son passage à la réouverture', () => {
  assert.equal(que({ minutes: 8 * 60, prete: false, arriveeMs: 0 }), 'chercher');
  assert.equal(que({ minutes: 8 * 60, calmeMs: 0, arriveeMs: 800 }), 'installer');
  assert.equal(que({ minutes: 8 * 60, calmeMs: 0, arriveeMs: ARRIVEE_MS + 1 }), 'attendre');
  assert.equal(que({ minutes: 8 * 60, calmeMs: 0, arriveeMs: null }), 'attendre');
  assert.equal(que({ minutes: 8 * 60, calmeMs: 0, arriveeMs: 800, envoi: true }), 'attendre');
  assert.equal(que({ minutes: 8 * 60, calmeMs: 0, arriveeMs: 800, saisieMs: 9 * 60 * 60 * 1000 }), 'attendre');
  assert.ok(ABSENCE_MS > CALME_MS);
});

test('avant 4 h, un appareil qui a manqué la veille rattrape aussi', () => {
  assert.equal(que({ fait: '2026-12-21', minutes: 60, arriveeMs: 500 }), 'installer');
  assert.equal(que({ fait: '2026-12-21', minutes: 60 }), 'attendre');
});

test('une demande du consultant passe de jour, au repos seulement', () => {
  const jour = { fait: '2026-12-23', minutes: 13 * 60, urgence: true };
  assert.equal(que({ ...jour, prete: false }), 'chercher');
  assert.equal(que({ ...jour, calmeMs: CALME_MS }), 'installer');
  assert.equal(que({ ...jour, calmeMs: CALME_MS - 1 }), 'attendre');
  assert.equal(que({ ...jour, calmeMs: 0, arriveeMs: 500 }), 'installer');
});

test('une demande n\'est traitée qu\'une fois', () => {
  assert.equal(demandeATraiter('2026-12-23T12:00:00.000Z', null), true);
  assert.equal(demandeATraiter('2026-12-23T12:00:00.000Z', '2026-12-23T11:59:59.000Z'), true);
  assert.equal(demandeATraiter('2026-12-23T12:00:00.000Z', '2026-12-23T12:00:00.000Z'), false);
  assert.equal(demandeATraiter('', null), false);
  assert.equal(demandeATraiter(null, null), false);
  assert.equal(demandeATraiter('demain', null), false);
});

test('le nom de la version vient du fichier de départ', () => {
  assert.equal(nomDeVersion('https://jouanet.com/assets/app-BftlklxZ.js'), 'BftlklxZ');
  assert.equal(nomDeVersion('/assets/app-B-_3klxZ.js?v=1'), 'B-_3klxZ');
  assert.equal(nomDeVersion('/src/main.jsx'), '');
  assert.equal(nomDeVersion(null), '');
});

test('le fichier de départ se lit dans la page servie', () => {
  const page = '<html><head><script src="/avant.js"></script>\n<script type="module" crossorigin src="/assets/app-AAAA1111.js"></script></head></html>';
  assert.equal(scriptDeDepart(page), '/assets/app-AAAA1111.js');
  assert.equal(scriptDeDepart('<script src="/a.js" type="module"></script>'), '/a.js');
  assert.equal(scriptDeDepart('<p>Erreur 502</p>'), '');
  assert.equal(scriptDeDepart(null), '');
});
