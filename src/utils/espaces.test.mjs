// node --test : les quatre espaces (Cuisine, Salle, Chambres, Administratif).
// Un module peut vivre dans plusieurs espaces : l'unicité est par couple
// (espace, module), jamais globale, et l'identité du module reste une.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ESPACES, IDS_ESPACES, MODULES_GLOBAUX, REPARTITION, configEspacesDepuisEdition, construireEspaces, destinations,
  dernierAccesRetire, emplacements, espaceDeDepart, espaceDePage, espacesParDefaut, idPageEspace, ecrireEspaces, groupesEspaces,
  decouperEntrees, deplacerDansEspaces, entreeOuverte, lireEspaces, pageDeRepli, permutationsEspaces, resoudreEspaces, visibleDepuisEspaces,
} from './espaces.js';
import { navItems, roles, defaultPermissions, isModuleActiveForEtab } from '../modules/moduleConfig.js';

const parId = new Map(navItems.map((i) => [i.id, i]));
const items = (...ids) => ids.map((id) => parId.get(id));
const parEspace = (menu) => Object.fromEntries(menu.espaces.map((e) => [e.id, e.pages.map((i) => i.id)]));

// Cas du brief : quatre espaces, des modules partagés, Planning répété en Cuisine.
const LISTES = {
  cuisine: ['mep', 'planning', 'repas', 'inventaire', 'planning'],
  salle: ['caisse', 'planning', 'previsions'],
  chambres: ['hebergement', 'repas', 'planning'],
  administratif: ['comptabilite', 'inventaire', 'planning'],
};

test('24 ordres : 13 emplacements, 8 destinations, 4 Planning', () => {
  const ordres = permutationsEspaces();
  assert.equal(ordres.length, 24);
  const droitsComplets = items('mep', 'planning', 'repas', 'inventaire', 'caisse', 'previsions', 'hebergement', 'comptabilite');
  let reference = null;
  ordres.forEach((ordre) => {
    const config = { v: 3, liste: ordre.map((id) => ({ id, modules: LISTES[id] })) };
    [droitsComplets, [...droitsComplets].reverse(), navItems].forEach((autorises, i) => {
      const menu = construireEspaces(autorises, config);
      assert.deepEqual(menu.espaces.map((e) => e.id), ['cuisine', 'salle', 'chambres', 'administratif'], 'ordre fixe du bandeau');
      const nommes = new Set(Object.values(LISTES).flat());
      const poses = emplacements(menu).filter((e) => nommes.has(e.module));
      assert.equal(poses.length, 13, ordre.join(' '));
      assert.equal(new Set(poses.map((e) => e.module)).size, 8);
      assert.equal(poses.filter((e) => e.module === 'planning').length, 4);
      assert.equal(new Set(poses.map((e) => `${e.espace}/${e.module}`)).size, 13, 'aucun doublon par (espace, module)');
      if (i > 0) return;
      const lu = parEspace(menu);
      assert.deepEqual(lu.cuisine, ['mep', 'planning', 'repas', 'inventaire']);
      reference ||= lu;
      assert.deepEqual(lu, reference, "l'ordre d'écriture ne change rien");
      // Identité métier unique : le même objet module derrière chaque emplacement.
      assert.deepEqual(destinations(menu).map((d) => d.id).sort(), droitsComplets.map((d) => d.id).sort());
    });
  });
});

