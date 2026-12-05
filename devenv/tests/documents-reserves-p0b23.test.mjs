// QA-B6 (plan B1-QA, QA-L-c) : vérifications P0-B-23-V-A, V-B, V-C et mesure
// P0-B-23-F du backlog P0-B, sur de vrais comptes locaux et le vrai Storage.
//
// V-A, V-B et V-C : figés en QA-L-c (constats QALC-2 à QALC-4, règle de
// 20261204_documents_fichiers_orphelins, P0-B-23, M4, en production depuis le
// 05.12.2026), corrigés par 20261205e_documents_fichiers_correctif (décision
// L-C-2 du Lead) : exceptions du journal liées à l'objet présent, arguments de
// document_fichier_lisible authentifiés par l'objet, document_objet_visible
// hors de l'API. F : aucun seuil fixé avant la mesure (backlog) ; le test
// vérifie l'usage de l'index et relève les durées (diagnostics du rapporteur,
// repris dans les livraisons QA-L-c et P0-B-23 L-C).
//
// Base locale seulement. Fichiers, lignes et comptes d'essai marqués, retirés
// à la fin.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connecter, persona, psql, sqlTexte as L, testComportement as test } from './outils.mjs';
import { atelierDocuments, A, B, PDF, AUTRE, TYPE } from './atelier-documents.mjs';

const at = atelierDocuments('essai-qab6');
const { nom, existe, lit, dossier, fichierSuivi, compteEssai } = at;
const c = {};

before(async () => {
  for (const cle of ['consultant', 'patron_alpha', 'cuisinier_alpha', 'patron_beta']) c[cle] = await connecter(cle);
});
after(() => at.nettoyer());

test('QA-B6, P0-B-23-V-A, QALC-2 corrigé : la personne qui a déposé un fichier ne le relit plus après que son document, rangé en dossier réservé, a vu sa ligne supprimée par un autre, ni ne le rattache à une ligne neuve ; la personne qui a supprimé la ligne le lit et le retire', async () => {
  const gere = await compteEssai('depose-va', 'cuisinier', [A], { 'manage:documents': true });
  const g = gere.client;
  const chemin = `${A}/${nom('va')}.pdf`;
  assert.equal((await g.storage.from('documents').upload(chemin, PDF, TYPE)).error, null, 'dépôt par le gestionnaire');
  const doc = nom('ligne-va');
  assert.equal((await g.from('documents').insert({ id: doc, etablissement_id: A, type: 'file', nom: 'va.pdf', storage_path: chemin, mime_type: 'application/pdf' })).error, null, 'il rattache sa ligne');
  const reserve = dossier(A, ['patron']);
  assert.equal((await c.patron_alpha.from('documents').update({ parent_id: reserve }).eq('id', doc).select('id')).data?.length, 1, 'le patron range le document en dossier réservé');
  assert.equal(await lit(g, chemin), null, 'rangé en réservé : le gestionnaire hors de la direction ne lit plus');
  assert.equal((await c.patron_alpha.from('documents').delete().eq('id', doc).select('id')).data?.length, 1, 'le patron supprime la ligne, le fichier reste');
  assert.equal(psql(`select count(*) from public.documents_fichiers_retires where storage_path = ${L(chemin)} and retire_par = ${L(persona('patron_alpha').id)};`), '1', 'le retrait est au journal, au nom du patron');
  assert.equal(await lit(g, chemin), null, 'le dépôt, rattaché puis retiré, n\'est plus « en cours » : relecture refusée');
  const neuve = await g.from('documents').insert({ id: nom('ligne-va-bis'), etablissement_id: A, type: 'file', nom: 'va.pdf', storage_path: chemin, mime_type: 'application/pdf' });
  assert.equal(neuve.error?.details, 'DOCUMENTS_FICHIER_NON_RATTACHABLE', `ni rattachement à une ligne neuve (${JSON.stringify(neuve.error)})`);
  assert.equal(((await g.storage.from('documents').remove([chemin])).data || []).length, 0, 'ni retrait par le déposant');
  assert.equal(await lit(c.cuisinier_alpha, chemin), null, 'le reste de l\'équipe ne lit pas');
  assert.deepEqual(await lit(c.patron_alpha, chemin), PDF, 'le patron, qui a supprimé la ligne après le dépôt, lit le fichier');
  assert.equal(((await c.patron_alpha.storage.from('documents').remove([chemin])).data || []).length, 1, 'et le retire');
  assert.equal(existe(chemin), false);
});

