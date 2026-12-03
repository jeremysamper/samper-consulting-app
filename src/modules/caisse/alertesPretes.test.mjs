// node --test : plats prêts d'un ticket, groupés pour la salle, et rangement
// par la suite réclamée (alertesPretes.js). Aucune ligne n'est jamais notée
// servie par ces fonctions : on le vérifie à chaque cas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertesDuTicket, lignePrete, lignesRangees, quantiteLisible, ticketOuvert } from './alertesPretes.js';
import { etatOccupee, etatTicket } from './accueilCaisse.js';

const T0 = Date.parse('2026-12-02T08:16:00Z'); // 09:16 à Zurich
const a = (min) => new Date(T0 + min * 60000).toISOString();
let n = 0;
const ligne = (plus) => {
  n += 1;
  return { id: 'l' + n, libelle: 'Plat ' + n, quantite: 1, suite: 1, statut: 'envoye', envoye_at: a(0), reclame_at: null, pret_at: null, plat_id: 'p' + n, ...plus };
};
const ticket = (lignes, plus = {}) => ({ id: 't1', statut: 'ouvert', created_at: a(-5), lignes, ...plus });
const aucuneServie = (t, avant) => t.lignes.forEach((l, i) => assert.equal(l.statut, avant[i], 'statut inchangé'));

// La table 5 observée : En direct et À suivre servis, deux lignes du dernier
// tour (À suivre 2) prêtes, envoyées à 09:16 pour le premier tour.
function table5() {
  return ticket([
    ligne({ libelle: 'Velouté', quantite: 2, suite: 1, statut: 'servi', envoye_at: a(0), pret_at: a(9) }),
    ligne({ libelle: 'Croûte', quantite: 2, suite: 2, statut: 'servi', envoye_at: a(30), reclame_at: a(30), pret_at: a(44) }),
    ligne({ libelle: 'Mousse', quantite: 1, suite: 3, statut: 'envoye', envoye_at: a(62), reclame_at: a(62), pret_at: a(70) }),
    ligne({ libelle: 'Tarte', quantite: 2, suite: 3, statut: 'envoye', envoye_at: a(62), reclame_at: a(62), pret_at: a(72) }),
  ]);
}

test('table 5 : deux lignes prêtes du dernier tour, trois unités, groupées sous leur tour', () => {
  const t = table5();
  const avant = t.lignes.map((l) => l.statut);
  const r = alertesDuTicket(t);
  assert.equal(r.lignes, 2);
  assert.equal(r.quantite, 3);
  assert.equal(r.groupes.length, 1);
  assert.equal(r.groupes[0].suite, 3);
  assert.deepEqual(r.groupes[0].articles, [{ libelle: 'Mousse', quantite: 1 }, { libelle: 'Tarte', quantite: 2 }]);
  assert.equal(r.groupes[0].depuis, a(72));
  const e = etatTicket(t, T0 + 80 * 60000);
  assert.equal(e.prets, 2);
  assert.equal(e.pretsQuantite, 3);
  assert.equal(etatOccupee(e), 'pret');
  aucuneServie(t, avant);
});

test('deux plats prêts ensemble, puis à des moments différents : un groupe par tour, heure du dernier coché', () => {
  const ensemble = ticket([ligne({ pret_at: a(12) }), ligne({ pret_at: a(12) })]);
  assert.equal(alertesDuTicket(ensemble).groupes[0].depuis, a(12));
  const ecartes = ticket([ligne({ pret_at: a(10) }), ligne({ pret_at: null })]);
  let r = alertesDuTicket(ecartes);
  assert.equal(r.lignes, 1);
  assert.equal(etatOccupee(etatTicket(ecartes, T0 + 15 * 60000)), 'pret');
  ecartes.lignes[1].pret_at = a(18);
  r = alertesDuTicket(ecartes);
  assert.equal(r.lignes, 2);
  assert.equal(r.groupes[0].depuis, a(18));
});

test('Servi reste facultatif : une ligne confirmée sort des alertes, les autres restent', () => {
  const t = ticket([ligne({ pret_at: a(10), statut: 'servi' }), ligne({ pret_at: a(11) })]);
  assert.equal(alertesDuTicket(t).lignes, 1);
  assert.equal(lignePrete(t.lignes[0]), false);
});

test('clôture définitive : encaissé ou annulé, plus aucune alerte, rien n est noté servi', () => {
  for (const statut of ['encaisse', 'annule']) {
    const t = { ...table5(), statut };
    const avant = t.lignes.map((l) => l.statut);
    assert.deepEqual(alertesDuTicket(t), { groupes: [], lignes: 0, quantite: 0, rangees: 0 });
    assert.equal(ticketOuvert(t), false);
    aucuneServie(t, avant);
    t.lignes.forEach((l) => assert.equal(l.servi_at, undefined, 'aucune heure de service fabriquée'));
  }
});

test('paiement partiel, addition divisée, prépaiement partiel : le ticket reste ouvert, les alertes aussi', () => {
  const t = table5();
  t.paiements = [{ montant: 20 }];
  assert.equal(alertesDuTicket(t).lignes, 2);
});

