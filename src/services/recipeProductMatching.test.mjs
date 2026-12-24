// Rapprochement d'un ingrédient et d'un produit. À lancer avec : node --test
// Un lien posé seul apporte les allergènes et le prix du produit : les cas
// ci-dessous viennent des noms réels relevés le 22.12.2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detailHomonyme, matchIngredient, propositionsUtiles, tokenize } from './recipeProductMatching.js';

const cat = (...noms) => noms.map((nom, i) => ({ id: 'p' + i, nom }));
const lie = (nom, ...noms) => matchIngredient(nom, cat(...noms)).product?.nom ?? null;

test('le même nom se lie, sans tenir compte de la casse, des accents ni de la ponctuation', () => {
  for (const [nom, produit] of [['maïzena', 'Maizena'], ['OEUF', 'Œuf'], ['  Crème fraîche. ', 'creme fraiche']]) {
    const r = matchIngredient(nom, cat('Autre chose', produit));
    assert.equal(r.status, 'matched');
    assert.equal(r.confidence, 100);
    assert.equal(r.product.nom, produit);
  }
});

test('un pluriel ou un article ne change pas le nom', () => {
  for (const [nom, produit] of [
    ['poireaux', 'Poireau'], ['choux', 'Chou'], ['échalote', 'Echalotes'], ['oignon rouge', 'Oignons rouges'],
    ['gousse de vanille', 'Gousses de vanille'], ['filets de truite du valais', 'Filet de truite du Valais'],
    ['Huile olive', "Huile d'olive"], ['échalotte', 'Échalotes'],
  ]) {
    const r = matchIngredient(nom, cat(produit));
    assert.equal(r.product?.nom, produit, nom);
    assert.equal(r.confidence, 95, nom);
  }
});

test('un nom voisin ne se lie jamais seul', () => {
  for (const [nom, produit] of [
    ['Thym', 'Thon'], ['miel', 'Ail'], ['lait', 'Ail'], ['Lait', 'Laitue'], ['poire', 'Poireau'], ['poires', 'Poireau'],
    ['frites', 'Fraises'], ['morilles', 'Myrtilles'], ['Boeuf', 'Oeuf'], ['Poule', 'Moule'], ['Poulpe', 'Poule'],
    ['Poire', 'Poivre'], ['Girofle', 'Girolle'], ['Sauge', 'Sauce'], ['Rhum', 'Thym'], ['Gin', 'Vin'], ['Vin blanc', 'Pain blanc'],
    ['Purée de poire', 'Purée de pomme'], ['Courgete', 'Courgettes'],
  ]) assert.equal(lie(nom, produit), null, `${nom}, ${produit}`);
});

test('un chiffre qui change est un autre produit', () => {
  assert.equal(lie('chocolat noir 70 %', 'Chocolat noir 64 %'), null);
  assert.equal(lie('Farine T55', 'Farine T45'), null);
  assert.equal(lie('Crème 3,5 %', 'Crème 35 %'), null);
  assert.equal(lie('chocolat noir 64%', 'Chocolat noir 64 %'), 'Chocolat noir 64 %');
});

test('« sans » et « thé » comptent, l’ordre des mots aussi', () => {
  assert.equal(lie('Chocolat sans lait', 'Chocolat au lait'), null);
  assert.equal(lie('Farine sans gluten', 'Farine'), null);
  assert.equal(lie('Thé citron', 'Citron'), null);
  assert.equal(lie('Riz au lait', 'Lait de riz'), null);
  assert.equal(lie('Mie de pain', 'Pain de mie'), null);
  assert.equal(lie('Betteraves rouges', 'Betteraves rouges en dés'), null);
  assert.equal(lie('Tomates évidées', 'Tomates'), null);
  assert.deepEqual(tokenize('Thé vert'), ['the', 'vert']);
  assert.notEqual(matchIngredient('Thé glacé', cat('Citron')).status, 'excluded');
});

test('« Pâtes » n’est pas « Pâté », et un nom sans accent garde le doute', () => {
  assert.equal(lie('Pâtes', 'Pâté'), null);
  assert.equal(lie('Pâte', 'Pâté'), null);
  assert.equal(lie('Pâté', 'Pâte', 'Pâté'), 'Pâté');
  assert.equal(lie('pate brisee', 'Pâte brisée'), 'Pâte brisée');
  assert.equal(lie('Crème brulée', 'Crème brûlée'), 'Crème brûlée');
  assert.equal(lie('cafe', 'Café'), 'Café');
});

