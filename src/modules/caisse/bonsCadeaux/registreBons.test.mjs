import test from 'node:test';
import assert from 'node:assert/strict';
import { csvRegistre, finDuMois, libelleMois, moisVoisin, registreDuMois } from './registreBons.js';
import { jourDuMouvement, libelleMouvement, montantDebit } from './codeBon.js';

const M = (id, genre, montant, jour, extra = {}) => ({ id, bon_id: 'b1', genre, montant, jour_exploitation: jour, created_at: `${jour}T10:00:00Z`, ...extra });

test('registreDuMois : circulation au début et à la fin, totaux du mois', () => {
  const liste = [
    M('1', 'emission', 100, '2026-11-20'),
    M('2', 'utilisation', 30, '2026-11-28', { externe: true, ref_externe: 'T-1' }),
    M('3', 'emission', 50, '2026-12-02', { externe: true }),
    M('4', 'utilisation', 20, '2026-12-05', { externe: true, ref_externe: 'T-2' }),
    M('5', 'recredit', 20, '2026-12-06', { externe: true, origine_id: '4' }),
    M('6', 'annulation', 50, '2026-12-07', { externe: true }),
    M('7', 'emission', 80, '2027-01-02'),
  ];
  const r = registreDuMois(liste, '2026-12');
  assert.equal(r.circulationDebut, 70);
  assert.equal(r.circulationFin, 70);
  assert.deepEqual(r.vendus, { nombre: 1, montant: 50 });
  assert.deepEqual(r.debites, { nombre: 1, montant: 20 });
  assert.equal(r.debitesNet, 0);
  assert.deepEqual(r.rembourses, { nombre: 1, montant: 50 });
  assert.deepEqual(r.lignes.map((m) => m.id), ['3', '4', '5', '6']);
});

test('registreDuMois : un mouvement sans jour ou d\'un autre genre ne compte pas', () => {
  const r = registreDuMois([M('1', 'emission', 10, null), M('2', 'prolongation', 0, '2026-12-01')], '2026-12');
  assert.equal(r.lignes.length, 0);
  assert.equal(r.circulationFin, 0);
});

test('csvRegistre : BOM, « ; », référence du ticket, montant signé sur la dette', () => {
  const r = registreDuMois([M('3', 'emission', 50, '2026-12-02', { externe: true }), M('4', 'utilisation', 20.5, '2026-12-05', { externe: true, ref_externe: 'T-2' })], '2026-12');
  const csv = csvRegistre(r, new Map([['b1', { code: 'K7M2-Q9TX', nom: 'Marie Dupont' }]]));
  assert.ok(csv.startsWith('﻿Date;Bon;Personne;Mouvement;Moyen;Référence du ticket;Montant'));
  assert.ok(csv.includes('05.12.2026;K7M2-Q9TX;Marie Dupont;Débité;Caisse de la maison;T-2;-20.50'));
  assert.ok(csv.includes('31.12.2026;;;En circulation à la fin du mois;;;29.50'));
});

test('mois : bornes et libellés', () => {
  assert.equal(finDuMois('2028-02'), '2028-02-29');
  assert.equal(moisVoisin('2026-12', 1), '2027-01');
  assert.equal(moisVoisin('2026-01', -1), '2025-12');
  assert.equal(libelleMois('2026-08'), 'août 2026');
});

test('codeBon : débit, jour et libellé d\'une ligne hors caisse', () => {
  assert.equal(montantDebit('12,35', 20), 12.35);
  assert.equal(montantDebit('20.01', 20), null);
  assert.equal(montantDebit('0', 20), null);
  assert.equal(jourDuMouvement({ jour_exploitation: null, created_at: '2026-11-30T23:30:00Z' }), '2026-12-01');
  assert.equal(libelleMouvement({ genre: 'recredit', origine_id: 'x' }), 'Débit annulé, rendu au bon');
  assert.equal(libelleMouvement({ genre: 'recredit' }), 'Rendu au bon (ticket annulé)');
});
