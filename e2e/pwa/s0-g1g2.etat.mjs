// État S0 de G1 et G2 (dossier B1-PROD-G1G2, 05.12.2026) : M1 à M5 posées sur la base de
// référence (origin/main 6dcc042a sans la chaîne, étage P0 ; devenv/scripts/base-g1g2.mjs), et le
// front de production actuel, la génération VP (6dcc042a, devenv/scripts/generation-g1g2.mjs),
// servie en localpwa avec son vrai service worker. Aucun front de la chaîne.
//
// Parcours, chacun joué et constaté même si un précédent échoue (assertions souples) :
//   1. connexion de chaque rôle du semis, puis déconnexion ; compte désactivé et compte sans
//      profil refusés avec leur message ;
//   2. compte désactivé sans accès (M5), avec un vrai jeton du serveur local : aucune lecture
//      de la maison, pointage, messages et réglages refusés ;
//   3. Documents par rôle, par les fonctions mêmes de l'écran (window.SB.db, code de VP) :
//      lire, écrire, retirer (M3 et M4) ;
//   4. suppression d'un compte qui a un historique, par le chemin de l'écran Rôles
//      (deleteUserViaEdge) : refusée, rien n'est effacé (M1) ;
//   5. comptage hors ligne de l'Inventaire, rejoué au retour du réseau ;
//   6. modules Hôtel (lots H11a à H17) pour chaque rôle hôtelier, et affectation d'une chambre
//      (M2) : personne active de la maison, autre maison, compte désactivé ;
//   7. changement de maison du consultant.
// Le constat (nombres, codes, chemins d'API, jamais un nom ni une adresse) est écrit dans
// constat-s0.json. Tout ce qui est posé en base est retiré à la fin, contrôle à zéro.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte as L, connecter as clientDe, clientService } from '../../devenv/tests/outils.mjs';
import { PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw } from './navigateur-pwa.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const P = (cle) => PERSONAS.find((p) => p.cle === cle);
const A = 'etab-alpha';
const B = 'etab-beta';
const INV = 'e2e-s0-inv';
const CHAMBRE_NUMERO = 'S0-901';
const SHIFT_DESACTIVE = 'e2e-s0-shift-desactive';
const SHIFT_TEMOIN = 'e2e-s0-shift-temoin';
const PAGES_HOTEL = ['hebergement', 'etages', 'demandes', 'activites', 'passations', 'repas', 'technique'];
const PANNE_MODULE = /Ce module n'a pas pu s'afficher/;
const tentatives = [];
const constat = {};
const erreursApi = [];
let courant = '-';
let contexte = null;
let serveur = null;
let page = null;
let VP = null;

const lignes = (sql) => psql(sql).split('\n').map((l) => l.trim()).filter(Boolean);

// Les fichiers d'essai se retirent par l'API Storage (clé de service locale) : la base refuse
// une suppression directe dans storage.objects (storage.protect_delete).
async function retirer() {
  psql(`delete from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};
delete from public.inventaire_modifs_offline where inventaire_id = ${L(INV)};
delete from public.journal_activite where ligne_id = ${L(INV)};
delete from public.inventaires where id = ${L(INV)};
delete from public.chambres where etablissement_id = ${L(B)} and numero = ${L(CHAMBRE_NUMERO)};
delete from public.points_mouvements where source_id like 'e2e-s0-shift-%';
delete from public.points_shifts_suivi where shift_id like 'e2e-s0-shift-%';
delete from public.shifts where id like 'e2e-s0-shift-%';
delete from public.documents where nom like 's0-g1g2-%';
update public.profiles set actif = true where id = ${L(P('technicien_beta').id)};`);
  const objets = lignes("select name from storage.objects where bucket_id = 'documents' and name like '%-s0-g1g2-%';");
  if (objets.length) {
    const { error } = await clientService().storage.from('documents').remove(objets);
    if (error) throw new Error(`retrait des fichiers d'essai : ${error.message}`);
  }
  psql("delete from public.documents_fichiers_retires where storage_path like '%-s0-g1g2-%';");
}
const restes = () => psql(`select (select count(*) from public.inventaires where id = ${L(INV)})
  + (select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)})
  + (select count(*) from public.chambres where etablissement_id = ${L(B)} and numero = ${L(CHAMBRE_NUMERO)})
  + (select count(*) from public.shifts where id like 'e2e-s0-shift-%')
  + (select count(*) from public.points_mouvements where source_id like 'e2e-s0-shift-%')
  + (select count(*) from public.documents where nom like 's0-g1g2-%')
  + (select count(*) from storage.objects where bucket_id = 'documents' and name like '%-s0-g1g2-%')
  + (select count(*) from public.documents_fichiers_retires where storage_path like '%-s0-g1g2-%')
  + (select count(*) from public.profiles where id = ${L(P('technicien_beta').id)} and actif is false);`);

