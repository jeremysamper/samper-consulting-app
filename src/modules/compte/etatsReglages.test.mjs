// node --test : ce que la page des réglages dit de la maison (états au bout des
// lignes, ce qui manque, accès rapide). Des faits lus, jamais une supposition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ETAPES_A_FAIRE, GARDES_RECENTS, SOUVENT, accesRapide, ajouterRecent, conseilsDe, etatsDe, sansContrat } from './etatsReglages.js';
import { SUJETS, _pourTests } from './navigationReglages.js';
import { SECTIONS } from './registreReglages.js';
import { normaliserFermetures, normaliserObjectifs, normaliserPointage } from '../../utils/reglagesMaison.js';
import { changerVolet, fiscaliteVide } from '../demarrage/fiscalite.js';

const JOUR = '2026-12-23';
const dit = (etat) => etat?.mots.map((m) => (typeof m === 'string' ? m : m.brut)).join(' ').replace(/ ,/g, ',');
const connus = new Set([...SECTIONS.map((s) => s.id), ...Object.keys(_pourTests.ENTREES), ...Object.keys(_pourTests.PRECISES)]);

test('rien de lu : la page ne dit rien et ne conseille rien', () => {
  assert.deepEqual(etatsDe({ aujourdhui: JOUR }), {});
  assert.deepEqual(conseilsDe({ aujourdhui: JOUR }), []);
});

test('fermetures : les jours, la période en cours, ou rien de fermé', () => {
  const de = (brut) => dit(etatsDe({ aujourdhui: JOUR, fermetures: normaliserFermetures(brut) }).horaires_fermetures);
  assert.equal(de({}), '7 jours sur 7');
  assert.equal(de({ jours_fermes: [2, 1] }), 'Fermé lundi, mardi');
  assert.equal(de({ jours_fermes: [1], periodes: [{ du: '2026-12-20', au: '2027-01-05' }] }), "Fermé jusqu'au 05.01.2027");
  assert.equal(de({ jours_fermes: [1], periodes: [{ du: '2027-02-01', au: '2027-02-05' }] }), 'Fermé lundi');
});

test('TVA : le statut gardé, et « à renseigner » tant qu’il manque', () => {
  const de = (valeur) => etatsDe({ aujourdhui: JOUR, fiscalite: { valeur, pays: 'CH' } }).taxes_maison;
  assert.equal(dit(de(null)), 'À renseigner');
  assert.equal(dit(de(fiscaliteVide())), 'À renseigner');
  const assujetti = changerVolet(fiscaliteVide(), 'CH', { statut: 'assujetti' });
  assert.equal(dit(de(assujetti)), 'Assujetti');
  // La fiche ne change aucune vente : son absence se lit sur sa ligne, elle ne
  // presse personne (la caisse a déjà ses taux).
  assert.deepEqual(conseilsDe({ aujourdhui: JOUR, fiscalite: { valeur: null, pays: 'CH' } }), []);
});

test('objectifs : un seul, deux, ou aucun', () => {
  const de = (brut) => dit(etatsDe({ aujourdhui: JOUR, objectifs: normaliserObjectifs(brut) }).objectifs);
  assert.equal(de({}), 'Aucun objectif');
  assert.equal(de({ matiere_pct: 28.5 }), 'Matière 28,5 %');
  assert.equal(de({ matiere_pct: 28, personnel_pct: 35 }), 'Matière 28 %, personnel 35 %');
  assert.equal(de({ personnel_pct: 35 }), 'Personnel 35 %');
});

test('contrats : un contrat terminé ne compte plus, un contrat à venir compte', () => {
  const contrats = [
    { profileId: 'a', fin: null }, { profileId: 'b', fin: '2026-12-22' }, { profileId: 'c', fin: '2026-12-23' }, { profileId: 'x', fin: null },
  ];
  assert.deepEqual(sansContrat(['a', 'b', 'c', 'd'], contrats, JOUR), ['b', 'd']);
  const lu = { aujourdhui: JOUR, contrats, equipe: ['a', 'b', 'c', 'd'] };
  assert.equal(dit(etatsDe(lu).planning_contrats), '2 sans contrat');
  assert.equal(conseilsDe(lu)[0].id, 'contrats');
  const complet = { ...lu, equipe: ['a', 'c'] };
  assert.equal(etatsDe(complet).planning_contrats.ton, undefined);
  assert.deepEqual(conseilsDe(complet), []);
  // Une équipe vide n'a rien à compléter.
  assert.equal(etatsDe({ ...lu, equipe: [] }).planning_contrats, undefined);
});

