import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CATALOGUE, FAMILLES, PAR_ID, POSTES, TAILLES } from './catalogue.js';
import {
  ajouter, changerTaille, deplacer, deplacerA, enBandes, estVisible, listeDuPoste, memeListe, modulesDuMenu, normaliser,
  normaliserListe, origine, raccourcisAffiches, retirer, taillesDeGroupe, VERSION,
} from './dispositionLogique.js';

// Contexte d'un consultant dans un restaurant où tout est activé, sans message publié.
const CONSULTANT = {
  reperes: ['couverts', 'groupes', 'equipe'], montrerPointage: false, carteEquipe: true, cartesCouverts: true,
  equipeAPart: true, avecHotel: false, motVisible: true, direction: true, avecCouvertsLus: true, avecPlanning: true,
  avecPertes: true, avecStock: true, avecRegularite: true, avecReleves: true, avecPertesLues: true,
  avecGroupesListe: true, avecAbsences: true, avecMessages: true, modulesDuMenu: [{ id: 'haccp' }],
};
// Un cuisinier : il pointe, ne voit aucun chiffre de gestion.
const CUISINIER = {
  ...CONSULTANT, montrerPointage: true, direction: false, avecPertes: false, avecStock: false, avecRegularite: false,
  avecPertesLues: false, motVisible: false,
};
const ids = (l) => l.map((x) => x.id);

test('registre : chaque widget a une garde, des tailles permises, une famille connue et un composant', () => {
  const familles = new Set(FAMILLES.map((f) => f.id));
  const source = fs.readFileSync(new URL('./registre.js', import.meta.url), 'utf8');
  assert.equal(PAR_ID.size, CATALOGUE.length, 'identifiants uniques');
  CATALOGUE.forEach((w) => {
    assert.equal(typeof w.visible, 'function', `${w.id} : garde`);
    assert.ok(w.tailles.length > 0 && w.tailles.every((t) => TAILLES.includes(t)), `${w.id} : tailles`);
    assert.ok(familles.has(w.famille), `${w.id} : famille`);
    assert.ok(w.nom && w.description, `${w.id} : nom et description`);
    POSTES.forEach((p) => {
      const o = w.origine && w.origine[p];
      if (o) assert.ok(w.tailles.includes(o), `${w.id} : taille d'origine permise (${p})`);
    });
    assert.match(source, new RegExp(`'${w.id}': `), `${w.id} : composant dans registre.js`);
  });
});

test('origine : seulement des widgets permis, aucune carte de mise en avant de trop', () => {
  [CONSULTANT, CUISINIER].forEach((ctx) => POSTES.forEach((p) => {
    const l = origine(p, ctx);
    l.forEach((x) => {
      assert.ok(estVisible(x.id, ctx), `${x.id} permis (${p})`);
      assert.ok(PAR_ID.get(x.id).tailles.includes(x.taille), `${x.id} : taille permise`);
    });
    assert.equal(new Set(ids(l)).size, l.length, 'pas de doublon');
    const avant = l.filter((x) => PAR_ID.get(x.id).avant).map((x) => x.id);
    assert.ok(avant.length <= 3, 'une bande sombre et deux cartes pastel au plus');
    if (p === 'telephone') assert.deepEqual(avant, ['a-faire'], 'la bande sombre seule au téléphone');
    assert.ok(!ids(l).some((id) => ['raccourcis', 'haccp-releves', 'absences', 'messages', 'pertes-semaines'].includes(id)), 'les widgets neufs attendent dans la galerie');
  }));
});

