// Règles du stockage sur la base locale (lot P0-A.1, ticket 01), avec de vrais
// jetons du serveur d'authentification local et le vrai service Storage.
//
// Chaque test vérifie l'état effectif reconstitué (migration
// 20261202050000_stockage_politiques.sql, identique au relevé de production,
// rangée après le snapshot depuis P0-B-11), puis corrigé par les migrations de
// l'application inscrites au manifeste (P0-B-11 : écriture du bucket
// documents) : ce qui doit passer passe, ce qui doit être refusé l'est. Une
// règle trop large non encore corrigée porte « état effectif » et l'écart est
// écrit dans le rapport P0-A.1 pour P0-B.
//
// Les fichiers d'essai sont posés sous un préfixe propre à chaque passage et
// retirés à la fin par le rôle de service local.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connecter, clientAnonyme, clientService, persona, psql, sqlTexte } from './outils.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const ESSAI = `essai-p0a1-${Date.now()}`;
const c = {};
let service;
const poses = []; // [bucket, chemin] à retirer à la fin

const PDF = Buffer.from('%PDF-1.4\n% fichier d\'essai P0-A.1, aucun contenu réel\n%%EOF\n');
const WEBP = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 essai P0-A.1', 'latin1');
const AUDIO = Buffer.from('\u001aEß£ essai P0-A.1 webm', 'latin1');

const uuid = () => crypto.randomUUID();
const existe = (bucket, nom) => psql(`select count(*) from storage.objects where bucket_id = ${sqlTexte(bucket)} and name = ${sqlTexte(nom)};`) === '1';

async function poser(client, bucket, chemin, corps, type, options = {}) {
  const r = await client.storage.from(bucket).upload(chemin, corps, { contentType: type, upsert: false, ...options });
  if (!r.error) poses.push([bucket, r.data?.path ?? chemin]);
  return r;
}

async function telecharger(client, bucket, chemin) {
  const { data, error } = await client.storage.from(bucket).download(chemin);
  return { ok: !error && data != null, error, texte: data ? Buffer.from(await data.arrayBuffer()) : null };
}

async function lister(client, bucket, dossier) {
  const { data, error } = await client.storage.from(bucket).list(dossier, { limit: 1000 });
  return { noms: (data || []).map((o) => o.name), error };
}

/** Ligne de public.documents enregistrée par le patron après son dépôt, comme uploadFile (P0-B-23 : un fichier sans ligne est fermé). */
async function suivre(chemin) {
  const id = `${ESSAI}-${chemin.slice(chemin.lastIndexOf('-') + 1)}`;
  const { error } = await c.patron_alpha.from('documents').insert({ id, etablissement_id: A, type: 'file', nom: 'essai.pdf', storage_path: chemin, mime_type: 'application/pdf' });
  assert.equal(error, null, `ligne du document : ${error?.message}`);
}

async function retirer(client, bucket, chemin) {
  const { data, error } = await client.storage.from(bucket).remove([chemin]);
  return { retires: (data || []).length, error };
}

before(async () => {
  for (const cle of ['consultant', 'patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha', 'desactive_alpha', 'patron_beta', 'cuisinier_beta', 'sans_etablissement']) {
    c[cle] = await connecter(cle);
  }
  c.anonyme = clientAnonyme();
  service = clientService();
});

after(async () => {
  for (const [bucket, chemin] of poses) await service.storage.from(bucket).remove([chemin]);
  psql(`delete from public.private_messages where audio_path like ${sqlTexte(`%${ESSAI}%`)} or message = ${sqlTexte(ESSAI)};
        delete from public.documents where id like ${sqlTexte(`${ESSAI}%`)};
        delete from public.site_editeurs where email = 'consultant@samper.test';
        do $$ begin if to_regclass('public.documents_fichiers_retires') is not null then delete from public.documents_fichiers_retires where storage_path like ${sqlTexte(`%${ESSAI}%`)}; end if; end $$;`);
  const restes = psql(`select count(*) from storage.objects where name like ${sqlTexte(`%${ESSAI}%`)};`);
  assert.equal(restes, '0', 'aucun fichier d\'essai ne reste dans le stockage local');
});

// controles-photos : bucket privé de H13 (20261204_hotel_h13_controles,
// origin/main, en production le 04.12.2026), reconstitué à l'étape 0 de QA-P.
test('buckets : mêmes noms et même visibilité que la production', () => {
  const lignes = psql(`select string_agg(id || ':' || public, ',' order by id) from storage.buckets;`);
  assert.equal(lignes, 'controles-photos:false,documents:false,haccp-photos:true,messages-vocaux:false,recette-photos:true,site-medias:true');
});

