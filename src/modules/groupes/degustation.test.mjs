// node --test : dégustation d'un mariage (degustation.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculDegustation, contactDe, degustationsAVenir, mailPrecisionMenu, noteDegustation, phrasePaiement,
  problemesDegustation, reservationDegustation, rubriquesAPreciser, sectionsDepuisLignes, sectionsDepuisPostes,
  sourceDepuisDevis, sourceDepuisGroupe,
} from './degustation.js';

test('formules : couverts, payants et montant', () => {
  assert.deepEqual(calculDegustation({ formule: 'offerte', couverts: 6, prix: 95 }),
    { couverts: 2, payants: 0, offerts: 2, prix: 95, montant: 0 });
  assert.deepEqual(calculDegustation({ formule: 'maries_offerts', couverts: 5, prix: 95 }),
    { couverts: 5, payants: 3, offerts: 2, prix: 95, montant: 285 });
  // Au moins un convive payant en plus des mariés.
  assert.equal(calculDegustation({ formule: 'maries_offerts', couverts: 2, prix: 95 }).couverts, 3);
  assert.deepEqual(calculDegustation({ formule: 'payante', couverts: 2, prix: 119.5 }),
    { couverts: 2, payants: 2, offerts: 0, prix: 119.5, montant: 239 });
  // Sans prix : le montant reste à fixer, jamais 0.
  assert.equal(calculDegustation({ formule: 'payante', couverts: 4, prix: '' }).montant, null);
});

test('phrase de paiement pour la salle', () => {
  assert.equal(phrasePaiement({ formule: 'offerte' }), 'Offerte aux mariés, rien à encaisser.');
  assert.equal(phrasePaiement({ formule: 'maries_offerts', couverts: 4, prix: 95 }),
    'Mariés offerts. 2 couverts payants à CHF 95.00 par personne, CHF 190.00 à encaisser.');
  assert.equal(phrasePaiement({ formule: 'maries_offerts', couverts: 3, prix: 1200 }),
    "Mariés offerts. 1 couvert payant à CHF 1'200.00 par personne, CHF 1'200.00 à encaisser.");
  assert.equal(phrasePaiement({ formule: 'payante', couverts: 2, prix: null }),
    'Payante pour tous. 2 couverts, prix par personne à fixer.');
});

const lignes = [
  { id: 'a', section: 'entree', libelle: 'Tartare de truite', saison: 'ete' },
  { id: 'b', section: 'entree', libelle: 'Velouté de courge', saison: 'hiver' },
  { id: 'c', section: 'plat', libelle: 'Filet de bœuf' },
  { id: 'd', section: 'plat', libelle: 'Retiré', retire: true },
  { id: 'e', section: 'dessert', libelle: '  ' },
];

test('menu à goûter : saison du mariage, sans plats retirés ni vides', () => {
  const s = sectionsDepuisLignes(lignes, '2027-06-12');
  // Pluriel dès deux plats dans la rubrique.
  assert.equal(sectionsDepuisLignes([lignes[0], { ...lignes[0], id: 'a2', libelle: 'Carpaccio' }], '2027-06-12')[0].label, 'Entrées');
  assert.deepEqual(s.map((x) => x.plats.map((p) => p.libelle)), [['Tartare de truite'], ['Filet de bœuf']]);
  const h = sectionsDepuisLignes(lignes, '2027-01-15');
  assert.equal(h[0].plats[0].libelle, 'Velouté de courge');
});

test('choix du client : par rubrique, sans doublon', () => {
  const s = sectionsDepuisPostes([
    { sectionLabel: 'Entrées', libelle: 'Tartare', ligneId: 'x' },
    { sectionLabel: 'Entrées', libelle: 'Tartare', ligneId: 'y' },
    { sectionLabel: 'Plats', libelle: 'Bœuf', ligneId: 'z' },
    { sectionLabel: 'Plats', libelle: '' },
  ]);
  assert.deepEqual(s, [
    { label: 'Entrées', plats: [{ id: 'x', libelle: 'Tartare' }] },
    { label: 'Plats', plats: [{ id: 'z', libelle: 'Bœuf' }] },
  ]);
});

