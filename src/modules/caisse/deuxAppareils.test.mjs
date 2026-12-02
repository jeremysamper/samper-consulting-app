// node --test : le parcours caisse, KDS et statistiques joué par deux
// appareils, la cuisine (rôle cuisinier) et la salle (rôle serveur), sur la
// même base simulée, celle de la démo (src/demo/rpc.js), qui rejoue les
// règles de la base : envoi et réclamation (caisse_bon_interne), retour
// « prêt » au changement d'état seulement (kds_item_pret_caisse), avis
// (caisse_ligne_pret_avis), clôture (caisse_ticket_cloture_kds et migration
// 20261202). La salle ne lit que ce que l'écran lit : les lignes du ticket.
// La salle ne touche jamais à « Servi » dans ces cas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { executerRpc } from '../../demo/rpc.js';
import { alertesDuTicket } from './alertesPretes.js';
import { etatOccupee, etatTicket } from './accueilCaisse.js';
import { serieService } from './serieService.js';

const T0 = Date.parse('2026-12-02T08:16:00Z'); // 09:16 à Zurich
const JOUR = [{ debut: '2026-12-02', fin: '2026-12-02' }];

function maison(t) {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const db = {
    profiles: [{ id: 'cuisine', role: 'cuisinier' }, { id: 'salle', role: 'serveur' }, { id: 'patron', role: 'patron' }],
    salle_tables: [{ id: 'tb-5', nom: '5' }, { id: 'tb-8', nom: '8' }],
    caisse_reglages: [], caisse_tickets: [], caisse_lignes: [], caisse_paiements: [],
    kds_orders: [], kds_order_items: [], caisse_prets_avis: [],
  };
  const appareil = (uid) => ({
    db, uid,
    inserer(table, ligne) {
      const r = { id: randomUUID(), created_at: new Date().toISOString(), ...ligne };
      (db[table] || (db[table] = [])).push(r);
      return r;
    },
    maj(_table, ligne, valeurs) { Object.assign(ligne, valeurs); },
    supprimer(table, ligne) { db[table].splice(db[table].indexOf(ligne), 1); },
  });
  const cuisine = appareil('cuisine');
  const salle = appareil('salle');
  const patron = appareil('patron');
  const minutes = (m) => t.mock.timers.setTime(T0 + m * 60000);

  // La salle ouvre un ticket et y pose ses lignes (comme l'écran, en direct).
  function ouvrir(table, lignes) {
    const ticket = salle.inserer('caisse_tickets', { etablissement_id: 'etab', table_id: table, statut: 'ouvert', test: false, ouvert_par: 'salle' });
    lignes.forEach(([libelle, quantite, suite]) => salle.inserer('caisse_lignes', {
      ticket_id: ticket.id, libelle, quantite, suite, statut: 'en_attente', prix_unitaire: 10, plat_id: libelle,
      envoye_at: null, annonce_at: null, reclame_at: null, pret_at: null, servi_at: null, envoye_par: null,
    }));
    return ticket.id;
  }
  const envoyer = (id, suite) => executerRpc(salle, 'caisse_envoyer_bon', { p_ticket_id: id, p_suite: suite });
  const reclamer = (id, suite) => executerRpc(salle, 'caisse_reclamer_suite', { p_ticket_id: id, p_suite: suite });
  const ligneDe = (id, libelle) => db.caisse_lignes.find((l) => l.ticket_id === id && l.libelle === libelle);
  const itemDe = (id, libelle) => db.kds_order_items.find((i) => i.ls_line_key === 'caisse:' + ligneDe(id, libelle).id);
  const cocher = (id, libelle, fait = true) => executerRpc(cuisine, 'kds_bump_item', { p_item_id: itemDe(id, libelle).id, p_bumped: fait });
  // Ce que voit la salle : le ticket et ses lignes, relus.
  const vue = (id, opts) => {
    const ticket = { ...db.caisse_tickets.find((x) => x.id === id), lignes: db.caisse_lignes.filter((l) => l.ticket_id === id).map((l) => ({ ...l })) };
    return { ticket, alertes: alertesDuTicket(ticket, opts), etat: etatOccupee(etatTicket(ticket, Date.now(), opts)) };
  };
  const encaisser = (id) => {
    const total = db.caisse_lignes.filter((l) => l.ticket_id === id).reduce((s, l) => s + l.quantite * l.prix_unitaire, 0);
    return executerRpc(salle, 'caisse_encaisser', { p_ticket_id: id, p_paiements: [{ moyen: 'carte', montant: total }] });
  };
  const jamaisServi = (id) => db.caisse_lignes.filter((l) => l.ticket_id === id).forEach((l) => {
    assert.notEqual(l.statut, 'servi');
    assert.equal(l.servi_at, null, 'aucune heure de service fabriquée');
  });
  return { db, cuisine, salle, patron, minutes, ouvrir, envoyer, reclamer, ligneDe, itemDe, cocher, vue, encaisser, jamaisServi };
}