test('origine : la rangée du haut, puis à faire, le récapitulatif et les horaires, chaque chiffre une fois', () => {
  // Les repères du jour, « Qui travaille » et le chiffre des couverts de la
  // semaine redisaient une carte posée : ils attendent dans la galerie.
  assert.deepEqual(ids(origine('ordinateur', CONSULTANT)), [
    'semaine', 'groupes', 'reservations', 'a-faire', 'a-venir', 'mes-horaires', 'equipe',
    'chiffre-heures', 'chiffre-pertes', 'chiffre-stock', 'regularite',
  ]);
  assert.deepEqual(ids(origine('ordinateur', CUISINIER)), [
    'semaine', 'groupes', 'reservations', 'pointage', 'a-faire', 'mes-horaires', 'a-venir', 'equipe',
  ]);
  // Sans la carte de l'équipe : « Qui travaille » prend sa place.
  const sansCarteEquipe = ids(origine('ordinateur', { ...CONSULTANT, carteEquipe: false }));
  assert.ok(sansCarteEquipe.includes('qui-travaille') && !sansCarteEquipe.includes('equipe'));
  // Téléphone : l'équipe nom par nom, avec le téléphone de chacun.
  assert.deepEqual(ids(origine('telephone', CUISINIER)), ['repere-couverts', 'groupes', 'pointage', 'a-faire', 'mes-horaires', 'a-venir', 'qui-travaille']);
  // Sans planning : la carte de la semaine prend la place de l'équipe.
  const sansPlanning = { ...CUISINIER, avecPlanning: false, montrerPointage: false, carteEquipe: false, equipeAPart: false, reperes: ['couverts', 'groupes'] };
  assert.deepEqual(ids(origine('telephone', sansPlanning)), ['repere-couverts', 'groupes', 'a-faire', 'a-venir', 'semaine']);
  // Une lecture en échec garde le repère, qui le dit.
  const enEchec = ids(origine('ordinateur', { ...CONSULTANT, cartesCouverts: false, avecGroupesListe: false }));
  assert.deepEqual(enEchec.slice(0, 2), ['repere-couverts', 'repere-groupes']);
});

test('origine : les groupes de petits widgets remplissent leurs rangées', () => {
  assert.deepEqual(taillesDeGroupe(3, 'ordinateur'), ['petit', 'petit', 'petit']);
  assert.deepEqual(taillesDeGroupe(2, 'ordinateur'), ['petit', 'petit']);
  assert.deepEqual(taillesDeGroupe(4, 'tablette'), ['petit', 'petit', 'petit', 'petit']);
  assert.deepEqual(taillesDeGroupe(3, 'telephone'), ['petit', 'petit', 'moyen']);
  assert.deepEqual(taillesDeGroupe(2, 'telephone'), ['petit', 'petit']);
  assert.deepEqual(taillesDeGroupe(0, 'telephone'), []);
  // À faire, le récapitulatif et les horaires : chacun un bandeau.
  const tailles = Object.fromEntries(origine('ordinateur', CONSULTANT).map((x) => [x.id, x.taille]));
  assert.deepEqual([tailles['a-faire'], tailles['a-venir'], tailles['mes-horaires'], tailles.semaine, tailles.reservations], ['pleine', 'pleine', 'pleine', 'petit', 'petit']);
});

test('bandeaux : la liste garde son ordre, une pleine largeur est seule, quatre parts au plus de front', () => {
  [CONSULTANT, CUISINIER].forEach((ctx) => POSTES.forEach((p) => {
    const l = origine(p, ctx);
    assert.deepEqual(enBandes(l).flatMap((b) => ids(b.items)), ids(l), p);
  }));
  const formes = (l) => enBandes(l).map((b) => b.items.length);
  const w = (id, taille) => ({ id, taille });
  assert.deepEqual(formes([w('semaine', 'petit'), w('groupes', 'petit'), w('a-faire', 'pleine'), w('messages', 'petit')]), [2, 1, 1]);
  assert.deepEqual(formes([w('semaine', 'moyen'), w('groupes', 'grand'), w('messages', 'petit')]), [2, 1]);
  assert.deepEqual(enBandes(null), []);
});

test('bandeaux : une seule bande sombre, deux grandes cases voisines de fonds différents, une rangée de petits chiffres d\'un seul fond', () => {
  const contextes = [CONSULTANT, CUISINIER, { ...CUISINIER, avecPoints: true }, { ...CONSULTANT, avecBriefing: true, couvertsDuJour: 12, avecHotel: true }];
  contextes.forEach((ctx) => POSTES.forEach((p) => {
    const bandes = enBandes(origine(p, ctx));
    assert.deepEqual(bandes.flatMap((b) => b.items).filter((x) => x.ton === 'nuit').map((x) => x.id), ['a-faire'], p);
    bandes.forEach((b, i) => {
      const petits = b.items.length > 1 && b.items.every((x) => x.taille === 'petit' && !PAR_ID.get(x.id)?.avant);
      b.items.forEach((x, j) => { if (j) assert[petits ? 'equal' : 'notEqual'](x.ton, b.items[j - 1].ton, `${x.id} (${p})`); });
      const avant = bandes[i - 1];
      if (avant?.pleine && b.pleine && b.items[0].ton === 'blanc') assert.notEqual(avant.items[0].ton, 'blanc', b.items[0].id);
    });
  }));
});

test('mes horaires : pour qui a le planning, un bandeau sur les trois postes', () => {
  assert.equal(estVisible('mes-horaires', { ...CUISINIER, avecPlanning: false }), false);
  POSTES.forEach((p) => assert.equal(origine(p, CUISINIER).find((x) => x.id === 'mes-horaires').taille, 'pleine', p));
});