test('une faute de frappe se propose, un nom court ou lointain ne propose rien', () => {
  const r = matchIngredient('Courgete', cat('Thon', 'Courgettes'));
  assert.equal(r.status, 'ambiguous');
  assert.equal(r.suggestions[0].product.nom, 'Courgettes');
  for (const [nom, produit] of [['Thym', 'Thon'], ['Sucre', 'Sauge'], ['Beurre', 'Menthe'], ['Miel', 'Kiwi'], ['Ail', 'Riz'], ['sucre roux', 'Curry doux']]) {
    assert.equal(matchIngredient(nom, cat(produit)).status, 'none', `${nom}, ${produit}`);
  }
});

test('une proposition reste sous le seuil des liens sûrs', () => {
  for (const [nom, produit] of [['Poulet blanc', 'Blanc de poulet'], ['Chocolat sans lait', 'Chocolat au lait'], ['Crème entière 35 % UHT Cremo', 'Crème entière 35 % UHT']]) {
    const r = matchIngredient(nom, cat(produit));
    assert.equal(r.status, 'ambiguous', nom);
    assert.ok(r.suggestions.every(s => s.confidence < 85), nom);
  }
});

test('plusieurs produits du même nom : le plus proche', () => {
  assert.equal(lie('échalotte', 'Échalotes', 'Échalote'), 'Échalote');
});

test('sel, poivre et eau seuls restent hors du rapprochement', () => {
  assert.equal(matchIngredient('Sel', cat('Sel')).status, 'excluded');
  assert.equal(matchIngredient('Sel de Guérande', cat('Sel de Guérande')).status, 'matched');
  assert.equal(matchIngredient('', cat('Sel')).status, 'none');
  assert.equal(matchIngredient('Thym', null).status, 'none');
});

test('un catalogue complété est relu', () => {
  const produits = cat('Thon');
  assert.equal(matchIngredient('Thym', produits).status, 'none');
  produits.push({ id: 'n', nom: 'Thym' });
  assert.equal(matchIngredient('Thym', produits).product.id, 'n');
});

test('les propositions gardées en base sans mot commun ne reviennent pas', () => {
  const produits = cat('Sauge', 'Saupoudreuse à sucre', 'Sucre fin', 'Herbes fraîches (persil, ciboulette)');
  const noms = (nom, enBase) => propositionsUtiles(nom, produits, enBase).map(s => s.product.nom);
  assert.deepEqual(noms('Sucre', [{ produitId: 'p0', confidence: 60 }, { produitId: 'absent', confidence: 90 }]), ['Saupoudreuse à sucre', 'Sucre fin']);
  assert.deepEqual(noms('Persil', [{ produitId: 'p3', confidence: 92 }]), ['Herbes fraîches (persil, ciboulette)']);
  assert.ok(propositionsUtiles('Persil', produits, [{ produitId: 'p3', confidence: 92 }])[0].confidence < 85);
  assert.deepEqual(noms('Miel', undefined), []);
});

test('la préposition change l’aliment : à, au et avec d’un côté, de et du de l’autre', () => {
  for (const [nom, produit] of [
    ['Crème à la menthe', 'Crème de menthe'], ['Pâtes au curry', 'Pâte de curry'], ['Lait aux amandes', "Lait d'amande"],
    ['Miel aux noisettes', 'Miel de noisettes'], ['Beurre noisette', 'Beurre de noisettes'], ['Beurre de noisettes', 'Beurre noisette'],
  ]) {
    const r = matchIngredient(nom, cat('Autre', produit));
    assert.equal(r.status, 'ambiguous', nom);
    assert.equal(r.suggestions[0].product.nom, produit, nom);
  }
  assert.equal(lie('Câpres à queue', 'Câpres avec queue'), 'Câpres avec queue');
  assert.equal(lie('Crème menthe', 'Crème de menthe'), 'Crème de menthe');
  assert.equal(lie('BEURRE NOISETTES', 'Beurre noisette'), 'Beurre noisette');
  assert.equal(lie('Beurre noisette', 'Beurre'), null);
});

test('« en dés » se lit sans son accent, sur une facture en capitales', () => {
  for (const [nom, produit] of [
    ['TOMATES EN DES PELATI', 'Tomates en dés pelati'], ['DES DE JAMBON', 'Dés de jambon'], ['JAMBON DES', 'Jambon en dés'], ['Dé de jambon', 'Dés de jambon'],
  ]) assert.equal(lie(nom, produit), produit, nom);
  assert.equal(lie('Tomates en des', 'Tomates'), null);
  assert.equal(lie('DES DE JAMBON', 'Jambon'), null);
  assert.equal(lie('JAMBON DES', 'Jambon'), null);
  assert.deepEqual(tokenize('Fruits des bois'), ['fruit', 'boi']);
});