test('QA-B6, P0-B-23-V-B, QALC-3 corrigé : document_fichier_lisible, appelée en RPC, répond pareil pour un chemin inconnu et pour le chemin d\'un document caché (arguments non authentifiés par un objet présent : seuls les arguments et les droits comptent) ; document_objet_visible n\'est plus appelable ; autre maison et compte sans droit : faux', async () => {
  const gere = await compteEssai('oracle-vb', 'cuisinier', [A], { 'manage:documents': true });
  const reserve = await fichierSuivi(A, dossier(A, ['patron']));
  const ouvert = await fichierSuivi(A);
  const droit = (f) => psql(`select has_function_privilege('authenticated', '${f}', 'execute')::text || ',' || has_function_privilege('anon', '${f}', 'execute')::text;`);
  assert.equal(droit('public.document_fichier_lisible(text,text,timestamptz)'), 'true,false', 'lecture : exécutable par authenticated (les policies l\'appellent avec les droits de l\'appelant)');
  assert.equal(droit('public.document_objet_visible(text)'), 'false,false', 'document_objet_visible : hors de l\'API');
  const appel = async (client, chemin, proprietaire, cree = new Date().toISOString()) => {
    const r = await client.rpc('document_fichier_lisible', { p_chemin: chemin, p_proprietaire: proprietaire, p_cree: cree });
    return r.error ? `erreur ${r.error.code}` : r.data;
  };
  const inconnu = `${A}/${nom('inconnu')}.pdf`;
  const repInconnu = await appel(gere.client, inconnu, gere.id);
  assert.equal(await appel(gere.client, reserve.chemin, gere.id), repInconnu, 'même réponse pour un chemin inconnu et pour le chemin d\'un document caché');
  assert.equal(await appel(gere.client, ouvert.chemin, gere.id), repInconnu, 'et pour un document visible');
  assert.equal(await appel(gere.client, inconnu, gere.id, 'now'), await appel(gere.client, reserve.chemin, gere.id, 'now'), 'la date « now » ne distingue rien non plus');
  assert.equal(await appel(gere.client, inconnu, persona('patron_alpha').id), false, 'un autre propriétaire que soi : faux, partout');
  assert.equal(await appel(gere.client, reserve.chemin, persona('patron_alpha').id), false);
  assert.equal(await appel(gere.client, `${B}/${nom('beta')}.pdf`, gere.id), false, 'autre maison : faux, quel que soit le chemin');
  const cuisinier = persona('cuisinier_alpha').id;
  assert.equal(await appel(c.cuisinier_alpha, inconnu, cuisinier), false, 'sans le droit Modifier : faux pour un chemin inconnu');
  assert.equal(await appel(c.cuisinier_alpha, reserve.chemin, cuisinier), false, 'et pour un chemin réservé');
  const cree = psql(`select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') from storage.objects where bucket_id = 'documents' and name = ${L(reserve.chemin)};`);
  const proprio = psql(`select coalesce(owner_id, '') from storage.objects where bucket_id = 'documents' and name = ${L(reserve.chemin)};`);
  assert.equal(await appel(gere.client, reserve.chemin, proprio || null, cree), false, 'seuls les arguments exacts d\'un objet présent (date à la microseconde) donnent la décision de la policy');
  for (const client of [gere.client, c.cuisinier_alpha]) {
    const r = await client.rpc('document_objet_visible', { p_chemin: reserve.chemin });
    assert.equal(r.error?.code, '42501', `document_objet_visible refusée en RPC (${JSON.stringify(r.error)})`);
  }
  assert.equal(await lit(gere.client, reserve.chemin), null, 'aucun accès au contenu');
});

test('QA-B6, P0-B-23-V-C, QALC-4 corrigé : le patron qui a supprimé ligne et fichier ne lit pas le fichier neuf qu\'un autre dépose au même chemin (exception du journal liée à l\'objet présent au retrait) ; l\'auteur du dépôt le lit ; le consultant non', async () => {
  const gere = await compteEssai('redepot-vc', 'cuisinier', [A], { 'manage:documents': true });
  const { doc, chemin } = await fichierSuivi();
  assert.equal((await c.patron_alpha.from('documents').delete().eq('id', doc).select('id')).data?.length, 1);
  assert.equal(((await c.patron_alpha.storage.from('documents').remove([chemin])).data || []).length, 1, 'le patron retire le fichier');
  assert.equal(existe(chemin), false);
  assert.equal((await gere.client.storage.from('documents').upload(chemin, AUTRE, TYPE)).error, null, 'un autre gestionnaire dépose au même chemin');
  assert.notEqual(at.proprietaire(chemin), persona('patron_alpha').id);
  assert.equal(await lit(c.patron_alpha, chemin), null, 'le patron ne lit pas le fichier neuf d\'un autre');
  assert.equal(((await c.patron_alpha.storage.from('documents').remove([chemin])).data || []).length, 0, 'ni ne le retire');
  assert.deepEqual(await lit(gere.client, chemin), AUTRE, 'l\'auteur du dépôt le lit (dépôt en cours)');
  assert.equal(await lit(c.consultant, chemin), null, 'le consultant, qui n\'a rien retiré, ne lit pas un fichier non suivi d\'un autre');
});

