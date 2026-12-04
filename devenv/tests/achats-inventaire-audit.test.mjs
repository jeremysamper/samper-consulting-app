// Écritures directes des achats et de l'Inventaire (lot P0-B-24-AUDIT, Partie 1,
// section 9 du prompt). Audit en lecture seule : rien n'est corrigé ici, aucune
// policy, aucune fonction ni aucun module n'est modifié.
//
// Vrais jetons locaux (personas du semis, droits par défaut), vrai service
// Storage, API REST et RPC comme l'écran. Chaque document, pièce et inventaire
// est posé par le rôle de service (ou en SQL), marqué MARQUE, puis relu en base
// après chaque geste : une réponse vide de l'API n'est pas une écriture refusée.
//
// Trois sortes de tests, comme p0b1.test.mjs :
// - « légitime » : les gardes en place (règlement, TVA, maison, compte désactivé)
//   tiennent ; ils passent aujourd'hui ;
// - « constat » : un comportement dont la décision reste à prendre ; il passe
//   aujourd'hui et décrit l'état réel ;
// - « P0-B : ... » marqués todo : l'état attendu par l'audit (écriture réservée
//   aux droits que l'écran demande). Ils échouent aujourd'hui.
//
// La lecture des pièces d'achat par toute la maison est déjà un constat de
// confidentialite-documents.test.mjs ; elle n'est pas répétée ici.
//
// Base locale seulement. Tout ce qui porte MARQUE est retiré à la fin, journaux
// compris (journal d'activité, journaux des saisies hors ligne), contrôle à zéro.
import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { clientAnonyme, clientService, connecter, persona, psql, sqlTexte, testComportement as test } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const L = sqlTexte;
const MARQUE = `essai-p0b24-${Date.now().toString(36)}`;
const PDF = Buffer.from('%PDF-1.4\n% pièce d\'essai P0-B-24, aucun contenu réel\n%%EOF\n');
const TYPE = { contentType: 'application/pdf', upsert: false };
const c = {};
const comptes = []; // comptes d'essai (Auth et profil), retirés à la fin
let service;
let n = 0;
const nom = (s) => `${MARQUE}-${s}-${(n += 1)}`;
const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** Document d'achat d'essai : une ligne, 10.00 HT, 10.81 TTC, réglé ou non. */
function documentAchat(etab = A, { regle = false } = {}) {
  const id = nom('achat');
  psql(`insert into public.achats_documents (id, etablissement_id, type_document, fournisseur_nom, numero, lignes, total_ht, total_ttc, tva_taux, regle_le)
    values (${L(id)}, ${L(etab)}, 'facture', 'Fournisseur d''essai', ${L(MARQUE)}, '[{"libelle":"Article d''essai","montantLigne":10}]'::jsonb, 10, 10.81, 8.1, ${regle ? 'current_date' : 'null'});`);
  return id;
}

/** État relu d'un document : maison|réglé le|TTC|TVA|libellé de la première ligne, ou « absent ». */
const etatDoc = (id) => psql(`select coalesce((select etablissement_id || '|' || coalesce(regle_le::text, '-') || '|' || coalesce(total_ttc::text, '-') || '|' || coalesce(tva_taux::text, '-')
  || '|' || coalesce(lignes->0->>'libelle', '-') from public.achats_documents where id = ${L(id)}), 'absent');`);

/** Inventaire d'essai : une ligne (10 en théorie, 2.00 l'unité), en cours ou validé. */
function inventaire(etab = A, { statut = 'en cours' } = {}) {
  const id = nom('inv');
  psql(`insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
    values (${L(id)}, ${L(etab)}, current_date, 'Essai P0-B-24', ${L(statut)}, 20,
      '[{"id":"l1","produit":"Article d''essai","unite":"kg","stockTheo":10,"prixUnit":2,"stockReel":10,"valeur":20}]'::jsonb);`);
  return id;
}

/** État relu d'un inventaire : statut|valeur totale|quantité comptée de la ligne, ou « absent ». */
const etatInv = (id) => psql(`select coalesce((select statut || '|' || valeur_totale || '|' || coalesce(lignes->0->>'stockReel', '-')
  from public.inventaires where id = ${L(id)}), 'absent');`);

