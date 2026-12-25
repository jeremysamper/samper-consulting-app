import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultPermissions, navItems, roles } from '../modules/moduleConfig.js';
import { getDemoData, getPermissionsForRole, getRolePermissions } from '../data/demoData.js';
import { IDS_ESPACES, MODULES_GLOBAUX } from './espaces.js';
import { espacesDuDroit, estDeTousLesPoles, fermerHorsDuPole, horsDuPole, polesDuRole, travaillePartout } from './poles.js';

const CLES = [...new Set(navItems.map((m) => m.permKey))];
const DE_POLE = Object.keys(roles).filter((r) => !travaillePartout(r));

test('consultant et patron travaillent partout, tous les autres rôles ont leur pôle', () => {
  assert.deepEqual(Object.keys(roles).filter(travaillePartout).sort(), ['consultant', 'patron']);
  assert.deepEqual(polesDuRole('patron'), IDS_ESPACES);
  assert.deepEqual(polesDuRole('cuisinier'), ['cuisine']);
  assert.deepEqual(polesDuRole('serveur'), ['salle']);
});

test('aucun droit par défaut n’ouvre un module hors du pôle', () => {
  for (const role of DE_POLE) {
    const ouverts = CLES.filter((cle) => horsDuPole(role, cle) && defaultPermissions[role]?.[cle] === true);
    assert.deepEqual(ouverts, [], role);
  }
});

test('la cuisine ne part qu’avec les modules de la cuisine et ceux de tous les pôles', () => {
  for (const role of ['resp_cuisine', 'cuisinier']) {
    const droits = getRolePermissions(role, {});
    for (const cle of CLES.filter((c) => droits[c] !== false)) {
      assert.ok(espacesDuDroit(cle).includes('cuisine'), `${role} : ${cle}`);
    }
    for (const cle of ['caisse', 'bons_cadeaux', 'spa', 'hebergement', 'notes_frais']) assert.equal(droits[cle], false, `${role} : ${cle}`);
  }
});

test('un droit resté ouvert en base avant les quatre espaces est refermé', () => {
  assert.equal(getRolePermissions('cuisinier', { cuisinier: { spa: true } }).spa, false);
  assert.equal(getRolePermissions('serveur', { serveur: { hebergement: true } }).hebergement, false);
});

test('la base garde la main dans le pôle, et sur les modules de tous les pôles', () => {
  const droits = getRolePermissions('cuisinier', { cuisinier: { haccp: false, statistiques: true, 'manage:haccp': true } });
  assert.equal(droits.haccp, false);
  assert.equal(droits.statistiques, true);
  assert.equal(droits['manage:haccp'], true);
});

test('les modules de tous les pôles ne changent pour personne', () => {
  const communs = CLES.filter(estDeTousLesPoles);
  for (const m of navItems.filter((n) => MODULES_GLOBAUX.includes(n.id))) assert.ok(communs.includes(m.permKey), m.id);
  assert.ok(communs.includes('planning') && communs.includes('messages'));
  for (const role of DE_POLE) {
    const fermes = fermerHorsDuPole(role, defaultPermissions[role]);
    for (const cle of communs) assert.equal(fermes[cle], defaultPermissions[role][cle], `${role} : ${cle}`);
  }
});

test('patron et consultant ne changent pas', () => {
  for (const role of ['patron', 'consultant']) assert.equal(fermerHorsDuPole(role, defaultPermissions[role]), defaultPermissions[role]);
});

test('ce que Rôles et accès donne à une personne passe avant son pôle', () => {
  const data = getDemoData();
  const avant = data.permissionsPerso;
  try {
    data.permissionsPerso = { role: 'cuisinier', perms: { caisse: true } };
    assert.equal(getPermissionsForRole('cuisinier').caisse, true);
    data.permissionsPerso = { role: 'cuisinier', perms: {} };
    assert.equal(getPermissionsForRole('cuisinier').caisse, false);
  } finally {
    data.permissionsPerso = avant;
  }
});

test('une clé sans module dans le menu ne se juge pas', () => {
  assert.equal(horsDuPole('cuisinier', 'pos'), false);
});
