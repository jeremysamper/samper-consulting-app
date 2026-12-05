// QA-B3 (plan B1-QA, QA-L-c) : D2, déplacements et remplacements dans le
// bucket `documents`, un test par ligne du tableau du backlog P0-B
// (« Validation finale de B1, tests ajoutés par la revue de P0-B-11 »).
// Opérations réelles du service Storage local, vrais jetons locaux.
//
// Ligne 4 (déplacement vers un chemin référencé dont le fichier manque) :
// l'attendu « refusé » ne tient pas. Le test fige le comportement présent et
// l'annonce (constat QALC-1, point d'arrêt de QA-B3 : correctif par une
// opération serveur, avec P0-B-23, décision du Lead). Ligne 9 : risque
// documenté, figé de même.
//
// Base locale seulement. Fichiers, lignes et comptes d'essai marqués, retirés
// à la fin ; après chaque refus, objet, contenu et ligne sont relus.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connecter, testComportement as test } from './outils.mjs';
import { atelierDocuments, A, B, PDF, AUTRE, TYPE } from './atelier-documents.mjs';

const at = atelierDocuments('essai-qab3');
const { nom, existe, ligne, contenu, lit, dossier, ligneSeule, fichierSuivi, compteEssai, droits } = at;
const c = {};

before(async () => {
  for (const cle of ['consultant', 'patron_alpha', 'cuisinier_alpha']) c[cle] = await connecter(cle);
});
after(() => at.nettoyer());

const s = (cle) => c[cle].storage.from('documents');

test('QA-B3, D2 ligne 1, remplacement au même chemin : permis au patron et au consultant (droit Modifier), refusé au cuisinier ; contenu relu', async () => {
  const { chemin } = await fichierSuivi();
  assert.ok((await s('cuisinier_alpha').update(chemin, AUTRE, TYPE)).error, 'cuisinier : refusé');
  assert.deepEqual(await contenu(chemin), PDF);
  assert.equal((await s('patron_alpha').update(chemin, AUTRE, TYPE)).error, null, 'patron : permis');
  assert.deepEqual(await contenu(chemin), AUTRE);
  assert.equal((await s('consultant').update(chemin, PDF, TYPE)).error, null, 'consultant : permis');
  assert.deepEqual(await contenu(chemin), PDF);
});

test('QA-B3, D2 ligne 2, déplacement vers un chemin libre : refusé (patron et consultant), objet et ligne inchangés', async () => {
  const { doc, chemin } = await fichierSuivi();
  for (const cle of ['patron_alpha', 'consultant']) {
    const libre = `${A}/${nom('libre')}.pdf`;
    assert.ok((await s(cle).move(chemin, libre)).error, `${cle} : refusé`);
    assert.equal(existe(libre), false);
  }
  assert.ok(existe(chemin));
  assert.equal(ligne(doc), `${A}|-|${chemin}`);
});

test('QA-B3, D2 ligne 3, déplacement vers un chemin occupé : refusé, aucun écrasement, les deux contenus relus', async () => {
  const src = await fichierSuivi();
  const dest = await fichierSuivi();
  assert.equal((await s('patron_alpha').update(dest.chemin, AUTRE, TYPE)).error, null);
  for (const cle of ['patron_alpha', 'consultant']) {
    const r = await s(cle).move(src.chemin, dest.chemin);
    assert.ok(r.error, `${cle} : refusé`);
  }
  assert.deepEqual(await contenu(src.chemin), PDF, 'source intacte');
  assert.deepEqual(await contenu(dest.chemin), AUTRE, 'destination non écrasée');
});

