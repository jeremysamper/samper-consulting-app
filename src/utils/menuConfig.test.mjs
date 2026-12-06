// node --test : le menu rangé par l'établissement ou par la personne ne perd
// jamais un module, garde ce que l'éditeur ne voyait pas, et refuse ce qui
// est illisible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aplatirMenu, categorieDuMenu, configDepuisEdition, construireMenu, groupesDepuisMenu, lireConfig, MAX_CATEGORIES } from './menuConfig.js';
import { navItems, regrouperEntreesHotel } from '../modules/moduleConfig.js';

const ids = (menu) => aplatirMenu(menu).map((i) => i.id);
const parCategorie = (menu) => Object.fromEntries(menu.categories.map((c) => [c.id, c.items.map((i) => i.id)]));

test('sans configuration : les catégories du code, dans leur ordre', () => {
  const menu = construireMenu(navItems, null);
  assert.deepEqual(menu.categories.map((c) => c.id), ['cuisine', 'salle', 'administratif', 'hotel', 'consultant']);
  assert.equal(menu.tete[0].id, 'dashboard');
  assert.equal(ids(menu).length, navItems.length);
});

test('accueil du téléphone : la caisse autorisée suit le tableau de bord une seule fois', () => {
  const mobile = { telephone: true };
  const menu = construireMenu(navItems, null, mobile);
  assert.deepEqual(menu.tete.slice(0, 2).map(i => i.id), ['dashboard', 'caisse']);
  assert.equal(ids(menu).filter(id => id === 'caisse').length, 1);
  assert.ok(!ids(construireMenu(navItems.filter(i => i.id !== 'caisse'), null, mobile)).includes('caisse'));
  const config = { v: 2, categories: [{ id: 'bar', label: 'Bar', modules: ['caisse'] }] };
  const personnalise = construireMenu(navItems, config, mobile);
  assert.deepEqual(personnalise.tete.slice(0, 2).map(i => i.id), ['dashboard', 'caisse']);
  assert.equal(ids(personnalise).filter(id => id === 'caisse').length, 1);
  assert.equal(categorieDuMenu(construireMenu(navItems, config), 'caisse'), 'bar');
});

test('lecture : illisible, vide, doublons et trop de catégories', () => {
  assert.equal(lireConfig(null), null);
  assert.equal(lireConfig('pas du json'), null);
  assert.equal(lireConfig({}), null);
  assert.equal(lireConfig([]), null);
  assert.equal(lireConfig({ v: 2, categories: [{ id: 'a', label: '   ', modules: ['caisse'] }] }), null);
  const lue = lireConfig(JSON.stringify({
    v: 2,
    categories: [
      { id: 'bar', label: '  Bar   du soir ', modules: ['caisse', 'boissons', 'caisse', 3] },
      { id: 'bar', label: 'Doublon', modules: ['haccp'] },
      { id: 'autre', label: 'Autre', modules: ['boissons', 'haccp'] },
    ],
  }));
  assert.deepEqual(lue.categories, [
    { id: 'bar', label: 'Bar du soir', icone: null, modules: ['caisse', 'boissons'] },
    { id: 'autre', label: 'Autre', icone: null, modules: ['haccp'] },
  ]);
  const beaucoup = { categories: Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, label: `C ${i}`, modules: [] })) };
  assert.equal(lireConfig(beaucoup).categories.length, MAX_CATEGORIES);
});

test('catégorie créée : les modules nommés y vont, aucun module ne se perd', () => {
  const config = {
    v: 2,
    categories: [
      { id: 'bar', label: 'Bar', icone: 'wine', modules: ['boissons', 'caisse'] },
      { id: 'cuisine', label: 'Cuisine', modules: ['haccp', 'cartes'] },
    ],
  };
  const menu = construireMenu(navItems, config);
  const cats = parCategorie(menu);
  assert.deepEqual(cats.bar, ['boissons', 'caisse']);
  assert.deepEqual(cats.cuisine.slice(0, 2), ['haccp', 'cartes']);
  // Les autres modules de cuisine suivent, dans l'ordre du code.
  assert.ok(cats.cuisine.includes('inventaire'));
  // Catégories que la configuration ne nomme pas : recréées à la fin.
  assert.deepEqual(menu.categories.map((c) => c.id), ['bar', 'cuisine', 'salle', 'administratif', 'hotel', 'consultant']);
  assert.equal(ids(menu).length, navItems.length);
  assert.equal(new Set(ids(menu)).size, navItems.length);
  assert.equal(menu.categories[0].icone, 'wine');
  assert.equal(menu.categories[0].items[0].categorie, 'bar');
  assert.equal(menu.categories[0].items[0].categorieOrigine, 'salle');
});