test('répartition du brief : chaque module, ses espaces, le premier prioritaire', () => {
  const lettres = { K: 'cuisine', S: 'salle', H: 'chambres', A: 'administratif' };
  const attendu = {
    K: 'mep kds', KS: 'haccp', KSA: 'cartes commande catalogue inventaire pertes', S: 'caisse', SK: 'boissons fiches_salle',
    SKH: 'previsions', SKHA: 'groupes', SHA: 'bons_cadeaux', H: 'hebergement etages', HS: 'demandes activites spa',
    HKS: 'passations repas', HA: 'technique', A: 'comptabilite notes_frais journal points', AK: 'achats',
    AKSH: 'planning documents sop statistiques',
  };
  Object.entries(attendu).forEach(([cle, modules]) => modules.split(' ').forEach((m) => {
    assert.deepEqual(REPARTITION[m], [...cle].map((l) => lettres[l]), m);
  }));
  assert.deepEqual(MODULES_GLOBAUX, ['dashboard', 'messages', 'consultant_tools']);
  // Tout module du menu a sa place : réparti, ou global.
  navItems.forEach((i) => assert.ok(REPARTITION[i.id] || MODULES_GLOBAUX.includes(i.id), i.id));
  // La liste par défaut de chaque espace et la répartition disent la même chose.
  const defaut = espacesParDefaut();
  Object.entries(REPARTITION).forEach(([m, esp]) => {
    assert.deepEqual(defaut.liste.filter((e) => e.modules.includes(m)).map((e) => e.id).sort(), [...esp].sort(), m);
  });
  assert.deepEqual(ESPACES.map((e) => e.label), ['Cuisine', 'Salle', 'Chambres', 'Administratif']);
});

test('espaces vides masqués, repli sans aucun accès', () => {
  const cuisine = construireEspaces(items('mep', 'kds'), null);
  assert.deepEqual(cuisine.espaces.map((e) => e.id), ['cuisine']);
  const rien = construireEspaces([], null);
  assert.deepEqual(rien.espaces, []);
  assert.equal(pageDeRepli(rien), 'compte');
  assert.equal(pageDeRepli(construireEspaces(items('messages'), null)), 'messages');
  assert.equal(pageDeRepli(construireEspaces(items('dashboard', 'messages'), null)), 'dashboard');
  assert.equal(pageDeRepli(cuisine), idPageEspace('cuisine'));
});

test('hôtel : entrées regroupées dans chaque espace, après le filtre', () => {
  const menu = construireEspaces(items('hebergement', 'repas', 'activites', 'passations', 'etages', 'mep'), null);
  const de = (id) => menu.espaces.find((e) => e.id === id);
  assert.deepEqual(de('chambres').items.map((i) => i.id), ['hebergement', 'etages']);
  assert.deepEqual(de('chambres').items[0].pages, ['hebergement', 'repas', 'activites', 'passations']);
  // En cuisine, Hébergement n'est pas proposé : l'entrée est Repas hôtel.
  assert.deepEqual(de('cuisine').items.map((i) => i.id), ['mep', 'repas']);
  assert.deepEqual(de('cuisine').items[1].pages, ['repas', 'passations']);
  // Sans Hébergement (cuisinier), rien ne mène à lui.
  const cuisinier = construireEspaces(items('mep', 'repas'), null);
  assert.ok(!destinations(cuisinier).some((d) => d.id === 'hebergement'));
});

test('chaque destination autorisée reste atteignable, quel que soit le rôle', () => {
  const hotel = { type: 'Hôtel-Restaurant', modulesActifs: navItems.map((i) => i.permKey) };
  Object.keys(roles).forEach((role) => {
    const perms = defaultPermissions[role] || {};
    const autorises = navItems.filter((i) => isModuleActiveForEtab(hotel, i.permKey) && perms[i.permKey] !== false);
    [null, { v: 3, liste: [] }, { v: 3, liste: [{ id: 'salle', modules: ['caisse'] }] }].forEach((config) => {
      const menu = construireEspaces(autorises, config);
      assert.deepEqual(destinations(menu).map((d) => d.id).sort(), autorises.map((d) => d.id).sort(), role);
      assert.deepEqual(visibleDepuisEspaces(menu).map((d) => d.id).sort(), autorises.map((d) => d.id).sort(), role);
    });
  });
});

