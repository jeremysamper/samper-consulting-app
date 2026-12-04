// Confidentialité des fichiers de Documents (lot P0-B-23, 04.12.2026) : une
// métadonnée absente ou invalide n'élargit jamais l'accès à un fichier. Un
// fichier du bucket `documents` sans ligne valide de public.documents échoue
// fermé pour la lecture ordinaire ; les dépôts en cours et le flux des pièces
// d'achat gardent leur comportement.
//
// Base locale seulement. Essais par l'API avec de vrais jetons locaux et le
// vrai service Storage, sur des fichiers, des lignes et des comptes d'essai
// marqués (MARQUE), retirés à la fin. L'état réel est relu (objet, contenu,
// ligne) après chaque refus. Les droits personnalisés se règlent sur des
// comptes d'essai, jamais sur les personas.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connecter, clientAnonyme, clientService, psql, sqlTexte, testComportement as test } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

const A = 'etab-alpha';
const MARQUE = `essai-p0b23-${Date.now().toString(36)}`;
const L = sqlTexte;
const PDF = Buffer.from('%PDF-1.4\n% fichier d\'essai P0-B-23, aucun contenu réel\n%%EOF\n');
const TYPE = { contentType: 'application/pdf' };
const c = {};
const comptes = [];
let service;
let n = 0;
const nom = (s) => `${MARQUE}-${s}-${(n += 1)}`;

const existe = (chemin) => psql(`select count(*) from storage.objects where bucket_id = 'documents' and name = ${L(chemin)};`) === '1';
const lignes = (chemin) => Number(psql(`select count(*) from public.documents where storage_path = ${L(chemin)};`));
const vieillir = (chemin) => psql(`update storage.objects set created_at = now() - interval '2 hours' where bucket_id = 'documents' and name = ${L(chemin)};`);

async function lit(client, chemin) {
  const { data, error } = await client.storage.from('documents').download(chemin);
  return !error && data ? Buffer.from(await data.arrayBuffer()).equals(PDF) : false;
}
async function signe(client, chemin) {
  const { data, error } = await client.storage.from('documents').createSignedUrl(chemin, 60);
  return !error && !!data?.signedUrl;
}
async function liste(client, chemin) {
  const dossier = chemin.slice(0, chemin.lastIndexOf('/'));
  const fichier = chemin.slice(chemin.lastIndexOf('/') + 1);
  const { data } = await client.storage.from('documents').list(dossier, { limit: 100, search: fichier });
  return (data || []).some((f) => f.name === fichier);
}
async function retirer(client, chemin) {
  const { data } = await client.storage.from('documents').remove([chemin]);
  return (data || []).length;
}
/** Lecture, lien signé et liste : les trois portes de la lecture ordinaire. */
async function voit(client, chemin) {
  return { lit: await lit(client, chemin), signe: await signe(client, chemin), liste: await liste(client, chemin) };
}
const RIEN = { lit: false, signe: false, liste: false };
const TOUT = { lit: true, signe: true, liste: true };

/** Fichier suivi (objet et ligne de public.documents), posé par le rôle de service. */
async function fichierSuivi({ parent = null } = {}) {
  const doc = nom('doc');
  const chemin = `${A}/${doc}.pdf`;
  const r = await service.storage.from('documents').upload(chemin, PDF, TYPE);
  assert.equal(r.error, null, `dépôt d'essai : ${r.error?.message}`);
  psql(`insert into public.documents (id, etablissement_id, parent_id, type, nom, storage_path, mime_type)
    values (${L(doc)}, ${L(A)}, ${L(parent)}, 'file', 'essai.pdf', ${L(chemin)}, 'application/pdf');`);
  return { doc, chemin };
}

function dossier(roles = null) {
  const d = nom('dossier');
  psql(`insert into public.documents (id, etablissement_id, type, nom, roles_visibles)
    values (${L(d)}, ${L(A)}, 'folder', 'Dossier d''essai', ${roles === null ? 'null' : `array[${roles.map(L).join(',')}]::text[]`});`);
  return d;
}