test('QA-B3, D2 ligne 4, constat QALC-1 (point d\'arrêt) : déplacement vers un chemin référencé dont le fichier manque ACCEPTÉ pour le patron ; la ligne source pointe ensuite vers un fichier absent (attendu du backlog : refusé)', async () => {
  const src = await fichierSuivi();
  const dest = `${A}/${nom('reference')}.pdf`;
  const autre = ligneSeule(dest);
  assert.equal(existe(dest), false, 'la ligne référence un fichier absent');
  const r = await s('patron_alpha').move(src.chemin, dest);
  assert.equal(r.error, null, 'constat figé : le déplacement passe (WITH CHECK « destination » : tout chemin suivi par une ligne de la maison)');
  assert.equal(existe(src.chemin), false, 'la source a disparu');
  assert.equal(existe(dest), true, 'le fichier est sous le chemin de l\'autre ligne');
  assert.equal(ligne(src.doc), `${A}|-|${src.chemin}`, 'la ligne d\'origine pointe vers un fichier absent');
  assert.equal(ligne(autre), `${A}|-|${dest}`);
  assert.deepEqual(await contenu(dest), PDF);
  assert.ok((await s('cuisinier_alpha').move(dest, src.chemin)).error, 'sans le droit Modifier, refusé');
});

test('QA-B3, D2 ligne 5, déplacement entre deux maisons accessibles au consultant : refusé vers un chemin libre, dans les deux sens (déjà couvert par documents.test.mjs, gardé) ; constat QALC-1 : ACCEPTÉ vers un chemin référencé de l\'autre maison dont le fichier manque, le fichier d\'Alpha passe dans Bêta', async () => {
  const a = await fichierSuivi(A);
  const b = await fichierSuivi(B);
  assert.ok((await s('consultant').move(a.chemin, `${B}/${nom('vers-beta')}.pdf`)).error);
  assert.ok((await s('consultant').move(b.chemin, `${A}/${nom('vers-alpha')}.pdf`)).error);
  assert.ok(existe(a.chemin) && existe(b.chemin));
  const versRef = `${B}/${nom('ref-beta')}.pdf`;
  const ligneBeta = ligneSeule(versRef, B);
  const r = await s('consultant').move(a.chemin, versRef);
  assert.equal(r.error, null, 'constat figé : même cause que la ligne 4, la destination n\'est contrôlée que par l\'existence d\'une ligne de sa maison');
  assert.ok(!existe(a.chemin) && existe(versRef), 'le fichier d\'Alpha est sous un chemin de Bêta');
  assert.equal(ligne(a.doc), `${A}|-|${a.chemin}`, 'la ligne d\'Alpha pointe vers un fichier absent');
  assert.equal(ligne(ligneBeta), `${B}|-|${versRef}`);
  assert.ok((await s('patron_alpha').move(versRef, a.chemin)).error, 'le patron d\'Alpha, sans accès à Bêta, ne le ramène pas');
});