test('contact libre : e-mail et téléphone', () => {
  assert.deepEqual(contactDe('Anne Dupont, anne@exemple.ch / 079 123 45 67'),
    { email: 'anne@exemple.ch', telephone: '079 123 45 67' });
  assert.deepEqual(contactDe('079 123 45 67'), { email: null, telephone: '079 123 45 67' });
  assert.deepEqual(contactDe('Anne'), { email: null, telephone: null });
});

test('source d\'un devis : bloc menu principal et son prix', () => {
  const blocs = [
    { type: 'ligne', id: 'l1' },
    { type: 'menu', id: 'm2', titre: 'Menu enfant', quantite: { lien: 'enfants' }, plats: [] },
    {
      type: 'menu', id: 'm1', titre: 'Prestige', quantite: { lien: 'adultes' },
      prix: { mode: 'global', parPersonne: 119 }, source: { typeGroupe: 'mariage', numero: 3 },
      plats: lignes,
    },
  ];
  const s = sourceDepuisDevis({
    clientNom: 'Dupont et Martin', clientEmail: 'Couple@Exemple.ch', clientTelephone: '',
    dateEvenement: '2027-06-12', numero: 'DEV-2026-014',
  }, blocs);
  assert.equal(s.titreMenu, 'Prestige');
  assert.equal(s.prixParPersonne, 119);
  assert.equal(s.reference, 'DEV-2026-014');
  assert.equal(s.telephone, null);
  assert.deepEqual(s.sections.map((x) => x.label), ['Entrée', 'Plat']);
  // Prix détaillé : pas de prix par personne déduit.
  const d = sourceDepuisDevis({ clientNom: 'X' }, [{ ...blocs[2], prix: { mode: 'detaille', parPersonne: 119 } }]);
  assert.equal(d.prixParPersonne, null);
  // Sans bloc menu : le menu modèle du devis.
  const m = sourceDepuisDevis({ clientNom: 'X', typeGroupe: 'mariage', menuNumero: 2, dateEvenement: '2027-06-12' }, [],
    () => ({ nom: 'Tradition', prixPax: 95, lignes }));
  assert.equal(m.titreMenu.endsWith('Tradition'), true);
  assert.equal(m.prixParPersonne, 95);
  assert.equal(m.sections.length, 2);
});

test('note et ligne de réservation', () => {
  const source = sourceDepuisGroupe(
    { nom: 'Mariage Dupont', contact: 'dupont@exemple.ch', dateEvenement: '2027-06-12', typeGroupe: 'mariage', menuNumero: 3 },
    { menu: { nom: 'Prestige' }, sections: sectionsDepuisLignes(lignes, '2027-06-12'), prixModele: 119 },
  );
  const note = noteDegustation({ source, retenus: ['a'], formule: 'maries_offerts', couverts: 4, prix: 119, remarque: ' Sans alcool. ' });
  const l = note.split('\n');
  assert.equal(l[0].startsWith('Dégustation pour le mariage du samedi 12 juin 2027'), true);
  assert.equal(l[1].endsWith('Prestige.'), true);
  assert.equal(l[2], 'Entrée : Tartare de truite.');
  // Plats non cochés : absents de la note.
  assert.equal(note.includes('Filet de bœuf'), false);
  assert.equal(l[3], 'Mariés offerts. 2 couverts payants à CHF 119.00 par personne, CHF 238.00 à encaisser.');
  assert.equal(l[4], 'Sans alcool.');

  const r = reservationDegustation({ source, date: '2027-03-05', service: 'midi', heure: '', formule: 'offerte', couverts: 9, prix: 119, retenus: ['a', 'c'], remarque: '' });
  assert.equal(r.nb_couverts, 2);
  assert.equal(r.heure_arrivee, '12:30');
  assert.equal(r.email, 'dupont@exemple.ch');
  assert.equal(r.est_groupe, false);
  assert.equal(r.origine, 'equipe');
  assert.equal(r.notes_libres.includes('Offerte aux mariés'), true);
  assert.equal('groupe_evenement_id' in r, false);
});

const rubriques = [
  { label: 'Entrées', regle: { mode: 'carte', retenir: 3, dontVege: 1 }, lignes: [{ libelle: 'Tartare' }, { libelle: 'Velouté' }], puisees: [{ libelle: 'Tartare' }] },
  { label: 'Plats', regle: { mode: 'table', nombre: 1 }, lignes: [{ libelle: 'Bœuf' }, { libelle: 'Omble' }] },
  { label: 'Desserts', regle: { mode: 'servi' }, lignes: [{ libelle: 'Tarte' }] },
  { label: 'Fromages', regle: { mode: 'table', nombre: 1 }, lignes: [{ libelle: 'Plateau' }] },
];