test('deux plats prêts ensemble : un groupe, deux lignes, un avis chacun', (t) => {
  const m = maison(t);
  const id = m.ouvrir('tb-5', [['Velouté', 2, 1], ['Salade', 1, 1]]);
  m.envoyer(id, 1);
  m.minutes(11);
  m.cocher(id, 'Velouté');
  m.cocher(id, 'Salade');
  const v = m.vue(id);
  assert.equal(v.etat, 'pret');
  assert.equal(v.alertes.groupes.length, 1);
  assert.equal(v.alertes.quantite, 3);
  assert.equal(m.db.caisse_prets_avis.filter((x) => x.etat === 'a_envoyer').length, 2);
  m.jamaisServi(id);
});

test('deux plats prêts à des moments différents : le second s ajoute, l heure du groupe suit', (t) => {
  const m = maison(t);
  const id = m.ouvrir('tb-5', [['Velouté', 1, 1], ['Salade', 1, 1]]);
  m.envoyer(id, 1);
  m.minutes(8);
  m.cocher(id, 'Velouté');
  assert.equal(m.vue(id).alertes.lignes, 1);
  m.minutes(14);
  m.cocher(id, 'Salade');
  const v = m.vue(id);
  assert.equal(v.alertes.lignes, 2);
  assert.equal(v.alertes.groupes[0].depuis, new Date(T0 + 14 * 60000).toISOString());
  const [p] = serieService(m.db.caisse_lignes, JOUR);
  assert.equal(p.preparationsMesurees, 2);
  assert.equal(p.preparationMoyenne, 11);
});

test('dernier dessert sans tour suivant, puis clôture sans confirmation', (t) => {
  const m = maison(t);
  const id = m.ouvrir('tb-5', [['Velouté', 2, 1], ['Croûte', 2, 2], ['Mousse', 1, 3], ['Tarte', 2, 3]]);
  m.envoyer(id, 1); // annonce les suites 2 et 3, tenues
  assert.equal(m.itemDe(id, 'Mousse').a_suivre, true);
  m.cocher(id, 'Mousse'); // un plat encore tenu ne passe jamais prêt
  assert.equal(m.ligneDe(id, 'Mousse').pret_at, null);
  m.cocher(id, 'Mousse', false);
  m.minutes(9); m.cocher(id, 'Velouté');
  m.minutes(30); m.reclamer(id, 2);
  m.minutes(44); m.cocher(id, 'Croûte');
  m.minutes(62); m.reclamer(id, 3);
  m.minutes(70); m.cocher(id, 'Mousse');
  m.minutes(72); m.cocher(id, 'Tarte');
  // Règle éteinte (production) : tout ce qui est prêt reste en alerte, par tour.
  let v = m.vue(id);
  assert.deepEqual(v.alertes.groupes.map((g) => [g.suite, g.quantite]), [[1, 2], [2, 2], [3, 3]]);
  // Règle allumée (démo) : les tours 1 et 2, prêts avant chaque réclamation,
  // se rangent ; le dessert, dernier tour, reste.
  v = m.vue(id, { rangerTourReclame: true });
  assert.deepEqual(v.alertes.groupes.map((g) => [g.suite, g.quantite]), [[3, 3]]);
  assert.equal(v.alertes.rangees, 2);
  // Le serveur ne touche à rien ; l'encaissement clôt le ticket.
  m.minutes(95);
  m.encaisser(id);
  v = m.vue(id, { rangerTourReclame: true });
  assert.equal(v.alertes.lignes, 0);
  assert.equal(m.db.caisse_prets_avis.filter((x) => x.ticket_id === id && x.etat === 'a_envoyer').length, 0);
  m.jamaisServi(id);
  // Statistiques : préparation mesurée sur les quatre lignes, attente inconnue.
  const [p] = serieService(m.db.caisse_lignes, JOUR);
  assert.equal(p.envoyees, 4);
  assert.equal(p.preparationsMesurees, 4);
  assert.equal(p.preparationMoyenne, (9 + 14 + 8 + 10) / 4);
  assert.equal(p.attentesMesurees, 0);
  assert.equal(p.attenteMoyenne, null);
});