test('QA-B3, D2 ligne 6, documents.storage_path modifié puis déplacement : la réécriture du chemin est refusée (42501 DOCUMENTS_FICHIER_NON_RATTACHABLE), le déplacement qui suivrait aussi ; aucun contournement', async () => {
  const { doc, chemin } = await fichierSuivi();
  const cible = `${A}/${nom('cible')}.pdf`;
  const maj = await c.patron_alpha.from('documents').update({ storage_path: cible }).eq('id', doc).select('id');
  assert.equal(maj.error?.code, '42501', JSON.stringify(maj.error));
  assert.equal(maj.error?.details, 'DOCUMENTS_FICHIER_NON_RATTACHABLE');
  assert.equal(ligne(doc), `${A}|-|${chemin}`);
  assert.ok((await s('patron_alpha').move(chemin, cible)).error, 'la cible reste un chemin libre : déplacement refusé');
  const ins = await c.patron_alpha.from('documents').insert({ id: nom('ligne'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: cible });
  assert.equal(ins.error?.details, 'DOCUMENTS_FICHIER_NON_RATTACHABLE', 'une ligne neuve vers un chemin libre non déposé est refusée aussi');
  assert.ok(existe(chemin) && !existe(cible));
});

test('QA-B3, D2 ligne 7, deux lignes pour le même fichier : un compte ne crée pas la seconde (DOCUMENTS_FICHIER_NON_RATTACHABLE) ; posées par le rôle de service, la plus fermée l\'emporte (lecture, remplacement et suppression suivent la ligne réservée)', async () => {
  const { chemin } = await fichierSuivi();
  const ins = await c.patron_alpha.from('documents').insert({ id: nom('seconde'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: chemin });
  assert.equal(ins.error?.details, 'DOCUMENTS_FICHIER_NON_RATTACHABLE', JSON.stringify(ins.error));
  const gere = await compteEssai('gere-l7', 'cuisinier', [A], { 'manage:documents': true });
  assert.ok(await lit(gere.client, chemin), 'une seule ligne visible : le gestionnaire lit');
  ligneSeule(chemin, A, dossier(A, ['patron']));
  assert.equal(await lit(c.cuisinier_alpha, chemin), null, 'cuisinier : seconde ligne réservée, plus de lecture');
  assert.equal(await lit(gere.client, chemin), null, 'gestionnaire hors de la direction : plus de lecture');
  assert.ok((await gere.client.storage.from('documents').update(chemin, AUTRE, TYPE)).error, 'ni remplacement');
  assert.equal(((await gere.client.storage.from('documents').remove([chemin])).data || []).length, 0, 'ni suppression');
  assert.ok(await lit(c.patron_alpha, chemin), 'le patron, qui voit les deux lignes, lit');
  assert.deepEqual(await contenu(chemin), PDF);
});

test('QA-B3, D2 ligne 8, copie vers un dossier réservé : les droits de la destination sont vérifiés (gestionnaire hors direction refusé vers un chemin réservé, permis vers un chemin libre ; patron permis)', async () => {
  const gere = await compteEssai('gere-l8', 'cuisinier', [A], { 'manage:documents': true });
  const { chemin } = await fichierSuivi();
  const reserve = `${A}/${nom('reserve')}.pdf`;
  ligneSeule(reserve, A, dossier(A, ['patron']));
  const g = gere.client.storage.from('documents');
  const r1 = await g.copy(chemin, reserve);
  assert.match(r1.error?.message || '', /row-level security/, JSON.stringify(r1.error));
  assert.equal(existe(reserve), false);
  const libre = `${A}/${nom('libre')}.pdf`;
  assert.equal((await g.copy(chemin, libre)).error, null, 'vers un chemin libre de la maison : copie permise (dépôt d\'un fichier non suivi)');
  assert.ok(existe(libre));
  assert.ok((await s('cuisinier_alpha').copy(chemin, `${A}/${nom('c')}.pdf`)).error, 'sans le droit Modifier : refusé');
  assert.equal((await s('patron_alpha').copy(chemin, reserve)).error, null, 'le patron voit le dossier réservé : permis');
  assert.deepEqual(await contenu(reserve), PDF);
});

test('QA-B3, D2 ligne 9, lien d\'envoi signé émis avant un retrait de droits : risque documenté, l\'envoi passe après le retrait (objet au nom du compte, qui ne le relit plus)', async () => {
  const gere = await compteEssai('gere-l9', 'cuisinier', [A], { 'manage:documents': true });
  const chemin = `${A}/${nom('signe')}.pdf`;
  const lien = await gere.client.storage.from('documents').createSignedUploadUrl(chemin);
  assert.equal(lien.error, null, 'lien d\'envoi émis avec le droit');
  droits(gere.id, { 'manage:documents': false });
  assert.ok((await gere.client.storage.from('documents').createSignedUploadUrl(`${A}/${nom('apres')}.pdf`)).error, 'un nouveau lien est refusé après le retrait');
  const envoi = await gere.client.storage.from('documents').uploadToSignedUrl(chemin, lien.data.token, PDF, TYPE);
  assert.equal(envoi.error, null, 'constat figé : le lien émis avant le retrait reste utilisable jusqu\'à son expiration');
  assert.equal(at.proprietaire(chemin), gere.id);
  assert.equal(await lit(gere.client, chemin), null, 'sans le droit, le compte ne relit pas ce qu\'il vient d\'envoyer');
});