test('« Praliné » n’est pas « Praline », et le nom écrit pareil passe avant', () => {
  assert.equal(lie('Praliné', 'Praline'), null);
  assert.equal(lie('Pralines', 'Praliné'), null);
  assert.equal(lie('Rosé', 'Rose'), null);
  assert.equal(lie('Praliné', 'Praline', 'Praliné'), 'Praliné');
  assert.equal(lie('Pralinés', 'Praline', 'Praliné'), 'Praliné');
  assert.equal(lie('Beurre sale', 'Beurre salé'), 'Beurre salé');
  assert.equal(lie('Sucre vanille', 'Sucre vanillé'), 'Sucre vanillé');
});

test('deux produits qui se contredisent se proposent, deux doublons non', () => {
  const r = matchIngredient('pate', cat('Pâté', 'Pâte'));
  assert.equal(r.status, 'ambiguous');
  assert.equal(r.suggestions.length, 2);
  assert.equal(lie('echalote', 'Echalotes', 'Échalotes'), 'Echalotes');
});

test('« Pâtes » à cuire et « Pâte » à étaler', () => {
  assert.equal(lie('Pâtes', 'Pâte'), null);
  assert.equal(lie('Pâtes fraîches', 'Pâte fraîche'), null);
  assert.equal(lie('pates', 'Pâtes'), 'Pâtes');
  assert.equal(lie('Pâtes de fruits', 'Pâte de fruits'), 'Pâte de fruits');
  assert.equal(lie('Pâtes feuilletées', 'Pâte feuilletée'), 'Pâte feuilletée');
});

test('un nom se lie toujours à lui-même', () => {
  for (const nom of ['Pâte à pâté', 'Pâté en pâte', "Tomate en dé à l'huile", "Dé de jambon à l'os", 'Marron glacé', 'Beurre noisette']) {
    assert.equal(lie(nom, nom), nom);
    assert.equal(lie(nom.toUpperCase(), nom), nom);
  }
});

test('les écritures courantes d’un même produit', () => {
  for (const [nom, produit] of [
    ['Yogurt', 'Yaourt'], ['Joghurt nature', 'Yaourt nature'], ['Ognions', 'Oignon'], ['Ailloli', 'Aïoli'], ['Kinoa', 'Quinoa'],
    ['Bicarbonate de soude', 'Bicarbonate de sodium'],
  ]) assert.equal(lie(nom, produit), produit, nom);
});

test('à nom égal, le produit dont l’unité se convertit', () => {
  const produits = [{ id: 'pcs', nom: 'Basilic', uniteRef: 'pcs', fournisseurNom: 'A' }, { id: 'g', nom: 'Basilic', uniteRef: 'kg', fournisseurNom: 'B' }];
  assert.equal(matchIngredient('basilic', produits, { unite: 'g' }).product.id, 'g');
  assert.equal(matchIngredient('basilic', produits, { unite: 'pce' }).product.id, 'pcs');
  assert.equal(matchIngredient('basilic', produits, { unite: ['g', 'pcs', 'g'] }).product.id, 'g');
  assert.equal(matchIngredient('basilic', produits).product.id, 'pcs');
  assert.equal(detailHomonyme(produits[1], produits), 'B, par kg');
  assert.equal(detailHomonyme(produits[1], [produits[1]]), '');
});

test('« et », la virgule, la barre et la parenthèse séparent deux aliments', () => {
  for (const [nom, produit] of [
    ['Lait et coco', 'Lait de coco'], ['Lait/coco', 'Lait de coco'], ['Lait (coco)', 'Lait de coco'],
    ['Beurre + cacahuètes', 'Beurre de cacahuète'], ['Beurre, noisettes', 'Beurre de noisettes'],
  ]) {
    const r = matchIngredient(nom, cat(produit));
    assert.equal(r.status, 'ambiguous', nom);
    assert.equal(r.suggestions[0].product.nom, produit, nom);
  }
  for (const [nom, produit] of [
    ['Lait coco', 'Lait de coco'], ['Asperges vertes, Europe', 'Asperges vertes Europe'], ['Vin blanc sec (fendant)', 'Vin blanc sec fendant'],
    ['Gélatine (feuilles)', 'Gélatine feuilles'], ['Crème 3,5 %', 'Crème 3.5 %'], ['Crème (à la menthe)', 'Crème à la menthe'],
  ]) assert.equal(lie(nom, produit), produit, nom);
});

