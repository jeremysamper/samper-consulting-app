import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES_ETABLISSEMENT, defaultEtabModuleKeys, defaultPermissions, roles } from '../moduleConfig.js';
import { construireEspaces, configEspacesDepuisEdition } from '../../utils/espaces.js';
import { modulesVisibles } from '../../utils/modulesVisibles.js';
import {
  accorderGroupes, activation, allerA, brouillonNeuf, changements, dependancesManquantes, DESCRIPTION_MODULE, empreinte, espacesDe, IDS_PRIORITES,
  lireBrouillon, modulesParEspace, modulesRetenus, MODULES_A_RANGER, nomFiable, plusRecent, poserPays, PRIORITES, PRIORITES_PAR_ESPACE, questionsUtiles, recommander, stylesProposes, suggererPriorites,
} from './configuration.js';
import { apercuTaxes, changerVolet, garderProposes, lignesTaux, nombreSaisi, reportHotel, taxeNeuve, volet } from './fiscalite.js';
import { TVA_TAUX } from '../../demo/donnees/tvaTaux.js';
import { tauxDepuisLigne } from '../../services/tva.js';
import { UI_GLOSSARY } from '../../i18n/glossary.js';
import { UI_GLOSSARY_ES } from '../../i18n/glossaryEs.js';
import { UI_GLOSSARY_DE } from '../../i18n/glossaryDe.js';
import { UI_GLOSSARY_IT } from '../../i18n/glossaryIt.js';
import { UI_GLOSSARY_PT } from '../../i18n/glossaryPt.js';

const LISTE = TVA_TAUX.map(tauxDepuisLigne);
const JOUR = '2026-12-22';
const ids = (r) => r.map((x) => x.id);

test('chaque type propose des styles et trois priorités connues', () => {
  TYPES_ETABLISSEMENT.forEach((type) => {
    assert.ok(stylesProposes(type).length >= 2, type);
    const p = suggererPriorites(type);
    assert.equal(p.length, 3, type);
    assert.ok(p.every((id) => IDS_PRIORITES.includes(id)), type);
    assert.ok(recommander({ type, priorites: p }).length > 0, type);
  });
  assert.ok(suggererPriorites('Hôtel-Restaurant', 'Séminaires et mariages').includes('evenements'));
  assert.ok(!suggererPriorites('Restaurant', 'Demi-pension').includes('sejours'));
});

test('chaque recommandation a un motif', () => {
  IDS_PRIORITES.forEach((p) => recommander({ type: 'Restaurant', priorites: [p] }).forEach((r) => {
    assert.ok(r.motif, `${p} : ${r.id}`);
    assert.ok(MODULES_A_RANGER.some((i) => i.id === r.id));
  }));
  assert.ok(ids(recommander({ type: 'Restaurant', priorites: ['achats'] })).includes('cartes'), 'la commande amène les fiches');
});

test('chaque priorité et chaque module se décrit, dans les cinq langues', () => {
  const textes = [...PRIORITES.flatMap((p) => [p.description, ...Object.values(p.motifs || {})]), ...MODULES_A_RANGER.map((i) => DESCRIPTION_MODULE[i.id])];
  textes.forEach((t, i) => {
    assert.ok(t, `texte ${i}`);
    [UI_GLOSSARY, UI_GLOSSARY_ES, UI_GLOSSARY_DE, UI_GLOSSARY_IT, UI_GLOSSARY_PT].forEach((g) => assert.ok(g[t], t));
  });
  PRIORITES.forEach((p) => Object.keys(p.motifs || {}).forEach((id) => assert.ok(p.modules.includes(id), `${p.id} : ${id}`)));
});

test('chaque priorité se range sous une seule catégorie, et aucune catégorie ne reste vide', () => {
  const vues = PRIORITES_PAR_ESPACE.flatMap((e) => e.priorites.map((p) => p.id));
  assert.deepEqual([...vues].sort(), [...IDS_PRIORITES].sort());
  PRIORITES_PAR_ESPACE.forEach((e) => assert.ok(e.label && e.priorites.length, e.id));
});

test('un module se range sous un seul espace, celui où il se trouve vraiment', () => {
  const tous = accorderGroupes(null, MODULES_A_RANGER.map((i) => i.id));
  const vus = modulesParEspace(MODULES_A_RANGER, tous).flatMap((e) => e.modules.map((i) => i.id));
  assert.equal(new Set(vus).size, vus.length);
  assert.equal(vus.length, MODULES_A_RANGER.length);
  const sous = (groupes, id) => modulesParEspace(MODULES_A_RANGER, groupes).find((e) => e.modules.some((i) => i.id === id)).id;
  assert.equal(sous(tous, 'commande'), 'cuisine');
  const deplacee = tous.map((e) => (e.id === 'cuisine' ? { ...e, ids: e.ids.filter((m) => m !== 'commande') } : e));
  assert.equal(sous(deplacee, 'commande'), 'salle');
  assert.equal(sous(tous.map((e) => ({ ...e, ids: [] })), 'commande'), 'cuisine', 'décoché : son espace d\'origine');
  assert.deepEqual(modulesParEspace([], tous), []);
});

