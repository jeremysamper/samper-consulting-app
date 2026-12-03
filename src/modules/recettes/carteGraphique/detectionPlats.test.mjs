// node --test : repérage des plats dans le texte d'un PDF et prix à vérifier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEUIL_APPROCHE, morceauxDePage, pageSansTexte, normaliserNom, ressemblance, prixDansTexte, seulementPrix,
  lignesDePage, detecterPlats, propositionsDeZones, comparerPrix, prixAVerifier, libellePrixApp, montant,
} from './detectionPlats.js';

// Page fictive de 600 x 800 points. mot(texte, x, ligne de base, taille).
const L = 600;
const H = 800;
const mot = (texte, x, base, taille = 12) => ({
  texte, x: x / L, y: (base - taille * 0.8) / H, largeur: (texte.length * taille * 0.5) / L, hauteur: taille / H,
});
const page = (...morceaux) => ({ largeur: L, hauteur: H, morceaux });
const dansLaPage = (z) => z.x >= 0 && z.y >= 0 && z.x + z.largeur <= 1.0001 && z.y + z.hauteur <= 1.0001;
const contient = (z, m) => z.x <= m.x && z.y <= m.y && z.x + z.largeur >= m.x + m.largeur && z.y + z.hauteur >= m.y + m.hauteur;
const trouve = (r, id) => r.trouves.find((t) => t.platId === id);

const VELOUTE = { id: 'p-veloute', nom: 'Velouté de courge', prixVente: 14 };
const TARTARE = { id: 'p-tartare', nom: 'Tartare de bœuf', prixVente: 28 };
const FILET = { id: 'p-filet', nom: 'Filet de bœuf du Simmental', prixVente: 46 };
const TARTE = { id: 'p-tarte', nom: 'Tarte fine aux pommes', prixVente: 12 };

test('normalisation : casse, accents, ponctuation, espaces', () => {
  assert.equal(normaliserNom('  Velouté de COURGE, crème ! '), 'veloute de courge creme');
  assert.equal(normaliserNom('Œuf parfait'), 'oeuf parfait');
  assert.equal(normaliserNom('Fish & chips'), 'fish et chips');
  assert.equal(normaliserNom('Tartare   de\tbœuf'), 'tartare de boeuf');
});

test('rapprochement approché : au-dessus du seuil seulement', () => {
  assert.ok(ressemblance('veloute de courge', 'veloute de courges') >= SEUIL_APPROCHE);
  assert.ok(ressemblance('tartare de boeuf', 'tartare de saumon') < SEUIL_APPROCHE);
  assert.ok(ressemblance('tartare', 'tartare de boeuf') < SEUIL_APPROCHE);
  assert.equal(ressemblance('', ''), 0);
});

test('prix imprimés : formes suisses, unités et années écartées', () => {
  const v = (s) => prixDansTexte(s).map((p) => p.valeur);
  assert.deepEqual(v('Velouté de courge 14.00'), [14]);
  assert.deepEqual(v('Tartare 28.-'), [28]);
  assert.deepEqual(v('Tartare 28,50'), [28.5]);
  assert.deepEqual(v('Entrecôte 180 g'), []);
  assert.deepEqual(v('Cornalin 2019 75 cl 58'), [58]);
  assert.deepEqual(v('Fendant 1 dl 3.50 / 50 cl 17.00'), [3.5, 17]);
  assert.deepEqual(v('Menu 3 plats'), []);
  assert.deepEqual(v('CHF 42'), [42]);
  assert.deepEqual(v('42 CHF'), [42]);
  assert.deepEqual(v('6.50 le verre'), [6.5]);
  assert.deepEqual(v('14 le verre'), []);
  assert.deepEqual(v('Moitié 1/2'), []);
  assert.deepEqual(v('Demi 18 / Entière 32'), [18, 32]);
  assert.ok(seulementPrix('14.00'));
  assert.ok(seulementPrix('CHF 14.-'));
  assert.ok(!seulementPrix('Velouté 14.00'));
});

// Tirets typographiques écrits par leur code : la charte les refuse en clair.
test('tiret long : prix « 28.- » en tiret et nom séparé de sa description par un tiret', () => {
  const tiret = String.fromCharCode(0x2013);
  assert.deepEqual(prixDansTexte(`Tartare 28.${tiret}`).map((p) => p.valeur), [28]);
  const r = detecterPlats([page(mot(`Velouté de courge ${tiret} crème de noisette 14.00`, 40, 100, 14))], [VELOUTE]);
  assert.deepEqual(trouve(r, VELOUTE.id).prix, [14]);
});