const saisir = (client, inv, quantite) => client.rpc('inventaire_saisir_stock', {
  p_inventaire_id: inv, p_ligne_id: 'l1', p_stock_reel: quantite, p_compte_le: new Date().toISOString(), p_client_uuid: crypto.randomUUID(),
});

async function piece(etab, docId) {
  const chemin = `${etab}/achats/${docId}/1-essai.pdf`;
  const r = await service.storage.from('documents').upload(chemin, PDF, TYPE);
  assert.equal(r.error, null, `pièce d'essai : ${r.error?.message}`);
  return chemin;
}
/** Compte d'essai : compte Auth local, profil, session ouverte. */
async function compteEssai(libelle, role, etabs) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  comptes.push(data.user.id);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(data.user.id)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${etabs.map(L).join(',')}]::text[], true);`);
  const client = clientAnonyme();
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: data.user.id, client };
}
const objet = (chemin) => psql(`select count(*) from storage.objects where bucket_id = 'documents' and name = ${L(chemin)};`) === '1';

before(async () => {
  service = clientService();
  for (const cle of ['patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha', 'hote_alpha', 'desactive_alpha', 'patron_beta', 'patron_multi']) {
    c[cle] = await connecter(cle);
  }
  c.anonyme = clientAnonyme();
});

after(async () => {
  const objets = psql(`select coalesce(string_agg(name, '|'), '') from storage.objects where bucket_id = 'documents' and name like ${L(`%${MARQUE}%`)};`).split('|').filter(Boolean);
  if (objets.length) await service.storage.from('documents').remove(objets);
  psql(`delete from public.achats_documents where id like ${L(`${MARQUE}%`)} or numero = ${L(MARQUE)};
    delete from public.inventaires where id like ${L(`${MARQUE}%`)};
    delete from public.inventaire_saisies_offline where inventaire_id like ${L(`${MARQUE}%`)};
    delete from public.inventaire_modifs_offline where inventaire_id like ${L(`${MARQUE}%`)};
    delete from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)};
    delete from public.profiles where email like ${L(`${MARQUE}%`)};`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  const restes = psql(`select (select count(*) from storage.objects where name like ${L(`%${MARQUE}%`)})
    + (select count(*) from public.achats_documents where id like ${L(`${MARQUE}%`)} or numero = ${L(MARQUE)})
    + (select count(*) from public.inventaires where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.inventaire_saisies_offline where inventaire_id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.inventaire_modifs_offline where inventaire_id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.profiles where email like ${L(`${MARQUE}%`)})
    + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)});`);
  assert.equal(restes, '0', 'tout ce qui porte la marque du lot est retiré');
});

// ---------------------------------------------------------------- légitimes

test('légitime : sans « Régler les factures », un responsable de cuisine ne marque pas une facture réglée, ne change ni le montant ni la date d\'une facture réglée, ne la supprime pas (42501, ligne relue)', async () => {
  const ouvert = documentAchat(A);
  const avantOuvert = etatDoc(ouvert);
  const r1 = await c.resp_cuisine_alpha.from('achats_documents').update({ regle_le: aujourdhui(), regle_mode: 'virement' }).eq('id', ouvert);
  assert.equal(r1.error?.code, '42501');
  assert.equal(etatDoc(ouvert), avantOuvert);

  const regle = documentAchat(A, { regle: true });
  const avantRegle = etatDoc(regle);
  const r2 = await c.resp_cuisine_alpha.from('achats_documents').update({ total_ttc: 99 }).eq('id', regle);
  assert.equal(r2.error?.code, '42501');
  const r3 = await c.resp_cuisine_alpha.from('achats_documents').delete().eq('id', regle);
  assert.equal(r3.error?.code, '42501');
  assert.equal(etatDoc(regle), avantRegle);
});

test('légitime : le taux de TVA d\'une pièce est réservé à « Régler les factures » (42501 pour un responsable de cuisine)', async () => {
  const doc = documentAchat(A);
  const avant = etatDoc(doc);
  const r = await c.resp_cuisine_alpha.from('achats_documents').update({ tva_taux: 2.6 }).eq('id', doc);
  assert.equal(r.error?.code, '42501');
  assert.equal(etatDoc(doc), avant);
});

test('légitime : le patron (« Régler les factures » par défaut) marque une facture réglée puis annule le règlement', async () => {
  const doc = documentAchat(A);
  const r1 = await c.patron_alpha.from('achats_documents').update({ regle_le: aujourdhui(), regle_mode: 'virement' }).eq('id', doc);
  assert.equal(r1.error, null);
  assert.match(etatDoc(doc), new RegExp(`^${A}\\|${aujourdhui()}\\|`));
  const r2 = await c.patron_alpha.from('achats_documents').update({ regle_le: null, regle_mode: null, regle_note: null }).eq('id', doc);
  assert.equal(r2.error, null);
  assert.match(etatDoc(doc), new RegExp(`^${A}\\|-\\|`));
});

test('légitime : hors de la maison, rien : le patron de Bêta, un compte désactivé et anon ne lisent, ne créent, ne modifient ni ne suppriment un document d\'Alpha', async () => {
  for (const cle of ['patron_beta', 'desactive_alpha', 'anonyme']) {
    const doc = documentAchat(A);
    const avant = etatDoc(doc);
    const { data } = await c[cle].from('achats_documents').select('id').eq('id', doc);
    assert.equal((data || []).length, 0, `${cle} ne lit pas`);
    await c[cle].from('achats_documents').update({ lignes: [] }).eq('id', doc);
    await c[cle].from('achats_documents').delete().eq('id', doc);
    assert.equal(etatDoc(doc), avant, `${cle} ne modifie ni ne supprime`);
    const cree = nom('cree');
    await c[cle].from('achats_documents').insert({ id: cree, etablissement_id: A, numero: MARQUE, lignes: [] });
    assert.equal(etatDoc(cree), 'absent', `${cle} ne crée pas`);
  }
});

test('légitime : inventaire_modifier_ligne refuse un inventaire validé (not_applied, inventaire_valide), rien écrit', async () => {
  const inv = inventaire(A, { statut: 'validé' });
  const avant = etatInv(inv);
  const { data, error } = await c.resp_cuisine_alpha.rpc('inventaire_modifier_ligne', {
    p_inventaire_id: inv, p_ligne_id: 'l1', p_operation: 'maj', p_valeurs: { prixUnit: 50 }, p_fait_le: new Date().toISOString(), p_client_uuid: crypto.randomUUID(),
  });
  assert.equal(error, null);
  assert.deepEqual([data?.status, data?.raison], ['not_applied', 'inventaire_valide']);
  assert.equal(etatInv(inv), avant);
});

test('légitime : une maison étrangère ne compte pas un inventaire d\'Alpha (inventaire_absent sous la RLS) ; constat : la saisie refusée n\'est pas journalisée', async () => {
  const inv = inventaire(A);
  const avant = etatInv(inv);
  const { data, error } = await saisir(c.patron_beta, inv, 3);
  assert.equal(error, null);
  assert.deepEqual([data?.status, data?.raison], ['not_applied', 'inventaire_absent']);
  assert.equal(etatInv(inv), avant);
  // La file I-5 retire l'élément sur not_applied ; son commentaire dit la
  // saisie « journalisée côté base quoi qu'il arrive », ce qui est faux ici.
  assert.equal(psql(`select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(inv)};`), '0');
});

// ---------------------------------------------------------------- constats

test('constat, décision attendue : toute la maison lit les documents d\'achat, leurs lignes et leurs montants (serveur, hôte), quand l\'écran les réserve à la page Inventaire', async () => {
  const doc = documentAchat(A);
  for (const cle of ['serveur_alpha', 'hote_alpha']) {
    const { data } = await c[cle].from('achats_documents').select('id, total_ttc, lignes').eq('id', doc);
    assert.equal((data || []).length, 1, `${cle} lit le document`);
    assert.equal(Number(data[0].total_ttc), 10.81);
  }
});

test('constat, décision attendue : aucune unicité fournisseur et numéro, un même import passe deux fois', async () => {
  const numero = nom('numero');
  for (const id of [nom('import'), nom('import')]) {
    const r = await c.patron_alpha.from('achats_documents').insert({ id, etablissement_id: A, type_document: 'facture', fournisseur_nom: 'Fournisseur d\'essai', numero, lignes: [] });
    assert.equal(r.error, null);
  }
  assert.equal(psql(`select count(*) from public.achats_documents where etablissement_id = ${L(A)} and numero = ${L(numero)};`), '2');
  psql(`delete from public.achats_documents where numero = ${L(numero)};`);
});

test('constat : achats_documents n\'a aucun journal d\'activité (une modification par l\'API ne laisse aucune trace) ; supprimer un document efface son lien de rapprochement bancaire', async () => {
  const doc = documentAchat(A);
  const r = await c.patron_alpha.from('achats_documents').update({ lignes: [{ libelle: 'modifié', montantLigne: 12 }] }).eq('id', doc);
  assert.equal(r.error, null);
  assert.equal(psql(`select count(*) from public.journal_activite where ligne_id = ${L(doc)};`), '0');
  assert.equal(psql(`select count(*) from pg_trigger where tgrelid = 'public.achats_documents'::regclass and tgfoid = 'public.journal_activite_log'::regproc;`), '0');
  assert.equal(psql(`select confdeltype from pg_constraint where conname = 'releve_lignes_document_id_fkey';`), 'n', 'on delete set null');
});

test('constat, décision attendue : created_by est un texte écrit par le client (le patron crée un document au nom d\'une autre personne)', async () => {
  const id = nom('auteur');
  const r = await c.patron_alpha.from('achats_documents').insert({ id, etablissement_id: A, numero: MARQUE, lignes: [], created_by: persona('cuisinier_alpha').id });
  assert.equal(r.error, null);
  assert.equal(psql(`select created_by from public.achats_documents where id = ${L(id)};`), persona('cuisinier_alpha').id);
});

test('constat : un import interrompu par la désactivation du compte laisse une pièce orpheline (enregistrement et compensation refusés), lisible par la maison', async () => {
  const essai = await compteEssai('import-desactive', 'resp_cuisine', [A]);
  const doc = nom('import');
  const chemin = `${A}/achats/${doc}/1-essai.pdf`;
  const depot = await essai.client.storage.from('documents').upload(chemin, PDF, TYPE);
  assert.equal(depot.error, null, 'dépôt avant l\'enregistrement, comme l\'import');
  psql(`update public.profiles set actif = false where id = ${L(essai.id)};`);
  await essai.client.from('achats_documents').insert({ id: doc, etablissement_id: A, numero: MARQUE, lignes: [] });
  assert.equal(etatDoc(doc), 'absent', 'enregistrement refusé au compte désactivé');
  await essai.client.storage.from('documents').remove([chemin]);
  assert.ok(objet(chemin), 'compensation refusée : la pièce reste');
  const { data } = await c.serveur_alpha.storage.from('documents').createSignedUrl(chemin, 60);
  assert.ok(data?.signedUrl, 'la pièce orpheline est lisible par la maison (document_objet_visible)');
});

test('constat, décision attendue : pendant un import, une autre personne qui ouvre l\'Inventaire liste le dossier en cours et y ajoute sa pièce ; le document enregistré ensuite la porte', async () => {
  const doc = nom('import');
  const premiere = `${A}/achats/${doc}/1-facture.pdf`;
  const intruse = `${A}/achats/${doc}/2-ajout.pdf`;
  assert.equal((await c.resp_cuisine_alpha.storage.from('documents').upload(premiere, PDF, TYPE)).error, null);
  const { data: liste } = await c.patron_alpha.storage.from('documents').list(`${A}/achats/${doc}`, { limit: 10 });
  assert.deepEqual((liste || []).map((f) => f.name), ['1-facture.pdf'], 'le dossier d\'un import en cours est listable par la maison');
  assert.equal((await c.patron_alpha.storage.from('documents').upload(intruse, PDF, TYPE)).error, null, 'dépôt d\'une autre personne dans le même dossier');
  const r = await c.resp_cuisine_alpha.from('achats_documents').insert({ id: doc, etablissement_id: A, numero: MARQUE, lignes: [] });
  assert.equal(r.error, null);
  assert.ok(objet(premiere) && objet(intruse), 'le document porte les deux pièces');
});

test('constat (hypothèse du backlog confirmée) : supprimer un document d\'achat fait retomber ses pièces dans la règle d\'un dépôt sans document : lues par la maison, dossier rouvert au dépôt', async () => {
  const doc = nom('import');
  const chemin = `${A}/achats/${doc}/1-facture.pdf`;
  assert.equal((await c.resp_cuisine_alpha.storage.from('documents').upload(chemin, PDF, TYPE)).error, null);
  assert.equal((await c.resp_cuisine_alpha.from('achats_documents').insert({ id: doc, etablissement_id: A, numero: MARQUE, lignes: [] })).error, null);
  const ajoutAvant = `${A}/achats/${doc}/2-avant.pdf`;
  assert.ok((await c.patron_alpha.storage.from('documents').upload(ajoutAvant, PDF, TYPE)).error, 'document enregistré : dossier fermé au dépôt');
  assert.equal((await c.patron_alpha.from('achats_documents').delete().eq('id', doc).select('id')).data?.length, 1, 'suppression par « Modifier », sans retrait des pièces');
  assert.ok(objet(chemin), 'la pièce reste');
  const { data } = await c.serveur_alpha.storage.from('documents').createSignedUrl(chemin, 60);
  assert.ok(data?.signedUrl, 'lue par toute la maison');
  const ajoutApres = `${A}/achats/${doc}/2-apres.pdf`;
  assert.equal((await c.patron_alpha.storage.from('documents').upload(ajoutApres, PDF, TYPE)).error, null, 'dossier rouvert au dépôt');
});

// ---------------------------------------------------------------- P0-B-24 (todo)

test('P0-B : un cuisinier sans la page Inventaire ne devrait pas pouvoir créer un document d\'achat', { todo: 'P0-B-24, policy achats_doc_ins (maison seule, aucun droit) : l\'écran demande la page Inventaire, l\'API REST ne demande que la maison' }, async () => {
  const id = nom('cree');
  await c.cuisinier_alpha.from('achats_documents').insert({ id, etablissement_id: A, type_document: 'facture', numero: MARQUE, lignes: [{ libelle: 'Article d\'essai', montantLigne: 500 }], total_ttc: 500 });
  assert.equal(etatDoc(id), 'absent');
});

test('P0-B : un serveur ne devrait pas pouvoir modifier les lignes et le montant d\'une facture non réglée', { todo: 'P0-B-24, policy achats_doc_upd (maison seule) : lignes et total_ttc réécrits ; la garde du règlement ne couvre que les factures réglées' }, async () => {
  const doc = documentAchat(A);
  const avant = etatDoc(doc);
  await c.serveur_alpha.from('achats_documents').update({ total_ttc: 1, lignes: [{ libelle: 'modifié', montantLigne: 1 }] }).eq('id', doc);
  assert.equal(etatDoc(doc), avant);
});

test('P0-B : un serveur ne devrait pas pouvoir supprimer une facture non réglée (ses pièces resteraient orphelines)', { todo: 'P0-B-24, policy achats_doc_del (maison seule) : le document est supprimé par l\'API, sa pièce reste dans le bucket et son dossier se rouvre au dépôt' }, async () => {
  const doc = documentAchat(A);
  const chemin = await piece(A, doc);
  await c.serveur_alpha.from('achats_documents').delete().eq('id', doc);
  assert.ok(objet(chemin), 'la pièce reste en place dans les deux cas');
  assert.notEqual(etatDoc(doc), 'absent');
});

test('P0-B : un document d\'achat ne devrait pas changer de maison (ses pièces restent sous le chemin de l\'ancienne)', { todo: 'P0-B-24 (P2), policy achats_doc_upd : un patron de deux maisons passe etablissement_id d\'Alpha à Bêta ; la pièce reste sous etab-alpha/achats/' }, async () => {
  const doc = documentAchat(A);
  const chemin = await piece(A, doc);
  await c.patron_multi.from('achats_documents').update({ etablissement_id: B }).eq('id', doc);
  assert.ok(objet(chemin));
  assert.match(etatDoc(doc), new RegExp(`^${A}\\|`));
});

test('P0-B : un serveur ne devrait pas pouvoir compter un inventaire par inventaire_saisir_stock', { todo: 'P0-B-24, RPC inventaire_saisir_stock en SECURITY INVOKER sous la policy inventaires (maison seule) : la quantité et la valeur totale sont réécrites' }, async () => {
  const inv = inventaire(A);
  const avant = etatInv(inv);
  await saisir(c.serveur_alpha, inv, 3);
  assert.equal(etatInv(inv), avant);
});

test('P0-B : inventaire_saisir_stock ne devrait pas réécrire un inventaire validé (inventaire_modifier_ligne le refuse)', { todo: 'P0-B-24, RPC inventaire_saisir_stock et _zone sans contrôle du statut : un comptage tardif (en ligne ou rejoué par la file I-5) change la quantité et la valeur d\'un inventaire validé' }, async () => {
  const inv = inventaire(A, { statut: 'validé' });
  const avant = etatInv(inv);
  const { data } = await saisir(c.resp_cuisine_alpha, inv, 3);
  assert.equal(data?.status, 'not_applied');
  assert.equal(etatInv(inv), avant);
});

test('P0-B : un serveur ne devrait pas pouvoir rouvrir ni réécrire un inventaire validé par l\'API REST', { todo: 'P0-B-24, policy inventaires (maison seule) : statut repassé « en cours » et valeur totale réécrite ; l\'écran demande « Modifier » de l\'Inventaire pour rouvrir' }, async () => {
  const inv = inventaire(A, { statut: 'validé' });
  const avant = etatInv(inv);
  await c.serveur_alpha.from('inventaires').update({ statut: 'en cours', valeur_totale: 1 }).eq('id', inv);
  assert.equal(etatInv(inv), avant);
});

test('P0-B : une facture réglée ne devrait pas pouvoir être exclue, changer de type ni de total HT sans « Régler les factures » (elle sortirait de l\'export fiduciaire et du relevé de TVA)', { todo: 'P0-B-24 (P1), garde achats_documents_garde_reglement : seuls total_ttc, date_echeance et date_document sont gardés sur une facture réglée ; exclu, type_document, total_ht, fournisseur, numéro et lignes restent ouverts à toute la maison' }, async () => {
  const doc = documentAchat(A, { regle: true });
  await c.serveur_alpha.from('achats_documents').update({ exclu: true, type_document: 'bon_livraison', total_ht: 1 }).eq('id', doc);
  assert.equal(psql(`select exclu || '|' || type_document || '|' || total_ht from public.achats_documents where id = ${L(doc)};`), 'false|facture|10');
});

test('P0-B : la compensation d\'un import dont la réponse de création est perdue ne devrait pas retirer la pièce d\'un document enregistré', { todo: 'P0-B-24 (P1), ImportDocumentsAchats.jsx et policy documents_stockage_ecriture : le document existe, la pièce est retirée par la compensation (removeAchatsPieces sur échec apparent) ; le justificatif est perdu sans message' }, async () => {
  const doc = nom('import');
  const chemin = `${A}/achats/${doc}/1-essai.pdf`;
  const depot = await c.resp_cuisine_alpha.storage.from('documents').upload(chemin, PDF, TYPE);
  assert.equal(depot.error, null);
  const r = await c.resp_cuisine_alpha.from('achats_documents').insert({ id: doc, etablissement_id: A, numero: MARQUE, lignes: [] });
  assert.equal(r.error, null, 'le document est enregistré ; la réponse est supposée perdue');
  await c.resp_cuisine_alpha.storage.from('documents').remove([chemin]);
  assert.notEqual(etatDoc(doc), 'absent');
  assert.ok(objet(chemin), 'la pièce d\'un document enregistré reste');
});