test('une caisse externe gardée ne propose ni caisse ni KDS, sans dépendance forcée', () => {
  const r = recommander({ type: 'Brasserie', priorites: ['table', 'comptoir'], caisse: 'externe' });
  assert.ok(!ids(r).includes('caisse') && !ids(r).includes('kds'));
  assert.ok(ids(recommander({ type: 'Brasserie', priorites: ['table'], caisse: 'jouanet' })).includes('caisse'));
  assert.deepEqual(dependancesManquantes(['kds'], { caisse: 'externe' }), []);
  assert.deepEqual(dependancesManquantes(['kds']), [{ id: 'kds', besoin: 'caisse' }]);
  // Déjà en place : la réponse ne la retire pas.
  assert.ok(modulesRetenus({ recommandes: r, enPlace: ['caisse', 'kds'] }).includes('kds'));
});

test('les questions ne se posent que quand elles comptent', () => {
  assert.deepEqual(questionsUtiles({ type: 'Restaurant', priorites: ['cuisine'] }), { pensions: false, caisse: false });
  assert.deepEqual(questionsUtiles({ type: 'Hôtel', priorites: ['table'] }), { pensions: true, caisse: true });
  assert.ok(ids(recommander({ type: 'Hôtel', priorites: ['sejours'], pensions: true })).includes('repas'));
  assert.ok(!ids(recommander({ type: 'Hôtel', priorites: ['sejours'], pensions: false })).includes('repas'));
});

test('le choix fait à la main survit à un changement de priorités', () => {
  const choix = { haccp: false, spa: true };
  ['cuisine', 'gestion'].forEach((p) => {
    const r = modulesRetenus({ recommandes: recommander({ type: 'Restaurant', priorites: [p] }), choix });
    assert.ok(!r.includes('haccp') && r.includes('spa'));
  });
});

test('le rangement fait à la main reste quand la liste des modules change', () => {
  let g = accorderGroupes(null, ['cartes', 'planning', 'mep']);
  assert.deepEqual(espacesDe(g, 'planning'), ['cuisine', 'salle', 'chambres', 'administratif']);
  g = g.map((e) => (e.id === 'salle' ? { ...e, ids: e.ids.filter((m) => m !== 'planning') } : e));
  const suite = accorderGroupes(g, ['cartes', 'planning', 'caisse']);
  assert.deepEqual(espacesDe(suite, 'planning'), ['cuisine', 'chambres', 'administratif']);
  assert.deepEqual(espacesDe(suite, 'caisse'), ['salle']);
  assert.deepEqual(espacesDe(suite, 'mep'), []);
});

test('activer ajoute et n\'éteint jamais rien', () => {
  assert.deepEqual(activation({ modulesActifs: null }, ['cartes', 'mep']), { ajouts: [], valeur: null });
  const a = activation({ modulesActifs: null }, ['cartes', 'hebergement']);
  assert.deepEqual(a.ajouts, ['hebergement']);
  assert.ok(defaultEtabModuleKeys.every((c) => a.valeur.includes(c)) && a.valeur.includes('hebergement'));
  const b = activation({ modulesActifs: ['recettes', 'remplacements', 'cle_inconnue'] }, ['mep']);
  assert.deepEqual(b.valeur, ['recettes', 'remplacements', 'cle_inconnue', 'mep']);
});

test('l\'aperçu par équipe ne donne aucun droit de plus', () => {
  const groupes = accorderGroupes(null, MODULES_A_RANGER.map((i) => i.id));
  const config = configEspacesDepuisEdition(groupes);
  Object.keys(roles).forEach((role) => {
    const visibles = modulesVisibles({ role, perms: defaultPermissions[role], etablissement: { modulesActifs: null }, voitPoints: false });
    const permis = new Set(visibles.map((i) => i.id));
    construireEspaces(visibles, config).espaces.forEach((e) => e.pages.forEach((i) => assert.ok(permis.has(i.id), `${role} : ${i.id}`)));
    if (!['consultant', 'resp_cuisine', 'cuisinier'].includes(role)) assert.ok(!permis.has('kds'), role);
  });
});

test('brouillon : nom fiable, reprise, retour au récapitulatif', () => {
  assert.equal(nomFiable('Nouvel établissement'), '');
  assert.equal(nomFiable('Restaurant 2'), '');
  assert.equal(nomFiable('Mon Repos sur Lac'), 'Mon Repos sur Lac');
  assert.equal(nomFiable('Le Rucher'), 'Le Rucher');
  const b = brouillonNeuf({ etablissement: { nom: 'Le Rucher', type: 'Bistrot' } });
  assert.equal(lireBrouillon(JSON.parse(JSON.stringify(b))).maison.nom, 'Le Rucher');
  assert.equal(lireBrouillon({ ...b, fini: true }), null);
  assert.equal(lireBrouillon({ v: 9 }), null);
  assert.equal(plusRecent({ maj: 1 }, { maj: 2 }).maj, 2);
  const corrige = allerA(allerA(b, 'recapitulatif'), 'maison', { depuisRecap: true });
  assert.equal(corrige.retour, 'recapitulatif');
  assert.equal(allerA(corrige, 'recapitulatif').retour, null);
});