test('un nom composé n’est pas la préparation au même ingrédient', () => {
  for (const [a, b] of [['Haricots au beurre', 'Haricots beurre'], ['Pommes aux noisettes', 'Pommes noisettes'], ['Beurre de noisettes', 'Beurre noisette']]) {
    assert.equal(lie(a, b), null, a);
    assert.equal(lie(b, a), null, b);
  }
  assert.equal(lie('haricot beurre', 'Haricots beurre'), 'Haricots beurre');
  assert.equal(lie('POMMES NOISETTES', 'Pommes noisettes'), 'Pommes noisettes');
});

test('les pâtes à cuire gardent leur précision, la pâte à étaler aussi', () => {
  for (const [pates, pate] of [
    ['Pâtes sans gluten', 'Pâte sans gluten'], ['Pâtes complètes', 'Pâte complète'], ['Pâtes aux œufs', 'Pâte aux œufs'],
    ['Pâtes fraîches aux œufs', 'Pâte fraîche aux œufs'], ['Pâtes de riz', 'Pâte de riz'],
  ]) {
    assert.equal(lie(pates, pate), null, pates);
    assert.equal(lie(pate, pates), null, pate);
    assert.equal(lie(pates.toUpperCase(), pates), pates);
  }
  for (const [a, b] of [['Pâtes de fruits', 'Pâte de fruits'], ['Pâtes feuilletées', 'Pâte feuilletée'], ['Pâtes à pizza', 'Pâte à pizza']]) assert.equal(lie(a, b), b, a);
});

test('« pate » sans accent ne prend pas « Pâté » quand la pâte manque au catalogue', () => {
  for (const nom of ['pate', 'PATE']) {
    assert.equal(lie(nom, 'Pâté', 'Pâte sans gluten'), null, nom);
    assert.equal(lie(nom, 'Pâte'), 'Pâte', nom);
  }
  assert.equal(lie('pate de campagne', 'Pâté de campagne'), 'Pâté de campagne');
});

test('les propositions lisent l’unité de la ligne', () => {
  const basilics = [{ id: 'pcs', nom: 'Basilic', uniteRef: 'pcs' }, { id: 'g', nom: 'Basilic', uniteRef: 'g' }];
  assert.equal(propositionsUtiles('Basilic', basilics, [], 'g')[0].product.id, 'g');
  assert.equal(propositionsUtiles('Basilic', basilics, [], 'pcs')[0].product.id, 'pcs');
});

test('la ponctuation ne fait pas passer des pâtes à cuire pour une pâte à étaler', () => {
  const catalogue = [{ id: 'tarte', nom: 'Pâte sans gluten' }, { id: 'pasta', nom: 'Pâtes sans gluten' }, { id: 'pf', nom: 'Pâte fraîche' }, { id: 'pfs', nom: 'Pâtes fraîches' }];
  assert.equal(matchIngredient('Pâtes (sans gluten)', catalogue).product?.id, 'pasta');
  assert.equal(matchIngredient('Pâtes, fraîches', catalogue).product?.id, 'pfs');
  assert.equal(matchIngredient('Pâtes : fraîches', catalogue).product?.id, 'pfs');
  assert.equal(matchIngredient('Pâte (sans gluten)', catalogue).product?.id, 'tarte');
  assert.equal(matchIngredient('Pâtes sèches', [{ id: 'x', nom: 'Pâtes (sèches)' }]).product?.id, 'x');
});

test('le deux-points et le tiret séparent deux aliments', () => {
  const catalogue = [{ id: 'gl', nom: 'Glaçage à la vanille' }, { id: 'lc', nom: 'Lait de coco' }];
  for (const nom of ['Glaçage : vanille', 'Glaçage - vanille', 'Glaçage ; vanille']) {
    const r = matchIngredient(nom, catalogue);
    assert.equal(r.status, 'ambiguous', nom);
    assert.equal(r.suggestions[0].product.id, 'gl', nom);
  }
  assert.equal(matchIngredient('Lait - coco', catalogue).status, 'ambiguous');
  // Un trait d'union dans un mot composé n'est pas un séparateur.
  assert.equal(matchIngredient('Chou-fleur', [{ id: 'c', nom: 'Chou fleur' }]).product?.id, 'c');
});