test('morceaux pdf.js : ramenés en fractions de la page, texte tourné écarté', () => {
  const viewport = { width: L, height: H, transform: [1, 0, 0, -1, 0, H] };
  const r = morceauxDePage([
    { str: 'Velouté', transform: [12, 0, 0, 12, 50, 700], width: 60 },
    { str: '   ', transform: [12, 0, 0, 12, 120, 700], width: 6 },
    { str: 'Vertical', transform: [0, 12, -12, 0, 20, 400], width: 50 },
  ], viewport);
  assert.equal(r.morceaux.length, 1);
  const m = r.morceaux[0];
  assert.equal(m.texte, 'Velouté');
  assert.ok(Math.abs(m.x - 50 / L) < 1e-9);
  assert.ok(Math.abs(m.y - (100 - 9.6) / H) < 1e-9);
  assert.ok(Math.abs(m.largeur - 60 / L) < 1e-9);
  assert.ok(Math.abs(m.hauteur - 12 / H) < 1e-9);
  assert.deepEqual(morceauxDePage(null, viewport).morceaux, []);
});

test('une colonne, prix en fin de ligne : nom, description et prix dans la zone', () => {
  const nom = mot('Velouté de courge', 40, 100, 14);
  const prix = mot('14.00', 520, 100, 14);
  const desc = mot('crème de noisette, croûtons', 40, 118, 10);
  const suivant = mot('Tartare de bœuf', 40, 160, 14);
  const r = detecterPlats([page(nom, prix, desc, suivant, mot('28.00', 520, 160, 14))], [VELOUTE, TARTARE]);
  const v = trouve(r, VELOUTE.id);
  assert.ok(v);
  assert.deepEqual(v.prix, [14]);
  assert.ok(contient(v.zone, nom) && contient(v.zone, prix) && contient(v.zone, desc));
  assert.ok(!contient(v.zone, suivant));
  assert.ok(dansLaPage(v.zone));
  assert.deepEqual(trouve(r, TARTARE.id).prix, [28]);
  assert.equal(v.approche, false);
});

test('deux colonnes : chaque plat garde son prix et sa colonne', () => {
  const g = mot('Velouté de courge', 30, 100, 12);
  const gp = mot('14.00', 250, 100, 12);
  const d = mot('Tartare de bœuf', 330, 100, 12);
  const dp = mot('28.00', 550, 100, 12);
  const r = detecterPlats([page(g, gp, d, dp)], [VELOUTE, TARTARE]);
  const v = trouve(r, VELOUTE.id);
  const t = trouve(r, TARTARE.id);
  assert.deepEqual(v.prix, [14]);
  assert.deepEqual(t.prix, [28]);
  assert.ok(v.zone.x + v.zone.largeur < t.zone.x, 'les deux zones ne se touchent pas');
  assert.ok(contient(v.zone, gp) && contient(t.zone, dp));
});

test('prix sur la ligne suivante, sous la description', () => {
  const nom = mot('Tarte fine aux pommes', 200, 300, 14);
  const desc = mot('glace à la vanille', 210, 318, 10);
  const prix = mot('12.00', 260, 334, 12);
  const r = detecterPlats([page(nom, desc, prix)], [TARTE]);
  const t = trouve(r, TARTE.id);
  assert.deepEqual(t.prix, [12]);
  assert.ok(contient(t.zone, nom) && contient(t.zone, desc) && contient(t.zone, prix));
});

test('nom coupé sur deux lignes', () => {
  const l1 = mot('Filet de bœuf', 40, 200, 14);
  const l2 = mot('du Simmental', 40, 216, 14);
  const prix = mot('46.00', 520, 216, 14);
  const r = detecterPlats([page(l1, l2, prix)], [FILET]);
  const f = trouve(r, FILET.id);
  assert.ok(f);
  assert.deepEqual(f.prix, [46]);
  assert.ok(contient(f.zone, l1) && contient(f.zone, l2) && contient(f.zone, prix));
});

test('page sans texte : aucune proposition, la page est signalée', () => {
  const vide = page(mot('2', 300, 780, 8));
  assert.ok(pageSansTexte(vide));
  const r = detecterPlats([vide, page(mot('Velouté de courge 14.00', 40, 100, 14))], [VELOUTE]);
  assert.deepEqual(r.pagesSansTexte, [0]);
  assert.equal(r.trouves.length, 1);
  assert.equal(r.trouves[0].page, 1);
});

test('rapprochement approché : nom presque identique oui, autre plat non', () => {
  const r = detecterPlats([page(mot('Veloute de courges', 40, 100, 14), mot('Tartare de saumon 26.00', 40, 160, 14))], [VELOUTE, TARTARE]);
  const v = trouve(r, VELOUTE.id);
  assert.ok(v && v.approche);
  assert.equal(trouve(r, TARTARE.id), undefined);
});