async function connecter(p) {
  courant = p.cle;
  await page.locator('input[type="email"]').fill(p.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
}

async function connecterActif(p) {
  await connecter(p);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.locator('button[title="Mon compte"]').first()).toBeVisible();
  await page.waitForFunction(() => !!window.SB?.db && !!window.SB?.client);
}

async function deconnecter() {
  await page.locator('button[title="Mon compte"]').first().click();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.locator('input[type="password"]')).toBeVisible();
  courant = '-';
}

const erreursDe = (cle) => erreursApi.filter((e) => e.persona === cle);
const resumeErreurs = (liste) => [...new Set(liste.map((e) => `${e.status} ${e.chemin}`))].sort();

/** Pose un élément dans la file de l'Inventaire de l'appareil (même forme que queueSaisie). */
const deposer = (item) => page.evaluate((it) => new Promise((ok, ko) => {
  const r = indexedDB.open('samper-offline');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => {
    const db = r.result;
    const tx = db.transaction('inventaire-queue', 'readwrite');
    tx.objectStore('inventaire-queue').put(it);
    tx.oncomplete = () => { db.close(); ok(true); };
    tx.onerror = () => { db.close(); ko(tx.error); };
  };
}), item);
const fileInventaire = () => page.evaluate(() => new Promise((ok, ko) => {
  const r = indexedDB.open('samper-offline');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => {
    const db = r.result;
    const q = db.transaction('inventaire-queue', 'readonly').objectStore('inventaire-queue').getAll();
    q.onsuccess = () => { db.close(); ok(q.result || []); };
    q.onerror = () => { db.close(); ko(q.error); };
  };
}));

/** Appelle une fonction de l'écran Documents (window.SB.db) et rend { ok, code, message, valeur }. */
const docs = (methode, args) => page.evaluate(async ({ methode, args }) => {
  const enFichier = (a) => (a && a.__pdf ? { ...a, file: new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 37, 69, 79, 70, 10])], a.__pdf, { type: 'application/pdf' }) } : a);
  try {
    const valeur = await window.SB.db[methode](...args.map(enFichier));
    return { ok: true, valeur };
  } catch (e) {
    return { ok: false, code: e?.code || e?.statusCode || null, message: String(e?.message || e) };
  }
}, { methode, args });

/** Lit un fichier par son lien signé, comme l'écran : statut HTTP. */
const lireParLien = (chemin) => page.evaluate(async (c) => {
  try {
    const url = await window.SB.db.getFileURL(c);
    const r = await fetch(url);
    return { ok: r.ok, status: r.status };
  } catch (e) {
    return { ok: false, message: String(e?.message || e) };
  }
}, chemin);

test.beforeAll(async () => {
  const etat = JSON.parse(fs.readFileSync(path.join(RACINE, 'devenv', '.synchronisation-etat.json'), 'utf8'));
  expect(etat.etat, 'base de référence G1G2').toBe('base-g1g2');
  expect((etat.appliquees || []).join(','), 'M1 à M5 posées, rien d\'autre').toBe('M1,M2,M3,M4,M5');
  await retirer();
  VP = lireGenerations().VP;
  expect(VP?.commit?.slice(0, 8), 'génération VP construite depuis 6dcc042a').toBe('6dcc042a');
  serveur = await servir(VP.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('s0-g1g2'), tentatives);
  contexte.on('response', (r) => {
    const u = new URL(r.url());
    if (u.port === '54321' && r.status() >= 400) erreursApi.push({ persona: courant, status: r.status(), chemin: u.pathname });
  });
  page = await contexte.newPage();
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle VP').toBe(VP.entree);
  constat.base = { appliquees: etat.appliquees, commitMain: etat.commitMain, generation: { commit: VP.commit, entree: VP.entree } };
});

test.afterAll(async () => {
  constat.erreursApi = resumeErreurs(erreursApi);
  fs.writeFileSync(test.info().outputPath('constat-s0.json'), JSON.stringify(constat, null, 2));
  console.log(`Constat S0 : ${JSON.stringify(constat)}`);
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  await retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
});