// ── documents (privé) ────────────────────────────────────────────────────────

test('documents : la maison dépose, lit, liste et télécharge ses fichiers', async () => {
  const chemin = `${A}/${ESSAI}-facture.pdf`;
  assert.equal((await poser(c.patron_alpha, 'documents', chemin, PDF, 'application/pdf')).error, null, 'dépôt du patron');
  assert.equal((await telecharger(c.cuisinier_alpha, 'documents', chemin)).ok, false, 'sans ligne (dépôt en cours), le fichier reste fermé à la maison (P0-B-23)');
  await suivre(chemin);
  const lu = await telecharger(c.cuisinier_alpha, 'documents', chemin);
  assert.ok(lu.ok, `un collègue de la maison télécharge (${lu.error?.message})`);
  assert.deepEqual(lu.texte, PDF, 'contenu identique');
  assert.ok((await lister(c.cuisinier_alpha, 'documents', A)).noms.includes(`${ESSAI}-facture.pdf`), 'listé pour la maison');
  assert.ok((await telecharger(c.consultant, 'documents', chemin)).ok, 'le consultant des deux maisons lit');
});

test('documents : une autre maison, un anonyme, un compte désactivé ou sans maison n\'y accèdent pas', async () => {
  const chemin = `${A}/${ESSAI}-confidentiel.pdf`;
  assert.equal((await poser(c.patron_alpha, 'documents', chemin, PDF, 'application/pdf')).error, null);
  for (const cle of ['patron_beta', 'cuisinier_beta', 'anonyme', 'desactive_alpha', 'sans_etablissement']) {
    assert.equal((await telecharger(c[cle], 'documents', chemin)).ok, false, `${cle} : téléchargement refusé`);
    assert.ok(!(await lister(c[cle], 'documents', A)).noms.includes(`${ESSAI}-confidentiel.pdf`), `${cle} : rien listé`);
    const signe = await c[cle].storage.from('documents').createSignedUrl(chemin, 60);
    assert.ok(signe.error, `${cle} : lien signé refusé`);
  }
  const publique = await fetch(c.anonyme.storage.from('documents').getPublicUrl(chemin).data.publicUrl);
  assert.ok(publique.status >= 400, `adresse publique d'un bucket privé refusée (${publique.status})`);
});

test('documents : dépôt, remplacement et suppression dans l\'autre maison refusés', async () => {
  const chemin = `${A}/${ESSAI}-cible.pdf`;
  assert.equal((await poser(c.patron_alpha, 'documents', chemin, PDF, 'application/pdf')).error, null);
  const intrus = await poser(c.patron_beta, 'documents', `${A}/${ESSAI}-intrus.pdf`, PDF, 'application/pdf');
  assert.ok(intrus.error, 'Bêta ne dépose pas chez Alpha');
  const remplace = await c.patron_beta.storage.from('documents').update(chemin, Buffer.from('%PDF-1.4 remplacé'), { contentType: 'application/pdf' });
  assert.ok(remplace.error, 'Bêta ne remplace pas un fichier d\'Alpha');
  assert.equal((await retirer(c.patron_beta, 'documents', chemin)).retires, 0, 'Bêta ne supprime rien');
  for (const cle of ['anonyme', 'desactive_alpha']) {
    assert.ok((await poser(c[cle], 'documents', `${A}/${ESSAI}-${cle}.pdf`, PDF, 'application/pdf')).error, `${cle} : dépôt refusé`);
    assert.equal((await retirer(c[cle], 'documents', chemin)).retires, 0, `${cle} : suppression sans effet`);
  }
  assert.ok(existe('documents', chemin), 'le fichier d\'Alpha est intact');
  assert.deepEqual((await telecharger(c.patron_alpha, 'documents', chemin)).texte, PDF, 'contenu intact');
});

// Lot P0-B-11 (migration 20261203_documents_ecriture_droits.sql) : l'ancien
// test « état effectif » (tout rôle de la maison remplaçait et supprimait un
// fichier visible) s'est inversé, et le todo P0-B qui décrivait l'état attendu
// est devenu ce vrai test. Matrice complète : documents.test.mjs.
test('documents : un serveur ne remplace pas et un cuisinier ne supprime pas un document de la maison (P0-B-11)', async () => {
  const chemin = `${A}/${ESSAI}-equipe.pdf`;
  assert.equal((await poser(c.patron_alpha, 'documents', chemin, PDF, 'application/pdf')).error, null);
  const remplace = await c.serveur_alpha.storage.from('documents').update(chemin, Buffer.from('%PDF-1.4 remplacé par un serveur'), { contentType: 'application/pdf' });
  assert.ok(remplace.error, 'un serveur ne remplace pas le document');
  assert.equal((await retirer(c.cuisinier_alpha, 'documents', chemin)).retires, 0, 'un cuisinier ne supprime pas le document');
  assert.ok(existe('documents', chemin), 'le fichier est toujours là');
  assert.deepEqual((await telecharger(c.patron_alpha, 'documents', chemin)).texte, PDF, 'contenu intact');
});

