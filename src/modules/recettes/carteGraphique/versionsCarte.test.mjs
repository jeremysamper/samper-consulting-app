// Lancer : node --test src/modules/recettes/carteGraphique/versionsCarte.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cleTraduction, versionsEnOrdre, languesAjoutables, versionFrancaise, adresseVersion, textesDesPlats, lotsATraduire,
  estCopie, planCopie, planZonesParRang, adresseDeCible, qrImprime, textesDesFiches, textesATraduire, planFichesSalle,
  traductionPerimee,
} from './versionsCarte.js';

test('clé d\'une traduction : les quatre blancs de bord de btrim, rien d\'autre', () => {
  assert.equal(cleTraduction('  Filet de bœuf \n'), 'Filet de bœuf');
  assert.equal(cleTraduction('\tSoupe\r\n'), 'Soupe');
  assert.equal(cleTraduction(' Soupe '), ' Soupe ');
  assert.equal(cleTraduction(null), '');
});

test('la clé suit le btrim de carte_publique dans la migration', () => {
  const sql = readFileSync(new URL('../../../../supabase/migrations/20261203_carte_qr_langues_stats.sql', import.meta.url), 'utf8');
  assert.match(sql, /md5\(btrim\(p\.nom, E' \\t\\r\\n'\)\)/);
  assert.match(sql, /md5\(btrim\(p\.description, E' \\t\\r\\n'\)\)/);
});

test('versions dans l\'ordre des langues, langues encore libres', () => {
  const v = [{ id: 'b', langue: 'de' }, { id: 'a', langue: 'fr' }, { id: 'c', langue: 'en' }];
  assert.deepEqual(versionsEnOrdre(v).map((x) => x.id), ['a', 'c', 'b']);
  assert.deepEqual(languesAjoutables(v), ['it', 'es', 'pt']);
  assert.deepEqual(languesAjoutables([{ id: 'a' }]), ['en', 'de', 'it', 'es', 'pt']);
  assert.equal(versionFrancaise(v).id, 'a');
  assert.equal(versionFrancaise([{ id: 'z', langue: 'en' }]).id, 'z');
  assert.equal(versionFrancaise([]), null);
});

test('adresse d\'une version : la langue en suffixe, 40 signes au plus', () => {
  assert.equal(adresseVersion('woodland-automne', 'en'), 'woodland-automne-en');
  assert.equal(adresseVersion('woodland-automne', 'fr'), 'woodland-automne');
  const longue = 'a'.repeat(39);
  assert.equal(adresseVersion(longue, 'de').length, 40);
  assert.ok(adresseVersion(longue, 'de').endsWith('-de'));
  assert.equal(adresseVersion(`${'a'.repeat(36)}-bb`, 'it'), `${'a'.repeat(36)}-it`);
});

test('textes des plats : nom et description, chacun une fois, plats retirés exclus', () => {
  const t = textesDesPlats([
    { id: 'p1', nom: ' Soupe ', description: 'Légumes du jour.' },
    { id: 'p2', nom: 'Soupe', description: '' },
    { id: 'p3', nom: 'Tarte', description: null, actif: false },
    { id: 'p4', nom: 'Rösti', description: '  ' },
  ]);
  assert.deepEqual(t, [
    { platId: 'p1', champ: 'nom', source: 'Soupe' },
    { platId: 'p1', champ: 'description', source: 'Légumes du jour.' },
    { platId: 'p4', champ: 'nom', source: 'Rösti' },
  ]);
});

test('lots de 40 textes au plus, sans doublon', () => {
  const sources = Array.from({ length: 95 }, (_, i) => `t${i}`);
  assert.deepEqual(lotsATraduire([...sources, 't1', '']).map((l) => l.length), [40, 40, 15]);
});

test('lots bornés en caractères : une longue description ne coupe pas la réponse', () => {
  const longues = Array.from({ length: 10 }, (_, i) => `${i}`.padEnd(1000, 'x'));
  assert.deepEqual(lotsATraduire(longues).map((l) => l.length), [3, 3, 3, 1]);
  assert.deepEqual(lotsATraduire(['a'.repeat(5000), 'b']).map((l) => l.length), [1, 1]);
});