test('S0 : M1 à M5 posées, front de production actuel (6dcc042a)', async () => {
  test.setTimeout(900_000);

  await test.step('1. connexion de chaque rôle ; compte désactivé et compte sans profil refusés', async () => {
    constat.connexions = {};
    const actifs = PERSONAS.filter((p) => p.role && p.etabs.length && p.actif !== false);
    for (const p of actifs) {
      await connecterActif(p);
      await page.waitForTimeout(1500);
      const panne = await page.getByText(PANNE_MODULE).count();
      await deconnecter();
      const e = erreursDe(p.cle);
      constat.connexions[p.cle] = { role: p.role, panneModule: panne, erreursApi: resumeErreurs(e) };
      expect.soft(panne, `${p.cle} : aucun module en panne`).toBe(0);
      expect.soft(e.filter((x) => x.status >= 500).length, `${p.cle} : aucune réponse 5xx`).toBe(0);
    }
    await connecter(P('desactive_alpha'));
    await expect.soft(page.getByText('Ce compte a été désactivé. Contactez le consultant.')).toBeVisible();
    await expect.soft(page.locator('input[type="password"]')).toBeVisible();
    constat.connexions.desactive_alpha = { refuse: await page.getByText('Ce compte a été désactivé. Contactez le consultant.').count() > 0 };
    await page.reload();
    await connecter(P('sans_profil'));
    await expect.soft(page.getByText('Compte créé mais profil introuvable. Contactez le consultant.')).toBeVisible();
    constat.connexions.sans_profil = { refuse: await page.getByText('Compte créé mais profil introuvable. Contactez le consultant.').count() > 0 };
    await page.reload();
    courant = '-';
  });

  await test.step('2. compte désactivé sans accès (M5), avec un vrai jeton', async () => {
    const d = P('desactive_alpha');
    const c = await clientDe('desactive_alpha');
    const compter = async (table) => {
      const { data, error } = await c.from(table).select('*').limit(50);
      return error ? `refus ${error.code}` : data.length;
    };
    // Un horaire du jour pour ce compte (il n'en a aucun au semis) et un témoin actif de la même
    // maison, même forme : le refus doit venir du compte désactivé, pas de l'horaire. Base relue.
    const jour = "(now() at time zone 'Europe/Zurich')::date";
    psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values
  (${L(SHIFT_DESACTIVE)}, ${L(A)}, ${L(d.id)}, ${jour}, '00:00', '23:59'),
  (${L(SHIFT_TEMOIN)}, ${L(A)}, ${L(P('cuisinier_alpha').id)}, ${jour}, '00:00', '23:59');`);
    const appel = await c.rpc('pointer_arrivee', { shift_id: SHIFT_DESACTIVE });
    const pointe = psql(`select pointage_debut is not null from public.shifts where id = ${L(SHIFT_DESACTIVE)};`) === 't';
    const pointage = pointe ? {} : { error: { code: appel.error?.code || 'base relue', hint: appel.error ? '' : 'aucun pointage écrit' } };
    const temoin = await clientDe('cuisinier_alpha');
    const appelTemoin = await temoin.rpc('pointer_arrivee', { shift_id: SHIFT_TEMOIN });
    const temoinPointe = psql(`select pointage_debut is not null from public.shifts where id = ${L(SHIFT_TEMOIN)};`) === 't';
    await temoin.auth.signOut();
    const reglage = await c.from('user_settings').upsert({ user_id: d.id, key: 's0-g1g2', value: {} }).select('user_id');
    const message = await c.from('private_messages').select('id').limit(5);
    const role = await c.rpc('current_user_role');
    constat.desactive = {
      roleVuParLaBase: role.error ? `refus ${role.error.code}` : JSON.stringify(role.data),
      lectures: {
        shifts: await compter('shifts'), absences: await compter('absences'), documents: await compter('documents'),
        inventaires: await compter('inventaires'), contrats_travail: await compter('contrats_travail'), chambres: await compter('chambres'),
      },
      pointage: pointage.error ? `refus ${pointage.error.code || ''} ${pointage.error.hint || ''}`.trim() : 'accepté',
      pointageTemoinActif: temoinPointe ? 'accepté' : `refus ${appelTemoin.error?.code || 'base relue'}`,
      reglage: reglage.error ? `refus ${reglage.error.code}` : `écrit ${reglage.data?.length}`,
      messages: message.error ? `refus ${message.error.code}` : message.data.length,
      ficheLisible: (await c.from('profiles').select('id, actif').eq('id', d.id)).data?.length ?? 0,
    };
    await c.auth.signOut();
    expect.soft(constat.desactive.roleVuParLaBase, 'rôle vu par la base : vide').toBe('""');
    for (const [t, n] of Object.entries(constat.desactive.lectures)) expect.soft(n === 0 || String(n).startsWith('refus'), `${t} : rien de la maison`).toBe(true);
    expect.soft(constat.desactive.pointage.startsWith('refus'), 'pointage refusé').toBe(true);
    expect.soft(constat.desactive.pointageTemoinActif, 'même horaire, compte actif : pointage accepté').toBe('accepté');
    expect.soft(constat.desactive.reglage.startsWith('refus'), 'réglage refusé').toBe(true);
    expect.soft(constat.desactive.ficheLisible, 'sa propre fiche reste lisible (écran « compte désactivé »)').toBe(1);
  });

  await test.step('3. Documents par rôle : lire, écrire, retirer (M3, M4)', async () => {
    constat.documents = {};
    const nom = (cle) => `s0-g1g2-${cle}.pdf`;
    const ecrire = async (p, etab) => docs('uploadFile', [{ etablissementId: etab, parentId: null, __pdf: nom(p.cle), userId: p.id, contentType: 'application/pdf' }]);

    await connecterActif(P('patron_alpha'));
    const depot = await ecrire(P('patron_alpha'), A);
    const doc = depot.valeur;
    constat.documents.patron_alpha = { ecrire: depot.ok ? 'accepté' : `refus ${depot.message}` };
    if (doc) {
      constat.documents.patron_alpha.lister = ((await docs('listDocuments', [A])).valeur || []).some((x) => x.id === doc.id);
      constat.documents.patron_alpha.lire = await lireParLien(doc.storagePath);
    }
    await deconnecter();
    expect.soft(depot.ok, 'patron : écrire').toBe(true);

    for (const cle of ['resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha']) {
      await connecterActif(P(cle));
      const vus = (await docs('listDocuments', [A])).valeur || [];
      const r = { lister: doc ? vus.some((x) => x.id === doc.id) : null };
      if (doc) {
        r.lire = await lireParLien(doc.storagePath);
        const ecr = await ecrire(P(cle), A);
        r.ecrire = ecr.ok ? 'accepté' : 'refusé';
        if (ecr.ok) await docs('deleteDocument', [ecr.valeur]);
        const ren = await docs('renameDocument', [doc.id, 's0-g1g2-renomme.pdf']);
        r.renommer = ren.ok ? 'accepté' : 'refusé';
        const sup = await docs('deleteDocument', [doc]);
        r.retirer = sup.ok ? 'accepté' : 'refusé';
        const rm = await page.evaluate(async (c) => (await window.SB.client.storage.from('documents').remove([c])).data?.length ?? -1, doc.storagePath);
        r.retirerFichierDirect = rm;
      }
      constat.documents[cle] = r;
      await deconnecter();
      expect.soft(r.lister, `${cle} : lit la liste`).toBe(true);
      expect.soft(r.lire?.ok, `${cle} : lit le fichier`).toBe(true);
      expect.soft(r.ecrire, `${cle} : écrire refusé (droit « Modifier » de Documents)`).toBe('refusé');
      expect.soft(r.renommer, `${cle} : renommer refusé`).toBe('refusé');
      expect.soft(r.retirer, `${cle} : retirer refusé`).toBe('refusé');
      expect.soft(r.retirerFichierDirect, `${cle} : fichier non retiré par le stockage`).toBe(0);
    }

    await connecterActif(P('patron_beta'));
    if (doc) {
      const vus = (await docs('listDocuments', [A])).valeur || [];
      constat.documents.patron_beta = { lister: vus.some((x) => x.id === doc.id), lire: await lireParLien(doc.storagePath) };
      expect.soft(constat.documents.patron_beta.lister, 'autre maison : ne liste pas').toBe(false);
      expect.soft(constat.documents.patron_beta.lire.ok, 'autre maison : ne lit pas').toBe(false);
    }
    await deconnecter();

    await connecterActif(P('consultant'));
    const dc = await ecrire(P('consultant'), A);
    const rc = dc.ok ? await docs('deleteDocument', [dc.valeur]) : { ok: false };
    constat.documents.consultant = { ecrire: dc.ok ? 'accepté' : `refus ${dc.message}`, retirer: rc.ok ? 'accepté' : 'refusé' };
    await deconnecter();
    expect.soft(dc.ok && rc.ok, 'consultant : écrire et retirer').toBe(true);

    await connecterActif(P('patron_alpha'));
    if (doc) {
      const sup = await docs('deleteDocument', [doc]);
      constat.documents.patron_alpha.retirer = sup.ok ? 'accepté' : `refus ${sup.message}`;
      expect.soft(sup.ok, 'patron : retirer').toBe(true);
      constat.documents.patron_alpha.apresRetrait = {
        ligne: Number(psql(`select count(*) from public.documents where id = ${L(doc.id)};`)),
        fichier: Number(psql(`select count(*) from storage.objects where bucket_id = 'documents' and name = ${L(doc.storagePath)};`)),
        journalRetraits: Number(psql(`select count(*) from public.documents_fichiers_retires where storage_path = ${L(doc.storagePath)};`)),
        lienApresRetrait: await lireParLien(doc.storagePath),
      };
      expect.soft(constat.documents.patron_alpha.apresRetrait.ligne, 'ligne retirée').toBe(0);
      expect.soft(constat.documents.patron_alpha.apresRetrait.fichier, 'fichier retiré').toBe(0);
    }
    await deconnecter();
  });

  await test.step('4. suppression d\'un compte qui a un historique, chemin de l\'écran Rôles (M1)', async () => {
    const cible = P('cuisiniere_b_alpha');
    const avant = { profil: Number(psql(`select count(*) from public.profiles where id = ${L(cible.id)};`)), shifts: Number(psql(`select count(*) from public.shifts where user_id = ${L(cible.id)};`)) };
    expect(avant.shifts, 'la personne visée a des horaires').toBeGreaterThan(0);
    await connecterActif(P('consultant'));
    const r = await page.evaluate(async (id) => {
      try { return { ok: true, valeur: await window.SB.db.deleteUserViaEdge(id) }; } catch (e) { return { ok: false, message: String(e?.message || e) }; }
    }, cible.id);
    await deconnecter();
    const apres = { profil: Number(psql(`select count(*) from public.profiles where id = ${L(cible.id)};`)), shifts: Number(psql(`select count(*) from public.shifts where user_id = ${L(cible.id)};`)) };
    constat.suppressionAvecHistorique = {
      refusee: !r.ok,
      message: r.ok ? JSON.stringify(r.valeur) : r.message.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>'),
      avant, apres,
    };
    expect.soft(r.ok, 'suppression refusée').toBe(false);
    expect.soft(apres, 'profil et horaires intacts').toEqual(avant);
  });

  await test.step('5. comptage hors ligne de l\'Inventaire, rejoué au retour du réseau', async () => {
    const resp = P('resp_cuisine_alpha');
    psql(`insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
  values (${L(INV)}, ${L(A)}, current_date, 'Général', 'en cours', 0,
  ${L(JSON.stringify([{ id: 'l1', produit: 'Produit S0 l1', unite: 'kg', stockTheo: 10, prixUnit: 2, stockReel: null, valeur: 0 }]))}::jsonb);`);
    await connecterActif(resp);
    await deposer({
      cle: `${INV}::l1`, clientUuid: randomUUID(), inventaireId: INV, ligneId: 'l1', produit: 'Produit S0 l1', unite: 'kg',
      stockReel: 4, compteLe: new Date().toISOString(), userId: resp.id, etablissementId: A, createdAt: Date.now(), attempts: 0,
    });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const journal = () => psql(`select coalesce(string_agg(applique || '|' || stock_reel, ','), '-') from public.inventaire_saisies_offline where inventaire_id = ${L(INV)} and ligne_id = 'l1';`);
    await expect.soft.poll(journal, { timeout: 30_000, message: 'comptage journalisé et appliqué' }).toBe('true|4');
    await expect.soft.poll(async () => (await fileInventaire()).length, { timeout: 15_000, message: 'file vidée' }).toBe(0);
    constat.inventaireHorsLigne = {
      journal: journal(),
      quantite: psql(`select coalesce((select l->>'stockReel' from public.inventaires i, jsonb_array_elements(i.lignes) l where i.id = ${L(INV)} and l->>'id' = 'l1'), '-');`),
      file: (await fileInventaire()).length,
    };
    expect.soft(constat.inventaireHorsLigne.quantite, 'quantité appliquée').toBe('4');
    await deconnecter();
  });

  await test.step('6. modules Hôtel par rôle, et affectation d\'une chambre (M2)', async () => {
    constat.hotel = {};
    for (const cle of ['patron_beta', 'receptionniste_beta', 'gouvernante_beta', 'femme_de_chambre_beta', 'technicien_beta']) {
      await connecterActif(P(cle));
      const pages = {};
      for (const id of PAGES_HOTEL) {
        await page.evaluate((x) => window.setPage(x), id);
        await page.waitForTimeout(1200);
        pages[id] = await page.getByText(PANNE_MODULE).count() ? 'panne' : 'ok';
      }
      await deconnecter();
      constat.hotel[cle] = { pages, erreursApi: resumeErreurs(erreursDe(cle)) };
      expect.soft(Object.values(pages).filter((v) => v === 'panne').length, `${cle} : aucun module Hôtel en panne`).toBe(0);
      expect.soft(erreursDe(cle).filter((x) => x.status >= 500).length, `${cle} : aucune réponse 5xx`).toBe(0);
    }
    // psql rend l'identifiant puis « INSERT 0 1 » : seule la première ligne est l'identifiant.
    const chambre = lignes(`insert into public.chambres (etablissement_id, numero) values (${L(B)}, ${L(CHAMBRE_NUMERO)}) returning id;`)[0];
    expect(chambre, 'chambre d\'essai créée').toMatch(/^[0-9a-f-]{36}$/);
    const c = await clientDe('gouvernante_beta');
    const affecter = async (personne) => {
      const { data, error } = await c.from('chambres').update({ attribuee_a: personne }).eq('id', chambre).select('id');
      return error ? `refus ${error.code} ${String(error.message).split(':')[0]}` : `écrit ${data.length}`;
    };
    const m2 = {};
    m2.active = await affecter(P('femme_de_chambre_beta').id);
    m2.autreMaison = await affecter(P('patron_alpha').id);
    psql(`update public.profiles set actif = false where id = ${L(P('technicien_beta').id)};`);
    m2.desactive = await affecter(P('technicien_beta').id);
    psql(`update public.profiles set actif = true where id = ${L(P('technicien_beta').id)};`);
    m2.vider = await affecter(null);
    await c.auth.signOut();
    constat.hotel.affectationChambre = m2;
    expect.soft(m2.active, 'personne active de la maison').toBe('écrit 1');
    expect.soft(m2.autreMaison, 'autre maison refusée').toMatch(/^refus 23503 CHAMBRE_ATTRIBUTION_HORS_ETABLISSEMENT/);
    expect.soft(m2.desactive, 'compte désactivé refusé').toMatch(/^refus 23514 CHAMBRE_ATTRIBUTION_COMPTE_DESACTIVE/);
    expect.soft(m2.vider, 'vider permis').toBe('écrit 1');
  });

  await test.step('7. changement de maison du consultant', async () => {
    await connecterActif(P('consultant'));
    const etabCourant = () => page.evaluate(() => localStorage.getItem('sc_current_etab'));
    const changer = async (nom, id) => {
      await page.locator('button[title="Changer d\'établissement"]').first().click();
      await page.getByRole('menuitemradio', { name: new RegExp(nom) }).click();
      await expect.poll(etabCourant, { timeout: 15_000 }).toContain(id);
      await page.waitForTimeout(1500);
    };
    const depart = await etabCourant();
    const versBeta = depart && depart.includes(B) ? ['Maison Alpha', A] : ['Maison Bêta', B];
    await changer(...versBeta);
    await page.evaluate(() => window.setPage('planning'));
    await page.waitForTimeout(1500);
    const panne1 = await page.getByText(PANNE_MODULE).count();
    const retour = versBeta[1] === B ? ['Maison Alpha', A] : ['Maison Bêta', B];
    await changer(...retour);
    const panne2 = await page.getByText(PANNE_MODULE).count();
    constat.changementMaison = { aller: versBeta[1], retour: retour[1], panneModule: panne1 + panne2, erreursApi: resumeErreurs(erreursDe('consultant')).filter((e) => e.startsWith('5')) };
    await deconnecter();
    expect.soft(panne1 + panne2, 'aucun module en panne après le changement').toBe(0);
  });
});