test('documents : un fichier d\'un dossier réservé à la direction ne se lit, ne se signe ni ne se supprime par l\'équipe', async () => {
  const dossier = `${ESSAI}-dossier`;
  const doc = `${ESSAI}-doc`;
  const chemin = `${A}/${ESSAI}-reserve.pdf`;
  assert.equal((await poser(c.patron_alpha, 'documents', chemin, PDF, 'application/pdf')).error, null);
  psql(`insert into public.documents (id, etablissement_id, parent_id, type, nom, roles_visibles) values (${sqlTexte(dossier)}, ${sqlTexte(A)}, null, 'folder', 'Direction (essai)', '{}');
        insert into public.documents (id, etablissement_id, parent_id, type, nom, storage_path, mime_type) values (${sqlTexte(doc)}, ${sqlTexte(A)}, ${sqlTexte(dossier)}, 'file', 'réservé.pdf', ${sqlTexte(chemin)}, 'application/pdf');`);
  for (const cle of ['cuisinier_alpha', 'serveur_alpha', 'resp_cuisine_alpha']) {
    assert.equal((await telecharger(c[cle], 'documents', chemin)).ok, false, `${cle} : lecture refusée`);
    assert.ok((await c[cle].storage.from('documents').createSignedUrl(chemin, 60)).error, `${cle} : lien signé refusé`);
    assert.equal((await retirer(c[cle], 'documents', chemin)).retires, 0, `${cle} : suppression refusée`);
  }
  assert.ok((await telecharger(c.patron_alpha, 'documents', chemin)).ok, 'le patron lit');
  assert.ok((await telecharger(c.consultant, 'documents', chemin)).ok, 'le consultant lit');
  assert.ok(existe('documents', chemin));
});

test('documents : lien signé valable, puis refusé une fois expiré ou modifié', async () => {
  const chemin = `${A}/${ESSAI}-signe.pdf`;
  const autre = `${A}/${ESSAI}-autre.pdf`;
  assert.equal((await poser(c.patron_alpha, 'documents', chemin, PDF, 'application/pdf')).error, null);
  assert.equal((await poser(c.patron_alpha, 'documents', autre, Buffer.from('%PDF-1.4 autre'), 'application/pdf')).error, null);
  await suivre(chemin);
  await suivre(autre);

  const long = await c.cuisinier_alpha.storage.from('documents').createSignedUrl(chemin, 60);
  assert.equal(long.error, null);
  const r = await fetch(long.data.signedUrl);
  assert.equal(r.status, 200, 'lien valable lu sans session');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), PDF);

  const vers = new URL(long.data.signedUrl);
  vers.pathname = vers.pathname.replace(`${ESSAI}-signe.pdf`, `${ESSAI}-autre.pdf`);
  assert.ok((await fetch(vers)).status >= 400, 'le jeton d\'un fichier n\'ouvre pas un autre fichier');
  const abime = new URL(long.data.signedUrl);
  abime.searchParams.set('token', abime.searchParams.get('token').slice(0, -4) + 'AAAA');
  assert.ok((await fetch(abime)).status >= 400, 'jeton modifié refusé');

  const court = await c.cuisinier_alpha.storage.from('documents').createSignedUrl(chemin, 1);
  assert.equal(court.error, null);
  await new Promise((ok) => setTimeout(ok, 2500));
  const expire = await fetch(court.data.signedUrl);
  assert.ok(expire.status >= 400, `lien expiré refusé (${expire.status})`);
  assert.match(await expire.text(), /expired|exp/i, 'motif : expiration');
});

