import test from 'node:test';
import assert from 'node:assert/strict';
import { adresseSociete, ecrireAdresse, ficheDe, formulaireDe, lireAdresse, messageIban, messageTva } from './ficheEtablissement.js';

test('une adresse en une ligne se range en champs, sans rien perdre', () => {
  assert.deepEqual(lireAdresse("Rte d'Anzère 70, 1966 Ayent"), { rue: "Rte d'Anzère", numero: '70', npa: '1966', localite: 'Ayent' });
  assert.deepEqual(lireAdresse('de, Rte de Montana 2, 3974 Crans-Montana'), { rue: 'de, Rte de Montana', numero: '2', npa: '3974', localite: 'Crans-Montana' });
  assert.deepEqual(lireAdresse('Route de collombé 24 A'), { rue: 'Route de collombé', numero: '24 A', npa: '', localite: '' });
  assert.deepEqual(lireAdresse('Hameau du Lac'), { rue: 'Hameau du Lac', numero: '', npa: '', localite: '' });
  assert.deepEqual(lireAdresse(null), { rue: '', numero: '', npa: '', localite: '' });
  for (const a of ["Rte d'Anzère 70, 1966 Ayent", 'Route de collombé 24 A', '1950 Sion', 'Place des Mélèzes 1, 1950 Sion']) {
    assert.equal(ecrireAdresse(lireAdresse(a)), a);
  }
});

const etab = { nom: 'Le Bistrot', type: 'Restaurant', couleur: '#003042', adresse: 'Rue du Lac 3bis,1950  Sion', tel: '027 1', email: null, ccntHeuresSemaine: 42, modulesActifs: null };

test('sans rien changer, l’adresse garde son écriture et le patron n’envoie que ses champs', () => {
  const f = ficheDe(formulaireDe(etab, {}), etab);
  assert.equal(f.adresse, etab.adresse);
  assert.deepEqual([f.rue, f.numero, f.npa, f.localite, f.pays], ['Rue du Lac', '3bis', '1950', 'Sion', 'CH']);
  assert.deepEqual(Object.keys(f).filter((k) => ['nom', 'type', 'couleur', 'modules_actifs', 'notes'].includes(k)), []);
});

test('le consultant envoie le nom et les notes, les modules seulement s’ils changent', () => {
  const form = { ...formulaireDe(etab, { notes: 'À revoir' }), nom: ' Le Bistrot du Lac ' };
  const f = ficheDe(form, etab, { consultant: true, modulesReady: true });
  assert.equal(f.nom, 'Le Bistrot du Lac');
  assert.equal(f.notes, 'À revoir');
  assert.equal('modules_actifs' in f, false);
  assert.deepEqual(ficheDe({ ...form, modulesActifs: ['spa'] }, etab, { consultant: true, modulesReady: true }).modules_actifs, ['spa']);
});

test('l’adresse de la société : à part seulement quand elle diffère', () => {
  assert.equal(adresseSociete(etab, { rue: 'Rue du lac', numero: '3bis', npa: '1950', localite: 'Sion', pays: 'CH' }), null);
  assert.equal(adresseSociete(etab, { rue: 'Quai 9', npa: '1201', localite: 'Genève', pays: 'CH' }), 'Quai 9, 1201 Genève');
  assert.equal(adresseSociete(etab, {}), null);
  assert.equal(adresseSociete(etab, { adresse_caisse: 'Quai 9, 1201 Genève' }), 'Quai 9, 1201 Genève');
  assert.equal(adresseSociete({ adresse: '' }, { rue: 'Quai', numero: '9', npa: '1201', localite: 'Genève' }), null);
  const form = formulaireDe(etab, { rue: 'Quai', numero: '9', npa: '1201', localite: 'Genève' });
  assert.equal(form.autre, true);
  assert.equal(ficheDe(form, etab).npa, '1201');
  assert.equal(ficheDe({ ...form, autre: false }, etab).npa, '1950', 'une case décochée reprend l’adresse de l’établissement');
});

test('un établissement sans adresse reprend celle de sa société', () => {
  const vide = { nom: 'B', adresse: null };
  const form = formulaireDe(vide, { rue: 'Quai', numero: '9', npa: '1201', localite: 'Genève' });
  assert.equal(form.autre, false);
  assert.equal(ficheDe(form, vide).adresse, 'Quai 9, 1201 Genève');
});

test('l’IBAN et le numéro de TVA se contrôlent, vides ils passent', () => {
  assert.equal(messageIban(''), '');
  assert.equal(messageIban('CH93 0076 2011 6238 5295 7'), '');
  assert.match(messageIban('CH93 0076'), /Vérifiez votre IBAN/);
  assert.equal(messageTva(''), '');
  assert.equal(messageTva('che 123456788 tva'), '');
  assert.match(messageTva('CHE-123.456.789 TVA'), /Vérifiez votre numéro de TVA/);
  assert.equal(ficheDe({ ...formulaireDe(etab, {}), numeroTva: 'che 123456788 tva' }, etab).numero_tva, 'CHE-123.456.788 TVA');
});