test('rubriques à préciser : seulement celles à choisir, plats sans doublon', () => {
  const r = rubriquesAPreciser(rubriques, ['Entrées', 'Plats', 'Desserts']);
  assert.deepEqual(r.map((x) => x.label), ['Entrées', 'Plats']);
  assert.deepEqual(r[0].options, ['Tartare', 'Velouté']);
  assert.equal(r[1].phrase, 'Un choix pour toute la table');
  assert.deepEqual(rubriquesAPreciser(rubriques, []), []);
});

test('demande de précision : mail au client et note de la réservation', () => {
  const source = {
    nom: 'Mariage Bernard', email: 'bernard@exemple.ch', dateMariage: '2027-06-12', titreMenu: 'Mariage n°1, Prestige',
    sections: [{ label: 'Dessert', plats: [{ id: 't', libelle: 'Tarte' }] }],
    aPreciser: rubriquesAPreciser(rubriques, ['Entrées', 'Plats']),
  };
  const m = mailPrecisionMenu({ source, date: '2027-03-05', service: 'midi', etablissementNom: 'Brasserie Démo' });
  assert.equal(m.a, 'bernard@exemple.ch');
  assert.equal(m.corps.includes('dégustation du vendredi 5 mars 2027 à midi'), true);
  assert.equal(m.corps.includes('mariage du samedi 12 juin 2027 (Mariage n°1, Prestige)'), true);
  assert.equal(m.corps.includes('Entrées : les organisateurs en retiennent 3, dont 1 végétarienne, chaque convive choisit la sienne.\n- Tartare\n- Velouté'), true);
  assert.equal(m.corps.endsWith('Avec nos meilleures salutations,\n\nBrasserie Démo'), true);
  // Sans date choisie : la phrase tient sans elle.
  assert.equal(mailPrecisionMenu({ source }).corps.includes('Pour préparer votre dégustation, nous'), true);

  const avec = noteDegustation({ source, retenus: ['t'], formule: 'offerte', demandePreparee: true, aujourdhui: '2026-12-17' });
  assert.equal(avec.includes('Dessert : Tarte.\nMenu à préciser par le client : Entrées, Plats. Demande de précision préparée par e-mail le 17.12.2026.'), true);
  const sans = noteDegustation({ source, retenus: ['t'], formule: 'offerte' });
  assert.equal(sans.includes('Menu à préciser par le client : Entrées, Plats. Demande au client à faire.'), true);
  // Rien à préciser : aucune ligne.
  assert.equal(noteDegustation({ source: { ...source, aPreciser: [] }, retenus: ['t'], formule: 'offerte' }).includes('à préciser'), false);
});

test('dégustations à venir et problèmes', () => {
  const resas = [
    { date_service: '2027-03-05', statut: 'confirme', notes_libres: 'Dégustation pour le mariage' },
    { date_service: '2026-12-01', statut: 'confirme', notes_libres: 'Dégustation passée' },
    { date_service: '2027-03-06', statut: 'annule', notes_libres: 'Dégustation annulée' },
    { date_service: '2027-03-07', statut: 'confirme', notes_libres: 'Anniversaire' },
  ];
  assert.equal(degustationsAVenir(resas, '2026-12-17').length, 1);
  assert.deepEqual(problemesDegustation({ source: { nom: 'A' }, date: '', formule: 'offerte', aujourdhui: '2026-12-17' }),
    ['Choisissez la date de la dégustation.']);
  assert.equal(problemesDegustation({ source: { nom: 'A' }, date: '2026-12-16', formule: 'offerte', aujourdhui: '2026-12-17' }).length, 1);
  assert.equal(problemesDegustation({ source: { nom: 'A' }, date: '2027-01-10', formule: 'maries_offerts', couverts: 2, aujourdhui: '2026-12-17' }).length, 1);
  assert.equal(problemesDegustation({ source: { nom: '' }, date: '2027-01-10', formule: 'payante', couverts: 2, aujourdhui: '2026-12-17' }).length, 1);
});