test('copie : une version sans image à son nom suit la référence', () => {
  const ref = 'https://x.supabase.co/storage/v1/object/public/recette-photos/e1/carte-aaa-1-1-2.webp';
  const sienne = 'https://x.supabase.co/storage/v1/object/public/recette-photos/e1/carte-bbb-1-1-2.webp';
  assert.equal(estCopie('bbb', []), true);
  assert.equal(estCopie('bbb', [{ image_url: ref }]), true);
  assert.equal(estCopie('bbb', [{ image_url: ref }, { image_url: sienne }]), false);
  assert.equal(estCopie('', [{ image_url: ref }]), false);
});

test('plan d\'une copie neuve : chaque page et chaque zone de la référence, sur des identifiants neufs', () => {
  let n = 0;
  const id = () => `n${++n}`;
  const reference = {
    pages: [{ id: 'p2', ordre: 1, image_url: 'B', largeur: 800, hauteur: 1200 }, { id: 'p1', ordre: 0, image_url: 'A', largeur: 800, hauteur: 1100 }],
    zones: [
      { id: 'z1', page_id: 'p1', x: 0.1, y: 0.2, largeur: 0.3, hauteur: 0.05, plat_id: 'pl1', fiche_salle_id: null },
      { id: 'z2', page_id: 'p2', x: 0.5, y: 0.5, largeur: 0.2, hauteur: 0.1, plat_id: 'pl2', fiche_salle_id: 'f2' },
    ],
  };
  const plan = planCopie(reference, { pages: [], zones: [] }, id);
  assert.deepEqual(plan.pagesAjout, [
    { id: 'n1', ordre: 0, image_url: 'A', largeur: 800, hauteur: 1100 },
    { id: 'n3', ordre: 1, image_url: 'B', largeur: 800, hauteur: 1200 },
  ]);
  assert.deepEqual(plan.zonesAjout, [
    { id: 'n2', page_id: 'n1', x: 0.1, y: 0.2, largeur: 0.3, hauteur: 0.05, plat_id: 'pl1', fiche_salle_id: null },
    { id: 'n4', page_id: 'n3', x: 0.5, y: 0.5, largeur: 0.2, hauteur: 0.1, plat_id: 'pl2', fiche_salle_id: 'f2' },
  ]);
  assert.deepEqual([plan.pagesMaj, plan.pagesRetrait, plan.zonesRetrait], [[], [], []]);
});

test('plan d\'une copie à jour : ce qui est juste reste, le reste suit la référence', () => {
  let n = 0;
  const id = () => `n${++n}`;
  const reference = {
    pages: [{ id: 'p1', ordre: 0, image_url: 'A2', largeur: 800, hauteur: 1100 }, { id: 'p2', ordre: 1, image_url: 'B', largeur: 800, hauteur: 1200 }],
    zones: [
      { id: 'z1', page_id: 'p1', x: 0.1, y: 0.2, largeur: 0.3, hauteur: 0.05, plat_id: 'pl1' },
      { id: 'z2', page_id: 'p2', x: 0.5, y: 0.5, largeur: 0.2, hauteur: 0.1, plat_id: 'pl2' },
      { id: 'z3', page_id: 'p2', x: 0.5, y: 0.7, largeur: 0.2, hauteur: 0.1, plat_id: 'pl3' },
    ],
  };
  const copie = {
    pages: [{ id: 'c1', ordre: 0, image_url: 'A', largeur: 800, hauteur: 1100 }, { id: 'c2', ordre: 0, image_url: 'B', largeur: 800, hauteur: 1200 }],
    zones: [
      { id: 'cz1', page_id: 'c1', x: 0.1, y: 0.2, largeur: 0.3, hauteur: 0.05, plat_id: 'pl1' },
      { id: 'cz2', page_id: 'c2', x: '0.50001', y: 0.5, largeur: 0.2, hauteur: 0.1, plat_id: 'pl2', fiche_salle_id: null },
      { id: 'cz9', page_id: 'c2', x: 0.1, y: 0.1, largeur: 0.2, hauteur: 0.1, plat_id: 'pl9' },
    ],
  };
  const plan = planCopie(reference, copie, id);
  // L'image de la page 1 a été remplacée : la page neuve arrive, l'ancienne part.
  assert.deepEqual(plan.pagesAjout, [{ id: 'n1', ordre: 0, image_url: 'A2', largeur: 800, hauteur: 1100 }]);
  assert.deepEqual(plan.pagesRetrait, ['c1']);
  // La page 2 est la même image : elle reprend son rang.
  assert.deepEqual(plan.pagesMaj, [{ id: 'c2', ordre: 1, largeur: 800, hauteur: 1200 }]);
  // cz2 tombe juste au dix-millième : elle reste ; pl3 arrive, pl9 part.
  assert.deepEqual(plan.zonesAjout.map((z) => [z.page_id, z.plat_id]), [['n1', 'pl1'], ['c2', 'pl3']]);
  assert.deepEqual(plan.zonesRetrait, ['cz9']);
});