test('mes points : seulement pour qui participe, posé avec les repères du jour', () => {
  assert.equal(estVisible('mes-points', CUISINIER), false, 'garde fermée sans points lus');
  assert.ok(!ids(origine('ordinateur', CONSULTANT)).includes('mes-points'));
  const participant = { ...CUISINIER, avecPoints: true };
  assert.equal(estVisible('mes-points', participant), true);
  // Ordinateur : au bout de la rangée du haut, rien d'autre ne bouge.
  const ordi = origine('ordinateur', participant);
  assert.deepEqual(ids(ordi).slice(0, 4), ['semaine', 'groupes', 'reservations', 'mes-points']);
  assert.deepEqual(ordi.slice(0, 4).map((x) => x.taille), ['petit', 'petit', 'petit', 'petit']);
  assert.deepEqual(ids(ordi).slice(4), ids(origine('ordinateur', CUISINIER)).slice(3));
  // Téléphone : la rangée de deux colonnes reste pleine.
  const tel = origine('telephone', participant);
  assert.deepEqual(ids(tel).slice(0, 3), ['repere-couverts', 'groupes', 'mes-points']);
  assert.deepEqual(tel.slice(0, 3).map((x) => x.taille), ['petit', 'petit', 'moyen']);
  // Seul en haut : un bandeau à lui.
  const seul = origine('ordinateur', { ...participant, reperes: [], cartesCouverts: false, avecGroupesListe: false });
  assert.deepEqual(seul[0], { id: 'mes-points', taille: 'petit' });
  assert.equal(enBandes(seul)[0].items.length, 1);
});

test('hausses de prix : la direction sous la garde de Factures & achats, posé à l\'origine seulement avec une hausse à voir', () => {
  // L'id reste « hausses-prix » : une disposition enregistrée garde sa case.
  assert.ok(CATALOGUE.some((x) => x.id === 'hausses-prix' && x.page === 'achats' && x.ecran === 'hausses'));
  assert.equal(estVisible('hausses-prix', CONSULTANT), false, 'garde fermée sans lecture aboutie');
  assert.equal(estVisible('hausses-prix', { ...CUISINIER, avecHaussesPrix: true }), false, 'jamais hors direction');
  const lu = { ...CONSULTANT, avecHaussesPrix: true, nbHaussesPrix: 0 };
  assert.equal(estVisible('hausses-prix', lu), true);
  // Aucune hausse : l'origine ne change pas, le widget attend dans la galerie.
  POSTES.forEach((p) => assert.deepEqual(origine(p, lu), origine(p, CONSULTANT)));
  // Une hausse : pleine largeur sous la rangée « maintenant », rien d'autre ne bouge.
  const avec = { ...lu, nbHaussesPrix: 2 };
  POSTES.forEach((p) => {
    const l = origine(p, avec);
    const i = ids(l).indexOf('hausses-prix');
    assert.ok(i > 0, p);
    assert.equal(l[i].taille, 'pleine');
    assert.deepEqual(ids(l).filter((x) => x !== 'hausses-prix'), ids(origine(p, CONSULTANT)));
  });
  assert.ok(ids(origine('ordinateur', avec)).indexOf('hausses-prix') > ids(origine('ordinateur', avec)).indexOf('reservations'));
});

test('briefing du service : posé à l\'origine seulement un jour avec des couverts', () => {
  const lu = { ...CONSULTANT, avecBriefing: true, couvertsDuJour: 0 };
  assert.equal(estVisible('briefing', lu), true);
  POSTES.forEach((p) => assert.deepEqual(origine(p, lu), origine(p, CONSULTANT)));
  const avec = { ...lu, couvertsDuJour: 34 };
  POSTES.forEach((p) => {
    const l = origine(p, avec);
    const i = ids(l).indexOf('briefing');
    assert.ok(i > 0, p);
    assert.equal(l[i].taille, 'pleine');
    assert.deepEqual(ids(l).filter((x) => x !== 'briefing'), ids(origine(p, CONSULTANT)));
  });
});

test('mise en route : en tête à l\'origine tant qu\'elle n\'est pas terminée', () => {
  assert.equal(estVisible('mise-en-route', CONSULTANT), false, 'garde fermée sans lecture');
  const neuf = { ...CONSULTANT, avecMiseEnRoute: true };
  POSTES.forEach((p) => {
    const l = origine(p, neuf);
    assert.deepEqual(l[0], { id: 'mise-en-route', taille: 'pleine' }, p);
    assert.deepEqual(ids(l).slice(1), ids(origine(p, CONSULTANT)), p);
  });
});

