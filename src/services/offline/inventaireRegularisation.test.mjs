// Liste à régulariser de l'Inventaire (P0-B-24, étape 4) : forme des éléments,
// annonces, stockage borné et sans doublon, filtre par personne.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// localStorage de l'appareil, simulé avant l'import du module.
const magasin = new Map();
globalThis.localStorage = {
  getItem: (k) => (magasin.has(k) ? magasin.get(k) : null),
  setItem: (k, v) => { magasin.set(k, String(v)); },
  removeItem: (k) => { magasin.delete(k); },
};

const R = await import('./inventaireRegularisation.js');

const saisie = (extra = {}) => ({
  cle: 'inv-1::l1', clientUuid: 'u-1', inventaireId: 'inv-1', ligneId: 'l1', produit: 'Beurre', unite: 'kg',
  stockReel: 4, compteLe: '2026-12-04T10:00:00.000Z', userId: 'p-1', etablissementId: 'etab-a', createdAt: 1, attempts: 0, ...extra,
});

test('élément tiré d\'une saisie et d\'une modification', () => {
  const e = R.elementDepuisFile(saisie(), 'inventaire_valide', new Date('2026-12-04T11:00:00Z'));
  assert.deepEqual(e, {
    id: 'u-1', type: 'saisie', motif: 'inventaire_valide', inventaireId: 'inv-1', ligneId: 'l1', zone: '',
    produit: 'Beurre', unite: 'kg', stockReel: 4, operation: '', geste: '2026-12-04T10:00:00.000Z',
    userId: 'p-1', etablissementId: 'etab-a', gardeLe: '2026-12-04T11:00:00.000Z',
  });
  const m = R.elementDepuisFile({
    type: 'modif', cle: 'inv-1::l2::op::u-2', clientUuid: 'u-2', inventaireId: 'inv-1', ligneId: 'l2',
    operation: 'maj', valeurs: { produit: 'Crème' }, faitLe: '2026-12-04T09:00:00.000Z', userId: 'p-1',
  }, 'stale');
  assert.equal(m.type, 'modif');
  assert.equal(m.produit, 'Crème');
  assert.equal(m.stockReel, null);
  assert.equal(m.operation, 'maj');
  assert.equal(m.geste, '2026-12-04T09:00:00.000Z');
  // Élément sans auteur : gardé sans auteur, pas attribué à la session présente.
  assert.equal(R.elementDepuisFile(saisie({ userId: null }), 'sans_identite').userId, null);
});

test('une seule annonce par rejeu, phrase fixe par motif', () => {
  assert.equal(R.annonceRejeu([]), null);
  for (const motif of Object.keys(R.ANNONCES_SAISIE)) {
    assert.equal(R.annonceRejeu([{ type: 'saisie', motif }]), R.ANNONCES_SAISIE[motif]);
  }
  assert.equal(R.annonceRejeu([{ type: 'saisie', motif: 'autre' }]), R.ANNONCE_SAISIE_DEFAUT);
  assert.equal(R.annonceRejeu([{ type: 'modif', motif: 'stale' }]), R.ANNONCE_MODIF);
  assert.equal(R.annonceRejeu([{ type: 'modif', motif: 'droit_absent' }]), R.ANNONCE_MODIF_DROIT);
  assert.equal(R.annonceRejeu([{ type: 'saisie', motif: 'stale' }, { type: 'modif', motif: 'stale' }]), R.ANNONCE_PLUSIEURS);
  // Accès retiré : la liste est dans l'Inventaire, que la personne n'ouvre plus.
  assert.match(R.ANNONCES_SAISIE.droit_absent, /Prévenez la direction\.$/);
  // Charte : ni demi-cadratin, ni cadratin, ni point médian (codes 2013, 2014, B7).
  const interdits = new RegExp(`[${String.fromCharCode(0x2013, 0x2014, 0xb7)}]`);
  for (const phrase of [...Object.values(R.ANNONCES_SAISIE), R.ANNONCE_SAISIE_DEFAUT, R.ANNONCE_MODIF, R.ANNONCE_PLUSIEURS]) {
    assert.doesNotMatch(phrase, interdits);
  }
});

test('messages d\'un refus en ligne, fondés sur le motif', () => {
  assert.match(R.messageComptageRefuse('inventaire_valide', 'Beurre'), /validé entre-temps/);
  assert.match(R.messageComptageRefuse('droit_absent', 'Beurre', 'Cave'), /« Beurre » \(Cave\) : votre compte/);
  assert.match(R.messageComptageRefuse('inventaire_absent', 'Beurre'), /n'existe plus\.$/);
  assert.equal(R.messageComptageRefuse('ligne_absente', 'Beurre'), "« Beurre » n'existe plus dans cet inventaire : quantité non enregistrée.");
  assert.equal(R.messageModifRefusee('inventaire_valide'), R.MODIF_REFUSEE.inventaire_valide);
  assert.equal(R.messageModifRefusee(undefined), R.MODIF_REFUSEE_DEFAUT);
});

test('stockage : ajout sans doublon, retrait, borne de 200 éléments', () => {
  magasin.clear();
  const vus = [];
  const fin = R.abonnerRegularisation(() => vus.push(R.listerRegularisation().length));
  R.ajouterRegularisation([R.elementDepuisFile(saisie(), 'stale')]);
  R.ajouterRegularisation([R.elementDepuisFile(saisie({ stockReel: 5 }), 'stale')]);
  assert.equal(R.listerRegularisation().length, 1, 'même geste (même client_uuid) : une seule entrée');
  assert.equal(R.listerRegularisation()[0].stockReel, 5);
  R.ajouterRegularisation(R.elementDepuisFile(saisie({ clientUuid: 'u-9' }), 'abandon'));
  assert.equal(R.listerRegularisation().length, 2);
  R.retirerRegularisation('u-1');
  assert.deepEqual(R.listerRegularisation().map((e) => e.id), ['u-9']);
  fin();
  assert.deepEqual(vus, [1, 1, 2, 1]);
  R.ajouterRegularisation(Array.from({ length: 230 }, (_, i) => R.elementDepuisFile(saisie({ clientUuid: `n-${i}` }), 'stale')));
  const liste = R.listerRegularisation();
  assert.equal(liste.length, 200);
  assert.equal(liste[199].id, 'n-229', 'les plus récents restent');
  magasin.set(R.CLE_REGULARISATION, '{illisible');
  assert.deepEqual(R.listerRegularisation(), [], 'valeur illisible : liste vide, rien ne casse');
});

test('chaque personne voit ses gestes et ceux sans auteur, dans l\'établissement ouvert', () => {
  const liste = [
    { id: 'a', userId: 'p-1', etablissementId: 'etab-a' },
    { id: 'b', userId: 'p-2', etablissementId: 'etab-a' },
    { id: 'c', userId: null, etablissementId: 'etab-a' },
    { id: 'd', userId: 'p-1', etablissementId: 'etab-b' },
  ];
  assert.deepEqual(R.pourPersonne(liste, { userId: 'p-1', etablissementId: 'etab-a' }).map((e) => e.id), ['a', 'c']);
  assert.deepEqual(R.pourPersonne(liste, { userId: 'p-2', etablissementId: 'etab-b' }).map((e) => e.id), []);
});