test("espace d'origine d'un module partagé, revalidé", () => {
  const menu = construireEspaces(items('mep', 'planning', 'caisse', 'comptabilite', 'inventaire', 'dashboard'), null);
  assert.equal(espaceDePage(menu, 'planning', 'cuisine'), 'cuisine');
  assert.equal(espaceDePage(menu, 'planning', 'salle'), 'salle');
  assert.equal(espaceDePage(menu, 'pointage', 'salle'), 'salle', 'le pointage est une page du planning');
  assert.equal(espaceDePage(menu, 'planning', null), 'administratif', 'première lettre prioritaire');
  assert.equal(espaceDePage(menu, 'inventaire', null), 'cuisine');
  assert.equal(espaceDePage(menu, 'inventaire', 'chambres'), 'cuisine', "origine où le module n'est pas : premier emplacement autorisé");
  // Page globale ou hors menu : l'espace courant ne bouge pas.
  assert.equal(espaceDePage(menu, 'dashboard', 'salle'), 'salle');
  assert.equal(espaceDePage(menu, 'compte', 'salle'), 'salle');
  // Accueil d'un espace : lui-même, ou le départ s'il n'est plus permis.
  assert.equal(espaceDePage(menu, idPageEspace('salle'), 'cuisine'), 'salle');
  // Droits retirés : l'origine qui n'existe plus ne vaut rien.
  const apres = construireEspaces(items('planning', 'comptabilite'), { v: 3, liste: [{ id: 'administratif', modules: ['planning', 'comptabilite'] }] });
  assert.equal(espaceDePage(apres, 'planning', 'cuisine'), 'administratif');
  assert.equal(espaceDePage(apres, 'dashboard', 'cuisine'), 'administratif');
});

test('ancien menu v2 : Hôtel devient Chambres, le rangement est gardé', () => {
  const v2 = { v: 2, categories: [
    { id: 'cuisine', label: 'Cuisine', modules: ['pertes', 'haccp', 'inventaire', 'cartes', 'mep'] },
    { id: 'hotel', label: 'Hôtel', modules: ['technique', 'etages', 'hebergement', 'mep'] },
    { id: 'c-bar', label: 'Bar', modules: ['boissons', 'caisse'] },
    { id: 'salle', label: 'Salle', modules: ['comptabilite'] },
  ] };
  const r = resoudreEspaces({ maison: v2, perso: null });
  const de = (id) => r.config.liste.find((e) => e.id === id).modules;
  const rang = (liste, ...ids) => ids.map((id) => liste.indexOf(id));
  const [a, b, c] = rang(de('cuisine'), 'pertes', 'inventaire', 'mep');
  assert.ok(a >= 0 && a < b && b < c, "l'ordre d'avant est repris dans l'espace");
  assert.deepEqual(de('cuisine').slice(0, 5), ['cartes', 'previsions', 'groupes', 'planning', 'haccp'], 'la base reste devant');
  const [t1, e1] = rang(de('chambres'), 'technique', 'etages');
  assert.ok(t1 < e1);
  assert.equal(de('chambres')[0], 'hebergement', 'la base reste devant');
  assert.ok(de('salle').includes('comptabilite'), 'un module déplacé à la main garde ce déplacement');
  assert.ok(de('administratif').includes('comptabilite'), 'et reste où le brief le met');
  assert.ok(de('salle').includes('caisse') && de('salle').includes('boissons'), 'catégorie sur mesure : espaces par défaut');
  assert.equal(r.source, 'maison');
});

test('modules de base, dans l ordre demandé, dans le menu de chaque espace', () => {
  const entrees = (id) => construireEspaces(navItems, null).espaces.find((e) => e.id === id).items.map((i) => i.id);
  assert.deepEqual(entrees('cuisine').slice(0, 5), ['cartes', 'previsions', 'groupes', 'planning', 'haccp']);
  assert.deepEqual(entrees('salle').slice(0, 6), ['caisse', 'previsions', 'groupes', 'planning', 'fiches_salle', 'boissons']);
  assert.deepEqual(entrees('chambres').slice(0, 3), ['hebergement', 'spa', 'planning']);
  // L'ordre global d'avant les catégories ne les déplace pas non plus.
  const r = resoudreEspaces({ ordreGlobal: [{ id: 'haccp' }, { id: 'pertes' }, { id: 'mep' }, { id: 'cartes' }] });
  const cuisine = r.config.liste.find((e) => e.id === 'cuisine').modules;
  assert.deepEqual(cuisine.slice(0, 5), ['cartes', 'previsions', 'groupes', 'planning', 'haccp']);
  assert.ok(cuisine.indexOf('pertes') < cuisine.indexOf('mep'));
});