test('QA-B6, P0-B-23-F : dossier de 3000 objets suivis et chemin à 200 lignes ; l\'index documents_storage_path_idx sert la requête de document_fichier_lisible (plan générique) ; liste par l\'API et lecture sous RLS mesurées, sans seuil', async (t) => {
  const N = 3000;
  const dossierVolume = `${A}/${at.MARQUE}-volume`;
  const debutPose = Date.now();
  psql(`insert into storage.objects (bucket_id, name, owner_id, metadata)
    select 'documents', ${L(dossierVolume)} || '/obj-' || lpad(g::text, 4, '0') || '.pdf', null, '{"mimetype":"application/pdf","size":64}'::jsonb
      from generate_series(1, ${N}) g;
  insert into public.documents (id, etablissement_id, type, nom, storage_path, mime_type)
    select ${L(`${at.MARQUE}-vol-`)} || g, ${L(A)}, 'file', 'volume.pdf', ${L(dossierVolume)} || '/obj-' || lpad(g::text, 4, '0') || '.pdf', 'application/pdf'
      from generate_series(1, ${N}) g;
  insert into public.documents (id, etablissement_id, type, nom, storage_path, mime_type)
    select ${L(`${at.MARQUE}-multi-`)} || g, ${L(A)}, 'file', 'multi.pdf', ${L(`${dossierVolume}/obj-0001.pdf`)}, 'application/pdf'
      from generate_series(1, 199) g;
  analyze public.documents;`);
  const pose = Date.now() - debutPose;
  const plan = psql(`set plan_cache_mode = force_generic_plan;
prepare qab6(text, text) as select count(*), count(*) filter (where d.type = 'file' and d.etablissement_id = $2) from public.documents d where d.storage_path = $1;
explain (costs off) execute qab6(${L(`${dossierVolume}/obj-0002.pdf`)}, ${L(A)});`);
  assert.match(plan, /documents_storage_path_idx/, `plan générique de la requête de la fonction : ${plan}`);

  let vus = 0;
  const debutListe = Date.now();
  for (let offset = 0; offset < N + 1000; offset += 1000) {
    const page = await c.patron_alpha.storage.from('documents').list(dossierVolume, { limit: 1000, offset });
    assert.equal(page.error, null, JSON.stringify(page.error));
    vus += page.data.length;
    if (page.data.length < 1000) break;
  }
  const liste = Date.now() - debutListe;
  assert.equal(vus, N, 'le patron liste les 3000 objets du dossier');
  const cuisinierVoit = (await c.cuisinier_alpha.storage.from('documents').list(dossierVolume, { limit: 1000 })).data?.length;
  assert.equal(cuisinierVoit, 1000, 'le cuisinier voit aussi les fichiers suivis visibles (première page)');

  // Lecture de storage.objects sous RLS, comme le service Storage la fait pour
  // la liste et le téléchargement ; transaction annulée de la base locale.
  const sousRls = (cle, condition) => {
    const sortie = psql(`begin;
select set_config('request.jwt.claims', json_build_object('sub', ${L(persona(cle).id)}, 'role', 'authenticated')::text, true);
set local role authenticated;
explain (analyze, format json) select count(*) from storage.objects where bucket_id = 'documents' and ${condition};
rollback;`);
    const j = JSON.parse(sortie.slice(sortie.indexOf('['), sortie.lastIndexOf(']') + 1))[0];
    return { ms: Math.round(j['Execution Time']), lignes: j.Plan['Actual Rows'] };
  };
  const dossierPatron = sousRls('patron_alpha', `name like ${L(`${dossierVolume}/%`)}`);
  const dossierCuisinier = sousRls('cuisinier_alpha', `name like ${L(`${dossierVolume}/%`)}`);
  const chemin200 = sousRls('patron_alpha', `name = ${L(`${dossierVolume}/obj-0001.pdf`)}`);
  const mesure = {
    objets: N, lignes_chemin_multiple: 200, pose_ms: pose, liste_api_patron_ms: liste,
    dossier_rls_patron: dossierPatron, dossier_rls_cuisinier: dossierCuisinier, chemin_200_lignes_rls_patron: chemin200,
  };
  t.diagnostic(`QA-B6-F ${JSON.stringify(mesure)}`);
  console.log(`QA-B6-F ${JSON.stringify(mesure)}`);
  assert.equal(chemin200.ms >= 0, true);
});
