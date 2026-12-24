import test from 'node:test';
import assert from 'node:assert/strict';
import { demandeDepuisGroupe } from './changement.js';
import { commeAvant, depuisBase, fusionner, nouvelleDemande, poser, texteBrigade, versBase } from './demande.js';
import { lireDemande } from './lireDemande.js';
import { apparier, momentNomme } from './momentsDits.js';

const AUJ = '2026-12-23';
const lire = (note) => lireDemande(note, { aujourdhui: AUJ });
const M = (heure, titre, id, plus = {}) => ({ id, heure, fin: '', titre, lieu: '', nb: null, plats: '', liens: {}, ...plus });
// Lettre après lettre, comme au clavier : la note se relit en entier à chaque fois.
const taper = (d, note) => {
  let [suite, avant] = [d, lire(d.note)];
  for (let i = d.note.length + 1; i <= note.length; i += 1) {
    const lu = lire(note.slice(0, i));
    suite = fusionner({ ...suite, note: note.slice(0, i) }, lu, avant);
    avant = lu;
  }
  return suite;
};
const coller = (d, note) => fusionner({ ...d, note }, lire(note), lire(d.note));
const vu = (d) => d.deroule.map((m) => `${m.heure || '?'} ${m.titre}${m.lieu ? ` @${m.lieu}` : ''}${m.plats ? ` {${m.plats}}` : ''}`);
// Tapée ou collée, la même note donne la même demande.
const verifier = (d, note, { heure, moments, brigade = '' }) => [taper, coller].forEach((geste) => {
  const suite = geste(d, note);
  assert.deepEqual([suite.heure, vu(suite), texteBrigade(suite)], [heure, moments, brigade], `${geste.name} : ${note}`);
});

const NOTE = 'Mariage 12 juin 2027, 80 personnes. Apéro à 17h sur la terrasse, repas à 19h30';
const corrigee = () => {
  const d = taper(nouvelleDemande({ id: 'x' }), NOTE);
  return poser(d, { deroule: d.deroule.map((m) => (m.titre === 'Apéritif' ? { ...m, plats: 'Feuilletés' } : m)) });
};
const GROUPE = {
  id: 'g1', nom: 'Rey', contact: '079 555 12 34', typeGroupe: 'mariage', heure: '19:30', nbPax: 80, dateEvenement: '2026-06-12', allergenesIds: [], menuNumero: null, menuType: null, commentaires: '',
  deroule: [M('17:00', 'Apéritif', 'a', { lieu: 'Terrasse', plats: 'Feuilletés' }), M('19:30', 'Repas', 'r', { plats: 'Bœuf' }), M('23:00', 'Gâteau', 'g')],
};
const refaire = () => demandeDepuisGroupe(GROUPE, { id: 'n' });

test('chaque moment dit retrouve le sien, le repas de midi n\'est pas celui du soir', () => {
  const connus = [M('10:00', 'Pause du matin', 'p1'), M('12:30', 'Repas de midi', 'm'), M('15:30', "Pause de l'après-midi", 'p2'), M('19:00', 'Repas du soir', 's')];
  const { paires, neufs } = apparier(connus, [M('20:00', 'Repas', 'x'), M('22:00', 'Soirée', 'y')]);
  assert.deepEqual([...paires.keys()], ['s']);
  assert.deepEqual(neufs.map((m) => m.titre), ['Soirée']);
  assert.equal(momentNomme(connus, 'Pause'), null);
  assert.equal(momentNomme(connus, 'Pause du matin').id, 'p1');
});

test('un déroulé corrigé à la main garde ses plats et suit l\'heure corrigée dans la note', () => {
  const apero = coller(corrigee(), NOTE.replace('17h', '18h'));
  assert.deepEqual([apero.heure, vu(apero)], ['19:30', ['18:00 Apéritif @Terrasse {Feuilletés}', '19:30 Repas']]);
  const repas = coller(corrigee(), NOTE.replace('19h30', '20h'));
  assert.deepEqual([repas.heure, vu(repas)], ['20:00', ['17:00 Apéritif @Terrasse {Feuilletés}', '20:00 Repas']]);
});

test('un moment ajouté dans la note après une correction à la main se lit dans la brigade', () => {
  const moments = ['17:00 Apéritif @Terrasse {Feuilletés}', '19:30 Repas'];
  verifier(corrigee(), `${NOTE}. Gâteau à 23h, en-cas à minuit`, { heure: '19:30', moments, brigade: '23h00 Gâteau\n00h00 En-cas' });
  verifier(corrigee(), `${NOTE}. Cérémonie à 15h dans le jardin`, { heure: '19:30', moments, brigade: '15h00 Cérémonie, Jardin' });
});