test('zones par rang : la carte imprimée de la langue garde ses pages et reçoit les zones de la page de même rang', () => {
  let n = 0;
  const id = () => `n${++n}`;
  const reference = {
    pages: [{ id: 'p2', ordre: 1 }, { id: 'p1', ordre: 0 }, { id: 'p3', ordre: 2 }],
    zones: [
      { id: 'z1', page_id: 'p1', x: 0.1, y: 0.2, largeur: 0.3, hauteur: 0.05, plat_id: 'pl1' },
      { id: 'z2', page_id: 'p2', x: 0.5, y: 0.5, largeur: 0.2, hauteur: 0.1, plat_id: 'pl2', fiche_salle_id: 'f2' },
      { id: 'z3', page_id: 'p3', x: 0.5, y: 0.7, largeur: 0.2, hauteur: 0.1, plat_id: 'pl3' },
    ],
  };
  const version = {
    pages: [{ id: 'e2', ordre: 1 }, { id: 'e1', ordre: 0 }],
    zones: [
      { id: 'ez1', page_id: 'e1', x: 0.1, y: 0.2, largeur: 0.3, hauteur: 0.05, plat_id: 'pl1' },
      { id: 'ez9', page_id: 'e2', x: 0.1, y: 0.1, largeur: 0.2, hauteur: 0.1, plat_id: 'pl9' },
    ],
  };
  const plan = planZonesParRang(reference, version, id);
  assert.deepEqual(plan.zonesAjout, [
    { id: 'n1', page_id: 'e2', x: 0.5, y: 0.5, largeur: 0.2, hauteur: 0.1, plat_id: 'pl2', fiche_salle_id: 'f2' },
  ]);
  assert.deepEqual(plan.zonesRetrait, ['ez9']);
  assert.equal(plan.sansPage, 1);
  assert.deepEqual([plan.pagesAjout, plan.pagesMaj, plan.pagesRetrait], [[], [], []]);
});

test('zones par rang : une version sans zone reçoit toutes celles de la référence', () => {
  let n = 0;
  const plan = planZonesParRang(
    { pages: [{ id: 'p1', ordre: 0 }], zones: [{ id: 'z1', page_id: 'p1', x: 0, y: 0, largeur: 1, hauteur: 0.1, plat_id: 'a' }, { id: 'z2', page_id: 'p1', x: 0, y: 0.5, largeur: 1, hauteur: 0.1 }] },
    { pages: [{ id: 'e1', ordre: 0 }], zones: [] },
    () => `n${++n}`,
  );
  assert.deepEqual(plan.zonesAjout.map((z) => [z.page_id, z.plat_id]), [['e1', 'a'], ['e1', null]]);
  assert.deepEqual([plan.zonesRetrait, plan.sansPage], [[], 0]);
});

test('adresseDeCible : seule une adresse /carte/ de l\'app compte', () => {
  assert.equal(adresseDeCible('https://jouanet.com/carte/woodland-hiver'), 'woodland-hiver');
  assert.equal(adresseDeCible('https://www.jouanet.com/carte/Woodland-Hiver/'), 'woodland-hiver');
  assert.equal(adresseDeCible('https://samperconsulting-app.com/carte/woodland-hiver?t=x'), 'woodland-hiver');
  assert.equal(adresseDeCible('https://woodlandvillage.ch/carte/woodland-hiver'), null);
  assert.equal(adresseDeCible('http://jouanet.com/carte/woodland-hiver'), null);
  assert.equal(adresseDeCible('https://jouanet.com/menu/woodland'), null);
  assert.equal(adresseDeCible(null), null);
});

