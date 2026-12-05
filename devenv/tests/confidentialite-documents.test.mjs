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
import fs from 'node:fs';
import { connecter, clientAnonyme, clientService, persona, psql, sqlTexte, testComportement as test, testSchema } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const fichier = (nomFichier) => new URL(`../../supabase/migrations/${nomFichier}`, import.meta.url);
const MIGRATION = fichier('20261204_documents_fichiers_orphelins.sql');
const RETOUR = fichier('20261204_documents_fichiers_orphelins.rollback.sql');
const AUTRE = Buffer.from('%PDF-1.4\n% remplacement d\'essai P0-B-23\n%%EOF\n');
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
  for (const cle of ['consultant', 'patron_alpha', 'patron_multi', 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha', 'hote_alpha', 'desactive_alpha', 'patron_beta', 'sans_etablissement']) c[cle] = await connecter(cle);
  c.anonyme = clientAnonyme();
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
    + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)})
    + (select count(*) from public.documents_fichiers_retires where storage_path like ${L(`%${MARQUE}%`)});`);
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

// ── Matrice de lecture (prompt, section 13) ─────────────────────────────────

const droits = (uid, perms) => psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(uid)}, ${L(JSON.stringify(perms))}::jsonb)
  on conflict (user_id) do update set perms = excluded.perms;`);
async function contenu(chemin) {
  const { data, error } = await service.storage.from('documents').download(chemin);
  return error ? null : Buffer.from(await data.arrayBuffer());
}
async function litLien(url) {
  const r = await fetch(url);
  return r.status === 200 && Buffer.from(await r.arrayBuffer()).equals(PDF);
}

