// node --test : le service à blanc de la démo. La caisse, le passe et la salle
// lisent la même base jetable, avec les règles que rejoue src/demo/rpc.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { executerRpc } from './rpc.js';
import { creerServiceABlanc } from './serviceABlanc.js';

const table = (s, nom) => s.vue().tables.find((t) => t.nom === nom);
const plat = (s, id) => s.vue().carte.find((p) => p.id === id);

// Table 4 : un tartare à 19 CHF et une truite à 32 CHF, « sauce à part ».
function tableQuatre(s) {
  const { ticketId } = s.ouvrir(table(s, '4').id);
  s.ajouter(ticketId, 'tartare');
  s.ajouter(ticketId, 'truite');
  const truite = s.vue().tickets.find((t) => t.id === ticketId).lignes.find((l) => l.plat_id === 'truite');
  s.noter(truite.id, 'sauce à part');
  return ticketId;
}
const lignes = (s, id) => Object.fromEntries(s.vue().tickets.find((t) => t.id === id).lignes.map((l) => [l.plat_id, l]));

test('table 4, de la commande au règlement : un envoi, un rappel, une vente de 51 CHF, la table libérée', () => {
  const s = creerServiceABlanc();
  assert.equal(plat(s, 'tartare').prix, 19);
  assert.equal(plat(s, 'truite').prix, 32);
  const id = tableQuatre(s);
  assert.equal(table(s, '4').etat, 'commander');

  // Envoi unique : le second appel ne trouve plus rien à envoyer.
  assert.equal(s.envoyer(id).envoyees, 2);
  assert.equal(s.envoyer(id).envoyees, 0);
  let [bon, ...autres] = s.vue().bons;
  assert.equal(autres.length, 0);
  assert.equal(bon.table, '4');
  assert.deepEqual(bon.plats.map((p) => p.nom), [plat(s, 'tartare').nom, plat(s, 'truite').nom]);
  assert.deepEqual(bon.plats.map((p) => p.precisions), [[], ['sauce à part']]);
  assert.equal(table(s, '4').etat, 'cuisine');

  // Préparation plat par plat : le tartare est prêt, la truite cuit encore.
  s.cocher(lignes(s, id).tartare.id, true);
  assert.ok(lignes(s, id).tartare.pret_at);
  assert.equal(lignes(s, id).truite.pret_at, null);
  assert.equal(s.vue().tickets[0].rappel.enCuisine, 1);
  s.cocher(lignes(s, id).truite.id, true);
  assert.equal(s.vue().aServir.length, 2);
  assert.equal(table(s, '4').etat, 'pret');

  // Rappel : la truite repart en cuisine, puis elle est validée de nouveau.
  s.cocher(lignes(s, id).truite.id, false);
  assert.equal(lignes(s, id).truite.pret_at, null);
  assert.deepEqual(s.vue().aServir.map((l) => l.plat_id), ['tartare']);
  s.cocher(lignes(s, id).truite.id, true);
  assert.equal(s.vue().aServir.length, 2);
  assert.equal(s.vue().bons.length, 1, 'le rappel ne crée pas un second bon');

  // Prêt n'est jamais servi tout seul, et le règlement n'attend pas « Servi ».
  Object.values(lignes(s, id)).forEach((l) => { assert.equal(l.statut, 'envoye'); assert.equal(l.servi_at, null); });
  const r = s.encaisser(id, 'carte');
  assert.equal(r.ok, true);
  assert.equal(r.total, 51);
  assert.equal(s.encaisser(id, 'carte').ok, false, 'un ticket ne se règle pas deux fois');
  assert.deepEqual(s.vue().ventes.map((v) => [v.total, v.table]), [[51, '4']]);
  assert.equal(s.base().caisse_paiements.length, 1);
  assert.equal(table(s, '4').etat, 'libre');
  assert.equal(s.vue().bons.length, 0);
  assert.equal(s.vue().aServir.length, 0);
});

test('transfert : la commande, la note et le bon suivent la table, une table occupée refuse', () => {
  const s = creerServiceABlanc();
  const id = tableQuatre(s);
  s.envoyer(id);
  s.cocher(lignes(s, id).tartare.id, true);
  const avant = lignes(s, id);
  const occupee = s.ouvrir(table(s, '5').id).ticketId;
  assert.equal(s.transferer(id, table(s, '5').id).ok, false);
  assert.equal(table(s, '4').ticket.id, id);
  assert.equal(table(s, '5').ticket.id, occupee);

  assert.equal(s.transferer(id, table(s, '8').id).ok, true);
  assert.equal(table(s, '4').etat, 'libre');
  assert.equal(table(s, '8').ticket.id, id);
  assert.deepEqual(lignes(s, id), avant, 'aucune ligne perdue, doublée ni changée');
  assert.deepEqual(s.vue().bons.map((b) => b.table), ['8'], 'le passe lit la nouvelle table');
  s.cocher(lignes(s, id).truite.id, true);
  assert.equal(s.encaisser(id, 'especes').total, 51);
  assert.deepEqual(s.vue().ventes.map((v) => v.table), ['8']);
});

