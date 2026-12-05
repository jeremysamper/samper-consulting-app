// Écritures directes des achats et de l'Inventaire : audit du lot P0-B-24-AUDIT
// (Partie 1, section 9 du prompt), puis corrections du lot P0-B-24-CORRECTIF,
// étapes 1 à 3 (décisions D-24-1 à D-24-7 du Lead, 04.12.2026) :
//   supabase/migrations/20261205b_achats_documents_droits.sql
//   supabase/migrations/20261205c_achats_pieces_confidentialite.sql
//   supabase/migrations/20261205d_inventaire_droits_gestes.sql
//
// Vrais jetons locaux (personas du semis, droits par défaut, comptes d'essai à
// droits personnalisés), vrai service Storage, API REST et RPC comme l'écran.
// Chaque document, pièce et inventaire est posé par le rôle de service (ou en
// SQL), marqué MARQUE, puis relu en base après chaque geste : une réponse vide
// de l'API n'est pas une écriture refusée.
//
// Quatre sortes de tests :
// - « légitime » : les gardes d'avant le lot (règlement, TVA, maison, compte
//   désactivé) tiennent toujours ;
// - « P0-B-24 corrigé » : les neuf todo de l'audit, devenus de vrais tests ;
// - « écran » : les parcours légitimes que la correction doit laisser passer
//   (import, règlement, rapprochement, comptage, validation, réouverture) ;
// - « constat » : un comportement dont la décision reste à prendre ou qui est
//   hors du lot (lecture des lignes et montants en B2, unicité au front).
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
const id = (cle) => persona(cle).id;

/** Document d'achat d'essai : une ligne, 10.00 HT, 10.81 TTC, réglé ou non, fournisseur éventuel. */
function documentAchat(etab = A, { regle = false, fournisseur = null } = {}) {
  const doc = nom('achat');
  psql(`insert into public.achats_documents (id, etablissement_id, type_document, fournisseur_nom, fournisseur_id, numero, lignes, total_ht, total_ttc, tva_taux, regle_le)
    values (${L(doc)}, ${L(etab)}, 'facture', 'Fournisseur d''essai', ${fournisseur ? L(fournisseur) : 'null'}, ${L(MARQUE)}, '[{"libelle":"Article d''essai","montantLigne":10}]'::jsonb, 10, 10.81, 8.1, ${regle ? 'current_date' : 'null'});`);
  return doc;
}

/** État relu d'un document : maison|réglé le|TTC|TVA|libellé de la première ligne, ou « absent ». */
const etatDoc = (doc) => psql(`select coalesce((select etablissement_id || '|' || coalesce(regle_le::text, '-') || '|' || coalesce(total_ttc::text, '-') || '|' || coalesce(tva_taux::text, '-')
  || '|' || coalesce(lignes->0->>'libelle', '-') from public.achats_documents where id = ${L(doc)}), 'absent');`);
/** Colonnes qui partent en comptabilité : exclu|type|HT|fournisseur|numéro. */
const compta = (doc) => psql(`select exclu || '|' || type_document || '|' || coalesce(total_ht::text, '-') || '|' || coalesce(fournisseur_nom, '-') || '|' || coalesce(numero, '-')
  from public.achats_documents where id = ${L(doc)};`);

/** Inventaire d'essai : une ligne (10 en théorie, 2.00 l'unité), en cours ou validé. */
function inventaire(etab = A, { statut = 'en cours' } = {}) {
  const inv = nom('inv');
  psql(`insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
    values (${L(inv)}, ${L(etab)}, current_date, 'Essai P0-B-24', ${L(statut)}, 20,
      '[{"id":"l1","produit":"Article d''essai","unite":"kg","stockTheo":10,"prixUnit":2,"stockReel":10,"valeur":20}]'::jsonb);`);
  return inv;
}

/** État relu d'un inventaire : statut|valeur totale|quantité comptée de la ligne, ou « absent ». */
const etatInv = (inv) => psql(`select coalesce((select statut || '|' || valeur_totale || '|' || coalesce(lignes->0->>'stockReel', '-')
  from public.inventaires where id = ${L(inv)}), 'absent');`);

const saisir = (client, inv, quantite, { uuid = crypto.randomUUID(), le = new Date().toISOString(), ligne = 'l1' } = {}) => client.rpc('inventaire_saisir_stock', {
  p_inventaire_id: inv, p_ligne_id: ligne, p_stock_reel: quantite, p_compte_le: le, p_client_uuid: uuid,
});
const saisirZone = (client, inv, quantite, uuid = crypto.randomUUID()) => client.rpc('inventaire_saisir_stock_zone', {
  p_inventaire_id: inv, p_ligne_id: 'l1', p_zone: 'Chambre froide', p_stock_reel: quantite, p_compte_le: new Date().toISOString(), p_client_uuid: uuid,
});
const modifierLigne = (client, inv, valeurs, uuid = crypto.randomUUID()) => client.rpc('inventaire_modifier_ligne', {
  p_inventaire_id: inv, p_ligne_id: 'l1', p_operation: 'maj', p_valeurs: valeurs, p_fait_le: new Date().toISOString(), p_client_uuid: uuid,
});
/** Ligne relue d'un journal hors ligne : maison|appliqué|motif, ou « absente ». */
const journal = (table, uuid) => psql(`select coalesce((select coalesce(etablissement_id, '-') || '|' || applique || '|' || coalesce(raison, '-')
  from public.${table} where client_uuid = ${L(uuid)}), 'absente');`);