test('ticket ouvert longtemps, paiement partiel, transfert : les alertes restent, rien n expire', (t) => {
  const m = maison(t);
  const id = m.ouvrir('tb-5', [['Velouté', 1, 1]]);
  m.envoyer(id, 1);
  m.minutes(10); m.cocher(id, 'Velouté');
  m.minutes(10 + 5 * 60);
  m.salle.inserer('caisse_paiements', { ticket_id: id, moyen: 'carte', montant: 4 }); // acompte, ticket ouvert
  m.db.caisse_tickets.find((x) => x.id === id).table_id = 'tb-8'; // transfert
  const v = m.vue(id);
  assert.equal(v.ticket.statut, 'ouvert');
  assert.equal(v.alertes.lignes, 1);
  m.jamaisServi(id);
});

test('annulation : plus d alerte, plats annoncés barrés, avis annulés', (t) => {
  const m = maison(t);
  const id = m.ouvrir('tb-5', [['Velouté', 1, 1], ['Croûte', 1, 2]]);
  m.envoyer(id, 1);
  m.minutes(10); m.cocher(id, 'Velouté');
  executerRpc(m.patron, 'caisse_annuler_ticket', { p_ticket_id: id, p_motif: 'essai' });
  assert.equal(m.vue(id).alertes.lignes, 0);
  assert.equal(m.itemDe(id, 'Croûte').active, false);
  assert.equal(m.db.caisse_prets_avis.filter((x) => x.etat === 'a_envoyer').length, 0);
  m.jamaisServi(id);
});

test('reconnexion qui rejoue un événement : ni statistique doublée, ni alerte ressuscitée', (t) => {
  const m = maison(t);
  const id = m.ouvrir('tb-5', [['Velouté', 1, 1], ['Tarte', 1, 1]]);
  m.envoyer(id, 1);
  m.minutes(10); m.cocher(id, 'Velouté');
  const pret = m.ligneDe(id, 'Velouté').pret_at;
  // Le même geste rejoué plus tard : pret_at ne bouge pas, pas de second avis.
  m.minutes(25); m.cocher(id, 'Velouté');
  assert.equal(m.ligneDe(id, 'Velouté').pret_at, pret);
  assert.equal(m.db.caisse_prets_avis.filter((x) => x.ligne_id === m.ligneDe(id, 'Velouté').id).length, 1);
  let [p] = serieService(m.db.caisse_lignes, JOUR);
  assert.equal(p.preparationsMesurees, 1);
  assert.equal(p.preparationMoyenne, 10);
  // Le ticket est encaissé ; puis la tablette de la cuisine se reconnecte et
  // rejoue sa file : décocher puis cocher la tarte, recocher le velouté.
  m.minutes(40); m.encaisser(id);
  m.minutes(41);
  m.cocher(id, 'Tarte', false); m.cocher(id, 'Tarte'); m.cocher(id, 'Velouté', false); m.cocher(id, 'Velouté');
  assert.equal(m.ligneDe(id, 'Tarte').pret_at, null, 'rien n est écrit sur un ticket clos');
  assert.equal(m.ligneDe(id, 'Velouté').pret_at, pret);
  assert.equal(m.vue(id).alertes.lignes, 0);
  assert.equal(m.db.caisse_prets_avis.filter((x) => x.etat === 'a_envoyer').length, 0);
  [p] = serieService([...m.db.caisse_lignes, ...m.db.caisse_lignes], JOUR);
  assert.equal(p.envoyees, 2);
  assert.equal(p.preparationsMesurees, 1);
  assert.equal(p.preparationMoyenne, 10);
  m.jamaisServi(id);
});

test('tour mixte à la réclamation : la règle allumée ne range rien', (t) => {
  const m = maison(t);
  const id = m.ouvrir('tb-8', [['Velouté', 2, 1], ['Salade', 2, 1], ['Croûte', 4, 2]]);
  m.envoyer(id, 1);
  m.minutes(8); m.cocher(id, 'Velouté');
  m.minutes(15); m.reclamer(id, 2);
  m.minutes(23); m.cocher(id, 'Salade');
  const v = m.vue(id, { rangerTourReclame: true });
  assert.equal(v.alertes.lignes, 2);
  assert.equal(v.alertes.rangees, 0);
  assert.equal(v.etat, 'pret');
});

test('garde du KDS : la salle ne coche pas un plat', (t) => {
  const m = maison(t);
  const id = m.ouvrir('tb-5', [['Velouté', 1, 1]]);
  m.envoyer(id, 1);
  assert.throws(() => executerRpc(m.salle, 'kds_bump_item', { p_item_id: m.itemDe(id, 'Velouté').id, p_bumped: true }), /acces refuse/);
});