test('réseau coupé : rien ne part, les espèces attendent et ne sont enregistrées qu une fois au retour', () => {
  const s = creerServiceABlanc();
  const id = tableQuatre(s);
  s.couperReseau();
  assert.equal(s.envoyer(id).ok, false);
  assert.equal(s.ajouter(id, 'tartare').ok, false);
  assert.equal(s.transferer(id, table(s, '8').id).ok, false);
  assert.equal(s.vue().bons.length, 0);
  s.retablirReseau();
  assert.equal(s.envoyer(id).envoyees, 2, 'la commande est restée sur le ticket');

  // Pendant la seconde coupure la cuisine continue ; la caisse ne le voit pas.
  s.couperReseau();
  s.cocher(lignes(s, id).tartare.id, true);
  assert.equal(s.vue().tickets[0].lignes[0].pret_at != null, true);
  assert.equal(s.vueCaisse().tickets[0].lignes[0].pret_at, null);
  assert.equal(s.encaisser(id, 'carte').ok, false, 'une carte ne se règle pas sans réseau');
  assert.equal(s.encaisser(id, 'especes').enAttente, true);
  assert.equal(s.encaisser(id, 'especes').ok, false, 'la même vente ne se garde pas deux fois');
  assert.equal(s.vueCaisse().file.length, 1);
  assert.equal(s.base().caisse_paiements.length, 0);
  assert.equal(table(s, '4').etat, 'pret', 'la salle voit la table occupée tant que la vente attend');

  const [garde] = s.vueCaisse().file;
  s.retablirReseau();
  assert.equal(s.vueCaisse().file.length, 0);
  assert.deepEqual(s.vue().ventes.map((v) => v.total), [51]);
  // Le même élément rejoué (réponse perdue) rend la même vente, sans paiement de plus.
  const rejeu = executerRpc(s.contexte('salle'), 'caisse_encaisser_hors_ligne', {
    p_client_uuid: garde.clientUuid, p_etablissement_id: garde.etablissementId, p_ticket_id: garde.ticketId, p_paiements: garde.paiements, p_geste_at: garde.gesteAt,
  });
  assert.equal(rejeu.doublon, true);
  assert.equal(s.base().caisse_paiements.length, 1);
  assert.equal(table(s, '4').etat, 'libre');
});

test('réglée ailleurs pendant la coupure : la vente gardée se signale et ne s enregistre pas deux fois', () => {
  const s = creerServiceABlanc();
  const id = tableQuatre(s);
  s.envoyer(id);
  s.couperReseau();
  s.encaisser(id, 'especes');
  executerRpc(s.contexte('salle'), 'caisse_encaisser', { p_ticket_id: id, p_paiements: [{ moyen: 'carte', montant: 51 }] });
  s.retablirReseau();
  assert.deepEqual(s.vueCaisse().file.map((e) => e.etat), ['deja_encaisse']);
  assert.equal(s.base().caisse_paiements.length, 1);
});

test('« Servi » reste facultatif, un plat parti ne se change plus, une quantité à zéro retire la ligne', () => {
  const s = creerServiceABlanc();
  const id = tableQuatre(s);
  s.quantite(lignes(s, id).tartare.id, 0);
  assert.deepEqual(Object.keys(lignes(s, id)), ['truite']);
  s.envoyer(id);
  assert.equal(s.quantite(lignes(s, id).truite.id, 3).ok, false);
  assert.equal(s.noter(lignes(s, id).truite.id, 'autre').ok, false);
  assert.equal(s.servir(lignes(s, id).truite.id, true).ok, false, 'un plat encore en cuisine ne se sert pas');
  s.cocher(lignes(s, id).truite.id, true);
  s.servir(lignes(s, id).truite.id, true);
  assert.equal(lignes(s, id).truite.statut, 'servi');
  s.servir(lignes(s, id).truite.id, false);
  assert.equal(lignes(s, id).truite.statut, 'envoye');
  assert.equal(lignes(s, id).truite.servi_at, null);
});

test('recommencer remet tout à zéro, et chaque service a sa base', () => {
  const s = creerServiceABlanc();
  const autre = creerServiceABlanc();
  let appels = 0;
  s.abonner(() => { appels += 1; });
  const id = tableQuatre(s);
  s.envoyer(id);
  s.couperReseau();
  s.reinitialiser();
  assert.ok(appels > 0);
  assert.deepEqual([s.vue().tickets.length, s.vue().bons.length, s.vue().ventes.length, s.vue().reseau], [0, 0, 0, true]);
  assert.ok(s.vue().tables.every((t) => t.etat === 'libre'));
  assert.equal(autre.vue().tickets.length, 0);
  assert.equal(s.vue(), s.vue(), 'la même vue tant que rien ne bouge');
});

test('isolé : aucun service distant importé, aucun fichier hors de src/demo ne l ouvre', () => {
  const ici = path.dirname(fileURLToPath(import.meta.url));
  const lire = (f) => readFileSync(f, 'utf8');
  for (const f of ['serviceABlanc.js', 'ServiceABlanc.jsx']) {
    const imports = [...lire(path.join(ici, f)).matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    assert.ok(!imports.some((i) => /services\/|supabase|dbService|pdf|impression/i.test(i)), `${f} : ${imports.join(', ')}`);
    assert.ok(!/\bfetch\(|window\.print|localStorage/.test(lire(path.join(ici, f))), f);
  }
  const src = path.join(ici, '..');
  const dehors = readdirSync(src, { recursive: true }).map(String)
    .filter((f) => /\.(js|jsx)$/.test(f) && !/^demo[\\/]/.test(f) && /ServiceABlanc/i.test(lire(path.join(src, f))));
  assert.deepEqual(dehors, []);
});