async function piece(etab, docId) {
  const chemin = `${etab}/achats/${docId}/1-essai.pdf`;
  const r = await service.storage.from('documents').upload(chemin, PDF, TYPE);
  assert.equal(r.error, null, `pièce d'essai : ${r.error?.message}`);
  return chemin;
}
/** Compte d'essai : compte Auth local, profil, droits personnalisés éventuels, session ouverte. */
async function compteEssai(libelle, role, etabs, perms = null) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  comptes.push(data.user.id);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(data.user.id)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${etabs.map(L).join(',')}]::text[], true);`);
  if (perms) psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(data.user.id)}, ${L(JSON.stringify(perms))}::jsonb);`);
  const client = clientAnonyme();
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: data.user.id, client };
}
const objet = (chemin) => psql(`select count(*) from storage.objects where bucket_id = 'documents' and name = ${L(chemin)};`) === '1';
const lit = async (client, chemin) => !!(await client.storage.from('documents').createSignedUrl(chemin, 60)).data?.signedUrl;

before(async () => {
  service = clientService();
  for (const cle of ['patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha', 'hote_alpha', 'desactive_alpha', 'patron_beta', 'patron_multi']) {
    c[cle] = await connecter(cle);
  }
  c.anonyme = clientAnonyme();
  // Page Inventaire sans « Modifier » ; Comptabilité et « Régler les factures » sans la page Inventaire.
  c.inventaire_seul = (await compteEssai('inventaire-seul', 'cuisinier', [A], { inventaire: true, 'manage:inventaire': false })).client;
  c.comptable = (await compteEssai('comptable', 'hote', [A], { inventaire: false, comptabilite: true, 'manage:factures_achat': true })).client;
});

