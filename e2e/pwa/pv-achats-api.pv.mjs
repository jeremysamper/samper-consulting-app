// QA-L-b, PV-02 et PV-03 (plan B1-QA, section 2.1) : risques H-2 et H-4 de
// l'audit P0-B-24 (section 14), joués par l'API comme l'écran, sur la base
// locale de la chaîne, avec de vrais jetons locaux.
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-achats-api
//
// Aucun navigateur. Le suffixe .pv.mjs tient ces parcours hors de la batterie :
// ce sont des constats, dont l'issue n'est pas imposée.
//
// PV-02 (H-2) : un document rapproché d'une ligne de relevé, puis remis à
// régler, puis supprimé. Ce que devient le lien bancaire, et la trace qui en
// reste. Deux chemins : le rapprochement de l'écran suivi d'une remise à
// régler (Factures & achats), et une liaison seule par l'API (lierLigne).
//
// PV-03 (H-4) : deux personnes de la maison déposent en même temps la
// première pièce d'un même document absent. La règle de dépôt (dossier vide,
// ou pièces de la même personne) lit storage.objects : sans verrou, les deux
// dépôts peuvent passer. Joué 20 fois.
//
// Tout ce qui est posé porte MARQUE et est retiré à la fin, contrôle à zéro.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { clientService, connecter, persona, psql, sqlTexte } from '../../devenv/tests/outils.mjs';

test.describe.configure({ mode: 'serial' });

const A = 'etab-alpha';
const L = sqlTexte;
const MARQUE = `pv-qalb-${Date.now().toString(36)}`;
const PDF = Buffer.from('%PDF-1.4\n% pièce d\'essai QA-L-b, aucun contenu réel\n%%EOF\n');
const constat = {};
let patron;
let cuisine;
let n = 0;
const nom = (s) => `${MARQUE}-${s}-${(n += 1)}`;
const aujourdhui = () => new Date().toISOString().slice(0, 10);

function documentAchat() {
  const doc = nom('achat');
  psql(`insert into public.achats_documents (id, etablissement_id, type_document, fournisseur_nom, numero, lignes, total_ht, total_ttc, tva_taux)
    values (${L(doc)}, ${L(A)}, 'facture', 'Fournisseur d''essai', ${L(MARQUE)}, '[{"libelle":"Article d''essai","montantLigne":10}]'::jsonb, 10, 10.81, 8.1);`);
  return doc;
}

function ligneReleve() {
  const releve = nom('releve');
  const ligne = nom('ligne');
  psql(`insert into public.releves_bancaires (id, etablissement_id, format) values (${L(releve)}, ${L(A)}, 'camt053');
insert into public.releve_lignes (id, etablissement_id, releve_id, cle, date_operation, montant)
  values (${L(ligne)}, ${L(A)}, ${L(releve)}, ${L(ligne)}, current_date, -10.81);`);
  return ligne;
}

const etatLigne = (ligne) => psql(`select coalesce(document_id, '-') || '|' || coalesce(rapprochement, '-') || '|' || (rapproche_le is not null) || '|' || coalesce(rapproche_par, '-')
  from public.releve_lignes where id = ${L(ligne)};`);
const etatDoc = (doc) => psql(`select coalesce((select coalesce(regle_le::text, '-') || '|' || coalesce(regle_note, '-') from public.achats_documents where id = ${L(doc)}), 'absent');`);
const journal = (ids) => psql(`select coalesce(string_agg(module || ':' || operation, ',' order by created_at), '-') from public.journal_activite where ligne_id = any (array[${ids.map(L).join(', ')}]);`);