test('documents : un chemin manipulé ne sort pas du dossier de la maison', async (t) => {
  const tentatives = [
    `${A}/../${B}/${ESSAI}-remonte.pdf`,
    `${A}/%2e%2e/${B}/${ESSAI}-encode.pdf`,
    `${A}/..%2f${B}/${ESSAI}-encode2.pdf`,
    `/${B}/${ESSAI}-racine.pdf`,
    `${B}%2f${ESSAI}-slash.pdf`,
    `./${B}/${ESSAI}-point.pdf`,
    `${A}\\..\\${B}\\${ESSAI}-antislash.pdf`,
  ];
  const constats = [];
  for (const chemin of tentatives) {
    const r = await poser(c.patron_alpha, 'documents', chemin, PDF, 'application/pdf');
    constats.push(`${chemin} -> ${r.error ? `refusé (${r.error.message})` : `posé sous ${r.data.path}`}`);
  }
  t.diagnostic(constats.join(' | '));
  const chezBeta = psql(`select count(*) from storage.objects where bucket_id = 'documents' and split_part(name, '/', 1) = ${sqlTexte(B)} and name like ${sqlTexte(`%${ESSAI}%`)};`);
  assert.equal(chezBeta, '0', `aucun fichier posé dans le dossier de Bêta :\n  ${constats.join('\n  ')}`);
  const listeBeta = await lister(c.patron_beta, 'documents', B);
  assert.ok(!listeBeta.noms.some((n) => n.includes(ESSAI)), 'Bêta ne voit aucun fichier d\'essai');
  const horsMaison = psql(`select count(*) from storage.objects where bucket_id = 'documents' and name like ${sqlTexte(`%${ESSAI}%`)} and split_part(name, '/', 1) <> ${sqlTexte(A)};`);
  assert.equal(horsMaison, '0', `tout ce qui a été posé reste sous ${A}/ :\n  ${constats.join('\n  ')}`);
});

test('documents : un type de fichier hors liste est refusé par le bucket', async () => {
  const r = await poser(c.patron_alpha, 'documents', `${A}/${ESSAI}-script.html`, Buffer.from('<script>alert(1)</script>'), 'text/html');
  assert.ok(r.error, 'text/html refusé');
});

// ── messages-vocaux (privé) ──────────────────────────────────────────────────

test('messages vocaux : dépôt dans son seul dossier, nom bien formé, compte actif', async () => {
  const moi = persona('serveur_alpha').id;
  const bon = `${moi}/${uuid()}.webm`;
  assert.equal((await poser(c.serveur_alpha, 'messages-vocaux', bon, AUDIO, 'audio/webm')).error, null, 'dépôt dans son dossier');
  assert.ok((await poser(c.serveur_alpha, 'messages-vocaux', `${persona('cuisinier_alpha').id}/${uuid()}.webm`, AUDIO, 'audio/webm')).error, 'pas dans le dossier d\'un autre');
  assert.ok((await poser(c.serveur_alpha, 'messages-vocaux', `${moi}/${ESSAI}.webm`, AUDIO, 'audio/webm')).error, 'nom mal formé refusé');
  assert.ok((await poser(c.serveur_alpha, 'messages-vocaux', `${moi}/../${persona('cuisinier_alpha').id}/${uuid()}.webm`, AUDIO, 'audio/webm')).error, 'chemin manipulé refusé');
  assert.ok((await poser(c.desactive_alpha, 'messages-vocaux', `${persona('desactive_alpha').id}/${uuid()}.webm`, AUDIO, 'audio/webm')).error, 'compte désactivé : dépôt refusé');
  assert.ok((await poser(c.anonyme, 'messages-vocaux', `${moi}/${uuid()}.webm`, AUDIO, 'audio/webm')).error, 'anonyme : dépôt refusé');
  const gros = Buffer.alloc(3145728 + 1024, 1);
  assert.ok((await poser(c.serveur_alpha, 'messages-vocaux', `${moi}/${uuid()}.webm`, gros, 'audio/webm')).error, 'plafond de 3 Mio refusé au-delà');
  assert.ok((await poser(c.serveur_alpha, 'messages-vocaux', `${moi}/${uuid()}.webm`, AUDIO, 'video/mp4')).error, 'type hors liste refusé');
});