test('temps gagné : la direction, posé avec les chiffres seulement quand la semaine a un gain', () => {
  assert.equal(estVisible('temps-gagne', CONSULTANT), false, 'garde fermée sans lecture aboutie');
  assert.equal(estVisible('temps-gagne', { ...CUISINIER, avecTempsGagne: true }), false, 'jamais hors direction');
  const lu = { ...CONSULTANT, avecTempsGagne: true, tempsGagneSecondes: 0 };
  assert.equal(estVisible('temps-gagne', lu), true);
  // Semaine sans gain : l'origine ne change pas, le widget attend dans la galerie.
  POSTES.forEach((p) => assert.deepEqual(origine(p, lu), origine(p, CONSULTANT)));
  // Un gain : il rejoint le groupe des chiffres, en petit ou moyen, rien d'autre ne bouge.
  const avec = { ...lu, tempsGagneSecondes: 900 };
  POSTES.forEach((p) => {
    const l = origine(p, avec);
    const i = ids(l).indexOf('temps-gagne');
    assert.ok(i > 0, p);
    assert.ok(['petit', 'moyen'].includes(l[i].taille), p);
    assert.deepEqual(ids(l).filter((x) => x !== 'temps-gagne'), ids(origine(p, CONSULTANT)));
  });
});

test('garde fermée : un chiffre de gestion gardé ne se rend pas pour un cuisinier, et garde sa place', () => {
  const gardee = normaliserListe([{ id: 'chiffre-pertes', taille: 'moyen' }, { id: 'pointage', taille: 'grand' }], 'tablette');
  assert.deepEqual(ids(gardee), ['chiffre-pertes', 'pointage']);
  assert.equal(estVisible('chiffre-pertes', CUISINIER), false);
  assert.deepEqual(ids(gardee.filter((x) => estVisible(x.id, CUISINIER))), ['pointage']);
});

test('lecture prudente : inconnu, doublon, taille non permise, valeur illisible', () => {
  assert.deepEqual(normaliserListe([
    { id: 'inconnu', taille: 'petit' }, { id: 'a-faire', taille: 'petit' }, { id: 'a-faire', taille: 'grand' }, null, 'equipe', { id: 'equipe', taille: 'grand' },
  ], 'ordinateur'), [{ id: 'a-faire', taille: 'pleine' }, { id: 'equipe', taille: 'grand' }]);
  assert.equal(normaliser('pas une disposition'), null);
  assert.equal(normaliser(42), null);
  assert.equal(normaliser(null), null);
  assert.equal(normaliser([]), null);
  assert.equal(normaliser({ v: VERSION + 1, ordinateur: [] }), null);
  assert.equal(normaliser({ v: VERSION, ordinateur: 'abc' }), null);
  const lu = normaliser(JSON.stringify({ v: VERSION, telephone: [{ id: 'a-venir', taille: 'petit' }], raccourcis: ['haccp', 'haccp', 3] }));
  assert.deepEqual(lu, { v: VERSION, telephone: [{ id: 'a-venir', taille: 'pleine' }], raccourcis: ['haccp'] });
  // Poste sans liste gardée : son origine.
  assert.deepEqual(listeDuPoste(lu, 'ordinateur', CONSULTANT), origine('ordinateur', CONSULTANT));
  assert.deepEqual(listeDuPoste(lu, 'telephone', CONSULTANT), lu.telephone);
  assert.deepEqual(listeDuPoste(null, 'tablette', CUISINIER), origine('tablette', CUISINIER));
});

test('d\'office : une disposition rangée pour l\'ancienne grille ne se lit plus, l\'écran rend l\'origine', () => {
  const ancienne = { v: 1, tablette: [{ id: 'repere-couverts', taille: 'petit' }, { id: 'repere-equipe', taille: 'moyen' }, { id: 'a-faire', taille: 'moyen' }] };
  assert.equal(normaliser(ancienne), null);
  assert.equal(normaliser(JSON.stringify(ancienne)), null);
  POSTES.forEach((p) => assert.deepEqual(listeDuPoste(normaliser(ancienne), p, CONSULTANT), origine(p, CONSULTANT), p));
  // Le mode « Personnaliser » écrit la version que la lecture accepte.
  const source = fs.readFileSync(new URL('./GrilleWidgets.jsx', import.meta.url), 'utf8');
  assert.match(source, /v: VERSION \}/);
});

