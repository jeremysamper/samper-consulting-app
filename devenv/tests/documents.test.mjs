// Intégrité de l'accès aux documents (lot P0-B-11, 03.12.2026) : lire un
// document ne donne pas le droit de le remplacer, de le déplacer ni de le
// supprimer, ni dans le bucket `documents` ni dans la table public.documents ;
// les pièces d'achat gardent le flux de l'Inventaire.
//
// Migration installée dans la base locale :
//   supabase/migrations/20261203_documents_ecriture_droits.sql
//
// Base locale seulement. Essais par l'API avec de vrais jetons locaux et le
// vrai service Storage, sur des fichiers, des lignes et des comptes d'essai
// marqués (MARQUE), retirés à la fin. Après chaque refus, l'état réel est relu
// (objet, contenu, ligne) : une réponse vide de l'API n'est pas une écriture
// refusée. Les droits personnalisés se règlent sur des comptes d'essai, jamais
// sur les personas, que d'autres fichiers de test relèvent en même temps ; le
// droit d'un rôle (table permissions) s'essaie dans une transaction annulée.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { connecter, clientAnonyme, clientService, persona, psql, sqlTexte, testComportement as test, testSchema } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const MARQUE = `essai-p0b11-${Date.now().toString(36)}`;
const L = sqlTexte;
const id = (cle) => persona(cle).id;
const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const MIGRATION = fichier('20261203_documents_ecriture_droits.sql');
const RETOUR = fichier('20261203_documents_ecriture_droits.rollback.sql');
const PDF = Buffer.from('%PDF-1.4\n% fichier d\'essai P0-B-11, aucun contenu réel\n%%EOF\n');
const AUTRE = Buffer.from('%PDF-1.4\n% remplacement d\'essai P0-B-11\n%%EOF\n');
const TYPE = { contentType: 'application/pdf' };
const c = {};
const comptes = []; // comptes d'essai (Auth et profil), retirés à la fin
let service;
let n = 0;
const nom = (s) => `${MARQUE}-${s}-${(n += 1)}`;

const existe = (chemin) => psql(`select count(*) from storage.objects where bucket_id = 'documents' and name = ${L(chemin)};`) === '1';
const ligne = (doc) => psql(`select coalesce((select etablissement_id || '|' || coalesce(parent_id, '-') || '|' || nom || '|' || coalesce(storage_path, '-') from public.documents where id = ${L(doc)}), 'absente');`);

async function contenu(chemin) {
  const { data, error } = await service.storage.from('documents').download(chemin);
  return error ? null : Buffer.from(await data.arrayBuffer());
}

async function poser(client, chemin, corps = PDF, options = {}) {
  return client.storage.from('documents').upload(chemin, corps, { ...TYPE, upsert: false, ...options });
}

async function retirer(client, chemin) {
  const { data, error } = await client.storage.from('documents').remove([chemin]);
  return { retires: (data || []).length, error };
}

/** Fichier suivi (objet et ligne de public.documents), posé par le rôle de service. */
async function fichierSuivi(etab = A, { parent = null } = {}) {
  const doc = nom('doc');
  const chemin = `${etab}/${doc}.pdf`;
  const r = await service.storage.from('documents').upload(chemin, PDF, TYPE);
  assert.equal(r.error, null, `dépôt d'essai : ${r.error?.message}`);
  psql(`insert into public.documents (id, etablissement_id, parent_id, type, nom, storage_path, mime_type)
    values (${L(doc)}, ${L(etab)}, ${L(parent)}, 'file', 'essai.pdf', ${L(chemin)}, 'application/pdf');`);
  return { doc, chemin };
}

function dossier(etab = A, roles = null) {
  const d = nom('dossier');
  psql(`insert into public.documents (id, etablissement_id, type, nom, roles_visibles)
    values (${L(d)}, ${L(etab)}, 'folder', 'Dossier d''essai', ${roles === null ? 'null' : `array[${roles.map(L).join(',')}]::text[]`});`);
  return d;
}

/** Document d'achat enregistré, posé par le rôle de service. */
function documentAchat(etab = A, { regle = false } = {}) {
  const d = nom('achat');
  psql(`insert into public.achats_documents (id, etablissement_id, numero, regle_le)
    values (${L(d)}, ${L(etab)}, ${L(MARQUE)}, ${regle ? 'current_date' : 'null'});`);
  return d;
}

/** Compte d'essai : compte Auth local, profil, droits personnalisés éventuels, session ouverte. */
async function compteEssai(libelle, role, etabs, perms = null) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${etabs.map(L).join(',')}]::text[], true);`);
  if (perms) droits(uid, perms);
  const client = clientAnonyme();
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, client };
}

const droits = (uid, perms) => psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(uid)}, ${L(JSON.stringify(perms))}::jsonb)
  on conflict (user_id) do update set perms = excluded.perms;`);

before(async () => {
  service = clientService();
  for (const cle of ['consultant', 'patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha', 'desactive_alpha', 'patron_beta']) c[cle] = await connecter(cle);
  c.anonyme = clientAnonyme();
});