test('messages vocaux : lu par l\'auteur et les participants seulement, jamais remplacé, supprimé par l\'auteur', async () => {
  const auteur = persona('serveur_alpha').id;
  const destinataire = persona('cuisinier_alpha').id;
  const chemin = `${auteur}/${uuid()}.webm`;
  assert.equal((await poser(c.serveur_alpha, 'messages-vocaux', chemin, AUDIO, 'audio/webm')).error, null);
  assert.equal((await telecharger(c.cuisinier_alpha, 'messages-vocaux', chemin)).ok, false, 'avant le message : le destinataire ne lit pas');
  psql(`insert into public.private_messages (sender_id, recipient_id, message, audio_path, audio_duree_s) values (${sqlTexte(auteur)}, ${sqlTexte(destinataire)}, ${sqlTexte(ESSAI)}, ${sqlTexte(chemin)}, 3);`);
  assert.ok((await telecharger(c.serveur_alpha, 'messages-vocaux', chemin)).ok, 'l\'auteur lit');
  assert.ok((await telecharger(c.cuisinier_alpha, 'messages-vocaux', chemin)).ok, 'le destinataire lit');
  for (const cle of ['patron_alpha', 'consultant', 'patron_beta', 'anonyme']) {
    assert.equal((await telecharger(c[cle], 'messages-vocaux', chemin)).ok, false, `${cle} : aucun passe-droit`);
  }
  const ecrase = await c.serveur_alpha.storage.from('messages-vocaux').update(chemin, AUDIO, { contentType: 'audio/webm' });
  assert.ok(ecrase.error, 'aucun remplacement, même par l\'auteur');
  assert.equal((await retirer(c.cuisinier_alpha, 'messages-vocaux', chemin)).retires, 0, 'le destinataire ne supprime pas');
  assert.equal((await retirer(c.serveur_alpha, 'messages-vocaux', chemin)).retires, 1, 'l\'auteur supprime');
});

// ── recette-photos et haccp-photos (publics) ─────────────────────────────────

test('photos de recettes : écriture par la maison, lecture par l\'adresse publique, aucune liste', async () => {
  const chemin = `${A}/${ESSAI}-plat.webp`;
  assert.equal((await poser(c.cuisinier_alpha, 'recette-photos', chemin, WEBP, 'image/webp')).error, null, 'la maison dépose');
  assert.ok((await poser(c.patron_beta, 'recette-photos', `${A}/${ESSAI}-intrus.webp`, WEBP, 'image/webp')).error, 'Bêta ne dépose pas chez Alpha');
  assert.ok((await poser(c.anonyme, 'recette-photos', `${A}/${ESSAI}-anonyme.webp`, WEBP, 'image/webp')).error, 'anonyme : dépôt refusé');
  assert.equal((await retirer(c.patron_beta, 'recette-photos', chemin)).retires, 0, 'Bêta ne supprime pas');
  const publique = await fetch(c.anonyme.storage.from('recette-photos').getPublicUrl(chemin).data.publicUrl);
  assert.equal(publique.status, 200, 'lecture publique par l\'adresse (bucket public, voulu)');
  for (const cle of ['anonyme', 'patron_alpha']) {
    assert.ok(!(await lister(c[cle], 'recette-photos', A)).noms.includes(`${ESSAI}-plat.webp`), `${cle} : aucune liste (pas de policy de lecture, voulu)`);
  }
  assert.ok((await poser(c.patron_alpha, 'recette-photos', `${A}/${ESSAI}-doc.pdf`, PDF, 'application/pdf')).error, 'PDF refusé par le bucket');
});

test('photos HACCP : aucun dépôt par un compte, dépôt par le rôle de service, lecture publique', async () => {
  const chemin = `${A}/${ESSAI}-releve.webp`;
  assert.ok((await poser(c.patron_alpha, 'haccp-photos', chemin, WEBP, 'image/webp')).error, 'un compte ne dépose pas (Edge Function seulement)');
  assert.equal((await poser(service, 'haccp-photos', chemin, WEBP, 'image/webp')).error, null, 'le rôle de service dépose');
  const publique = await fetch(c.anonyme.storage.from('haccp-photos').getPublicUrl(chemin).data.publicUrl);
  assert.equal(publique.status, 200, 'lecture publique par l\'adresse');
  assert.equal((await retirer(c.patron_alpha, 'haccp-photos', chemin)).retires, 0, 'un compte ne supprime pas');
  assert.ok(!(await lister(c.patron_alpha, 'haccp-photos', A)).noms.length, 'aucune liste');
});

test('médias du site : réservés aux éditeurs du site', async () => {
  const chemin = `${ESSAI}-visuel.webp`;
  assert.ok((await poser(c.consultant, 'site-medias', chemin, WEBP, 'image/webp')).error, 'un compte de l\'app non éditeur ne dépose pas');
  psql(`insert into public.site_editeurs (email) values ('consultant@samper.test') on conflict do nothing;`);
  assert.equal((await poser(c.consultant, 'site-medias', chemin, WEBP, 'image/webp')).error, null, 'un éditeur dépose');
  assert.ok((await lister(c.consultant, 'site-medias', '')).noms.includes(chemin), 'un éditeur liste');
  assert.ok(!(await lister(c.patron_alpha, 'site-medias', '')).noms.includes(chemin), 'un non-éditeur ne liste pas');
  const publique = await fetch(c.anonyme.storage.from('site-medias').getPublicUrl(chemin).data.publicUrl);
  assert.equal(publique.status, 200, 'lecture publique par l\'adresse');
});