test('P0-B-23, matrice de lecture : document ordinaire, document réservé et fichier orphelin, pour chaque compte (lecture, lien signé, liste)', async () => {
  const gouvernante = await compteEssai('gouvernante', 'gouvernante', [A]);
  const accorde = await compteEssai('cuisinier-gere', 'cuisinier', [A], { 'manage:documents': true });
  const retire = await compteEssai('patron-sans-droit', 'patron', [A], { 'manage:documents': false });
  const sansModule = await compteEssai('cuisinier-sans-module', 'cuisinier', [A], { documents: false });
  const parti = await compteEssai('parti', 'cuisinier', [A]);
  psql(`update public.profiles set etablissement_ids = '{}' where id = ${L(parti.id)};`); // retiré de la maison, jeton gardé
  const ordinaire = await fichierSuivi();
  const reserve = await fichierSuivi({ parent: dossier([]) });
  const orphelin = await fichierSuivi();
  psql(`delete from public.documents where id = ${L(orphelin.doc)};`);
  const acteurs = {
    consultant: c.consultant, patron_multi: c.patron_multi, patron_alpha: c.patron_alpha, resp_cuisine_alpha: c.resp_cuisine_alpha,
    cuisinier_alpha: c.cuisinier_alpha, serveur_alpha: c.serveur_alpha, hote_alpha: c.hote_alpha, gouvernante: gouvernante.client,
    droit_accorde: accorde.client, droit_retire: retire.client, sans_module: sansModule.client,
    desactive: c.desactive_alpha, retire_maison: parti.client, autre_maison: c.patron_beta, sans_maison: c.sans_etablissement, anonyme: c.anonyme,
  };
  // Lecture : la maison lit un document ordinaire, la direction (consultant,
  // patron, même sans le droit Modifier) lit un document réservé ; le droit
  // Modifier n'ouvre pas un document réservé. Constat P1 : hote_alpha et
  // sans_module (sans le module Documents) lisent par l'API (test todo plus bas).
  const DIRECTION = ['consultant', 'patron_multi', 'patron_alpha', 'droit_retire'];
  const MAISON = [...DIRECTION, 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha', 'hote_alpha', 'gouvernante', 'droit_accorde', 'sans_module'];
  for (const [cle, client] of Object.entries(acteurs)) {
    assert.deepEqual(await voit(client, ordinaire.chemin), MAISON.includes(cle) ? TOUT : RIEN, `${cle} : document ordinaire`);
    assert.deepEqual(await voit(client, reserve.chemin), DIRECTION.includes(cle) ? TOUT : RIEN, `${cle} : document réservé`);
    assert.deepEqual(await voit(client, orphelin.chemin), RIEN, `${cle} : fichier orphelin`);
  }
  assert.deepEqual(await contenu(orphelin.chemin), PDF, 'rôle de service (maintenance) : ignore les policies, lit l\'orphelin');
});

test('P0-B : un rôle sans le module Documents ne devrait pas lire les documents de la maison par l\'API', { todo: 'P0-B-23, constat P1 : la lecture SQL du bucket et de public.documents ne regarde que la maison et les dossiers réservés, pas le droit d\'ouvrir Documents ; hote, praticien_spa, femme_de_chambre (sans le module par défaut) et un droit personnalisé « documents: false » lisent par l\'API. Règle à arbitrer par Jérémy avec le référentiel des permissions (B2-AUTH)' }, async () => {
  const f = await fichierSuivi();
  assert.deepEqual(await voit(c.hote_alpha, f.chemin), RIEN);
});

test('P0-B-23 : un fichier orphelin ne se remplace, ne s\'écrase, ne se déplace, ne se copie ni ne se recouvre par un envoi signé, même par un gestionnaire ; contenu relu intact', async () => {
  const { doc, chemin } = await fichierSuivi();
  psql(`delete from public.documents where id = ${L(doc)};`);
  for (const cle of ['patron_alpha', 'consultant']) {
    const s = c[cle].storage.from('documents');
    assert.ok((await s.update(chemin, AUTRE, TYPE)).error, `${cle} : remplacement refusé`);
    assert.ok((await s.upload(chemin, AUTRE, { ...TYPE, upsert: true })).error, `${cle} : écrasement refusé`);
    const deplace = `${A}/${nom('deplace')}.pdf`;
    assert.ok((await s.move(chemin, deplace)).error, `${cle} : déplacement refusé`);
    const copie = `${A}/${nom('copie')}.pdf`;
    assert.ok((await s.copy(chemin, copie)).error, `${cle} : copie refusée (la copie lirait le contenu)`);
    assert.ok(!existe(deplace) && !existe(copie));
    assert.ok((await s.createSignedUploadUrl(chemin, { upsert: true })).error, `${cle} : envoi signé par-dessus refusé`);
  }
  assert.deepEqual(await contenu(chemin), PDF);
});

// ── Liens signés (prompt, section 11) ───────────────────────────────────────

test('P0-B-23, liens signés : un nouveau lien suit les droits du moment ; un lien déjà délivré reste valable jusqu\'à son expiration (dossier réservé, ligne supprimée, désactivation, retrait de la maison) : limite du service', async () => {
  const porteur = await compteEssai('porteur', 'cuisinier', [A]);
  const parti = await compteEssai('porteur-parti', 'cuisinier', [A]);
  const f = { reserve: await fichierSuivi(), supprime: await fichierSuivi(), desactive: await fichierSuivi(), parti: await fichierSuivi() };
  const liens = {};
  for (const [k, x] of Object.entries(f)) {
    const client = k === 'parti' ? parti.client : porteur.client;
    const r = await client.storage.from('documents').createSignedUrl(x.chemin, 600);
    assert.equal(r.error, null, `${k} : lien délivré avant`);
    liens[k] = r.data.signedUrl;
  }
  assert.equal((await c.patron_alpha.from('documents').update({ parent_id: dossier([]) }).eq('id', f.reserve.doc).select('id')).data?.length, 1, 'le patron range le document dans un dossier réservé');
  assert.equal(await signe(porteur.client, f.reserve.chemin), false, 'dossier réservé : nouveau lien refusé');
  assert.equal(await litLien(liens.reserve), true, 'dossier réservé : l\'ancien lien lit encore (limite du service)');

  psql(`delete from public.documents where id = ${L(f.supprime.doc)};`);
  assert.equal(await signe(porteur.client, f.supprime.chemin), false, 'ligne supprimée : nouveau lien refusé');
  assert.equal(await litLien(liens.supprime), true, 'ligne supprimée : l\'ancien lien lit encore tant que le fichier existe');

  psql(`update public.profiles set actif = false where id = ${L(porteur.id)};`);
  assert.equal(await signe(porteur.client, f.desactive.chemin), false, 'désactivé : nouveau lien refusé (jeton d\'avant)');
  assert.equal(await litLien(liens.desactive), true, 'désactivé : l\'ancien lien lit encore');

  psql(`update public.profiles set etablissement_ids = '{}' where id = ${L(parti.id)};`);
  assert.equal(await signe(parti.client, f.parti.chemin), false, 'retiré de la maison : nouveau lien refusé');
  assert.equal(await litLien(liens.parti), true, 'retiré de la maison : l\'ancien lien lit encore');

  assert.equal(await retirer(c.patron_alpha, f.reserve.chemin), 1, 'fichier retiré');
  assert.ok((await fetch(liens.reserve)).status >= 400, 'fichier retiré : l\'ancien lien ne lit plus rien');
});

test('P0-B-23, envoi signé déjà délivré : il reste utilisable après le retrait du droit Modifier (limite du service) ; le fichier posé sans ligne reste fermé, même à son auteur', async () => {
  const gere = await compteEssai('envoi-signe', 'cuisinier', [A], { 'manage:documents': true });
  const neuf = `${A}/${nom('envoi')}.pdf`;
  const r = await gere.client.storage.from('documents').createSignedUploadUrl(neuf);
  assert.equal(r.error, null, 'envoi signé délivré au gestionnaire');
  droits(gere.id, { 'manage:documents': false });
  const envoi = await gere.client.storage.from('documents').uploadToSignedUrl(neuf, r.data.token, PDF, TYPE);
  assert.equal(envoi.error, null, 'limite du service : le jeton d\'envoi déjà délivré dépose encore après le retrait du droit');
  assert.equal(existe(neuf), true);
  assert.deepEqual(await voit(gere.client, neuf), RIEN, 'sans droit Modifier, son dépôt sans ligne lui est fermé');
  assert.deepEqual(await voit(c.cuisinier_alpha, neuf), RIEN, 'et à la maison');
  const ligne = await gere.client.from('documents').insert({ id: nom('ligne'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: neuf });
  assert.ok(ligne.error, 'aucune ligne ne s\'enregistre sans le droit');
});

// ── Opérations partielles et concurrentes (prompt, section 12) ──────────────

test('P0-B-23, opérations partielles : ligne refusée après le dépôt (compensation), remplacement pendant une suppression, droit retiré ou compte désactivé entre le dépôt et la ligne ; état réel relu', async () => {
  // Ligne refusée après le dépôt : l'auteur retire son fichier (uploadFile).
  const echec = `${A}/${nom('echec-ligne')}.pdf`;
  assert.equal((await c.patron_alpha.storage.from('documents').upload(echec, PDF, TYPE)).error, null);
  const ins = await c.patron_alpha.from('documents').insert({ id: nom('doc'), etablissement_id: A, parent_id: nom('inconnu'), type: 'file', nom: 'x.pdf', storage_path: echec });
  assert.equal(ins.error?.code, '23503', `dossier introuvable : ligne refusée (${JSON.stringify(ins.error)})`);
  assert.equal(await retirer(c.patron_alpha, echec), 1, 'compensation : le fichier est retiré');
  assert.equal(existe(echec), false);

  // Remplacement pendant une suppression : une fois la ligne partie, plus personne ne remplace le fichier.
  const f = await fichierSuivi();
  assert.equal((await c.patron_alpha.from('documents').delete().eq('id', f.doc).select('id')).data?.length, 1);
  assert.ok((await c.consultant.storage.from('documents').update(f.chemin, AUTRE, TYPE)).error, 'un autre gestionnaire ne remplace pas');
  assert.ok((await c.patron_alpha.storage.from('documents').update(f.chemin, AUTRE, TYPE)).error, 'la personne qui supprime non plus (fichier non suivi)');
  assert.deepEqual(await contenu(f.chemin), PDF, 'contenu intact');
  assert.equal(await retirer(c.patron_alpha, f.chemin), 1, 'elle retire le fichier');

  // Droit retiré entre le dépôt et la ligne : ni ligne, ni retrait ; le fichier reste fermé à tous (ménage par la maintenance).
  const coupe = await compteEssai('import-coupe', 'cuisinier', [A], { 'manage:documents': true });
  const c1 = `${A}/${nom('import-coupe')}.pdf`;
  assert.equal((await coupe.client.storage.from('documents').upload(c1, PDF, TYPE)).error, null);
  droits(coupe.id, { 'manage:documents': false });
  assert.ok((await coupe.client.from('documents').insert({ id: nom('doc'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: c1 })).error, 'ligne refusée');
  assert.equal(await retirer(coupe.client, c1), 0, 'retrait refusé');
  for (const client of [coupe.client, c.patron_alpha, c.cuisinier_alpha]) assert.deepEqual(await voit(client, c1), RIEN);
  assert.equal(existe(c1), true, 'aucun fichier supprimé automatiquement');

  // Compte désactivé pendant un import : même état.
  const desactive = await compteEssai('import-desactive', 'patron', [A]);
  const c2 = `${A}/${nom('import-desactive')}.pdf`;
  assert.equal((await desactive.client.storage.from('documents').upload(c2, PDF, TYPE)).error, null);
  psql(`update public.profiles set actif = false where id = ${L(desactive.id)};`);
  assert.ok((await desactive.client.from('documents').insert({ id: nom('doc'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: c2 })).error, 'ligne refusée');
  assert.equal(await retirer(desactive.client, c2), 0, 'retrait refusé');
  for (const client of [desactive.client, c.consultant, c.cuisinier_alpha]) assert.deepEqual(await voit(client, c2), RIEN);
  assert.equal(existe(c2), true);
});

test('P0-B-23, concurrence : deux suppressions de la même ligne (une seule l\'emporte et retire le fichier), deux rattachements du même dépôt (un seul passe)', async () => {
  const f = await fichierSuivi();
  const [r1, r2] = await Promise.all([
    c.patron_alpha.from('documents').delete().eq('id', f.doc).select('id'),
    c.consultant.from('documents').delete().eq('id', f.doc).select('id'),
  ]);
  const gagne = [r1, r2].map((r) => r.data?.length || 0);
  assert.deepEqual(gagne.slice().sort(), [0, 1], `une seule suppression l'emporte (${JSON.stringify([r1.error, r2.error])})`);
  const [gagnant, perdant] = gagne[0] === 1 ? [c.patron_alpha, c.consultant] : [c.consultant, c.patron_alpha];
  assert.equal(await retirer(perdant, f.chemin), 0, 'l\'autre ne retire pas le fichier');
  assert.equal(await retirer(gagnant, f.chemin), 1, 'la personne dont la suppression l\'a emporté le retire');

  const depot = `${A}/${nom('depot-double')}.pdf`;
  assert.equal((await c.patron_alpha.storage.from('documents').upload(depot, PDF, TYPE)).error, null);
  const essais = await Promise.all([1, 2].map(() => c.patron_alpha.from('documents').insert({ id: nom('doc'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: depot }).select('id')));
  const passes = essais.filter((r) => !r.error).length;
  assert.equal(passes, 1, `un seul rattachement passe (${JSON.stringify(essais.map((r) => r.error?.details || null))})`);
  assert.equal(lignes(depot), 1);
});

// ── Métadonnées et dossiers (prompt, sections 7.2 et 9) ─────────────────────

test('P0-B-23, métadonnées et dossiers : une ligne cachée parmi plusieurs ferme le fichier, une ligne d\'une autre maison aussi ; un déplacement légitime vers un dossier ouvert reste permis ; la suppression d\'un dossier réservé laisse les fichiers fermés à la maison ; pas de boucle ; un chemin ne se réécrit pas vers un fichier suivi', async () => {
  // Plusieurs lignes (données anciennes, posées par la maintenance) : une ligne cachée ferme le fichier.
  const f = await fichierSuivi();
  const reserve = dossier([]);
  psql(`insert into public.documents (id, etablissement_id, parent_id, type, nom, storage_path) values (${L(nom('doublon'))}, ${L(A)}, ${L(reserve)}, 'file', 'doublon.pdf', ${L(f.chemin)});`);
  assert.deepEqual(await voit(c.cuisinier_alpha, f.chemin), RIEN, 'une seconde ligne cachée ferme le fichier à la maison');
  assert.deepEqual(await voit(c.patron_alpha, f.chemin), TOUT, 'la direction le lit');

  // Ligne incohérente (autre maison que celle du chemin) : fichier fermé, même au consultant des deux maisons.
  const g = await fichierSuivi();
  psql(`update public.documents set etablissement_id = ${L(B)} where id = ${L(g.doc)};`);
  for (const cle of ['consultant', 'patron_multi', 'cuisinier_alpha', 'patron_beta']) assert.deepEqual(await voit(c[cle], g.chemin), RIEN, `${cle} : ligne incohérente`);

  // Déplacement légitime : le patron sort un document d'un dossier réservé, la maison le lit.
  const h = await fichierSuivi({ parent: dossier([]) });
  assert.deepEqual(await voit(c.cuisinier_alpha, h.chemin), RIEN);
  assert.equal((await c.patron_alpha.from('documents').update({ parent_id: null }).eq('id', h.doc).select('id')).data?.length, 1);
  assert.deepEqual(await voit(c.cuisinier_alpha, h.chemin), TOUT, 'changement de visibilité légitime');

  // Suppression d'un dossier réservé : cascade, journal au nom du patron, fichiers fermés à la maison, retirés par le patron.
  const d = dossier([]);
  const sous = await fichierSuivi({ parent: d });
  assert.equal((await c.patron_alpha.from('documents').delete().eq('id', d).select('id')).data?.length, 1);
  assert.equal(lignes(sous.chemin), 0, 'ligne du fichier partie en cascade');
  assert.equal(psql(`select string_agg(coalesce(retire_par, '-'), ',') from public.documents_fichiers_retires where storage_path = ${L(sous.chemin)};`), persona('patron_alpha').id, 'journal : la cascade est notée au nom du patron');
  assert.deepEqual(await voit(c.cuisinier_alpha, sous.chemin), RIEN);
  assert.equal(await retirer(c.patron_alpha, sous.chemin), 1, 'le patron retire le fichier du dossier supprimé');

  // Boucle : un dossier ne se range pas dans son propre sous-dossier.
  const parent = dossier();
  const enfant = nom('enfant');
  psql(`insert into public.documents (id, etablissement_id, parent_id, type, nom) values (${L(enfant)}, ${L(A)}, ${L(parent)}, 'folder', 'Enfant');`);
  const boucle = await c.patron_alpha.from('documents').update({ parent_id: enfant }).eq('id', parent).select('id');
  assert.equal(boucle.error?.code, '23514', `boucle refusée (${JSON.stringify(boucle.error)})`);

  // Chemin réécrit vers un fichier suivi et réservé : refusé.
  const visible = await fichierSuivi();
  const cache = await fichierSuivi({ parent: dossier([]) });
  const maj = await c.patron_alpha.from('documents').update({ storage_path: cache.chemin }).eq('id', visible.doc).select('id');
  assert.equal(maj.error?.details, 'DOCUMENTS_FICHIER_NON_RATTACHABLE', 'réécriture vers un fichier réservé refusée');
  assert.equal(lignes(cache.chemin), 1);
});

// ── Pièces d'achat (prompt, section 10) ─────────────────────────────────────

test('P0-B-23 puis P0-B-24, pièces d\'achat : une pièce sans document n\'est plus lue par toute la maison ; la personne qui l\'a déposée et « Modifier » de l\'Inventaire la lisent (P0-B-24, étape 2)', async () => {
  const piece = `${A}/achats/${nom('achat')}/1-facture.pdf`;
  assert.equal((await c.resp_cuisine_alpha.storage.from('documents').upload(piece, PDF, TYPE)).error, null, 'dépôt avant le document (flux de l\'Inventaire)');
  vieillir(piece);
  for (const cle of ['cuisinier_alpha', 'serveur_alpha']) {
    assert.equal(await lit(c[cle], piece), false, `${cle} : ne lit plus la pièce sans document`);
  }
  for (const cle of ['resp_cuisine_alpha', 'patron_alpha']) {
    assert.equal(await lit(c[cle], piece), true, `${cle} : lit la pièce sans document (déposant, ou « Modifier » de l'Inventaire)`);
  }
  assert.equal(await lit(c.patron_beta, piece), false, 'une autre maison non');
  const ligne = await c.patron_alpha.from('documents').insert({ id: nom('ligne'), etablissement_id: A, type: 'file', nom: 'x.pdf', storage_path: piece });
  assert.ok(ligne.error, 'une pièce d\'achat ne devient jamais un document de la maison');
});

// ── Migration ───────────────────────────────────────────────────────────────

testSchema('migration : rejeu idempotent, retour arrière (le défaut revient), rejeu du retour, reprise ; aucune donnée touchée', async () => {
  const sansTransaction = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
  // P0-B-24-CORRECTIF et le correctif de P0-B-23 (20261205e) sont posés par-dessus
  // dans la base locale, et P0-B-23 refuse son rejeu sous l'un comme sous l'autre
  // (D-24C-2). La séquence les retire d'abord (ordre sûr : correctif, 3, 2, 1) et
  // les repose à la fin, dans la même transaction annulée.
  const P24 = ['20261205b_achats_documents_droits', '20261205c_achats_pieces_confidentialite', '20261205d_inventaire_droits_gestes', '20261205e_documents_fichiers_correctif'];
  const SANS_24 = [...P24].reverse().map((m) => sansTransaction(fichier(`${m}.rollback.sql`))).join('\n') + '\nset local search_path to default;';
  const AVEC_24 = P24.map((m) => sansTransaction(fichier(`${m}.sql`))).join('\n') + '\nset local search_path to default;';
  const orphelin = `${A}/${nom('migration')}.pdf`;
  assert.equal((await service.storage.from('documents').upload(orphelin, PDF, TYPE)).error, null);
  try {
    const ETAT = `(select count(*) from pg_policies where schemaname = 'storage' and policyname in ('documents_storage_select', 'documents_storage_update', 'documents_storage_delete')
        and coalesce(qual, '') like '%document_fichier_lisible%')
      || ':' || (to_regprocedure('public.document_fichier_lisible(text, text, timestamptz)') is not null)
      || ':' || (select count(*) from pg_trigger where tgrelid = 'public.documents'::regclass and tgname in ('trg_documents_garde_fichier', 'trg_documents_noter_retrait'))
      || ':' || (to_regclass('public.documents_fichiers_retires') is not null)`;
    const DONNEES = `(select count(*) || ':' || md5(coalesce(string_agg(id || etablissement_id || nom || coalesce(storage_path, ''), ',' order by id), '')) from public.documents)
      || '/' || (select count(*) from storage.objects where bucket_id = 'documents')`;
    const vu = (etiquette) => `set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', ${L(persona('cuisinier_alpha').id)}, 'role', 'authenticated')::text, true);
select '${etiquette}=' || count(*) from storage.objects where bucket_id = 'documents' and name = ${L(orphelin)};
reset role;
select set_config('request.jwt.claims', '', true);`;
    const vide = psql(`select count(*) = 0 from public.documents_fichiers_retires;`) === 't';
    const sortie = psql(`begin;
select 'depart=' || ${ETAT};
select 'donnees=' || ${DONNEES};
${SANS_24}
${sansTransaction(MIGRATION)}
select 'rejeu=' || ${ETAT};
${vu('avec')}
${sansTransaction(RETOUR)}
select 'retour=' || ${ETAT};
${vu('sans')}
${sansTransaction(RETOUR)}
select 'retour_rejeu=' || ${ETAT};
${sansTransaction(MIGRATION)}
select 'reprise=' || ${ETAT};
${vu('reprise_vu')}
${AVEC_24}
select 'repose=' || ${ETAT};
select 'donnees_fin=' || ${DONNEES};
rollback;`);
    const r = Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
    assert.equal(r.depart, '3:true:2:true', 'migration installée dans la base locale');
    assert.equal(r.rejeu, '3:true:2:true');
    assert.equal(r.avec, '0', 'avec la migration, la maison ne voit pas l\'orphelin');
    assert.equal(r.retour, `0:false:0:${vide ? 'false' : 'true'}`, 'retour : policies de P0-B-11, journal supprimé seulement s\'il est vide');
    assert.equal(r.sans, '1', 'sans elle, l\'orphelin redevient visible (défaut d\'avant)');
    assert.equal(r.retour_rejeu, r.retour);
    assert.equal(r.reprise, '3:true:2:true');
    assert.equal(r.reprise_vu, '0');
    assert.equal(r.repose, r.depart, 'P0-B-24 reposé : état de départ');
    assert.equal(r.donnees_fin, r.donnees, 'ni l\'aller ni le retour ne touchent aux documents ni aux fichiers');
    assert.equal(psql(`select ${ETAT};`), r.depart, 'état d\'origine après l\'annulation');
  } finally {
    await service.storage.from('documents').remove([orphelin]);
  }
});