test('mot du consultant : posé à l\'origine seulement quand un message est publié, sinon dans la galerie', () => {
  assert.equal(estVisible('mot-consultant', CONSULTANT), true, 'le consultant peut toujours l\'ajouter');
  POSTES.forEach((p) => {
    assert.ok(!ids(origine(p, CONSULTANT)).includes('mot-consultant'), p);
    const publie = origine(p, { ...CONSULTANT, motPublie: true });
    assert.equal(publie.find((x) => x.id === 'mot-consultant').taille, 'pleine', p);
    assert.deepEqual(ids(publie).filter((x) => x !== 'mot-consultant'), ids(origine(p, CONSULTANT)), p);
    assert.ok(ids(origine(p, { ...CUISINIER, motVisible: true, motPublie: true })).includes('mot-consultant'), `équipe (${p})`);
  });
});

test('gestes : ajouter, retirer, déplacer, glisser, changer de taille', () => {
  const l = [{ id: 'a-faire', taille: 'grand' }, { id: 'chiffre-pertes', taille: 'petit' }, { id: 'equipe', taille: 'grand' }];
  assert.deepEqual(ids(ajouter(l, 'messages', 'ordinateur')), ['a-faire', 'chiffre-pertes', 'equipe', 'messages']);
  assert.equal(ajouter(l, 'messages', 'ordinateur').at(-1).taille, 'petit');
  assert.equal(ajouter(l, 'a-faire', 'ordinateur'), l, 'un widget se pose une seule fois');
  assert.equal(ajouter(l, 'inconnu', 'ordinateur'), l);
  assert.deepEqual(ids(retirer(l, 'equipe')), ['a-faire', 'chiffre-pertes']);
  assert.deepEqual(ids(deplacer(l, 'a-faire', 1)), ['chiffre-pertes', 'a-faire', 'equipe']);
  // Le chiffre caché au cuisinier est sauté : la flèche déplace ce qu'on voit.
  const vu = (id) => estVisible(id, CUISINIER);
  assert.deepEqual(ids(deplacer(l, 'a-faire', 1, vu)), ['chiffre-pertes', 'equipe', 'a-faire']);
  assert.deepEqual(ids(deplacer(l, 'equipe', -1, vu)), ['equipe', 'a-faire', 'chiffre-pertes']);
  assert.equal(deplacer(l, 'a-faire', -1), l, 'déjà en tête');
  assert.equal(deplacer(l, 'equipe', 1), l, 'déjà en fin');
  assert.deepEqual(ids(deplacerA(l, 'a-faire', 'equipe')), ['chiffre-pertes', 'equipe', 'a-faire']);
  assert.deepEqual(ids(deplacerA(l, 'equipe', 'a-faire')), ['equipe', 'a-faire', 'chiffre-pertes']);
  assert.equal(changerTaille(l, 'a-faire', 'petit'), l, 'taille non permise');
  assert.equal(changerTaille(l, 'a-faire', 'pleine')[0].taille, 'pleine');
  assert.ok(memeListe(l, [...l]) && !memeListe(l, retirer(l, 'equipe')));
});

test('raccourcis : choix gardé, défaut, et seulement les modules du menu', () => {
  const menu = [{ id: 'dashboard' }, { id: 'haccp' }, { id: 'planning' }, { id: 'commande' }, { id: 'recettes' }, { id: 'pertes' }];
  assert.deepEqual(ids(raccourcisAffiches(null, menu)), ['haccp', 'planning', 'commande', 'recettes']);
  assert.deepEqual(ids(raccourcisAffiches(['pertes', 'caisse', 'haccp'], menu)), ['pertes', 'haccp']);
  const items = [
    { id: 'haccp', permKey: 'haccp' }, { id: 'faq', permKey: 'faq' }, { id: 'journal', permKey: 'journal' },
    { id: 'kds', permKey: 'kds' }, { id: 'pertes', permKey: 'pertes' }, { id: 'spa', permKey: 'spa' },
  ];
  const menuCuisinier = modulesDuMenu({
    items, ordre: null, role: 'cuisinier', perms: { pertes: false }, defautsRole: { spa: false }, actif: () => true,
  });
  assert.deepEqual(ids(menuCuisinier), ['haccp', 'kds']);
  const eteint = modulesDuMenu({ items, ordre: null, role: 'consultant', perms: {}, defautsRole: {}, actif: (k) => k !== 'haccp' });
  assert.deepEqual(ids(eteint), ['faq', 'journal', 'kds', 'pertes', 'spa']);
});
