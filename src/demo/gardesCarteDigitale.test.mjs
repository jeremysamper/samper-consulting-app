// Lancer : node --test src/demo/gardesCarteDigitale.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { creerBase } from './donnees/index.js';
import { ETAB } from './donnees/base.js';
import { creerRpcCarteDigitale, lireVueVersions, refusCarteDigitale, VUE_VERSIONS } from './gardesCarteDigitale.js';
import { validerContenu } from '../carteDigitale/contenu.js';

class ErreurRpc extends Error { constructor(m, code = 'P0001') { super(m); this.code = code; } }
let n = 0;
const uuid = () => `e0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function contexte(db, uid) {
  return { db, uid, maj(table, ligne, valeurs) { Object.assign(ligne, valeurs); }, inserer(table, ligne) { db[table].push(ligne); return ligne; } };
}
const statut = (db, id) => lireVueVersions(db, new Date().toISOString()).find((v) => v.id === id)?.statut;
const parStatut = (db, s) => lireVueVersions(db, new Date().toISOString()).find((v) => v.statut === s);

test('maison de démo : quatre versions, quatre statuts, deux états, une suggestion', () => {
  const db = creerBase();
  const vues = lireVueVersions(db, new Date().toISOString());
  assert.deepEqual(vues.map((v) => v.statut).sort(), ['archivee', 'brouillon', 'programmee', 'publiee']);
  vues.forEach((v) => assert.equal(validerContenu(v.contenu).ok, true, JSON.stringify(validerContenu(v.contenu).erreurs[0])));
  assert.equal(db.carte_digitale_etats.length, 2);
  assert.equal(db.carte_digitale_suggestions.length, 1);
  assert.deepEqual(db[VUE_VERSIONS], []);
  // Dupliquer garde les identifiants : la programmée reprend ceux de la version en ligne.
  const ids = (v) => v.contenu.volets[0].rubriques.flatMap((r) => r.articles.map((a) => a.id));
  assert.deepEqual(ids(parStatut(db, 'programmee')), ids(parStatut(db, 'publiee')));
});

test('droits : le cuisinier et le serveur ne gèrent pas les versions, le chef oui', () => {
  const db = creerBase();
  const brouillon = parStatut(db, 'brouillon');
  const maintenant = new Date().toISOString();
  for (const uid of ['demo-cuisinier', 'demo-serveur', null]) {
    assert.equal(refusCarteDigitale('UPDATE', 'cartes_digitales', { ...brouillon, titre: 'x' }, brouillon, { db, uid, maintenant })?.code, '42501', uid);
    assert.equal(refusCarteDigitale('INSERT', 'carte_digitale_suggestions', { etablissement_id: ETAB, titre: 'x', du: '2026-12-01', au: '2026-12-02' }, null, { db, uid, maintenant })?.code, '42501');
  }
  assert.equal(refusCarteDigitale('UPDATE', 'cartes_digitales', { ...brouillon, titre: 'Carte d\'hiver 2' }, brouillon, { db, uid: 'demo-chef', maintenant }), null);
  assert.equal(refusCarteDigitale('INSERT', 'carte_digitale_etats', { etablissement_id: ETAB }, null, { db, uid: 'demo-patron', maintenant })?.code, '42501', 'état par la fonction seulement');
});

test('gel, suppression, contenu et heure en double', () => {
  const db = creerBase();
  const m = new Date().toISOString();
  const enLigne = parStatut(db, 'publiee');
  const archivee = parStatut(db, 'archivee');
  const programmee = parStatut(db, 'programmee');
  const brouillon = parStatut(db, 'brouillon');
  const ctx = { db, uid: 'demo-chef', maintenant: m };
  assert.equal(refusCarteDigitale('UPDATE', 'cartes_digitales', { ...enLigne, titre: 'Autre' }, enLigne, ctx)?.code, '55000');
  assert.equal(refusCarteDigitale('UPDATE', 'cartes_digitales', { ...archivee, contenu: { volets: [] } }, archivee, ctx)?.code, '55000');
  assert.equal(refusCarteDigitale('DELETE', 'cartes_digitales', null, enLigne, ctx)?.code, '55000');
  assert.equal(refusCarteDigitale('DELETE', 'cartes_digitales', null, programmee, ctx)?.code, '55000', 'déprogrammer d\'abord');
  assert.equal(refusCarteDigitale('DELETE', 'cartes_digitales', null, brouillon, ctx), null);
  assert.equal(refusCarteDigitale('UPDATE', 'cartes_digitales', { ...programmee, titre: 'Encore modifiable' }, programmee, ctx), null);
  const cout = JSON.parse(JSON.stringify(brouillon.contenu));
  cout.volets[0].rubriques[0].articles[0].cout = 4;
  assert.equal(refusCarteDigitale('UPDATE', 'cartes_digitales', { ...brouillon, contenu: cout }, brouillon, ctx)?.code, '23514');
  assert.equal(refusCarteDigitale('UPDATE', 'cartes_digitales', { ...brouillon, mise_en_ligne_le: programmee.mise_en_ligne_le }, brouillon, ctx)?.code, '23505');
});

test('fonctions : publier, déprogrammer, dupliquer, restaurer, poser l\'état', () => {
  const db = creerBase();
  // Horloge qui avance d'une milliseconde à chaque lecture : deux mises en
  // ligne « tout de suite » ne tombent jamais sur le même instant.
  let t = Date.now() - 60000;
  const rpc = creerRpcCarteDigitale({ ErreurRpc, uuid, maintenant: () => new Date(t += 1).toISOString() });
  const chef = contexte(db, 'demo-chef');
  const brouillon = parStatut(db, 'brouillon');
  const programmee = parStatut(db, 'programmee');
  const archivee = parStatut(db, 'archivee');
  const enLigne = parStatut(db, 'publiee');

  assert.throws(() => rpc.carte_digitale_publier(contexte(db, 'demo-cuisinier'), { p_version: brouillon.id }), (e) => e.code === '42501');
  assert.throws(() => rpc.carte_digitale_publier(chef, { p_version: brouillon.id, p_le: '2020-01-01T00:00:00Z' }), /passee/);
  assert.throws(() => rpc.carte_digitale_publier(chef, { p_version: enLigne.id }), /deja en ligne/);
  assert.throws(() => rpc.carte_digitale_publier(chef, { p_version: brouillon.id, p_le: programmee.mise_en_ligne_le }), (e) => e.code === '23505');

  assert.equal(rpc.carte_digitale_deprogrammer(chef, { p_version: programmee.id }).statut, 'brouillon');
  assert.equal(statut(db, programmee.id), 'brouillon');
  assert.throws(() => rpc.carte_digitale_deprogrammer(chef, { p_version: enLigne.id }), /programmee/);

  const r = rpc.carte_digitale_publier(chef, { p_version: brouillon.id });
  assert.equal(r.statut, 'publiee');
  assert.equal(statut(db, enLigne.id), 'archivee');

  const copie = rpc.carte_digitale_dupliquer(chef, { p_version: brouillon.id });
  assert.equal(statut(db, copie), 'brouillon');
  const ligneCopie = db.cartes_digitales.find((v) => v.id === copie);
  assert.equal(ligneCopie.contenu.volets[0].rubriques[0].articles[0].id, brouillon.contenu.volets[0].rubriques[0].articles[0].id);

  assert.throws(() => rpc.carte_digitale_restaurer(chef, { p_version: brouillon.id }), /archivee/);
  const restauree = rpc.carte_digitale_restaurer(chef, { p_version: archivee.id });
  const ligneRestauree = db.cartes_digitales.find((v) => v.id === restauree);
  assert.equal(ligneRestauree.restauree_de, archivee.id);
  assert.equal(statut(db, restauree), 'publiee');
  assert.equal(statut(db, archivee.id), 'archivee', 'l\'archive reste intacte');

  const article = brouillon.contenu.volets[0].rubriques[0].articles[0];
  assert.throws(() => rpc.carte_digitale_poser_etat(contexte(db, 'demo-serveur'), { p_etablissement: ETAB, p_article: article.id, p_plat: article.plat_id, p_epuise: true, p_masque: false }), (e) => e.code === '42501');
  const e = rpc.carte_digitale_poser_etat(contexte(db, 'demo-cuisinier'), { p_etablissement: ETAB, p_article: article.id, p_plat: article.plat_id, p_epuise: true, p_masque: false });
  assert.match(e.epuise_le, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(rpc.carte_digitale_poser_etat(contexte(db, 'demo-cuisinier'), { p_etablissement: ETAB, p_article: article.id, p_plat: article.plat_id, p_epuise: false, p_masque: true }).epuise_le, null);
  // Nul = sans changement (contrat 2a) ; la réponse porte le jour et l'épuisé.
  const cuisinier = contexte(db, 'demo-cuisinier');
  const r2 = rpc.carte_digitale_poser_etat(cuisinier, { p_etablissement: ETAB, p_article: article.id, p_plat: article.plat_id, p_epuise: true, p_masque: null });
  assert.equal(r2.masque, true);
  assert.equal(r2.epuise, true);
  assert.equal(r2.epuise_le, r2.jour);
  assert.equal(rpc.carte_digitale_poser_etat(cuisinier, { p_etablissement: ETAB, p_article: article.id, p_plat: article.plat_id, p_epuise: null, p_masque: false }).epuise, true);
  assert.throws(() => rpc.carte_digitale_poser_etat(cuisinier, { p_etablissement: ETAB, p_article: article.id, p_plat: 'plat-inconnu', p_epuise: true, p_masque: null }), /carte_digitale_plat_inconnu/);
  assert.throws(() => rpc.carte_digitale_publier(chef, { p_version: restauree }), (x) => x.code === '55000' && /^carte_digitale_deja_en_ligne/.test(x.message));
  const copieArchive = rpc.carte_digitale_dupliquer(chef, { p_version: archivee.id });
  assert.equal(db.cartes_digitales.find((v) => v.id === copieArchive).titre, archivee.titre, 'titre repris si p_titre est nul');
});