after(async () => {
  const objets = psql(`select coalesce(string_agg(name, '|'), '') from storage.objects where bucket_id = 'documents' and name like ${L(`%${MARQUE}%`)};`).split('|').filter(Boolean);
  if (objets.length) await service.storage.from('documents').remove(objets);
  psql(`delete from public.releve_lignes where id like ${L(`${MARQUE}%`)};
    delete from public.releves_bancaires where id like ${L(`${MARQUE}%`)};
    delete from public.achats_documents where id like ${L(`${MARQUE}%`)} or numero = ${L(MARQUE)};
    delete from public.fournisseurs where id like ${L(`${MARQUE}%`)};
    delete from public.inventaires where id like ${L(`${MARQUE}%`)};
    delete from public.inventaire_saisies_offline where inventaire_id like ${L(`${MARQUE}%`)};
    delete from public.inventaire_modifs_offline where inventaire_id like ${L(`${MARQUE}%`)};
    delete from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)};
    delete from public.permissions_utilisateurs where user_id in (select id from public.profiles where email like ${L(`${MARQUE}%`)});
    delete from public.profiles where email like ${L(`${MARQUE}%`)};`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  const restes = psql(`select (select count(*) from storage.objects where name like ${L(`%${MARQUE}%`)})
    + (select count(*) from public.releve_lignes where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.releves_bancaires where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.achats_documents where id like ${L(`${MARQUE}%`)} or numero = ${L(MARQUE)})
    + (select count(*) from public.fournisseurs where id like ${L(`${MARQUE}%`)})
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

test('légitime : inventaire_modifier_ligne refuse un inventaire validé (not_applied, inventaire_valide), rien écrit ; le refus est désormais journalisé avec son motif', async () => {
  const inv = inventaire(A, { statut: 'validé' });
  const avant = etatInv(inv);
  const uuid = crypto.randomUUID();
  const { data, error } = await modifierLigne(c.resp_cuisine_alpha, inv, { prixUnit: 50 }, uuid);
  assert.equal(error, null);
  assert.deepEqual([data?.status, data?.raison], ['not_applied', 'inventaire_valide']);
  assert.equal(etatInv(inv), avant);
  assert.equal(journal('inventaire_modifs_offline', uuid), `${A}|false|inventaire_valide`);
});

test('légitime : une maison étrangère ne compte pas un inventaire d\'Alpha ; la réponse reste inventaire_absent (aucun indice d\'existence) et le refus est journalisé hors_maison, sans maison (P0-B-24-07)', async () => {
  const inv = inventaire(A);
  const avant = etatInv(inv);
  const uuid = crypto.randomUUID();
  const { data, error } = await saisir(c.patron_beta, inv, 3, { uuid });
  assert.equal(error, null);
  assert.deepEqual([data?.status, data?.raison], ['not_applied', 'inventaire_absent']);
  assert.equal(etatInv(inv), avant);
  assert.equal(journal('inventaire_saisies_offline', uuid), '-|false|hors_maison');
  const { data: lu } = await c.patron_beta.from('inventaire_saisies_offline').select('client_uuid, raison').eq('client_uuid', uuid);
  assert.equal(lu?.length, 1, 'son auteur relit sa saisie refusée (lecture de ses propres lignes)');
});

// ---------------------------------------------------------------- P0-B-24 corrigé

test('P0-B-24 corrigé : un cuisinier sans la page Inventaire ne crée pas de document d\'achat (42501, rien écrit)', async () => {
  const doc = nom('cree');
  const r = await c.cuisinier_alpha.from('achats_documents').insert({ id: doc, etablissement_id: A, type_document: 'facture', numero: MARQUE, lignes: [{ libelle: 'Article d\'essai', montantLigne: 500 }], total_ttc: 500 });
  assert.equal(r.error?.code, '42501');
  assert.equal(etatDoc(doc), 'absent');
});

test('P0-B-24 corrigé : un serveur ne modifie ni les lignes ni le montant d\'une facture non réglée (aucune ligne touchée)', async () => {
  const doc = documentAchat(A);
  const avant = etatDoc(doc);
  const r = await c.serveur_alpha.from('achats_documents').update({ total_ttc: 1, lignes: [{ libelle: 'modifié', montantLigne: 1 }] }).eq('id', doc).select('id');
  assert.equal(r.data?.length || 0, 0);
  assert.equal(etatDoc(doc), avant);
});

test('P0-B-24 corrigé : un serveur ne supprime pas une facture non réglée ; sa pièce reste avec elle', async () => {
  const doc = documentAchat(A);
  const chemin = await piece(A, doc);
  const r = await c.serveur_alpha.from('achats_documents').delete().eq('id', doc).select('id');
  assert.equal(r.data?.length || 0, 0);
  assert.ok(objet(chemin), 'la pièce reste en place');
  assert.notEqual(etatDoc(doc), 'absent');
});

test('P0-B-24 corrigé : un document d\'achat ne change pas de maison, même pour un patron des deux maisons (23514, ACHATS_ETABLISSEMENT_FIXE)', async () => {
  const doc = documentAchat(A);
  const chemin = await piece(A, doc);
  const r = await c.patron_multi.from('achats_documents').update({ etablissement_id: B }).eq('id', doc);
  assert.equal(r.error?.code, '23514');
  assert.equal(r.error?.details, 'ACHATS_ETABLISSEMENT_FIXE');
  assert.ok(objet(chemin));
  assert.match(etatDoc(doc), new RegExp(`^${A}\\|`));
});

test('P0-B-24 corrigé : un inventaire ne change pas de maison, en cours ou validé, même pour un patron des deux maisons (23514, INVENTAIRE_ETABLISSEMENT_FIXE) ; il se renomme toujours', async () => {
  for (const statut of ['en cours', 'validé']) {
    const inv = inventaire(A, { statut });
    const r = await c.patron_multi.from('inventaires').update({ etablissement_id: B }).eq('id', inv);
    assert.equal(r.error?.code, '23514', `${statut} : ${r.error?.message}`);
    assert.equal(r.error?.details, 'INVENTAIRE_ETABLISSEMENT_FIXE');
    assert.equal(psql(`select etablissement_id || '|' || ${L(statut)} from public.inventaires where id = ${L(inv)};`), `${A}|${statut}`);
    const n = await c.patron_multi.from('inventaires').update({ nom: 'Essai P0-B-24 renommé' }).eq('id', inv).select('nom');
    assert.equal(n.error, null, `${statut} : renommage ${n.error?.message}`);
    assert.equal(n.data?.[0]?.nom, 'Essai P0-B-24 renommé');
  }
});

test('P0-B-24 corrigé : un serveur ne compte pas un inventaire, ni par inventaire_saisir_stock, ni par _zone, ni par inventaire_modifier_ligne (droit_absent, journalisé avec la maison)', async () => {
  const inv = inventaire(A);
  const avant = etatInv(inv);
  const u1 = crypto.randomUUID();
  const u2 = crypto.randomUUID();
  const u3 = crypto.randomUUID();
  const r1 = await saisir(c.serveur_alpha, inv, 3, { uuid: u1 });
  const r2 = await saisirZone(c.serveur_alpha, inv, 3, u2);
  const r3 = await modifierLigne(c.serveur_alpha, inv, { prixUnit: 50 }, u3);
  for (const r of [r1, r2, r3]) {
    assert.equal(r.error, null);
    assert.deepEqual([r.data?.status, r.data?.raison], ['not_applied', 'droit_absent']);
  }
  assert.equal(etatInv(inv), avant);
  assert.equal(journal('inventaire_saisies_offline', u1), `${A}|false|droit_absent`);
  assert.equal(journal('inventaire_saisies_offline', u2), `${A}|false|droit_absent`);
  assert.equal(journal('inventaire_modifs_offline', u3), `${A}|false|droit_absent`);
});

test('P0-B-24 corrigé : inventaire_saisir_stock et _zone ne réécrivent plus un inventaire validé (not_applied, inventaire_valide, journalisé), en ligne comme au rejeu de la file', async () => {
  const inv = inventaire(A, { statut: 'validé' });
  const avant = etatInv(inv);
  const u1 = crypto.randomUUID();
  const u2 = crypto.randomUUID();
  const r1 = await saisir(c.resp_cuisine_alpha, inv, 3, { uuid: u1 });
  const r2 = await saisirZone(c.resp_cuisine_alpha, inv, 3, u2);
  for (const r of [r1, r2]) assert.deepEqual([r.data?.status, r.data?.raison], ['not_applied', 'inventaire_valide']);
  assert.equal(etatInv(inv), avant);
  assert.equal(journal('inventaire_saisies_offline', u1), `${A}|false|inventaire_valide`);
  assert.equal(journal('inventaire_saisies_offline', u2), `${A}|false|inventaire_valide`);
  const rejeu = await saisir(c.resp_cuisine_alpha, inv, 3, { uuid: u1 });
  assert.equal(rejeu.data?.status, 'duplicate', 'le rejeu du même geste est reconnu, rien ne change');
  assert.equal(etatInv(inv), avant);
});

test('P0-B-24 corrigé : un inventaire validé ne se rouvre ni ne se réécrit sans « Modifier » de l\'Inventaire (serveur : aucune ligne ; page sans « Modifier » : 42501)', async () => {
  const inv = inventaire(A, { statut: 'validé' });
  const avant = etatInv(inv);
  const r1 = await c.serveur_alpha.from('inventaires').update({ statut: 'en cours', valeur_totale: 1 }).eq('id', inv).select('id');
  assert.equal(r1.data?.length || 0, 0);
  const r2 = await c.inventaire_seul.from('inventaires').update({ statut: 'en cours' }).eq('id', inv);
  assert.equal(r2.error?.code, '42501');
  assert.match(r2.error?.message || '', /rouvrir un inventaire validé/);
  assert.equal(etatInv(inv), avant);
});

test('P0-B-24 corrigé : une facture réglée garde exclu, type, HT, fournisseur et numéro sans « Régler les factures » (serveur : aucune ligne ; responsable de cuisine : 42501 à chaque colonne) ; le patron les corrige', async () => {
  const doc = documentAchat(A, { regle: true });
  const avant = compta(doc);
  assert.equal(avant, 'false|facture|10|Fournisseur d\'essai|' + MARQUE);
  const r0 = await c.serveur_alpha.from('achats_documents').update({ exclu: true, type_document: 'bon_livraison', total_ht: 1 }).eq('id', doc).select('id');
  assert.equal(r0.data?.length || 0, 0);
  for (const patch of [{ exclu: true }, { type_document: 'bon_livraison' }, { total_ht: 1 }, { fournisseur_nom: 'Autre' }, { numero: 'AUTRE-1' }]) {
    const r = await c.resp_cuisine_alpha.from('achats_documents').update(patch).eq('id', doc);
    assert.equal(r.error?.code, '42501', `${Object.keys(patch)[0]} refusé`);
    assert.match(r.error?.message || '', /Cette facture est réglée/);
  }
  assert.equal(compta(doc), avant);
  const r = await c.patron_alpha.from('achats_documents').update({ type_document: 'bon_livraison', total_ht: 9 }).eq('id', doc);
  assert.equal(r.error, null, 'le patron (droit de régler) corrige');
  assert.equal(compta(doc), `false|bon_livraison|9|Fournisseur d'essai|${MARQUE}`);
});

test('P0-B-24 corrigé : la compensation d\'un import dont la réponse de création est perdue ne retire plus la pièce du document enregistré (D-24-3)', async () => {
  const doc = nom('import');
  const chemin = `${A}/achats/${doc}/1-essai.pdf`;
  const depot = await c.resp_cuisine_alpha.storage.from('documents').upload(chemin, PDF, TYPE);
  assert.equal(depot.error, null);
  const r = await c.resp_cuisine_alpha.from('achats_documents').insert({ id: doc, etablissement_id: A, numero: MARQUE, lignes: [] });
  assert.equal(r.error, null, 'le document est enregistré ; la réponse est supposée perdue');
  const { data } = await c.resp_cuisine_alpha.storage.from('documents').remove([chemin]);
  assert.equal((data || []).length, 0, 'retrait refusé');
  assert.notEqual(etatDoc(doc), 'absent');
  assert.ok(objet(chemin), 'la pièce d\'un document enregistré reste');
});

// ---------------------------------------------------------------- écran

test('écran : l\'import d\'un responsable de cuisine passe (upsert comme upsertAchatsDocument, création puis mise à jour sur conflit) ; l\'auteur est posé par la base ; le journal d\'activité garde chaque écriture avec ses colonnes', async () => {
  const doc = nom('import');
  const payload = {
    id: doc, etablissement_id: A, perimetre: 'Général', type_document: 'facture', fournisseur_nom: 'Fournisseur d\'essai', fournisseur_id: null,
    numero: MARQUE, date_document: aujourdhui(), total_ht: 10, lignes: [{ libelle: 'Article d\'essai', montantLigne: 10 }], exclu: false,
    source: 'pdf', nom_fichier: 'facture.pdf', created_by: id('cuisinier_alpha'),
    total_ttc: 10.81, date_echeance: null, tva_taux: 8.1, montant_tva: 0.81,
  };
  const cree = await c.resp_cuisine_alpha.from('achats_documents').upsert(payload).select().single();
  assert.equal(cree.error, null, `création : ${cree.error?.message}`);
  assert.equal(cree.data.created_by, id('resp_cuisine_alpha'), 'created_by posé par la base, pas par le client');
  const { total_ttc: _t, date_echeance: _e, tva_taux: _v, montant_tva: _m, ...rattachement } = payload;
  const maj = await c.resp_cuisine_alpha.from('achats_documents')
    .upsert({ ...rattachement, lignes: [{ libelle: 'Article vérifié', montantLigne: 10 }], created_by: id('patron_alpha') }).select().single();
  assert.equal(maj.error, null, `mise à jour sur conflit : ${maj.error?.message}`);
  assert.equal(maj.data.lignes[0].libelle, 'Article vérifié');
  assert.equal(maj.data.created_by, id('resp_cuisine_alpha'), 'l\'auteur ne change pas à la mise à jour');
  assert.equal(psql(`select string_agg(operation || ':' || coalesce(acteur_id, '-') || ':' || coalesce(array_to_string(colonnes_modifiees, ','), '-'), ' ' order by created_at, operation)
    from public.journal_activite where module = 'achats_documents' and ligne_id = ${L(doc)};`),
  `INSERT:${id('resp_cuisine_alpha')}:- UPDATE:${id('resp_cuisine_alpha')}:lignes`);
});

test('écran : un upsert qui renvoie une facture réglée sans changer ce qui part en comptabilité passe pour qui ouvre l\'Inventaire (rattachement des lignes, état un peu ancien)', async () => {
  const doc = documentAchat(A, { regle: true });
  const r = await c.resp_cuisine_alpha.from('achats_documents').upsert({
    id: doc, etablissement_id: A, perimetre: 'Général', type_document: 'facture', fournisseur_nom: 'Fournisseur d\'essai', fournisseur_id: null,
    numero: MARQUE, date_document: null, total_ht: 10, lignes: [{ libelle: 'Article rattaché', montantLigne: 10, produitId: 'p1' }], exclu: false,
    source: null, nom_fichier: null, created_by: null,
  }).select().single();
  assert.equal(r.error, null, `upsert d'une facture réglée inchangée : ${r.error?.message}`);
  assert.match(etatDoc(doc), /\|Article rattaché$/);
});

test('écran : la Comptabilité règle et rapproche (patron : règlement « nouveau » puis liaison de la ligne du relevé) ; un compte Comptabilité et « Régler les factures » sans la page Inventaire règle aussi, mais ne crée pas de document', async () => {
  const doc = documentAchat(A);
  const releve = nom('releve');
  const ligne = nom('ligne');
  psql(`insert into public.releves_bancaires (id, etablissement_id, format) values (${L(releve)}, ${L(A)}, 'camt053');
    insert into public.releve_lignes (id, etablissement_id, releve_id, cle, date_operation, montant) values (${L(ligne)}, ${L(A)}, ${L(releve)}, ${L(ligne)}, current_date, -10.81);`);
  const regle = await c.patron_alpha.from('achats_documents').update({ regle_le: aujourdhui(), regle_mode: 'virement', regle_note: 'Relevé bancaire' }).in('id', [doc]).is('regle_le', null).select();
  assert.equal(regle.error, null);
  assert.equal(regle.data?.length, 1);
  const lie = await c.patron_alpha.from('releve_lignes').update({ document_id: doc, rapprochement: 'manuel', rapproche_le: new Date().toISOString(), rapproche_par: id('patron_alpha') }).eq('id', ligne);
  assert.equal(lie.error, null);
  assert.equal(psql(`select document_id from public.releve_lignes where id = ${L(ligne)};`), doc);

  const autre = documentAchat(A);
  const r = await c.comptable.from('achats_documents').update({ regle_le: aujourdhui(), regle_mode: 'virement' }).in('id', [autre]).is('regle_le', null).select();
  assert.equal(r.error, null);
  assert.equal(r.data?.length, 1, 'règlement par la Comptabilité sans la page Inventaire');
  const cree = nom('cree');
  const ins = await c.comptable.from('achats_documents').insert({ id: cree, etablissement_id: A, numero: MARQUE, lignes: [] });
  assert.equal(ins.error?.code, '42501', 'création réservée à la page Inventaire');
  assert.equal(etatDoc(cree), 'absent');
});

test('écran : supprimer la fiche d\'un fournisseur vide le fournisseur d\'une facture réglée (clé étrangère), même pour un compte sans « Régler les factures »', async () => {
  const fournisseur = nom('fourn');
  psql(`insert into public.fournisseurs (id, etablissement_id, nom) values (${L(fournisseur)}, ${L(A)}, 'Fournisseur d''essai');`);
  const doc = documentAchat(A, { regle: true, fournisseur });
  const r = await c.resp_cuisine_alpha.from('fournisseurs').delete().eq('id', fournisseur).select('id');
  assert.equal(r.error, null, `suppression du fournisseur : ${r.error?.message}`);
  assert.equal(r.data?.length, 1);
  assert.equal(psql(`select coalesce(fournisseur_id, 'vide') || '|' || coalesce(regle_le::text, '-') from public.achats_documents where id = ${L(doc)};`), `vide|${aujourdhui()}`);
});

test('écran : exclure un document du calcul demande « Modifier » de l\'Inventaire (page seule : 42501 ; lignes toujours permises) ; le patron exclut', async () => {
  const doc = documentAchat(A);
  const r1 = await c.inventaire_seul.from('achats_documents').update({ exclu: true }).eq('id', doc);
  assert.equal(r1.error?.code, '42501');
  const r2 = await c.inventaire_seul.from('achats_documents').update({ lignes: [{ libelle: 'Vérifié', montantLigne: 10 }] }).eq('id', doc);
  assert.equal(r2.error, null, '« Vérifier la lecture » reste ouvert à qui ouvre l\'Inventaire');
  const r3 = await c.patron_alpha.from('achats_documents').update({ exclu: true }).eq('id', doc);
  assert.equal(r3.error, null);
  assert.match(compta(doc), /^true\|/);
});

test('écran : un document ne naît pas exclu sans « Modifier » (création par la page seule : 42501, rien n\'est créé ; upsert qui exclut un document existant : 42501) ; le renvoi par upsert d\'un document déjà exclu passe ; le patron crée un document exclu', async () => {
  const ligne = (doc, extra = {}) => ({
    id: doc, etablissement_id: A, perimetre: 'Général', type_document: 'facture', fournisseur_nom: 'Fournisseur d\'essai', fournisseur_id: null,
    numero: MARQUE, date_document: null, total_ht: 10, lignes: [{ libelle: 'Article d\'essai', montantLigne: 10 }], exclu: true,
    source: null, nom_fichier: null, created_by: null, ...extra,
  });
  const neuf = nom('neuf-exclu');
  const r1 = await c.inventaire_seul.from('achats_documents').upsert(ligne(neuf));
  assert.equal(r1.error?.code, '42501', 'création exclue par la page seule');
  assert.equal(etatDoc(neuf), 'absent');
  const r1b = await c.inventaire_seul.from('achats_documents').insert(ligne(nom('insert-exclu')));
  assert.equal(r1b.error?.code, '42501', 'insert direct aussi');

  const existant = documentAchat(A);
  const r2 = await c.inventaire_seul.from('achats_documents').upsert(ligne(existant));
  assert.equal(r2.error?.code, '42501', 'upsert qui exclut un document existant');
  assert.match(compta(existant), /^false\|/);

  const r3 = await c.patron_alpha.from('achats_documents').update({ exclu: true }).eq('id', existant);
  assert.equal(r3.error, null);
  const r4 = await c.inventaire_seul.from('achats_documents').upsert(ligne(existant, { lignes: [{ libelle: 'Vérifié', montantLigne: 10 }] }));
  assert.equal(r4.error, null, `renvoi d'un document déjà exclu : ${r4.error?.message}`);
  assert.match(etatDoc(existant), /\|Vérifié$/);
  assert.match(compta(existant), /^true\|/);

  const parPatron = nom('patron-exclu');
  const r5 = await c.patron_alpha.from('achats_documents').upsert(ligne(parPatron));
  assert.equal(r5.error, null, `création exclue par le patron : ${r5.error?.message}`);
  assert.match(compta(parPatron), /^true\|/);
});

test('écran : la validation reste ouverte à qui ouvre l\'Inventaire (validateur posé par la base) ; un inventaire validé ne bouge plus, même pour le patron, sauf son nom ; il se rouvre par « Modifier » ; seul « Modifier » le supprime', async () => {
  const inv = inventaire(A);
  const v = await c.inventaire_seul.from('inventaires').update({ statut: 'validé', valide_par: id('patron_alpha') }).eq('id', inv).select('valide_par').single();
  assert.equal(v.error, null, `validation : ${v.error?.message}`);
  assert.equal(v.data.valide_par, psql(`select id from public.profiles where email like ${L(`${MARQUE}-inventaire-seul%`)};`), 'valide_par est l\'auteur de la validation');
  const r1 = await c.patron_alpha.from('inventaires').update({ valeur_totale: 1, lignes: [] }).eq('id', inv);
  assert.equal(r1.error?.code, '42501');
  assert.match(r1.error?.message || '', /Il faut le rouvrir/);
  const r2 = await c.patron_alpha.from('inventaires').update({ nom: 'Cave renommée' }).eq('id', inv);
  assert.equal(r2.error, null, 'renommage du périmètre permis');
  assert.match(etatInv(inv), /^validé\|20\|10$/);
  const r3 = await c.patron_alpha.from('inventaires').update({ statut: 'en cours' }).eq('id', inv);
  assert.equal(r3.error, null, 'réouverture par « Modifier »');
  assert.match(etatInv(inv), /^en cours\|/);
  for (const cle of ['serveur_alpha', 'inventaire_seul']) {
    const r = await c[cle].from('inventaires').delete().eq('id', inv).select('id');
    assert.equal(r.data?.length || 0, 0, `${cle} ne supprime pas`);
  }
  const d = await c.patron_alpha.from('inventaires').delete().eq('id', inv).select('id');
  assert.equal(d.data?.length, 1, 'le patron supprime');
});

test('écran : comptage d\'un inventaire en cours par qui ouvre l\'Inventaire : appliqué puis rejeu reconnu (duplicate, rien ne change), comptage plus ancien écarté (stale), ligne inconnue et inventaire introuvable refusés ; chaque motif journalisé', async () => {
  const inv = inventaire(A);
  const uuid = crypto.randomUUID();
  const r1 = await saisir(c.resp_cuisine_alpha, inv, 3, { uuid });
  assert.equal(r1.data?.status, 'applied');
  assert.match(etatInv(inv), /^en cours\|6(\.00)?\|3$/);
  assert.equal(journal('inventaire_saisies_offline', uuid), `${A}|true|-`);
  const r2 = await saisir(c.resp_cuisine_alpha, inv, 7, { uuid });
  assert.equal(r2.data?.status, 'duplicate');
  assert.match(etatInv(inv), /\|3$/);
  const vieux = crypto.randomUUID();
  const r3 = await saisir(c.inventaire_seul, inv, 9, { uuid: vieux, le: new Date(Date.now() - 3600e3).toISOString() });
  assert.equal(r3.data?.status, 'stale');
  assert.equal(journal('inventaire_saisies_offline', vieux), `${A}|false|stale`);
  const inconnue = crypto.randomUUID();
  const r4 = await saisir(c.resp_cuisine_alpha, inv, 1, { uuid: inconnue, ligne: 'inconnue' });
  assert.deepEqual([r4.data?.status, r4.data?.raison], ['not_applied', 'ligne_absente']);
  assert.equal(journal('inventaire_saisies_offline', inconnue), `${A}|false|ligne_absente`);
  const absent = crypto.randomUUID();
  const r5 = await saisir(c.resp_cuisine_alpha, nom('absent'), 1, { uuid: absent });
  assert.deepEqual([r5.data?.status, r5.data?.raison], ['not_applied', 'inventaire_absent']);
  assert.equal(journal('inventaire_saisies_offline', absent), '-|false|inventaire_absent');
  assert.match(etatInv(inv), /\|3$/);
});

test('écran : les journaux hors ligne sont en insertion seule pour les comptes (P0-B-24-17) : une saisie ne se réécrit pas, une insertion directe ne se dit ni appliquée ni motivée', async () => {
  const inv = inventaire(A);
  const uuid = crypto.randomUUID();
  assert.equal((await saisir(c.resp_cuisine_alpha, inv, 4, { uuid })).data?.status, 'applied');
  const maj = await c.resp_cuisine_alpha.from('inventaire_saisies_offline').update({ stock_reel: 99, applique: false, compte_le: new Date(0).toISOString() }).eq('client_uuid', uuid).select('client_uuid');
  assert.equal(maj.data?.length || 0, 0, 'aucune ligne réécrite');
  assert.equal(psql(`select stock_reel::int || '|' || applique from public.inventaire_saisies_offline where client_uuid = ${L(uuid)};`), '4|true');
  const base = { inventaire_id: inv, ligne_id: 'l1', stock_reel: 1, compte_le: new Date().toISOString(), user_id: id('resp_cuisine_alpha'), etablissement_id: A };
  for (const extra of [{ applique: true }, { raison: 'inventaire_valide' }]) {
    const r = await c.resp_cuisine_alpha.from('inventaire_saisies_offline').insert({ client_uuid: crypto.randomUUID(), ...base, ...extra });
    assert.equal(r.error?.code, '42501', `${Object.keys(extra)[0]} refusé à l'insertion directe`);
  }
  const m = await c.resp_cuisine_alpha.from('inventaire_modifs_offline').insert({ client_uuid: crypto.randomUUID(), inventaire_id: inv, ligne_id: 'l1', operation: 'maj', valeurs: {}, fait_le: new Date().toISOString(), user_id: id('resp_cuisine_alpha'), etablissement_id: A, applique: true });
  assert.equal(m.error?.code, '42501');
});

// ---------------------------------------------------------------- constats

test('constat, hors du lot (B2, D-24-4) : toute la maison lit les documents d\'achat, leurs lignes et leurs montants (serveur, hôte), quand l\'écran les réserve à la page Inventaire', async () => {
  const doc = documentAchat(A);
  for (const cle of ['serveur_alpha', 'hote_alpha']) {
    const { data } = await c[cle].from('achats_documents').select('id, total_ttc, lignes').eq('id', doc);
    assert.equal((data || []).length, 1, `${cle} lit le document`);
    assert.equal(Number(data[0].total_ttc), 10.81);
  }
});

test('constat, hors du lot (D-24-6, avertissement au front à l\'étape 4) : aucune unicité fournisseur et numéro, un même import passe deux fois', async () => {
  const numero = nom('numero');
  for (const doc of [nom('import'), nom('import')]) {
    const r = await c.patron_alpha.from('achats_documents').insert({ id: doc, etablissement_id: A, type_document: 'facture', fournisseur_nom: 'Fournisseur d\'essai', numero, lignes: [] });
    assert.equal(r.error, null);
  }
  assert.equal(psql(`select count(*) from public.achats_documents where etablissement_id = ${L(A)} and numero = ${L(numero)};`), '2');
  psql(`delete from public.achats_documents where numero = ${L(numero)};`);
});

test('constat : supprimer un document d\'achat efface son lien de rapprochement bancaire (on delete set null) ; la suppression reste au journal d\'activité', async () => {
  const doc = documentAchat(A);
  assert.equal(psql(`select confdeltype from pg_constraint where conname = 'releve_lignes_document_id_fkey';`), 'n', 'on delete set null');
  const r = await c.patron_alpha.from('achats_documents').delete().eq('id', doc).select('id');
  assert.equal(r.data?.length, 1);
  assert.equal(psql(`select count(*) from public.journal_activite where module = 'achats_documents' and operation = 'DELETE' and ligne_id = ${L(doc)};`), '1');
});

test('constat : un import interrompu par la désactivation du compte laisse une pièce orpheline (enregistrement et compensation refusés) ; elle n\'est plus lue par la maison, seulement par « Modifier » de l\'Inventaire', async () => {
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
  assert.equal(await lit(c.serveur_alpha, chemin), false, 'le serveur ne la lit plus');
  assert.equal(await lit(c.inventaire_seul, chemin), false, 'ni une autre personne qui ouvre l\'Inventaire sans « Modifier »');
  assert.equal(await lit(c.patron_alpha, chemin), true, '« Modifier » de l\'Inventaire la lit (et peut la retirer)');
});

test('écran : pendant un import, une autre personne ne dépose rien dans le dossier en cours ; le document enregistré ensuite ne porte que les pièces de son auteur', async () => {
  const doc = nom('import');
  const premiere = `${A}/achats/${doc}/1-facture.pdf`;
  const intruse = `${A}/achats/${doc}/2-ajout.pdf`;
  assert.equal((await c.resp_cuisine_alpha.storage.from('documents').upload(premiere, PDF, TYPE)).error, null);
  assert.ok((await c.patron_alpha.storage.from('documents').upload(intruse, PDF, TYPE)).error, 'dépôt d\'une autre personne refusé');
  assert.ok((await c.inventaire_seul.storage.from('documents').upload(intruse, PDF, TYPE)).error, 'même pour qui ouvre l\'Inventaire');
  const { data: liste } = await c.inventaire_seul.storage.from('documents').list(`${A}/achats/${doc}`, { limit: 10 });
  assert.deepEqual((liste || []).map((f) => f.name), [], 'le dossier d\'un autre ne se liste pas sans « Modifier »');
  const r = await c.resp_cuisine_alpha.from('achats_documents').insert({ id: doc, etablissement_id: A, numero: MARQUE, lignes: [] });
  assert.equal(r.error, null);
  assert.ok(objet(premiere) && !objet(intruse), 'le document ne porte que la pièce de son auteur');
});

test('constat : supprimer un document d\'achat laisse ses pièces tant que l\'écran ne les retire pas ; elles ne sont plus lues par la maison et le dossier ne se rouvre pas aux autres ; l\'auteur des pièces et « Modifier » peuvent les retirer', async () => {
  const doc = nom('import');
  const chemin = `${A}/achats/${doc}/1-facture.pdf`;
  assert.equal((await c.resp_cuisine_alpha.storage.from('documents').upload(chemin, PDF, TYPE)).error, null);
  assert.equal((await c.resp_cuisine_alpha.from('achats_documents').insert({ id: doc, etablissement_id: A, numero: MARQUE, lignes: [] })).error, null);
  assert.ok((await c.patron_alpha.storage.from('documents').upload(`${A}/achats/${doc}/2-avant.pdf`, PDF, TYPE)).error, 'document enregistré : dossier fermé au dépôt');
  assert.equal((await c.patron_alpha.from('achats_documents').delete().eq('id', doc).select('id')).data?.length, 1, 'suppression par « Modifier », sans retrait des pièces');
  assert.ok(objet(chemin), 'la pièce reste');
  assert.equal(await lit(c.serveur_alpha, chemin), false, 'plus lue par toute la maison');
  assert.ok((await c.patron_alpha.storage.from('documents').upload(`${A}/achats/${doc}/2-apres.pdf`, PDF, TYPE)).error, 'dossier non rouvert à une autre personne');
  const { data } = await c.resp_cuisine_alpha.storage.from('documents').remove([chemin]);
  assert.equal((data || []).length, 1, 'l\'auteur de la pièce la retire (document absent)');
});