test('zéro se dit seulement quand la lecture a rendu zéro', () => {
  assert.equal(etatsDe({ aujourdhui: JOUR, appareils: null, tables: null }).haccp, undefined);
  const vide = { aujourdhui: JOUR, appareils: 0, tables: 0 };
  assert.equal(dit(etatsDe(vide).haccp), 'Aucun appareil');
  assert.deepEqual(conseilsDe(vide).map((c) => c.dest), ['haccp', 'plan_salle']);
  assert.equal(dit(etatsDe({ aujourdhui: JOUR, appareils: 1, tables: 24 }).haccp), '1 appareil');
  assert.equal(dit(etatsDe({ aujourdhui: JOUR, appareils: 1, tables: 24 }).plan_salle), '24 tables');
});

test('réservation en ligne : les jours manquants ne pressent que si la page est ouverte', () => {
  const lu = (enLigne) => ({ aujourdhui: JOUR, enLigne });
  assert.equal(dit(etatsDe(lu({ reglee: false })).reservation_en_ligne), 'Pas encore réglée');
  assert.deepEqual(conseilsDe(lu({ reglee: true, ouverte: false, manquants: 3 })), []);
  const [c] = conseilsDe(lu({ reglee: true, ouverte: true, manquants: 3 }));
  assert.equal(c.dest, 'horaires_fermetures');
  assert.equal(c.detail[0].brut, '3');
});

test('mise en route : la première étape qui manque, et plus rien une fois terminée', () => {
  const lu = (etapes) => ({ aujourdhui: JOUR, etapes });
  assert.equal(conseilsDe(lu(['etablissement']))[0].detail[0], ETAPES_A_FAIRE[1].geste);
  assert.equal(dit(etatsDe(lu(['etablissement'])).premiere_configuration), '1 étape faite sur 4');
  assert.deepEqual(conseilsDe(lu(['termine'])), []);
  assert.deepEqual(conseilsDe(lu(ETAPES_A_FAIRE.map((e) => e.id))), []);
  assert.equal(dit(etatsDe(lu(['termine'])).premiere_configuration), 'Terminée');
});

test('modules : les défauts de l’app valent un réglage jamais touché', () => {
  const e = etatsDe({ aujourdhui: JOUR, modules: {} });
  assert.equal(dit(e.pertes), '7 motifs');
  assert.equal(dit(e.groupes), 'Alerte 14 jours avant');
  assert.equal(dit(e.kds), 'En retard après 12 min');
  assert.equal(dit(e.mep), 'Aucun poste');
  assert.equal(e.catalogue, undefined);
  assert.equal(dit(etatsDe({ aujourdhui: JOUR, modules: { mep: { postes: ['Chaud', 'Froid'] } } }).mep), '2 postes');
});

test('chaque état et chaque conseil vise une ligne qui existe', () => {
  const plein = {
    aujourdhui: JOUR, fermetures: normaliserFermetures({}), pointage: normaliserPointage({}), objectifs: normaliserObjectifs({}),
    fiscalite: { valeur: null, pays: 'CH' }, modulesOuverts: 12, personnes: 4, equipe: ['a'], contrats: [], appareils: 0, tables: 0,
    enLigne: { reglee: true, ouverte: true, manquants: 1 }, modules: { catalogue: { categories: ['Frais'] } }, notifications: 'refuse', logo: false,
    menuPerso: false, tablettePartagee: true, etapes: [],
  };
  for (const id of Object.keys(etatsDe(plein))) assert.ok(connus.has(id), `état sans ligne : ${id}`);
  const conseils = conseilsDe(plein);
  assert.equal(conseils.length, 5);
  for (const c of conseils) assert.ok(connus.has(c.dest), `conseil sans ligne : ${c.id}`);
  assert.equal(new Set(conseils.map((c) => c.id)).size, conseils.length);
});

test('accès rapide : les derniers d’abord, sans doublon ni réglage fermé', () => {
  for (const id of SOUVENT) assert.ok(connus.has(id), `accès rapide inconnu : ${id}`);
  const tout = () => true;
  assert.deepEqual(accesRapide([], tout, 3), SOUVENT.slice(0, 3));
  assert.deepEqual(accesRapide(['roles', 'haccp'], tout, 3), ['roles', 'haccp', 'horaires_fermetures']);
  assert.deepEqual(accesRapide(['roles', 'haccp'], (id) => id !== 'roles', 2), ['haccp', 'horaires_fermetures']);
  assert.deepEqual(accesRapide('illisible', tout, 1), [SOUVENT[0]]);
  assert.deepEqual(accesRapide(['roles'], () => false, 6), []);
});

test('le dernier réglage ouvert passe en tête, la liste reste courte', () => {
  assert.deepEqual(ajouterRecent(['a', 'b'], 'b'), ['b', 'a']);
  assert.deepEqual(ajouterRecent(null, 'a'), ['a']);
  const plein = Array.from({ length: GARDES_RECENTS }, (_, i) => `x${i}`);
  assert.equal(ajouterRecent(plein, 'neuf').length, GARDES_RECENTS);
  assert.ok(SUJETS.length > 0);
});