test('priorité : personne, puis maison, puis défaut', () => {
  const maison = { v: 2, categories: [], espaces: { v: 3, actif: true, liste: [{ id: 'cuisine', modules: ['pertes', 'mep', 'cartes'] }] } };
  const perso = { v: 3, liste: [{ id: 'cuisine', modules: ['mep', 'pertes', 'kds', 'cartes'] }] };
  const cuisine = (r) => construireEspaces(items('mep', 'pertes', 'kds', 'cartes'), r.config).espaces[0].items.map((i) => i.id);
  assert.deepEqual(cuisine(resoudreEspaces({ maison, perso })), ['mep', 'pertes', 'kds', 'cartes'], 'un rangement par espaces peut déplacer la base');
  assert.deepEqual(cuisine(resoudreEspaces({ maison, perso: null })), ['pertes', 'mep', 'cartes', 'kds']);
  assert.equal(resoudreEspaces({ maison: null, perso: null }).source, 'defaut');
  // Rangement personnel d'avant les espaces : son ordre par-dessus la maison.
  const persoV2 = { v: 2, categories: [{ id: 'cuisine', label: 'Cuisine', modules: ['mep', 'pertes'] }] };
  assert.deepEqual(cuisine(resoudreEspaces({ maison, perso: null, persoV2 })).slice(0, 2), ['mep', 'pertes']);
});

test('écriture : l ancien menu et les clés inconnues restent, une part à la fois', () => {
  const v2 = { v: 2, categories: [{ id: 'cuisine', label: 'Cuisine', modules: ['mep'] }], inconnu: { a: 1 } };
  const range = ecrireEspaces(v2, { liste: [{ id: 'cuisine', modules: ['mep', 'module_du_futur'], teinte: 'x' }] });
  assert.deepEqual(range.categories, v2.categories, "l'ancien menu n'est pas touché");
  assert.deepEqual(range.inconnu, { a: 1 }, 'clé inconnue gardée');
  assert.ok(lireEspaces(range).liste[0].modules.includes('module_du_futur'), 'module inconnu gardé');
  const depart = ecrireEspaces(range, { depart: 'salle' });
  assert.deepEqual(depart.categories, v2.categories);
  assert.deepEqual(lireEspaces(depart).liste, lireEspaces(range).liste, 'choisir le départ garde le rangement');
  assert.equal(range.espaces.v, 3);
  assert.equal(depart.espaces.v, 3);
});

test('partout : sans réglage, éteints ou allumés avant, les quatre espaces sont là', () => {
  const liste = items('mep', 'cartes', 'caisse', 'previsions');
  const ids = (maison) => construireEspaces(liste, resoudreEspaces({ maison }).config).espaces.map((e) => e.id);
  const attendu = ids(null);
  assert.ok(attendu.includes('cuisine') && attendu.includes('salle'));
  [{}, { v: 2, categories: [] }, { espaces: { v: 3, actif: false } }, { espaces: { v: 3, actif: true } }].forEach((m) => assert.deepEqual(ids(m), attendu));
});

test('spa sans hôtel : son espace porte son nom, il arrive sur ses soins', () => {
  const spa = construireEspaces(items('spa', 'planning'), espacesParDefaut());
  const chambres = spa.espaces.find((e) => e.id === 'chambres');
  assert.deepEqual([chambres.label, chambres.accueil, chambres.icone], ['Spa', 'Vue du spa', 'spa']);
  assert.equal(pageDeRepli(spa, { role: 'praticien_spa' }), 'spa');
  const hotel = construireEspaces(items('spa', 'planning', 'hebergement'), espacesParDefaut());
  const deHotel = hotel.espaces.find((e) => e.id === 'chambres');
  assert.equal(deHotel.label, 'Chambres');
  assert.equal(deHotel.icone, undefined);
  assert.equal(pageDeRepli(hotel, { role: 'praticien_spa' }), 'espace_chambres');
});

test('lecture prudente : illisible, espace inconnu, doublons', () => {
  assert.equal(lireEspaces(null), null);
  assert.equal(lireEspaces('pas du json'), null);
  assert.equal(lireEspaces({ v: 2, categories: [] }), null);
  const lue = lireEspaces(JSON.stringify({ v: 3, liste: [
    { id: 'cuisine', modules: ['mep', 'mep', 3, 'planning'] }, { id: 'cuisine', modules: ['kds'] }, { id: 'lune', modules: ['mep'] },
    { id: 'salle', modules: ['planning'] },
  ] }));
  assert.deepEqual(lue.liste.map((e) => [e.id, e.modules]), [['cuisine', ['mep', 'planning']], ['salle', ['planning']]]);
});