after(async () => {
  const objets = psql(`select coalesce(string_agg(name, '|'), '') from storage.objects where bucket_id = 'documents' and name like ${L(`%${MARQUE}%`)};`).split('|').filter(Boolean);
  if (objets.length) await service.storage.from('documents').remove(objets);
  psql(`delete from public.documents where id like ${L(`${MARQUE}%`)};
    delete from public.achats_documents where id like ${L(`${MARQUE}%`)};
    delete from public.permissions_utilisateurs where user_id in (select id from public.profiles where email like ${L(`${MARQUE}%`)});
    delete from public.profiles where email like ${L(`${MARQUE}%`)};
    do $$ begin if to_regclass('public.documents_fichiers_retires') is not null then delete from public.documents_fichiers_retires where storage_path like ${L(`%${MARQUE}%`)}; end if; end $$;`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  const restes = psql(`select (select count(*) from storage.objects where name like ${L(`%${MARQUE}%`)})
    + (select count(*) from public.documents where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.achats_documents where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.profiles where email like ${L(`${MARQUE}%`)})
    + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)})
    + coalesce((select count(*) from public.documents_fichiers_retires where storage_path like ${L(`%${MARQUE}%`)}), 0);`);
  assert.equal(restes, '0', 'aucun fichier, aucune ligne ni aucun compte d\'essai ne reste');
});

// ── Documents de la maison ──────────────────────────────────────────────────

test('documents, lecture : l\'équipe qui voit un fichier le lit, le signe et lit sa ligne', async () => {
  const { doc, chemin } = await fichierSuivi();
  for (const cle of ['serveur_alpha', 'cuisinier_alpha', 'resp_cuisine_alpha', 'patron_alpha']) {
    const lu = await c[cle].storage.from('documents').download(chemin);
    assert.equal(lu.error, null, `${cle} : lecture`);
    assert.deepEqual(Buffer.from(await lu.data.arrayBuffer()), PDF);
    assert.equal((await c[cle].storage.from('documents').createSignedUrl(chemin, 60)).error, null, `${cle} : lien signé`);
    const { data } = await c[cle].from('documents').select('id').eq('id', doc);
    assert.equal(data.length, 1, `${cle} : ligne lue`);
  }
});

test('documents, sans le droit Modifier : remplacer, écraser, déplacer, copier, supprimer et déposer refusés (serveur, cuisinier, responsable de cuisine) ; objet, contenu et ligne relus intacts', async () => {
  const { doc, chemin } = await fichierSuivi();
  const avant = ligne(doc);
  for (const cle of ['serveur_alpha', 'cuisinier_alpha', 'resp_cuisine_alpha']) {
    const s = c[cle].storage.from('documents');
    assert.ok((await s.update(chemin, AUTRE, TYPE)).error, `${cle} : remplacement refusé`);
    assert.ok((await s.upload(chemin, AUTRE, { ...TYPE, upsert: true })).error, `${cle} : upsert refusé`);
    assert.ok((await s.move(chemin, `${A}/${nom('deplace')}.pdf`)).error, `${cle} : déplacement refusé`);
    assert.ok((await s.copy(chemin, `${A}/${nom('copie')}.pdf`)).error, `${cle} : copie refusée`);
    assert.equal((await retirer(c[cle], chemin)).retires, 0, `${cle} : suppression sans effet`);
    const neuf = `${A}/${nom('neuf')}.pdf`;
    assert.ok((await poser(c[cle], neuf)).error, `${cle} : dépôt refusé`);
    assert.equal(existe(neuf), false, `${cle} : rien de déposé`);
    assert.ok(existe(chemin), `${cle} : l'objet est toujours là`);
    assert.deepEqual(await contenu(chemin), PDF, `${cle} : contenu intact`);

    const t = c[cle].from('documents');
    assert.deepEqual((await t.update({ nom: 'renommé.pdf' }).eq('id', doc).select('id')).data, [], `${cle} : renommage sans effet`);
    assert.deepEqual((await t.update({ parent_id: null, storage_path: `${A}/autre.pdf` }).eq('id', doc).select('id')).data, [], `${cle} : métadonnées sans effet`);
    assert.deepEqual((await t.delete().eq('id', doc).select('id')).data, [], `${cle} : suppression de la ligne sans effet`);
    assert.match((await t.insert({ id: nom('ligne'), etablissement_id: A, type: 'folder', nom: 'Essai' })).error?.message || '', /row-level security/, `${cle} : création refusée`);
    assert.equal(ligne(doc), avant, `${cle} : ligne relue intacte`);
  }
});

test('documents, gestionnaire : patron et consultant remplacent, écrasent et suppriment un fichier suivi visible ; un fichier non suivi ne se remplace pas ; un déplacement est refusé, dans la maison comme vers une autre', async () => {
  const { doc, chemin } = await fichierSuivi();
  const p = c.patron_alpha.storage.from('documents');
  assert.equal((await p.update(chemin, AUTRE, TYPE)).error, null, 'le patron remplace');
  assert.deepEqual(await contenu(chemin), AUTRE);
  assert.equal((await p.upload(chemin, PDF, { ...TYPE, upsert: true })).error, null, 'le patron écrase par upsert');
  assert.deepEqual(await contenu(chemin), PDF);
  assert.equal((await c.consultant.storage.from('documents').update(chemin, AUTRE, TYPE)).error, null, 'le consultant remplace');

  const libre = `${A}/${nom('non-suivi')}.pdf`;
  assert.equal((await poser(c.patron_alpha, libre)).error, null, 'le patron dépose un fichier');
  assert.ok((await p.update(libre, AUTRE, TYPE)).error, 'un fichier sans ligne ne se remplace pas');
  assert.deepEqual(await contenu(libre), PDF);

  const dansLaMaison = `${A}/${nom('deplace')}.pdf`;
  assert.ok((await p.move(chemin, dansLaMaison)).error, 'déplacement dans la maison refusé');
  const versBeta = `${B}/${nom('deplace')}.pdf`;
  assert.ok((await c.consultant.storage.from('documents').move(chemin, versBeta)).error, 'déplacement vers une autre maison refusé, même pour le consultant des deux maisons');
  assert.ok(existe(chemin) && !existe(dansLaMaison) && !existe(versBeta), 'l\'objet n\'a pas bougé');

  const t = c.patron_alpha.from('documents');
  const d = dossier();
  assert.equal((await t.update({ nom: 'renommé.pdf' }).eq('id', doc).select('id')).data?.length, 1, 'le patron renomme');
  assert.equal((await t.update({ parent_id: d }).eq('id', doc).select('id')).data?.length, 1, 'le patron range dans un dossier');
  assert.equal(ligne(doc), `${A}|${d}|renommé.pdf|${chemin}`);
  assert.equal((await retirer(c.patron_alpha, chemin)).retires, 1, 'le patron supprime le fichier');
  assert.equal((await t.delete().eq('id', doc).select('id')).data?.length, 1, 'le patron supprime la ligne');
  assert.equal(existe(chemin), false);
  assert.equal(ligne(doc), 'absente');
});

test('documents, droit personnalisé (comptes d\'essai) : accordé à un cuisinier, il remplace et supprime ; retiré, refusé ; retiré à un patron, refusé ; base relue', async () => {
  const cuisinier = await compteEssai('cuisinier-gere', 'cuisinier', [A], { 'manage:documents': true });
  const patron = await compteEssai('patron-sans-droit', 'patron', [A], { 'manage:documents': false });
  const { doc, chemin } = await fichierSuivi();

  assert.equal((await cuisinier.client.storage.from('documents').update(chemin, AUTRE, TYPE)).error, null, 'droit accordé : le cuisinier remplace');
  assert.deepEqual(await contenu(chemin), AUTRE);
  assert.equal((await cuisinier.client.from('documents').update({ nom: 'par le cuisinier.pdf' }).eq('id', doc).select('id')).data?.length, 1, 'droit accordé : il renomme');

  droits(cuisinier.id, { 'manage:documents': false });
  assert.ok((await cuisinier.client.storage.from('documents').update(chemin, PDF, TYPE)).error, 'droit retiré : remplacement refusé');
  assert.equal((await retirer(cuisinier.client, chemin)).retires, 0, 'droit retiré : suppression sans effet');
  assert.deepEqual((await cuisinier.client.from('documents').update({ nom: 'x.pdf' }).eq('id', doc).select('id')).data, []);
  assert.deepEqual(await contenu(chemin), AUTRE, 'contenu inchangé depuis le retrait');

  assert.ok((await patron.client.storage.from('documents').update(chemin, PDF, TYPE)).error, 'patron sans le droit : remplacement refusé');
  assert.equal((await retirer(patron.client, chemin)).retires, 0, 'patron sans le droit : suppression sans effet');
  assert.deepEqual((await patron.client.from('documents').delete().eq('id', doc).select('id')).data, []);
  assert.ok((await patron.client.storage.from('documents').download(chemin)).data, 'le patron sans le droit lit toujours');
  assert.equal(ligne(doc), `${A}|-|par le cuisinier.pdf|${chemin}`);

  droits(cuisinier.id, { 'manage:documents': true });
  assert.equal((await retirer(cuisinier.client, chemin)).retires, 1, 'droit rendu : le cuisinier supprime');
});

test('documents, autre maison : le patron de Bêta ne lit, ne remplace, ne supprime ni ne renomme un document d\'Alpha ; base relue', async () => {
  const { doc, chemin } = await fichierSuivi();
  const s = c.patron_beta.storage.from('documents');
  assert.ok((await s.download(chemin)).error, 'lecture refusée');
  assert.ok((await s.update(chemin, AUTRE, TYPE)).error, 'remplacement refusé');
  assert.ok((await s.upload(`${A}/${nom('intrus')}.pdf`, PDF, TYPE)).error, 'dépôt chez Alpha refusé');
  assert.equal((await retirer(c.patron_beta, chemin)).retires, 0, 'suppression sans effet');
  assert.deepEqual((await c.patron_beta.from('documents').update({ nom: 'x.pdf' }).eq('id', doc).select('id')).data, []);
  assert.deepEqual(await contenu(chemin), PDF);
  assert.equal(ligne(doc), `${A}|-|essai.pdf|${chemin}`);
});

test('documents, dossier réservé à la direction : un gestionnaire hors de la direction (droit personnalisé) ne remplace, ne supprime ni ne renomme un document caché, et n\'y range rien ; le patron le peut', async () => {
  const gere = await compteEssai('cuisinier-hors-direction', 'cuisinier', [A], { 'manage:documents': true });
  const reserve = dossier(A, []);
  const { doc, chemin } = await fichierSuivi(A, { parent: reserve });
  const visible = await fichierSuivi();
  const s = gere.client.storage.from('documents');
  assert.ok((await s.download(chemin)).error, 'lecture refusée');
  assert.ok((await s.update(chemin, AUTRE, TYPE)).error, 'remplacement refusé');
  assert.equal((await retirer(gere.client, chemin)).retires, 0, 'suppression sans effet');
  assert.deepEqual((await gere.client.from('documents').update({ nom: 'x.pdf' }).eq('id', doc).select('id')).data, []);
  // documents_verifier_parent (BEFORE, avant les policies) ne voit pas le
  // dossier caché : « Dossier de destination introuvable. », comme avant.
  const range = await gere.client.from('documents').update({ parent_id: reserve }).eq('id', visible.doc).select('id');
  assert.equal(range.error?.code, '23503', `ranger un document dans le dossier réservé : refusé (${JSON.stringify(range.error)})`);
  assert.equal(ligne(visible.doc), `${A}|-|essai.pdf|${visible.chemin}`);
  assert.deepEqual(await contenu(chemin), PDF);
  assert.equal((await c.patron_alpha.storage.from('documents').update(chemin, AUTRE, TYPE)).error, null, 'le patron remplace');
  assert.equal((await retirer(c.patron_alpha, chemin)).retires, 1, 'le patron supprime');
});

test('documents, compte désactivé avec une session ouverte et anonyme : aucune écriture ; base relue', async () => {
  const { doc, chemin } = await fichierSuivi();
  for (const cle of ['desactive_alpha', 'anonyme']) {
    const s = c[cle].storage.from('documents');
    assert.ok((await s.update(chemin, AUTRE, TYPE)).error, `${cle} : remplacement refusé`);
    assert.ok((await s.upload(`${A}/${nom(cle)}.pdf`, PDF, TYPE)).error, `${cle} : dépôt refusé`);
    assert.equal((await retirer(c[cle], chemin)).retires, 0, `${cle} : suppression sans effet`);
    const maj = await c[cle].from('documents').update({ nom: 'x.pdf' }).eq('id', doc).select('id');
    assert.ok(maj.error || maj.data.length === 0, `${cle} : renommage sans effet`);
  }
  assert.deepEqual(await contenu(chemin), PDF);
  assert.equal(ligne(doc), `${A}|-|essai.pdf|${chemin}`);
});

test('documents, ligne : un document ne change pas de maison (dossier : 23514 ; fichier : son chemin le retient), ne pointe ni vers une autre maison ni vers une pièce d\'achat ; le rôle de service n\'est pas contrôlé', async () => {
  const { doc, chemin } = await fichierSuivi();
  const d = dossier();
  const r = await c.consultant.from('documents').update({ etablissement_id: B }).eq('id', d).select('id');
  assert.equal(r.error?.code, '23514', `dossier : changement de maison refusé par le déclencheur, même pour le consultant des deux maisons (${JSON.stringify(r.error)})`);
  assert.equal(r.error?.details, 'DOCUMENTS_ETABLISSEMENT_FIXE');
  assert.equal(ligne(d), `${A}|-|Dossier d'essai|-`);
  const f = await c.consultant.from('documents').update({ etablissement_id: B }).eq('id', doc).select('id');
  assert.match(f.error?.message || '', /row-level security/, 'fichier : son chemin reste dans Alpha, refus des policies avant le déclencheur');
  assert.equal(ligne(doc), `${A}|-|essai.pdf|${chemin}`);
  // Depuis P0-B-23, le déclencheur BEFORE trg_documents_garde_fichier refuse
  // d'abord (42501 DOCUMENTS_FICHIER_NON_RATTACHABLE : aucun dépôt en cours de
  // la personne à ce chemin) ; avant, les policies refusaient (42501 aussi).
  const refusRattachement = (e) => e?.code === '42501' && (/row-level security/.test(e.message || '') || e.details === 'DOCUMENTS_FICHIER_NON_RATTACHABLE');
  for (const cible of [`${B}/${nom('ailleurs')}.pdf`, `${A}/achats/${nom('achat')}/1-piece.pdf`]) {
    const ins = await c.patron_alpha.from('documents').insert({ id: nom('ligne'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: cible });
    assert.ok(refusRattachement(ins.error), `ligne vers ${cible} refusée (${JSON.stringify(ins.error)})`);
    const maj = await c.patron_alpha.from('documents').update({ storage_path: cible }).eq('id', doc).select('id');
    assert.ok(refusRattachement(maj.error), `réécriture vers ${cible} refusée (${JSON.stringify(maj.error)})`);
  }
  assert.equal(ligne(doc), `${A}|-|essai.pdf|${chemin}`);
  const svc = await service.from('documents').update({ etablissement_id: B }).eq('id', doc).select('id');
  assert.equal(svc.error, null, 'le rôle de service (maintenance) n\'est pas contrôlé');
  psql(`update public.documents set etablissement_id = ${L(A)} where id = ${L(doc)};`);
});

// ── Pièces d'achat ──────────────────────────────────────────────────────────

test('pièces d\'achat, flux légitime : le responsable de cuisine dépose les pièces d\'un document à venir, l\'enregistre, relit et signe les pièces, supprime le document puis ses pièces', async () => {
  const rc = c.resp_cuisine_alpha;
  const achat = nom('achat');
  const pieces = [`${A}/achats/${achat}/1-facture.pdf`, `${A}/achats/${achat}/2-verso.pdf`];
  for (const p of pieces) assert.equal((await poser(rc, p)).error, null, `dépôt de ${p}`);
  const ins = await rc.from('achats_documents').insert({ id: achat, etablissement_id: A, numero: MARQUE, source: 'pdf' }).select('id');
  assert.equal(ins.error, null, `document enregistré après ses pièces : ${ins.error?.message}`);
  const liste = await rc.storage.from('documents').list(`${A}/achats/${achat}`, { limit: 100 });
  assert.deepEqual(liste.data.map((f) => f.name).sort(), ['1-facture.pdf', '2-verso.pdf']);
  const signes = await rc.storage.from('documents').createSignedUrls(pieces, 60);
  assert.equal(signes.error, null);
  assert.equal((await fetch(signes.data[0].signedUrl)).status, 200, 'pièce lue par son lien');
  assert.ok((await c.patron_alpha.storage.from('documents').download(pieces[0])).data, 'qui ouvre l\'Inventaire ou la Comptabilité lit les pièces');
  assert.equal((await c.cuisinier_alpha.storage.from('documents').download(pieces[0])).data, null, 'un cuisinier sans ces pages ne les lit plus (P0-B-24, étape 2)');
  assert.equal((await rc.from('achats_documents').delete().eq('id', achat).select('id')).data?.length, 1, 'document supprimé');
  const { data } = await rc.storage.from('documents').remove(pieces);
  assert.equal(data.length, 2, 'ses pièces retirées ensuite');
  assert.ok(pieces.every((p) => !existe(p)));
});

test('pièces d\'achat, retour arrière d\'un import : la personne qui a déposé retire ses pièces sans le droit Modifier ; une autre ne le peut pas ; aucune ne remplace', async () => {
  const deposant = await compteEssai('deposant', 'cuisinier', [A], { inventaire: true });
  const collegue = await compteEssai('collegue', 'cuisinier', [A], { inventaire: true });
  const piece = `${A}/achats/${nom('achat')}/1-photo.pdf`;
  assert.equal((await poser(deposant.client, piece)).error, null, 'dépôt par qui ouvre l\'Inventaire');
  assert.equal(psql(`select owner_id from storage.objects where bucket_id = 'documents' and name = ${L(piece)};`), deposant.id);
  assert.ok((await deposant.client.storage.from('documents').update(piece, AUTRE, TYPE)).error, 'remplacement refusé');
  assert.equal((await retirer(collegue.client, piece)).retires, 0, 'un collègue sans le droit Modifier ne retire pas la pièce d\'un autre');
  assert.ok(existe(piece));
  assert.equal((await retirer(deposant.client, piece)).retires, 1, 'la personne qui a déposé la retire (document jamais enregistré)');
  assert.equal(existe(piece), false);
});

test('pièces d\'achat : sans rattachement valide ou hors de la forme exacte, refusées ; le préfixe achats ne donne aucun droit', async () => {
  const rc = c.resp_cuisine_alpha;
  const enregistre = documentAchat(A);
  const chezBeta = documentAchat(B);
  const refus = [
    [rc, `${A}/achats/${enregistre}/9-ajout.pdf`, 'pièce ajoutée à un document déjà enregistré'],
    [rc, `${A}/achats/${chezBeta}/1-piece.pdf`, 'pièce rattachée au document d\'une autre maison'],
    [rc, `${A}/achats/${nom('plat')}.pdf`, 'chemin à trois segments'],
    [rc, `${A}/achats/${nom('achat')}/sous/1-piece.pdf`, 'chemin à cinq segments'],
    [rc, `${B}/achats/${nom('achat')}/1-piece.pdf`, 'pièce dans une autre maison'],
    [c.serveur_alpha, `${A}/achats/${nom('achat')}/1-piece.pdf`, 'serveur sans l\'Inventaire'],
    [c.cuisinier_alpha, `${A}/achats/${nom('achat')}/1-piece.pdf`, 'cuisinier sans l\'Inventaire'],
    [c.cuisinier_alpha, `${A}/Achats/${nom('achat')}/1-piece.pdf`, 'casse différente : document de la maison, droit Modifier exigé'],
  ];
  for (const [client, chemin, motif] of refus) {
    assert.ok((await poser(client, chemin)).error, `${motif} : refusé`);
    assert.equal(existe(chemin), false, `${motif} : rien de posé`);
  }
});

test('pièces d\'achat : une pièce ne se remplace ni ne se déplace ; celle d\'un document enregistré, réglé ou non, ne se retire par aucun compte (P0-B-24, D-24-3)', async () => {
  for (const regle of [true, false]) {
    const achat = nom('achat');
    const piece = `${A}/achats/${achat}/1-facture.pdf`;
    assert.equal((await poser(c.resp_cuisine_alpha, piece)).error, null);
    psql(`insert into public.achats_documents (id, etablissement_id, numero, regle_le) values (${L(achat)}, ${L(A)}, ${L(MARQUE)}, ${regle ? 'current_date' : 'null'});`);
    const p = c.patron_alpha.storage.from('documents');
    assert.ok((await p.update(piece, AUTRE, TYPE)).error, 'le patron ne remplace pas une pièce');
    assert.ok((await p.upload(piece, AUTRE, { ...TYPE, upsert: true })).error, 'ni par upsert');
    assert.ok((await p.move(piece, `${A}/achats/${nom('achat')}/1-facture.pdf`)).error, 'ni ne la déplace');
    assert.deepEqual(await contenu(piece), PDF);
    assert.equal((await retirer(c.resp_cuisine_alpha, piece)).retires, 0, `document ${regle ? 'réglé' : 'à régler'} : la personne qui a déposé ne retire pas la pièce`);
    assert.equal((await retirer(c.patron_alpha, piece)).retires, 0, `document ${regle ? 'réglé' : 'à régler'} : le patron (droits de régler et de modifier) ne la retire pas non plus`);
    assert.ok(existe(piece), 'la pièce reste avec son document');
  }
});

// ── Liens signés, échecs, risques résiduels ─────────────────────────────────

test('liens signés : un lien émis reste valable jusqu\'à son expiration, lit le fichier remplacé, plus le fichier supprimé ; un envoi signé ne s\'obtient pas sans droit', async () => {
  const { chemin } = await fichierSuivi();
  const lien = await c.cuisinier_alpha.storage.from('documents').createSignedUrl(chemin, 120);
  assert.equal(lien.error, null);
  assert.deepEqual(Buffer.from(await (await fetch(lien.data.signedUrl)).arrayBuffer()), PDF);
  assert.equal((await c.patron_alpha.storage.from('documents').update(chemin, AUTRE, TYPE)).error, null);
  assert.deepEqual(Buffer.from(await (await fetch(lien.data.signedUrl)).arrayBuffer()), AUTRE, 'le lien suit le chemin : il lit le fichier remplacé');
  assert.equal((await retirer(c.patron_alpha, chemin)).retires, 1);
  assert.ok((await fetch(lien.data.signedUrl)).status >= 400, 'fichier supprimé : le lien ne lit plus rien');
  assert.ok((await c.cuisinier_alpha.storage.from('documents').createSignedUploadUrl(`${A}/${nom('envoi')}.pdf`)).error, 'envoi signé refusé sans droit');
  assert.ok((await c.cuisinier_alpha.storage.from('documents').createSignedUploadUrl(chemin, { upsert: true })).error, 'envoi signé par-dessus un fichier refusé sans droit');
});

test('remplacement en échec : un type refusé par le bucket laisse l\'ancien fichier intact', async () => {
  const { chemin } = await fichierSuivi();
  const r = await c.patron_alpha.storage.from('documents').upload(chemin, Buffer.from('<p>essai</p>'), { contentType: 'text/html', upsert: true });
  assert.ok(r.error, 'remplacement refusé par le bucket');
  assert.deepEqual(await contenu(chemin), PDF, 'ancien fichier intact');
});

// Résidu relevé par P0-B-11 (le fichier redevenait lisible par toute la
// maison), fermé par P0-B-23 (20261204_documents_fichiers_orphelins) : matrice
// complète dans confidentialite-documents.test.mjs.
test('fichier orphelin : un fichier caché dont la ligne est supprimée sans le fichier reste fermé à la maison ; la personne qui a supprimé la ligne le retire (P0-B-23)', async () => {
  const reserve = dossier(A, []);
  const { doc, chemin } = await fichierSuivi(A, { parent: reserve });
  assert.ok((await c.cuisinier_alpha.storage.from('documents').download(chemin)).error, 'caché tant que la ligne existe');
  // deleteDocument (legacySupabase.js) supprime la ligne puis le fichier ;
  // si la seconde requête échoue, le fichier reste sans ligne.
  assert.equal((await c.patron_alpha.from('documents').delete().eq('id', doc).select('id')).data?.length, 1);
  assert.ok((await c.cuisinier_alpha.storage.from('documents').download(chemin)).error, 'sans ligne, le fichier reste fermé à la maison');
  assert.equal((await retirer(c.cuisinier_alpha, chemin)).retires, 0, 'et ne se supprime pas sans droit');
  assert.equal((await retirer(c.patron_alpha, chemin)).retires, 1, 'la personne qui a supprimé la ligne le retire');
});

// ── Fonctions, rôle de service, migration ───────────────────────────────────

test('rôle de service et fonctions : le rôle de service passe ; fonctions SECURITY DEFINER à search_path vide, sans droit pour anon ; déclencheur AFTER par ligne ; droit d\'un rôle lu dans permissions', async () => {
  const chemin = `${A}/${nom('service')}.pdf`;
  assert.equal((await service.storage.from('documents').upload(chemin, PDF, TYPE)).error, null);
  assert.equal((await service.storage.from('documents').update(chemin, AUTRE, TYPE)).error, null);
  assert.equal((await service.storage.from('documents').remove([chemin])).data?.length, 1);

  for (const f of ['public.documents_stockage_ecriture(text, text, text)', 'public.user_peut_ouvrir(text, text[])']) {
    assert.equal(psql(`select prosecdef || '|' || array_to_string(proconfig, ';') || '|' || pg_get_userbyid(proowner) from pg_proc where oid = '${f}'::regprocedure;`), 'true|search_path=""|postgres', f);
    for (const [role, attendu] of [['anon', 'f'], ['authenticated', 't'], ['service_role', 't']]) {
      assert.equal(psql(`select has_function_privilege('${role}', '${f}', 'execute');`), attendu, `${f} : ${role}`);
    }
  }
  assert.equal(psql(`select prosecdef || '|' || array_to_string(proconfig, ';') from pg_proc where oid = 'public.documents_garde_etablissement()'::regprocedure;`), 'false|search_path=""');
  for (const role of ['anon', 'authenticated', 'service_role']) {
    assert.equal(psql(`select has_function_privilege('${role}', 'public.documents_garde_etablissement()', 'execute');`), 'f', role);
  }
  // tgtype : 1 par ligne, 2 BEFORE (absent : AFTER), 16 UPDATE.
  assert.equal(psql(`select (tgtype & 1) || ':' || (tgtype & 2) || ':' || (tgtype & 16) || ':' || tgenabled::text from pg_trigger where tgrelid = 'public.documents'::regclass and tgname = 'trg_documents_garde_etablissement';`), '1:0:16:O');

  assert.ok((await c.anonyme.rpc('documents_stockage_ecriture', { p_chemin: `${A}/x.pdf`, p_operation: 'insert' })).error, 'anon : pas d\'appel');
  assert.equal((await c.cuisinier_alpha.rpc('documents_stockage_ecriture', { p_chemin: `${A}/x.pdf`, p_operation: 'insert' })).data, false);
  assert.equal((await c.patron_alpha.rpc('documents_stockage_ecriture', { p_chemin: `${B}/x.pdf`, p_operation: 'insert' })).data, false, 'rien sur une autre maison');
  assert.equal((await c.patron_alpha.rpc('documents_stockage_ecriture', { p_chemin: `${A}/x.pdf`, p_operation: 'insert' })).data, true);

  // Droit du rôle (table permissions), dans une transaction annulée : la table
  // est lue par les autres fichiers de test.
  const r = psql(`begin;
insert into public.permissions (role_key, perms) values ('serveur', '{"manage:documents": true, "inventaire": true}'::jsonb)
  on conflict (role_key) do update set perms = excluded.perms;
select set_config('request.jwt.claims', json_build_object('sub', ${L(id('serveur_alpha'))}, 'role', 'authenticated')::text, true);
select 'role=' || public.documents_stockage_ecriture(${L(`${A}/x.pdf`)}, 'insert') || ':' || public.user_peut_ouvrir('inventaire', array['consultant']);
rollback;`);
  assert.match(r, /role=true:true/, 'case du rôle lue');
});

// ── Migration, rejeu et ordre avec P0-B-23 (P0-B-22-PRE) ───────────────────

const sansTransaction = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
/** Le fichier sans son bloc de garde : ce que faisait le rejeu avant P0-B-22-PRE. */
const sansGarde = (f) => sansTransaction(f).replace(/do \$garde\$[\s\S]*?\$garde\$;/, '');
// État de P0-B-23 : policies du stockage qui lisent document_fichier_lisible, fonction, déclencheurs.
const ETAT23 = `(select count(*) from pg_policies where schemaname = 'storage' and policyname in ('documents_storage_select', 'documents_storage_update', 'documents_storage_delete')
    and coalesce(qual, '') like '%document_fichier_lisible%')
  || ':' || (to_regprocedure('public.document_fichier_lisible(text, text, timestamptz)') is not null)
  || ':' || (select count(*) from pg_trigger where tgrelid = 'public.documents'::regclass and tgname in ('trg_documents_garde_fichier', 'trg_documents_noter_retrait'))`;
// Empreinte des définitions effectives : policies de documents et du bucket,
// fonctions (corps et droits), déclencheurs, journal (RLS et droits). Les corps
// sont comparés sans leurs CR, comme dans les relevés : sansTransaction rejoue
// en LF, et une copie de travail en CRLF (core.autocrlf) installe des corps
// avec CR ; seul le texte compte (étape 0 de QA-P).
const EMPREINTE = `(select 'p:' || md5(coalesce(string_agg(schemaname || '.' || tablename || '.' || policyname || '|' || cmd || '|' || array_to_string(roles, ',') || '|' || coalesce(qual, '') || '|' || coalesce(with_check, ''), chr(10) order by schemaname, tablename, policyname), ''))
     from pg_policies where (schemaname = 'public' and tablename in ('documents', 'documents_fichiers_retires')) or (schemaname = 'storage' and tablename = 'objects' and policyname like 'documents_storage_%'))
  || ' f:' || (select md5(coalesce(string_agg(p.proname || '|' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')) || '|' || coalesce(array_to_string(p.proacl, ','), ''), chr(10) order by p.proname), ''))
     from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('documents_stockage_ecriture', 'user_peut_ouvrir', 'documents_garde_etablissement', 'document_fichier_lisible', 'documents_garde_fichier', 'documents_noter_retrait', 'document_visible', 'document_objet_visible'))
  || ' t:' || (select md5(coalesce(string_agg(pg_get_triggerdef(t.oid), chr(10) order by t.tgname), '')) from pg_trigger t where t.tgrelid = 'public.documents'::regclass and not t.tgisinternal)
  || ' j:' || coalesce((select c.relrowsecurity || '|' || coalesce(array_to_string(c.relacl, ','), '') from pg_class c where c.oid = to_regclass('public.documents_fichiers_retires')), 'absent')`;
const MIGRATION_23 = fichier('20261204_documents_fichiers_orphelins.sql');
const RETOUR_23 = fichier('20261204_documents_fichiers_orphelins.rollback.sql');
// P0-B-24-CORRECTIF (étapes 1 à 3) et le correctif de P0-B-23 (20261205e) sont
// posés par-dessus dans la base locale : les policies de P0-B-24 lisent
// user_peut_ouvrir, son étape 2 et le correctif réécrivent les deux fonctions du
// stockage. Les séquences ci-dessous les retirent d'abord (ordre sûr : correctif,
// 3, 2, 1) et les reposent à la fin, dans la même transaction annulée.
const P24 = ['20261205b_achats_documents_droits', '20261205c_achats_pieces_confidentialite', '20261205d_inventaire_droits_gestes', '20261205e_documents_fichiers_correctif'];
const SANS_24 = () => [...P24].reverse().map((m) => sansTransaction(fichier(`${m}.rollback.sql`))).join('\n') + '\nset local search_path to default;';
const AVEC_24 = () => P24.map((m) => sansTransaction(fichier(`${m}.sql`))).join('\n') + '\nset local search_path to default;';
// Indice des deux refus (P0-B-E3-PRE, décision D6) : lu dans la sortie de psql (ligne HINT).
const INDICE_D6 = /HINT:\s+Procédure exceptionnelle : retirer P0-B-23 rouvre temporairement le défaut de confidentialité des fichiers orphelins\. Ne jamais effectuer cette opération en production sans autorisation écrite de Jérémy, créneau hors service et mesures de protection empêchant l'exploitation de cette fenêtre\. Préférer un correctif en avant\./;
const lignesSortie = (sortie) => Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_0-9]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));