async function retirer() {
  const service = clientService();
  const { data } = await service.storage.from('documents').list(`${A}/achats`, { limit: 1000 });
  for (const dossier of (data || []).filter((e) => e.name.startsWith(MARQUE))) {
    const { data: f } = await service.storage.from('documents').list(`${A}/achats/${dossier.name}`, { limit: 100 });
    const chemins = (f || []).filter((x) => x.id).map((x) => `${A}/achats/${dossier.name}/${x.name}`);
    if (chemins.length) await service.storage.from('documents').remove(chemins);
  }
  psql(`delete from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)};
delete from public.releve_lignes where id like ${L(`${MARQUE}%`)};
delete from public.releves_bancaires where id like ${L(`${MARQUE}%`)};
delete from public.achats_documents where id like ${L(`${MARQUE}%`)};`);
}

const restes = () => psql(`select (select count(*) from public.achats_documents where id like ${L(`${MARQUE}%`)})
  + (select count(*) from public.releve_lignes where id like ${L(`${MARQUE}%`)})
  + (select count(*) from public.releves_bancaires where id like ${L(`${MARQUE}%`)})
  + (select count(*) from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)})
  + (select count(*) from storage.objects where bucket_id = 'documents' and name like ${L(`${A}/achats/${MARQUE}%`)});`);

test.beforeAll(async () => {
  patron = await connecter('patron_alpha');
  cuisine = await connecter('resp_cuisine_alpha');
});