test('une entrée rattachée suit son module, même déplacé', () => {
  const config = { v: 2, categories: [{ id: 'admin', label: 'Gestion', modules: ['inventaire'] }] };
  const cats = parCategorie(construireMenu(navItems, config));
  assert.deepEqual(cats.admin.slice(0, 2), ['inventaire', 'achats']);
});

test('catégorie du menu d\'une page', () => {
  const config = { v: 2, categories: [{ id: 'equipe', label: 'Équipe', modules: ['planning'] }] };
  const menu = construireMenu(navItems, config);
  assert.equal(categorieDuMenu(menu, 'planning'), 'equipe');
  assert.equal(categorieDuMenu(menu, 'pointage'), 'equipe');
  assert.equal(categorieDuMenu(menu, 'dashboard'), null);
});

test('édition : un module caché à l\'éditeur garde sa catégorie, ou celle qui l\'a reprise', () => {
  const menuAvant = construireMenu(navItems, {
    v: 2,
    categories: [
      { id: 'cuisine', label: 'Cuisine', modules: ['cartes', 'kds'] },
      { id: 'consultant', label: 'Consultant', modules: ['consultant_tools'] },
    ],
  });
  // Le patron ne voit ni le KDS ni les outils du consultant.
  const montres = new Set(aplatirMenu(menuAvant).map((i) => i.id).filter((id) => id !== 'kds' && id !== 'consultant_tools'));
  const groupes = groupesDepuisMenu(menuAvant)
    .map((g) => ({ ...g, ids: g.ids.filter((id) => montres.has(id)) }))
    .filter((g) => g.id !== 'consultant' && g.id !== 'hotel');
  // Hôtel supprimé, repris par Administratif ; Consultant sans module montré.
  const fusions = { hotel: 'administratif' };
  const config = configDepuisEdition(groupes, { menuAvant, montres, fusions });
  const cats = Object.fromEntries(config.categories.map((c) => [c.id, c.modules]));
  assert.ok(cats.cuisine.includes('kds'), 'le KDS reste en cuisine');
  assert.equal(cats.consultant, undefined, 'catégorie absente de l\'éditeur : ses modules cachés suivent la règle par défaut');
  const apres = construireMenu(navItems, config);
  assert.equal(new Set(ids(apres)).size, navItems.length, 'aucun module perdu');
  assert.equal(categorieDuMenu(apres, 'consultant_tools'), 'consultant', 'catégorie d\'origine recréée');
});

test('édition : une catégorie vide n\'est pas gardée, le nom est nettoyé', () => {
  const config = configDepuisEdition([
    { id: 'a', label: '  Bar  ', icone: null, ids: ['caisse'] },
    { id: 'b', label: 'Vide', icone: null, ids: [] },
  ]);
  assert.deepEqual(config, { v: 2, categories: [{ id: 'a', label: 'Bar', icone: null, modules: ['caisse'] }] });
});

test('catégorie du menu d\'une page portée par l\'entrée « Chambres et séjours »', () => {
  const { entrees } = regrouperEntreesHotel(navItems.filter((item) => ['hebergement', 'repas', 'passations', 'planning'].includes(item.id)));
  const config = { v: 2, categories: [{ id: 'sejours', label: 'Séjours', modules: ['hebergement'] }] };
  const menu = construireMenu(entrees, config);
  assert.equal(categorieDuMenu(menu, 'repas'), 'sejours');
  assert.equal(categorieDuMenu(menu, 'passations'), 'sejours');
  assert.ok(!aplatirMenu(menu).some((item) => item.id === 'repas'), 'Repas hôtel n\'a plus d\'entrée à lui');
});