testSchema('migration, séquences 1 et 2 : P0-B-11 seule (rejeu idempotent, retour arrière, rejeu du retour, reprise), puis P0-B-11 suivie de P0-B-23 ; aucune donnée touchée', async () => {
  const doc = nom('migration');
  const orphelin = `${A}/${nom('orphelin-migration')}.pdf`;
  assert.equal((await service.storage.from('documents').upload(orphelin, PDF, TYPE)).error, null);
  try {
    const ETAT = `(select count(*) from pg_policies where policyname in ('documents_insert', 'documents_update', 'documents_delete', 'documents_storage_insert', 'documents_storage_update', 'documents_storage_delete')
        and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(user_peut_gerer|documents_stockage_ecriture)')
      || ':' || (to_regprocedure('public.documents_stockage_ecriture(text, text, text)') is not null)
      || ':' || (select count(*) from pg_trigger where tgname = 'trg_documents_garde_etablissement')`;
    const DONNEES = `(select count(*) || ':' || md5(coalesce(string_agg(id || etablissement_id || nom || coalesce(storage_path, ''), ',' order by id), '')) from public.documents where id not like 'essai%')`;
    const sous = (cle, requete) => `set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', ${L(id(cle))}, 'role', 'authenticated')::text, true);
${requete}
reset role;
select set_config('request.jwt.claims', '', true);`;
    const renommer = (cle, etiquette) => sous(cle, `with u as (update public.documents set nom = 'renommé' where id = ${L(doc)} returning 1) select '${etiquette}=' || count(*) from u;`);
    const vu = (etiquette) => sous('cuisinier_alpha', `select '${etiquette}=' || count(*) from storage.objects where bucket_id = 'documents' and name = ${L(orphelin)};`);
    // Phase schéma (un fichier à la fois) : aucune relance, un verrou mortel fait échouer le test.
    const r = lignesSortie(psql(`begin;
insert into public.documents (id, etablissement_id, type, nom) values (${L(doc)}, ${L(A)}, 'folder', 'Essai migration');
select 'depart=' || ${ETAT} || '/' || ${ETAT23};
select 'empreinte_depart=' || ${EMPREINTE};
select 'donnees=' || ${DONNEES};
${SANS_24()}
select 'sans24=' || ${EMPREINTE};
${sansTransaction(RETOUR_23)}
select 'seule=' || ${ETAT} || '/' || ${ETAT23};
${renommer('serveur_alpha', 'seule_serveur')}
${renommer('patron_alpha', 'seule_patron')}
${sansTransaction(MIGRATION)}
select 'rejeu=' || ${ETAT};
${renommer('serveur_alpha', 'avec')}
${sansTransaction(RETOUR)}
select 'retour=' || ${ETAT};
${renommer('serveur_alpha', 'sans')}
${sansTransaction(RETOUR)}
select 'retour_rejeu=' || ${ETAT};
${sansTransaction(MIGRATION)}
select 'reprise=' || ${ETAT};
${renommer('cuisinier_alpha', 'reprise_cuisinier')}
${renommer('patron_alpha', 'reprise_patron')}
${vu('vu_sans23')}
${sansTransaction(MIGRATION_23)}
select 'avec23=' || ${ETAT} || '/' || ${ETAT23};
${vu('vu_avec23')}
select 'avant24=' || ${EMPREINTE};
${AVEC_24()}
select 'empreinte_fin=' || ${EMPREINTE};
select 'donnees_fin=' || ${DONNEES};
rollback;`));
    assert.equal(r.depart, '6:true:1/3:true:2', 'P0-B-11 et P0-B-23 installées dans la base locale');
    assert.equal(r.seule, '6:true:1/0:false:0', 'séquence 1 : P0-B-11 seule, ses policies en place');
    assert.equal(r.seule_serveur, '0', 'P0-B-11 seule : le serveur ne renomme pas');
    assert.equal(r.seule_patron, '1', 'P0-B-11 seule : le patron renomme');
    assert.equal(r.rejeu, '6:true:1', 'sans P0-B-23, le rejeu de P0-B-11 reste idempotent');
    assert.equal(r.avec, '0');
    assert.equal(r.retour, '0:false:0');
    assert.equal(r.sans, '1', 'sans P0-B-11, le serveur renomme (comportement d\'avant)');
    assert.equal(r.retour_rejeu, '0:false:0');
    assert.equal(r.reprise, '6:true:1');
    assert.equal(r.reprise_cuisinier, '0');
    assert.equal(r.reprise_patron, '1');
    assert.equal(r.vu_sans23, '1', 'P0-B-11 seule : l\'orphelin se lit par la maison (défaut corrigé par P0-B-23)');
    assert.equal(r.avec23, '6:true:1/3:true:2', 'séquence 2 : P0-B-11 puis P0-B-23');
    assert.equal(r.vu_avec23, '0', 'P0-B-23 par-dessus : l\'orphelin est fermé');
    assert.equal(r.avant24, r.sans24, 'P0-B-11 puis P0-B-23 redonnent l\'état d\'avant P0-B-24');
    assert.notEqual(r.sans24, r.empreinte_depart, 'P0-B-24 (étape 2) réécrit bien les fonctions du stockage');
    assert.equal(r.empreinte_fin, r.empreinte_depart, 'la chaîne dans l\'ordre, P0-B-24 compris, redonne exactement les définitions installées');
    assert.equal(r.donnees_fin, r.donnees, 'ni l\'aller ni le retour ne touchent aux documents');
    assert.equal(psql(`select ${ETAT} || '/' || ${ETAT23};`), r.depart, 'état d\'origine après l\'annulation');
    assert.equal(ligne(doc), 'absente');
  } finally {
    await service.storage.from('documents').remove([orphelin]);
  }
});