test('refaire un groupe à une autre heure : son repas suit, les plats restent', () => {
  verifier(refaire(), 'Le 11 juin 2027 à 20h', { heure: '20:00', moments: ['17:00 Apéritif @Terrasse {Feuilletés}', '20:00 Repas {Bœuf}', '23:00 Gâteau'] });
  verifier(refaire(), 'Le 11 juin 2027, apéro 18h, repas 20h', { heure: '20:00', moments: ['18:00 Apéritif @Terrasse {Feuilletés}', '20:00 Repas {Bœuf}', '23:00 Gâteau'] });
  verifier(refaire(), 'Le 11 juin 2027, apéro à 18h', { heure: '19:30', moments: ['18:00 Apéritif @Terrasse {Feuilletés}', '19:30 Repas {Bœuf}', '23:00 Gâteau'] });
});

test('refaire un groupe du soir à midi : les heures des autres moments se redemandent', () => {
  const moments = ['? Apéritif @Terrasse {Feuilletés}', '12:30 Repas {Bœuf}', '? Gâteau'];
  verifier(refaire(), 'Le 11 juin 2027 à 12h30', { heure: '12:30', moments });
  verifier(refaire(), 'Le 11 juin 2027, repas à midi', { heure: '12:00', moments: moments.map((x) => x.replace('12:30', '12:00')) });
});

test('un moment de plus rejoint le déroulé de l\'ancien groupe', () => {
  verifier(refaire(), 'Le 11 juin 2027, gâteau à 22h, soirée dès 23h', { heure: '19:30', moments: ['17:00 Apéritif @Terrasse {Feuilletés}', '19:30 Repas {Bœuf}', '22:00 Gâteau', '23:00 Soirée'] });
});

test('l\'apéritif d\'un mariage que l\'on refait n\'en fait pas un apéritif dînatoire', () => {
  assert.equal(taper(refaire(), 'Le 11 juin 2027, apéro à 18h').type, 'mariage');
  assert.equal(taper(nouvelleDemande({ id: 'x' }), 'Apéro 40 personnes le 11 juin 2027 à 18h').type, 'apero_dinatoire');
});

test('comme la dernière fois : le même déroulé, aux heures dites cette fois', () => {
  const comme = (note) => commeAvant(taper(nouvelleDemande({ id: 'x' }), note), GROUPE);
  assert.deepEqual(vu(comme('Mme Rey 079 555 12 34, mariage 11 juin 2027')), ['17:00 Apéritif @Terrasse {Feuilletés}', '19:30 Repas {Bœuf}', '23:00 Gâteau']);
  const midi = comme('Mme Rey 079 555 12 34, mariage 11 juin 2027 à 12h');
  assert.deepEqual([midi.heure, vu(midi)], ['12:00', ['? Apéritif @Terrasse {Feuilletés}', '12:00 Repas {Bœuf}', '? Gâteau']]);
  const note = 'Mme Rey 079 555 12 34, mariage 11 juin 2027, apéro 18h, repas 20h';
  const dite = comme(note);
  const moments = ['18:00 Apéritif @Terrasse {Feuilletés}', '20:00 Repas {Bœuf}', '23:00 Gâteau'];
  assert.deepEqual([dite.heure, vu(dite)], ['20:00', moments]);
  // La suite de la note ne défait rien.
  const suite = taper(dite, `${note}, 70 personnes`);
  assert.deepEqual([suite.nbMax, suite.heure, vu(suite)], [70, '20:00', moments]);
});

test('une demande d\'avant le déroulé se rouvre telle quelle, puis se relit', () => {
  const lignes = versBase(taper(nouvelleDemande({ id: 'v' }), NOTE), 'e');
  const { deroule, menuType, menuTypeNumero, ancienne, ...contenu } = lignes.contenu;
  assert.equal(deroule.length, 2);
  assert.equal(menuType ?? null, null);
  assert.equal(menuTypeNumero ?? null, null);
  assert.equal(ancienne ?? false, false);
  const vieille = depuisBase({ ...lignes, contenu });
  assert.equal(vieille.ancienne, true);
  assert.deepEqual(vieille.deroule, []);
  // Enregistrée puis rouverte, elle le sait encore.
  assert.equal(depuisBase(versBase(vieille, 'e')).ancienne, true);
  assert.equal(depuisBase(lignes).ancienne, false);
});

test('un menu pris dans un autre type va en base à part, et en revient', () => {
  const d = { ...nouvelleDemande({ id: 'm' }), type: 'anniversaire', menuNumero: 3, menuType: 'groupe' };
  const ligne = versBase(d, 'e');
  assert.deepEqual([ligne.contenu.menuNumero, ligne.contenu.menuType, ligne.contenu.menuTypeNumero], [null, 'groupe', 3]);
  const revenue = depuisBase(ligne);
  assert.deepEqual([revenue.menuNumero, revenue.menuType], [3, 'groupe']);
});