test('qrImprime : le QR permanent qui mène à une version de la carte', () => {
  const liens = [
    { code: 'reservation', nom: 'Réservation', type_cible: 'url', cible_url: 'https://woodlandvillage.ch/', actif: true },
    { code: 'carte', nom: 'Carte', type_cible: 'url', cible_url: 'https://jouanet.com/carte/hiver', actif: true, maintenance: true },
  ];
  assert.deepEqual(qrImprime(liens, 'woodland', ['hiver', 'hiver-en']), {
    url: 'https://jouanet.com/q/woodland/carte', nom: 'Carte', fichier: 'woodland-carte', adresse: 'hiver', maintenance: true,
  });
  assert.equal(qrImprime(liens, 'woodland', ['hiver-en'])?.url, undefined);
  assert.equal(qrImprime(liens, null, ['hiver']), null);
  assert.equal(qrImprime([{ ...liens[1], actif: false }], 'woodland', ['hiver']), null);
  assert.equal(qrImprime([{ ...liens[1], type_cible: 'carte_digitale' }], 'woodland', ['hiver']), null);
});

test('textesDesFiches : description de service et nom des accords, une fois chacun', () => {
  const fiches = [
    { id: 'f1', descriptionService: ' Filet rassis. ', accords: [{ nom: 'Chasselas' }, { nom: ' ' }, { nom: 'Infusion de verveine' }] },
    { id: 'f2', descriptionService: '', accords: [{ nom: 'Chasselas' }] },
    { id: 'f3', statut: 'brouillon', descriptionService: 'Texte en cours.', accords: [{ nom: 'Brouillon' }] },
  ];
  assert.deepEqual(textesDesFiches(fiches), [
    { ficheId: 'f1', champ: 'fiche', source: 'Filet rassis.' },
    { ficheId: 'f1', champ: 'accord', source: 'Chasselas' },
    { ficheId: 'f1', champ: 'accord', source: 'Infusion de verveine' },
  ]);
  const tous = textesATraduire([{ id: 'p', nom: 'Filet', description: 'Filet rassis.' }], fiches);
  assert.deepEqual(tous.map((x) => x.source), ['Filet', 'Filet rassis.', 'Chasselas', 'Infusion de verveine']);
});

test('planFichesSalle : pose la fiche du même nom, ne remplace jamais un choix', () => {
  const platsParId = new Map([['p1', { id: 'p1', nom: 'Burger' }], ['p2', { id: 'p2', nom: 'Homard' }], ['p3', { id: 'p3', nom: 'Fondue' }]]);
  const fiches = { Burger: { id: 'fs-burger' }, Fondue: { id: 'fs-fondue' } };
  const zones = [
    { id: 'z1', plat_id: 'p1', fiche_salle_id: null },
    { id: 'z2', plat_id: 'p2', fiche_salle_id: null },
    { id: 'z3', plat_id: 'p3', fiche_salle_id: 'fs-choisie' },
    { id: 'z4', plat_id: null, fiche_salle_id: null },
  ];
  assert.deepEqual(planFichesSalle(zones, platsParId, (p) => fiches[p.nom] || null), {
    maj: [{ id: 'z1', fiche_salle_id: 'fs-burger' }],
    sansFiche: ['Homard'],
  });
});

test('traductionPerimee : machine avant la consigne refaite, correction à la main jamais', () => {
  const depuis = '2026-12-20T21:00:00Z';
  // Écrite par la machine le 20.12 à 19 h 42 (created_at de la base, updated_at du poste).
  assert.equal(traductionPerimee({ created_at: '2026-12-20T19:42:01.471Z', updated_at: '2026-12-20T19:42:00.900Z' }, depuis), true);
  // Corrigée à la main le lendemain.
  assert.equal(traductionPerimee({ created_at: '2026-12-20T19:42:01Z', updated_at: '2026-12-21T08:00:00Z' }, depuis), false);
  // Écrite par la machine avec la nouvelle consigne, avant ou après la date.
  assert.equal(traductionPerimee({ created_at: '2026-12-20T20:35:00.120Z', updated_at: '2026-12-20T20:35:00.120Z' }, depuis), false);
  assert.equal(traductionPerimee({ created_at: '2026-12-20T21:05:00Z', updated_at: '2026-12-20T21:05:00Z' }, depuis), false);
  // Écrite par un poste resté sur l'ancien bundle, avant la date : refaite.
  assert.equal(traductionPerimee({ created_at: '2026-12-20T20:50:00.400Z', updated_at: '2026-12-20T20:50:00.380Z' }, depuis), true);
  // Dates absentes (démo) : jamais refaite.
  assert.equal(traductionPerimee({ source: 'x' }, depuis), false);
});