async function compteEssai(libelle, role, etabs, perms = null) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${etabs.map(L).join(',')}]::text[], true);`);
  if (perms) psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(uid)}, ${L(JSON.stringify(perms))}::jsonb)
    on conflict (user_id) do update set perms = excluded.perms;`);
  const client = clientAnonyme();
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, client };
}

before(async () => {
  service = clientService();
  for (const cle of ['consultant', 'patron_alpha', 'patron_multi', 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha']) c[cle] = await connecter(cle);
});

after(async () => {
  const objets = psql(`select coalesce(string_agg(name, '|'), '') from storage.objects where bucket_id = 'documents' and name like ${L(`%${MARQUE}%`)};`).split('|').filter(Boolean);
  if (objets.length) await service.storage.from('documents').remove(objets);
  psql(`delete from public.documents where id like ${L(`${MARQUE}%`)} or storage_path like ${L(`%${MARQUE}%`)};
    delete from public.permissions_utilisateurs where user_id in (select id from public.profiles where email like ${L(`${MARQUE}%`)});
    delete from public.profiles where email like ${L(`${MARQUE}%`)};`);
  if (psql(`select to_regclass('public.documents_fichiers_retires') is not null;`) === 't') {
    psql(`delete from public.documents_fichiers_retires where storage_path like ${L(`%${MARQUE}%`)};`);
  }
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  const restes = psql(`select (select count(*) from storage.objects where name like ${L(`%${MARQUE}%`)})
    + (select count(*) from public.documents where id like ${L(`${MARQUE}%`)} or storage_path like ${L(`%${MARQUE}%`)})
    + (select count(*) from public.profiles where email like ${L(`${MARQUE}%`)})
    + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)});`);
  assert.equal(restes, '0', 'aucun fichier, aucune ligne ni aucun compte d\'essai ne reste');
});

// ── Défaut initial (P0-B-11, documents.test.mjs) ────────────────────────────

test('P0-B-23, défaut initial : un fichier réservé dont la ligne est supprimée sans le fichier reste fermé à la maison et aux autres gestionnaires ; seule la personne qui a supprimé la ligne le retire', async () => {
  const reserve = dossier([]);
  const { doc, chemin } = await fichierSuivi({ parent: reserve });
  assert.deepEqual(await voit(c.cuisinier_alpha, chemin), RIEN, 'caché tant que la ligne existe');
  // deleteDocument supprime la ligne puis le fichier ; la seconde requête échoue.
  assert.equal((await c.patron_alpha.from('documents').delete().eq('id', doc).select('id')).data?.length, 1);
  assert.equal(existe(chemin), true, 'le fichier reste sans ligne');
  for (const cle of ['cuisinier_alpha', 'serveur_alpha', 'resp_cuisine_alpha', 'consultant', 'patron_multi']) {
    assert.deepEqual(await voit(c[cle], chemin), RIEN, `${cle} : fichier orphelin fermé (lecture, lien signé, liste)`);
    assert.equal(await retirer(c[cle], chemin), 0, `${cle} : ne le retire pas`);
  }
  assert.equal(existe(chemin), true);
  assert.equal(await retirer(c.patron_alpha, chemin), 1, 'la personne qui vient de supprimer la ligne retire le fichier');
  assert.equal(existe(chemin), false);
});

test('P0-B-23 : un fichier ordinaire (visible de toute la maison) devenu orphelin est fermé lui aussi : son ancienne confidentialité n\'est plus connue', async () => {
  const { doc, chemin } = await fichierSuivi();
  assert.deepEqual(await voit(c.cuisinier_alpha, chemin), TOUT, 'lisible tant que la ligne existe');
  psql(`delete from public.documents where id = ${L(doc)};`); // ligne retirée par la maintenance, fichier resté
  for (const cle of ['cuisinier_alpha', 'patron_alpha', 'consultant']) {
    assert.deepEqual(await voit(c[cle], chemin), RIEN, `${cle} : orphelin fermé`);
    assert.equal(await retirer(c[cle], chemin), 0, `${cle} : ne le retire pas`);
  }
  assert.equal(existe(chemin), true, 'aucun fichier supprimé automatiquement');
});

test('P0-B-23, rattachement : créer une ligne vers un fichier orphelin, réécrire un chemin vers lui ou poser une seconde ligne sur un fichier suivi est refusé ; le fichier reste fermé', async () => {
  const reserve = dossier([]);
  const { doc, chemin } = await fichierSuivi({ parent: reserve });
  psql(`delete from public.documents where id = ${L(doc)};`);
  const autre = await fichierSuivi();
  const p = c.patron_alpha.from('documents');
  const ins = await p.insert({ id: nom('ligne'), etablissement_id: A, type: 'file', nom: 'rattaché.pdf', storage_path: chemin });
  assert.ok(ins.error, `nouvelle ligne vers l'orphelin refusée (${JSON.stringify(ins.error)})`);
  const maj = await p.update({ storage_path: chemin }).eq('id', autre.doc).select('id');
  assert.ok(maj.error || maj.data.length === 0, 'réécriture du chemin vers l\'orphelin refusée');
  const double = await p.insert({ id: nom('double'), etablissement_id: A, type: 'file', nom: 'double.pdf', storage_path: autre.chemin });
  assert.ok(double.error, 'seconde ligne sur un fichier suivi refusée');
  assert.equal(lignes(chemin), 0);
  assert.equal(lignes(autre.chemin), 1);
  assert.deepEqual(await voit(c.cuisinier_alpha, chemin), RIEN, 'l\'orphelin reste fermé');
});

// ── Dépôts en cours ─────────────────────────────────────────────────────────

test('P0-B-23, dépôt en cours : le gestionnaire qui dépose enregistre sa ligne ou retire son fichier ; un autre gestionnaire ne lit pas le dépôt ; un dépôt ancien sans ligne est fermé, même à son auteur', async () => {
  const chemin = `${A}/${nom('depot')}.pdf`;
  assert.equal((await c.patron_alpha.storage.from('documents').upload(chemin, PDF, { ...TYPE, upsert: false })).error, null, 'dépôt');
  assert.deepEqual(await voit(c.consultant, chemin), RIEN, 'un autre gestionnaire ne lit pas un dépôt en cours');
  assert.deepEqual(await voit(c.cuisinier_alpha, chemin), RIEN, 'la maison non plus');
  const doc = nom('doc');
  const ins = await c.patron_alpha.from('documents').insert({ id: doc, etablissement_id: A, type: 'file', nom: 'depot.pdf', storage_path: chemin, mime_type: 'application/pdf' }).select('id');
  assert.equal(ins.error, null, `ligne enregistrée par l'auteur du dépôt : ${ins.error?.message}`);
  assert.deepEqual(await voit(c.cuisinier_alpha, chemin), TOUT, 'suivi : lisible par la maison');

  const echec = `${A}/${nom('echec')}.pdf`;
  assert.equal((await c.patron_alpha.storage.from('documents').upload(echec, PDF, TYPE)).error, null);
  assert.equal(await retirer(c.patron_alpha, echec), 1, 'compensation : l\'auteur retire son dépôt sans ligne');

  const ancien = `${A}/${nom('ancien')}.pdf`;
  assert.equal((await c.patron_alpha.storage.from('documents').upload(ancien, PDF, TYPE)).error, null);
  vieillir(ancien);
  assert.deepEqual(await voit(c.patron_alpha, ancien), RIEN, 'dépôt interrompu ancien : fermé à son auteur');
  assert.equal(await retirer(c.patron_alpha, ancien), 0);
  const tardive = await c.patron_alpha.from('documents').insert({ id: nom('tardive'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: ancien });
  assert.ok(tardive.error, 'rattachement tardif refusé');
  assert.equal(existe(ancien), true);
});