test('pays : propose, et garde ce qui a été choisi', () => {
  const m = { langue: 'fr', devise: 'CHF', fuseau: 'Europe/Zurich', touches: ['devise'] };
  assert.deepEqual(poserPays(m, 'IT'), { ...m, pays: 'IT', langue: 'it', devise: 'CHF', fuseau: 'Europe/Rome' });
});

test('conflit : l\'empreinte bouge quand un autre poste enregistre', () => {
  const etablissement = { nom: 'A', type: 'Bistrot', modulesActifs: null };
  const e = empreinte({ menu: null, etablissement });
  assert.equal(empreinte({ menu: {}, etablissement }), e);
  assert.notEqual(empreinte({ menu: { espaces: { depart: 'salle' } }, etablissement }), e);
  assert.notEqual(empreinte({ menu: null, etablissement: { ...etablissement, modulesActifs: ['mep'] } }), e);
});

test('aperçu des changements : entrées, sorties, dernier accès', () => {
  const avant = { groupes: accorderGroupes(null, ['cartes', 'mep']), actif: false };
  const apres = { groupes: accorderGroupes(null, ['cartes', 'caisse']), actif: true };
  const r = changements({ avant, apres, activationProposee: { ajouts: ['spa'] }, peutActiver: false });
  assert.deepEqual(r.perdus, ['mep']);
  assert.ok(r.lignes.some((l) => l.type === 'demande') && !r.lignes.some((l) => l.type === 'activation'));
  assert.ok(r.lignes.some((l) => l.type === 'presentation' && l.actif));
});

test('TVA : référentiel daté, inconnu jamais nul, aucun report entre pays', () => {
  const ch = Object.fromEntries(lignesTaux(null, 'CH', LISTE, JOUR).map((l) => [l.id, l]));
  assert.deepEqual([ch.sur_place.taux, ch.emporter.taux, ch.alcool.taux, ch.hebergement.taux], [8.1, 2.6, 8.1, 3.8]);
  assert.equal(lignesTaux(null, 'CH', LISTE, '2023-06-01')[0].taux, 7.7);
  lignesTaux(null, 'FR', LISTE, JOUR).forEach((l) => { assert.equal(l.taux, null); assert.equal(l.etat, 'inconnu'); });
  const f = garderProposes(null, 'CH', LISTE, JOUR);
  assert.deepEqual(volet(f, 'FR').taux, {});
  assert.equal(volet(f, 'CH').statut, 'a_verifier');
  assert.ok(lignesTaux(f, 'CH', LISTE, JOUR).every((l) => l.etat === 'verifie'));
  const vieux = changerVolet(null, 'CH', { taux: { sur_place: { taux: 7.7, depuis: '2018-01-01', code: 'CH-NORMAL' } } });
  assert.equal(lignesTaux(vieux, 'CH', LISTE, JOUR)[0].etat, 'a_revoir');
  const saisi = changerVolet(null, 'CH', { taux: { sur_place: { taux: 0, depuis: JOUR } } });
  assert.equal(lignesTaux(saisi, 'CH', LISTE, JOUR)[0].taux, 0);
  assert.equal(nombreSaisi(''), null);
  assert.equal(nombreSaisi('2,6'), 2.6);
  assert.equal(nombreSaisi('abc'), null);
});

test('taxes locales : unités, exemptions, total incomplet plutôt que faux', () => {
  const sejour = { ...taxeNeuve('sejour', 'Morges'), montant: 3.5, montantEnfant: 1.75, exonereAvant: 6, reduitAvant: 16 };
  const chambre = { ...taxeNeuve('autre'), unite: 'chambre_nuit', montant: 2 };
  const taux = { ...taxeNeuve('autre'), unite: 'pourcent', montant: 3 };
  assert.deepEqual(apercuTaxes([sejour, chambre, taux], { nuits: 3, adultes: 2, enfants: 1, prixNuit: 180 }).lignes.map((l) => l.montant), [26.25, 6, 16.2]);
  assert.equal(apercuTaxes([sejour, { ...taxeNeuve('autre') }], { nuits: 1 }).total, null);
  assert.equal(apercuTaxes([{ ...sejour, montantEnfant: null }], { nuits: 1, enfants: 1 }).total, null);
  const f = changerVolet(null, 'CH', { taxes: [sejour, chambre] });
  const r = reportHotel(f, 'CH', { commune: 'Morges', taxeSejourAdulte: 3.5, taxeSejourEnfant: 0, ageEnfantExonere: 6, ageEnfantReduit: 16, taxeHebergement: 0, tvaTaux: 3.8 });
  assert.deepEqual(r.ecarts, [{ cle: 'taxe_sejour_enfant', avant: 0, apres: 1.75 }]);
  assert.deepEqual(r.ailleurs.map((t) => t.id), [chambre.id]);
  assert.ok(!('tva_taux' in r.valeurs), 'un statut à vérifier ne reporte aucun taux');
});