test('édition : un module caché à qui range garde sa place, le dernier accès retiré se signale', () => {
  const tout = construireEspaces(navItems, null);
  const visible = navItems.filter((i) => i.id !== 'kds' && i.id !== 'journal');
  const groupes = groupesEspaces(construireEspaces(visible, null));
  // Retiré d'un espace, encore présent ailleurs : rien à signaler.
  const sansPlanning = groupes.map((g) => (g.id === 'cuisine' ? { ...g, ids: g.ids.filter((id) => id !== 'planning') } : g));
  assert.deepEqual(dernierAccesRetire(groupes, sansPlanning), []);
  const config = configEspacesDepuisEdition(sansPlanning, { menuAvant: tout, montres: new Set(visible.map((i) => i.id)) });
  const menu = construireEspaces(navItems, config);
  assert.ok(!parEspace(menu).cuisine.includes('planning'));
  assert.ok(parEspace(menu).salle.includes('planning'));
  assert.ok(parEspace(menu).cuisine.includes('kds'), 'le KDS, invisible pour qui range, reste en cuisine');
  assert.ok(parEspace(menu).administratif.includes('journal'));
  // Dernier accès : signalé, sorti du menu, encore ouvert par la recherche.
  const sansMep = groupes.map((g) => ({ ...g, ids: g.ids.filter((id) => id !== 'mep') }));
  assert.deepEqual(dernierAccesRetire(groupes, sansMep), ['mep']);
  const horsMenu = construireEspaces(navItems, configEspacesDepuisEdition(sansMep, { menuAvant: tout, montres: new Set(visible.map((i) => i.id)) }));
  assert.ok(!parEspace(horsMenu).cuisine.includes('mep'));
  assert.deepEqual(horsMenu.horsMenu.map((i) => i.id), ['mep']);
  assert.ok(destinations(horsMenu).some((d) => d.id === 'mep'), 'atteignable');
});

test("espace de départ : la personne, la maison, le métier, puis le premier permis", () => {
  const menu = construireEspaces(items('mep', 'caisse', 'comptabilite', 'planning'), null);
  assert.equal(espaceDeDepart(menu, { perso: 'salle', maison: 'cuisine', role: 'patron' }), 'salle');
  assert.equal(espaceDeDepart(menu, { maison: 'cuisine', role: 'patron' }), 'cuisine');
  assert.equal(espaceDeDepart(menu, { role: 'patron' }), 'administratif');
  assert.equal(espaceDeDepart(menu, { role: 'serveur' }), 'salle');
  assert.equal(espaceDeDepart(menu, { perso: 'chambres', role: 'inconnu' }), 'cuisine', 'espace non montré : le premier permis');
  assert.equal(espaceDeDepart(construireEspaces([], null), { role: 'patron' }), null);
  assert.deepEqual(IDS_ESPACES, ['cuisine', 'salle', 'chambres', 'administratif']);
});

test('espace utile : un module partagé ne suffit pas à ouvrir un espace de plus', () => {
  const restaurant = { type: 'Restaurant', modulesActifs: null };
  const hotel = { type: 'Hôtel-Restaurant', modulesActifs: navItems.map((i) => i.permKey) };
  const pour = (etab, role) => construireEspaces(
    navItems.filter((i) => isModuleActiveForEtab(etab, i.permKey) && defaultPermissions[role][i.permKey] !== false), null,
  ).espaces.map((e) => e.id);
  // 25.12.2026 : ni Administratif pour la seule boutique, ni Salle : la cuisine.
  for (const role of ['cuisinier', 'resp_cuisine']) for (const etab of [restaurant, hotel]) assert.deepEqual(pour(etab, role), ['cuisine'], role);
  assert.deepEqual(pour(restaurant, 'patron'), ['cuisine', 'salle', 'administratif'], 'pas de Chambres dans un restaurant');
  assert.deepEqual(pour(hotel, 'patron'), ['cuisine', 'salle', 'chambres', 'administratif']);
  assert.ok(pour(hotel, 'gouvernante').includes('chambres'));
  assert.ok(!pour(hotel, 'gouvernante').includes('cuisine'));
  assert.ok(!pour(restaurant, 'serveur').includes('cuisine'));
  assert.deepEqual(construireEspaces(items('planning', 'demandes', 'passations', 'spa'), null).espaces.map((e) => e.id), ['chambres']);
  assert.deepEqual(construireEspaces(items('planning'), null).espaces.map((e) => e.id), ['administratif']);
});