test('noms emboîtés : chaque plat à sa ligne', () => {
  const court = { id: 'p-court', nom: 'Tartare', prixVente: 18 };
  const r = detecterPlats([page(
    mot('Tartare de bœuf, frites', 40, 100, 14), mot('28.00', 520, 100, 14),
    mot('Tartare', 40, 160, 14), mot('18.00', 520, 160, 14),
  )], [court, TARTARE]);
  assert.deepEqual(trouve(r, TARTARE.id).prix, [28]);
  assert.deepEqual(trouve(r, court.id).prix, [18]);
});

test('titre de rubrique : la description s\'arrête avant lui', () => {
  const r = detecterPlats([page(
    mot('Velouté de courge', 40, 100, 14), mot('14.00', 520, 100, 14),
    mot('crème de noisette', 40, 116, 10),
    mot('DESSERTS', 250, 134, 12),
  )], [VELOUTE]);
  const v = trouve(r, VELOUTE.id);
  assert.ok(v.zone.y + v.zone.hauteur < (134 - 12 * 0.8) / H);
});

test('lignes : un prix posé à droite s\'attache à sa ligne', () => {
  const lignes = lignesDePage(page(mot('Velouté de courge', 40, 100, 14), mot('14.00', 520, 100, 14)));
  assert.equal(lignes.length, 1);
  assert.deepEqual(lignes[0].prixDroite, [14]);
});

test('propositions : plat déjà placé, zone déjà tracée, page sans correspondance', () => {
  const trouves = [
    { platId: 'a', page: 0, zone: { x: 0.1, y: 0.1, largeur: 0.5, hauteur: 0.05 }, prix: [], approche: false },
    { platId: 'b', page: 0, zone: { x: 0.1, y: 0.2, largeur: 0.5, hauteur: 0.05 }, prix: [], approche: false },
    { platId: 'c', page: 0, zone: { x: 0.1, y: 0.3, largeur: 0.5, hauteur: 0.05 }, prix: [], approche: true },
    { platId: 'd', page: 1, zone: { x: 0.1, y: 0.3, largeur: 0.5, hauteur: 0.05 }, prix: [], approche: false },
  ];
  const zones = [
    { id: 'z1', page_id: 'P1', plat_id: 'a', x: 0.6, y: 0.8, largeur: 0.1, hauteur: 0.05 },
    { id: 'z2', page_id: 'P1', plat_id: null, x: 0.1, y: 0.19, largeur: 0.5, hauteur: 0.06 },
  ];
  const p = propositionsDeZones(trouves, ['P1'], zones);
  assert.deepEqual(p.map((x) => x.platId), ['c']);
  assert.equal(p[0].pageId, 'P1');
  assert.equal(p[0].approche, true);
  assert.ok(dansLaPage(p[0]));
});

test('prix à vérifier : écart, formats, sans prix dans l\'app, sans prix imprimé', () => {
  assert.equal(comparerPrix([14], { prixVente: 14 }), null);
  assert.deepEqual(comparerPrix([16], { prixVente: 14 }), { imprimes: [16], app: [{ libelle: '', prix: 14 }] });
  const formats = [{ libelle: '1 dl', prix: 3.5 }, { libelle: '50 cl', prix: 17 }];
  assert.equal(comparerPrix([3.5, 17], { prixVente: null }, formats), null);
  assert.ok(comparerPrix([3.5, 18], { prixVente: null }, formats));
  assert.deepEqual(comparerPrix([12], { prixVente: 0 }).app, []);
  assert.equal(comparerPrix([], { prixVente: 14 }), null);

  const liste = prixAVerifier(
    [
      { platId: 'x', page: 0, zone: { y: 0.5 }, prix: [16] },
      { platId: 'y', page: 0, zone: { y: 0.1 }, prix: [9] },
      { platId: 'z', page: 0, zone: { y: 0.2 }, prix: [5] },
    ],
    [{ id: 'x', nom: 'X', prixVente: 14 }, { id: 'y', nom: 'Y', prixVente: null }, { id: 'z', nom: 'Z', prixVente: 5 }],
    new Map(),
  );
  assert.deepEqual(liste.map((l) => l.nom), ['Y', 'X']);
  assert.equal(libellePrixApp(liste[0].app), 'Aucun prix');
  assert.equal(libellePrixApp(formats), '1 dl 3.50, 50 cl 17.00');
  assert.equal(montant(46), '46.00');
});

test('plats inactifs ou sans nom : jamais proposés', () => {
  const r = detecterPlats([page(mot('Velouté de courge 14.00', 40, 100, 14))], [{ ...VELOUTE, actif: false }, { id: 'v', nom: '' }]);
  assert.equal(r.trouves.length, 0);
});