test('transfert de table : les alertes suivent le ticket, pas la table', () => {
  const t = { ...table5(), table_id: 'tb-8' };
  assert.equal(alertesDuTicket(t).quantite, 3);
});

test('ticket ouvert longtemps : le temps qui passe ne retire rien', () => {
  const t = table5();
  const loin = T0 + 6 * 3600000;
  assert.equal(etatTicket(t, loin).prets, 2);
});

test('pret_at illisible : la ligne n alerte pas', () => {
  assert.equal(lignePrete({ pret_at: 'pas une date', statut: 'envoye' }), false);
});

test('quantités lisibles à la virgule', () => {
  assert.equal(quantiteLisible(0.5), '0,5');
  assert.equal(quantiteLisible(3), '3');
});

// ── Rangement par la suite réclamée ──────────────────────────────────────────

function deuxTours({ pretPlat2 = a(20), reclame = a(25) } = {}) {
  return ticket([
    ligne({ libelle: 'Velouté', suite: 1, envoye_at: a(0), pret_at: a(15) }),
    ligne({ libelle: 'Salade', suite: 1, envoye_at: a(0), pret_at: pretPlat2 }),
    ligne({ libelle: 'Croûte', suite: 2, envoye_at: reclame, reclame_at: reclame, pret_at: null }),
  ]);
}

test('règle éteinte (production) : rien ne se range', () => {
  const t = deuxTours();
  const r = alertesDuTicket(t);
  assert.equal(r.lignes, 2);
  assert.equal(r.rangees, 0);
});

test('règle allumée : tour précédent tout prêt avant la réclamation, ses alertes se rangent sans heure de service', () => {
  const t = deuxTours();
  const avant = t.lignes.map((l) => l.statut);
  const r = alertesDuTicket(t, { rangerTourReclame: true });
  assert.equal(r.lignes, 0);
  assert.equal(r.rangees, 2);
  const e = etatTicket(t, T0 + 30 * 60000, { rangerTourReclame: true });
  assert.equal(etatOccupee(e), 'cuisine');
  aucuneServie(t, avant);
});

test('tour partiellement prêt à la réclamation : tout reste visible, même quand le dernier plat arrive ensuite', () => {
  const t = deuxTours({ pretPlat2: null });
  assert.equal(alertesDuTicket(t, { rangerTourReclame: true }).lignes, 1);
  t.lignes[1].pret_at = a(40);
  assert.equal(alertesDuTicket(t, { rangerTourReclame: true }).lignes, 2);
});

test('tour mixte : une ligne servie compte comme réglée, une ligne cochée après la réclamation garde son alerte', () => {
  const t = deuxTours();
  t.lignes[0].statut = 'servi';
  assert.equal(alertesDuTicket(t, { rangerTourReclame: true }).lignes, 0);
  const u = deuxTours();
  u.lignes.push(ligne({ libelle: 'Pain', suite: 1, envoye_at: a(26), pret_at: a(27) }));
  const r = alertesDuTicket(u, { rangerTourReclame: true });
  assert.equal(r.lignes, 1);
  assert.deepEqual(r.groupes[0].articles, [{ libelle: 'Pain', quantite: 1 }]);
});

test('seul le tour juste avant la suite réclamée se range', () => {
  const t = ticket([
    ligne({ suite: 1, envoye_at: a(0), pret_at: a(5) }),
    ligne({ suite: 2, envoye_at: a(10), reclame_at: a(10), pret_at: a(20) }),
    ligne({ suite: 3, envoye_at: a(30), reclame_at: a(30), pret_at: null }),
  ]);
  // Suite 2 réclamée à 10 : suite 1 prête à 5, rangée. Suite 3 réclamée à 30 :
  // suite 2 prête à 20, rangée. Rien de plus.
  assert.equal(lignesRangees(t.lignes).size, 2);
  t.lignes[1].pret_at = a(35);
  assert.deepEqual([...lignesRangees(t.lignes)], ['l' + (n - 2)]);
});

test('tour illisible : suite inconnue, ou tour sans plat attendu (boissons seules), l alerte reste', () => {
  const t = deuxTours();
  t.lignes[0].suite = null;
  assert.equal(alertesDuTicket(t, { rangerTourReclame: true }).rangees, 0);
  const b = ticket([
    ligne({ plat_id: 'biere', suite: 1, envoye_at: a(0), pret_at: a(2) }),
    ligne({ suite: 2, envoye_at: a(10), reclame_at: a(10) }),
  ]);
  assert.equal(alertesDuTicket(b, { rangerTourReclame: true, boissons: new Set(['biere']) }).lignes, 1);
});

test('dernier dessert sans tour suivant : pas de réclamation, l alerte reste jusqu à la clôture', () => {
  const t = table5();
  assert.equal(alertesDuTicket(t, { rangerTourReclame: true }).lignes, 2);
  assert.equal(alertesDuTicket({ ...t, statut: 'encaisse' }, { rangerTourReclame: true }).lignes, 0);
});