test('Points et boutique suit la personne, sans ouvrir Administratif pour lui seul', () => {
  const cuisinier = construireEspaces(items('points', 'mep', 'planning'), null);
  assert.deepEqual(parEspace(cuisinier), { cuisine: ['planning', 'mep', 'points'] });
  // Un menu déjà rangé par l'établissement donne la même chose.
  assert.deepEqual(parEspace(construireEspaces(items('points', 'mep'), { v: 3, liste: [{ id: 'cuisine', modules: ['mep'] }, { id: 'administratif', modules: ['points'] }] })), { cuisine: ['mep', 'points'] });
  // Qui a Administratif pour autre chose l'y retrouve, et nulle part ailleurs.
  assert.deepEqual(parEspace(construireEspaces(items('points', 'mep', 'comptabilite'), null)), { cuisine: ['mep'], administratif: ['comptabilite', 'points'] });
  assert.deepEqual(parEspace(construireEspaces(items('points'), null)), { administratif: ['points'] });
});

test('au-delà de neuf modules, sept restent en vue et le module ouvert se montre', () => {
  const items = (n) => Array.from({ length: n }, (_, i) => ({ id: `m${i + 1}` }));
  assert.equal(decouperEntrees(items(9)).enVue.length, 9);
  assert.equal(decouperEntrees(items(9)).reste, 0);
  const replie = decouperEntrees(items(12));
  assert.deepEqual([replie.enVue.length, replie.reste], [7, 5]);
  const ouvert = decouperEntrees(items(12), { page: 'm10' });
  assert.deepEqual([ouvert.enVue.at(-1).id, ouvert.reste], ['m10', 4]);
  assert.equal(decouperEntrees(items(12), { deplie: true }).enVue.length, 12);
  assert.ok(entreeOuverte({ id: 'hebergement', pages: ['hebergement', 'repas'] }, 'repas'));
  assert.ok(entreeOuverte({ id: 'planning' }, 'pointage'));
});

test('éditeur : un module se déplace entre espaces sans doublon, et revenir suit la maison', () => {
  const g = [{ id: 'cuisine', ids: ['mep', 'planning'] }, { id: 'salle', ids: ['caisse', 'planning'] }];
  assert.deepEqual(deplacerDansEspaces(g, { espace: 'cuisine', id: 'planning' }, { espace: 'salle', index: 0 }).map((x) => x.ids), [['mep'], ['planning', 'caisse']]);
  assert.deepEqual(deplacerDansEspaces(g, { espace: 'cuisine', id: 'mep' }, { espace: 'cuisine', index: 1 })[0].ids, ['planning', 'mep']);
  const persoV2 = { v: 2, categories: [{ id: 'cuisine', label: 'Cuisine', modules: ['commande', 'mep'] }] };
  assert.equal(resoudreEspaces({ persoV2 }).source, 'perso');
  assert.equal(resoudreEspaces({ persoV2, perso: { v: 3, liste: [], suivre: true } }).source, 'defaut');
});

test("démarrage : l'espace de la maison vaut pour la direction, l'équipe arrive à son poste", () => {
  const menu = { espaces: IDS_ESPACES.map((id) => ({ id })) };
  assert.equal(espaceDeDepart(menu, { maison: 'salle', role: 'patron' }), 'salle');
  assert.equal(espaceDeDepart(menu, { maison: 'administratif', role: 'cuisinier' }), 'cuisine');
  assert.equal(espaceDeDepart(menu, { perso: 'salle', maison: 'administratif', role: 'cuisinier' }), 'salle');
});