testSchema('P0-B-22-PRE, séquences 3 à 5 : rejeu de P0-B-11 et son retour arrière refusés sous P0-B-23 (rien ne change, parcours Storage intacts), rejeu de P0-B-23 sans changement, ordre sûr démontré ; témoin : sans la garde, le rejeu affaiblissait P0-B-23', async () => {
  const orphelin = `${A}/${nom('orphelin-rejeu')}.pdf`;
  assert.equal((await service.storage.from('documents').upload(orphelin, PDF, TYPE)).error, null);
  const suivi = await fichierSuivi();
  try {
    const avant = psql(`select ${EMPREINTE};`);
    assert.equal(psql(`select ${ETAT23};`), '3:true:2', 'P0-B-23 installée');

    // Témoin, en transaction annulée : le fichier sans sa garde (rejeu d'avant P0-B-22-PRE).
    const temoin = lignesSortie(psql(`begin;
${sansGarde(MIGRATION)}
select 'temoin=' || ${ETAT23};
rollback;`));
    assert.equal(temoin.temoin, '1:true:2', 'sans la garde, le rejeu remettait les policies de remplacement et de retrait de P0-B-11 (seule la lecture gardait P0-B-23)');

    // Séquence 3 : rejeu réel du fichier tel qu'il est livré (avec begin et commit).
    let refus = null;
    try { psql(fs.readFileSync(MIGRATION, 'utf8')); } catch (e) { refus = String(e.stderr || e.message); }
    assert.ok(refus, 'le rejeu de P0-B-11 sous P0-B-23 échoue');
    assert.match(refus, /DOCUMENTS_REJEU_REFUSE/, 'refus explicite et nommé');
    assert.match(refus, INDICE_D6, "l'indice dit que l'ordre qui permettrait le rejeu est une procédure exceptionnelle (D6)");
    assert.equal(psql(`select ${EMPREINTE};`), avant, 'rejeu refusé : aucune définition ne change');

    // Séquence 5 : retour arrière réel de P0-B-11 dans le mauvais ordre.
    refus = null;
    try { psql(fs.readFileSync(RETOUR, 'utf8')); } catch (e) { refus = String(e.stderr || e.message); }
    assert.ok(refus, 'le retour arrière de P0-B-11 sous P0-B-23 échoue');
    assert.match(refus, /DOCUMENTS_RETOUR_REFUSE/);
    assert.match(refus, INDICE_D6, 'même indice pour le retour arrière (D6)');
    assert.equal(psql(`select ${EMPREINTE};`), avant, 'retour refusé : aucune définition ne change');

    // Parcours Storage effectifs après les deux refus : P0-B-11 et P0-B-23 tiennent.
    const s = c.patron_alpha.storage.from('documents');
    assert.ok((await s.update(orphelin, AUTRE, TYPE)).error, 'le patron ne remplace pas un fichier sans ligne (P0-B-23)');
    assert.equal((await retirer(c.patron_alpha, orphelin)).retires, 0, 'ni ne le retire');
    assert.equal((await c.cuisinier_alpha.storage.from('documents').download(orphelin)).error ? 'refusé' : 'lu', 'refusé', 'la maison ne lit pas l\'orphelin');
    assert.ok((await c.serveur_alpha.storage.from('documents').update(suivi.chemin, AUTRE, TYPE)).error, 'le serveur ne remplace pas un fichier suivi (P0-B-11)');
    assert.equal((await c.serveur_alpha.from('documents').update({ nom: 'renommé' }).eq('id', suivi.doc).select('id')).data?.length || 0, 0, 'ni ne renomme sa ligne');
    assert.equal(await contenu(orphelin).then((b) => b && b.equals(PDF)), true, 'contenu intact');

    // Séquence 4 et ordre sûr, en transaction annulée.
    const r = lignesSortie(psql(`begin;
${SANS_24()}
select 'sans24=' || ${EMPREINTE};
${sansTransaction(MIGRATION_23)}
select 'rejeu23=' || ${EMPREINTE};
${sansTransaction(RETOUR_23)}
${sansTransaction(RETOUR)}
select 'sans_les_deux=' || ${ETAT23} || '/' || (to_regprocedure('public.documents_stockage_ecriture(text, text, text)') is not null);
${sansTransaction(MIGRATION)}
${sansTransaction(MIGRATION_23)}
select 'ordre_sur=' || ${EMPREINTE};
${AVEC_24()}
select 'fin24=' || ${EMPREINTE};
rollback;`));
    assert.equal(r.rejeu23, r.sans24, 'séquence 4 : sous P0-B-23 seule, le rejeu de P0-B-23 ne change aucune définition');
    assert.equal(r.sans_les_deux, '0:false:0/false', 'ordre sûr : retour de P0-B-23 puis de P0-B-11, accepté');
    assert.equal(r.ordre_sur, r.sans24, 'P0-B-11 puis P0-B-23 rejouées redonnent les mêmes définitions');
    assert.equal(r.fin24, avant, 'P0-B-24 reposé : les définitions installées reviennent à l\'identique');
    assert.equal(psql(`select ${EMPREINTE};`), avant, 'état d\'origine après l\'annulation');
  } finally {
    await service.storage.from('documents').remove([orphelin]);
  }
});