test.afterAll(async () => {
  await retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  const sortie = test.info().outputPath('constat-pv02-pv03.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-02, H-2 par le chemin de l\'écran : rapprochement (règlement puis liaison), remise à régler, suppression ; lien bancaire et trace relus', async () => {
  const doc = documentAchat();
  const ligne = ligneReleve();
  // rapprocher() de comptaService : règlement « nouveau » à la date de la ligne, puis liaison.
  const regle = await patron.from('achats_documents').update({ regle_le: aujourdhui(), regle_mode: 'virement', regle_note: 'Relevé bancaire' }).eq('id', doc).is('regle_le', null).select('id');
  expect(regle.error, regle.error?.message).toBeNull();
  const lie = await patron.from('releve_lignes').update({ document_id: doc, rapprochement: 'manuel', rapproche_le: new Date().toISOString(), rapproche_par: persona('patron_alpha').id }).eq('id', ligne).select('id');
  expect(lie.error, lie.error?.message).toBeNull();
  expect(etatLigne(ligne)).toBe(`${doc}|manuel|true|${persona('patron_alpha').id}`);

  // Factures & achats, « Annuler le règlement » : reglerFacturesAchat([doc], null).
  const remis = await patron.from('achats_documents').update({ regle_le: null, regle_mode: null, regle_note: null }).eq('id', doc).select('id');
  const remiseAcceptee = !remis.error && (remis.data || []).length === 1;
  const etatApresRemise = etatDoc(doc);

  // Suppression du document par le patron (« Modifier » de l'Inventaire).
  const supprime = await patron.from('achats_documents').delete().eq('id', doc).select('id');
  const suppressionAcceptee = !supprime.error && (supprime.data || []).length === 1;
  const ligneApres = etatLigne(ligne);
  constat.pv02_ecran = {
    remise_a_regler: remiseAcceptee ? 'acceptée' : `refusée (${remis.error?.code || 'aucune ligne'} ${remis.error?.message || ''})`.trim(),
    document_apres_remise: etatApresRemise,
    suppression: suppressionAcceptee ? 'acceptée' : `refusée (${supprime.error?.code || 'aucune ligne'} ${supprime.error?.message || ''})`.trim(),
    document_apres: etatDoc(doc),
    ligne_apres: ligneApres,
    journal: journal([doc, ligne]),
  };
  test.info().annotations.push({ type: 'PV-02, chemin de l\'écran', description: JSON.stringify(constat.pv02_ecran) });
  if (suppressionAcceptee) {
    // Le document n'existe plus : seule l'issue du lien est relevée, pas imposée.
    expect(etatDoc(doc)).toBe('absent');
  } else {
    expect(etatDoc(doc)).not.toBe('absent');
  }
});

test('PV-02, H-2 par une liaison seule (lierLigne sans règlement) : document lié non réglé, supprimé par la cuisine puis par le patron ; lien bancaire et trace relus', async () => {
  const doc = documentAchat();
  const ligne = ligneReleve();
  const lie = await patron.from('releve_lignes').update({ document_id: doc, rapprochement: 'manuel', rapproche_le: new Date().toISOString(), rapproche_par: persona('patron_alpha').id }).eq('id', ligne).select('id');
  expect(lie.error, lie.error?.message).toBeNull();
  expect(etatDoc(doc), 'lié, non réglé').toBe('-|-');

  const parCuisine = await cuisine.from('achats_documents').delete().eq('id', doc).select('id');
  const cuisineSupprime = !parCuisine.error && (parCuisine.data || []).length === 1;
  let parPatron = null;
  if (!cuisineSupprime) parPatron = await patron.from('achats_documents').delete().eq('id', doc).select('id');
  const patronSupprime = !!parPatron && !parPatron.error && (parPatron.data || []).length === 1;
  constat.pv02_liaison_seule = {
    suppression_cuisine: cuisineSupprime ? 'acceptée' : `refusée (${parCuisine.error?.code || 'aucune ligne'})`,
    suppression_patron: parPatron ? (patronSupprime ? 'acceptée' : `refusée (${parPatron.error?.code || 'aucune ligne'})`) : 'non tentée',
    document_apres: etatDoc(doc),
    ligne_apres: etatLigne(ligne),
    journal: journal([doc, ligne]),
  };
  test.info().annotations.push({ type: 'PV-02, liaison seule', description: JSON.stringify(constat.pv02_liaison_seule) });
});

test('PV-03, H-4 : deux premiers dépôts simultanés dans le dossier d\'un même document absent, par deux personnes de la maison, 20 fois', async () => {
  test.setTimeout(240_000);
  const issues = [];
  for (let i = 0; i < 20; i += 1) {
    const doc = nom('course');
    const dossier = `${A}/achats/${doc}`;
    const [p, c] = await Promise.all([
      patron.storage.from('documents').upload(`${dossier}/1-patron.pdf`, PDF, { contentType: 'application/pdf', upsert: false }),
      cuisine.storage.from('documents').upload(`${dossier}/1-cuisine.pdf`, PDF, { contentType: 'application/pdf', upsert: false }),
    ]);
    const proprietaires = psql(`select coalesce(string_agg(distinct owner_id::text, ',' order by owner_id::text), '-') from storage.objects where bucket_id = 'documents' and name like ${L(`${dossier}/%`)};`);
    const nb = Number(psql(`select count(*) from storage.objects where bucket_id = 'documents' and name like ${L(`${dossier}/%`)};`));
    issues.push({
      essai: i + 1,
      patron: p.error ? `refusé (${p.error.statusCode || p.error.status || ''} ${p.error.message})`.trim() : 'déposé',
      cuisine: c.error ? `refusé (${c.error.statusCode || c.error.status || ''} ${c.error.message})`.trim() : 'déposé',
      pieces: nb,
      deux_auteurs: proprietaires.split(',').length > 1,
    });
  }
  const deuxAuteurs = issues.filter((x) => x.deux_auteurs).length;
  const unSeul = issues.filter((x) => x.pieces === 1).length;
  constat.pv03 = { essais: issues.length, dossiers_a_deux_auteurs: deuxAuteurs, dossiers_a_une_piece: unSeul, detail: issues };
  test.info().annotations.push({ type: 'PV-03, H-4', description: `${deuxAuteurs} dossier(s) sur 20 avec les pièces de deux personnes ; ${unSeul} avec une seule pièce` });
  // Invariant imposé : jamais plus d'une pièce par personne, jamais un dépôt perdu sans erreur.
  for (const x of issues) {
    const deposes = [x.patron, x.cuisine].filter((s) => s === 'déposé').length;
    expect(x.pieces, `essai ${x.essai} : pièces en base = dépôts acceptés`).toBe(deposes);
  }
});
