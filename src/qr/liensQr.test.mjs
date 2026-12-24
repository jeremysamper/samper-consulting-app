// Lancer : node --test src/qr/liensQr.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adresseMenuMaison, etatLien, lireDestination, messageRefus, motValide, peutCreerQr, peutModifierQr, resumeHistorique, resumePassages,
  typeCible, versMot,
  adresseCarteDeCible, cartesInteractives, carteDuLien, urlCarteInteractive,
} from './liensQr.js';
import { tranchesCarte } from '../modules/statistiques/carteInteractive.js';

test('droits : miroir de la base', () => {
  assert.equal(peutModifierQr('consultant'), true);
  assert.equal(peutModifierQr('patron'), true);
  for (const r of ['resp_cuisine', 'cuisinier', 'hote', 'serveur', 'praticien_spa', undefined]) assert.equal(peutModifierQr(r), false);
  assert.equal(peutCreerQr('consultant'), true);
  assert.equal(peutCreerQr('patron'), false);
});

test('destination acceptée : https, domaine rendu, forme de la base', () => {
  assert.deepEqual(lireDestination(' https://woodlandvillage.ch/woodlandvillage-restaurant/ '),
    { href: 'https://woodlandvillage.ch/woodlandvillage-restaurant/', domaine: 'woodlandvillage.ch' });
  assert.equal(lireDestination('HTTPS://Woodlandvillage.CH').href, 'https://woodlandvillage.ch/');
  assert.equal(lireDestination('https://exemple.ch/carte-été').href, 'https://exemple.ch/carte-%C3%A9t%C3%A9');
  assert.equal(lireDestination('https://café.ch/').domaine, 'xn--caf-dma.ch');
  assert.equal(lireDestination('https://exemple.ch:8443/a?b=1#c').href, 'https://exemple.ch:8443/a?b=1#c');
});

test('destination refusée : http, espace, identifiant, longueur, vide', () => {
  for (const mauvaise of ['', 'http://exemple.ch/', 'exemple.ch', 'https://exemple.ch/a b', 'https://moi@exemple.ch/',
    'https://moi:pw@exemple.ch/', `https://exemple.ch/${'a'.repeat(490)}`, 'https://', 'javascript:alert(1)', 'https://exe_mple.ch/']) {
    assert.ok(lireDestination(mauvaise).erreur, mauvaise);
  }
  assert.match(lireDestination('http://exemple.ch/').erreur, /https/);
});

test('mot proposé depuis un nom', () => {
  assert.equal(versMot('Woodland Village'), 'woodland-village');
  assert.equal(versMot('  Le Rucher d’Ayent  '), 'le-rucher-d-ayent');
  assert.equal(motValide(versMot('Réservation')), true);
  assert.equal(motValide('ab'), false);
});

test('messages de refus de la base', () => {
  assert.match(messageRefus({ code: '23514' }), /https/);
  assert.match(messageRefus({ code: '23505' }), /déjà pris/);
  assert.match(messageRefus({ code: '42501' }), /Votre profil ne vous permet pas/);
  assert.match(messageRefus(null), /connexion/);
});

test('historique lisible', () => {
  assert.equal(resumeHistorique({ action: 'creation', apres: { cible_url: 'https://a.ch/x' } }), 'Lien créé vers a.ch');
  assert.equal(resumeHistorique({ action: 'modification', avant: { cible_url: 'https://a.ch/', nom: 'Carte', actif: true }, apres: { cible_url: 'https://b.ch/', nom: 'Carte', actif: true } }),
    'Destination : a.ch vers b.ch');
  assert.equal(resumeHistorique({ action: 'modification', avant: { cible_url: 'https://a.ch/', nom: 'Carte', actif: true }, apres: { cible_url: 'https://a.ch/', nom: 'Carte', actif: false } }),
    'Le lien a été désactivé.');
});

test('passages : tranches, total et part de chaque lien', () => {
  const liens = [{ id: 'c', nom: 'Carte' }, { id: 'r', nom: 'Réservation' }];
  const bornes = { debut: '2026-12-10', fin: '2026-12-16', pas: 'jour' };
  const r = resumePassages([
    { lien_id: 'c', jour: '2026-12-15', source: 'qr', nombre: 6 },
    { lien_id: 'r', jour: '2026-12-16', source: 'qr', nombre: 2 },
    { lien_id: 'r', jour: '2026-12-01', source: 'qr', nombre: 99 },
  ], liens, bornes, tranchesCarte(bornes));
  assert.equal(r.total, 8);
  assert.equal(r.tranches.length, 7);
  assert.equal(r.tranches.find((t) => t.cle === '2026-12-15').passages, 6);
  assert.deepEqual(r.liens.map((l) => [l.nom, l.passages, l.part]), [['Carte', 6, 0.75], ['Réservation', 2, 0.25]]);
  const semaines = { debut: '2026-11-17', fin: '2026-12-16', pas: 'semaine' };
  const s = resumePassages([{ lien_id: 'c', jour: '2026-12-16', nombre: 3 }], liens, semaines, tranchesCarte(semaines));
  assert.equal(s.tranches.find((t) => t.cle === '2026-12-14').passages, 3);
  const vide = resumePassages([], liens, bornes, tranchesCarte(bornes));
  assert.equal(vide.total, 0);
  assert.equal(vide.liens[0].part, null);
});

test('état d’un lien : désactivé l’emporte sur la maintenance', () => {
  assert.equal(etatLien({ actif: true, maintenance: false }), 'actif');
  assert.equal(etatLien({ actif: true }), 'actif');
  assert.equal(etatLien({ actif: true, maintenance: true }), 'maintenance');
  assert.equal(etatLien({ actif: false, maintenance: true }), 'desactive');
  assert.equal(etatLien({ actif: false }), 'desactive');
});

test('historique de la maintenance, lignes anciennes sans la clé', () => {
  const base = { cible_url: 'https://a.ch/', nom: 'Carte', actif: true };
  assert.equal(resumeHistorique({ action: 'modification', avant: { ...base, maintenance: false }, apres: { ...base, maintenance: true } }), 'Mise en maintenance');
  assert.equal(resumeHistorique({ action: 'modification', avant: { ...base, maintenance: true }, apres: { ...base, maintenance: false } }), 'Fin de la maintenance');
  assert.equal(resumeHistorique({ action: 'modification', avant: { ...base }, apres: { ...base, cible_url: 'https://b.ch/' } }), 'Destination : a.ch vers b.ch');
  assert.equal(resumeHistorique({ action: 'modification', avant: { ...base }, apres: { ...base, maintenance: false } }), 'Modification');
});

test('lot 3 (D-6) : destination vers la carte digitale dans l’historique', () => {
  const avant = { nom: 'Carte', type_cible: 'url', cible_url: 'https://woodlandvillage.ch/', actif: true };
  const apres = { nom: 'Carte', type_cible: 'carte_digitale', cible_url: null, actif: true };
  assert.equal(resumeHistorique({ action: 'modification', avant, apres }), 'Destination : woodlandvillage.ch vers la carte digitale');
  assert.equal(resumeHistorique({ action: 'modification', avant: apres, apres: avant }), 'Destination : la carte digitale vers woodlandvillage.ch');
  assert.equal(resumeHistorique({ action: 'creation', apres }), 'Lien créé vers la carte digitale');
  // Une ligne d'avant le lot 3 n'a pas de type : elle vaut url.
  assert.equal(typeCible({ cible_url: 'https://x.ch/' }), 'url');
  assert.equal(resumeHistorique({ action: 'modification', avant: { ...avant, type_cible: undefined }, apres: avant }), 'Modification');
  assert.equal(adresseMenuMaison('woodland'), 'https://jouanet.com/menu/woodland');
});

test('carte interactive : une carte par groupe, la version française en tête', () => {
  const cartes = cartesInteractives([
    { id: '1', nom: 'Winter Menu 2026', adresse: 'hiver-en', statut: 'brouillon', langue: 'en', groupe: 'g' },
    { id: '2', nom: 'Carte hivernale 2026', adresse: 'hiver', statut: 'publiee', langue: 'fr', groupe: 'g' },
    { id: '3', nom: 'Menu de midi', adresse: 'midi', statut: 'brouillon', langue: null, groupe: null },
    { id: '4', nom: 'Sans adresse', adresse: null, statut: 'brouillon', langue: 'fr', groupe: null },
  ]);
  assert.deepEqual(cartes, [
    { adresse: 'hiver', nom: 'Carte hivernale 2026', enLigne: true, langues: 2, adresses: ['hiver-en', 'hiver'] },
    { adresse: 'midi', nom: 'Menu de midi', enLigne: false, langues: 1, adresses: ['midi'] },
  ]);
  assert.equal(urlCarteInteractive('hiver'), 'https://jouanet.com/carte/hiver');
  assert.equal(adresseCarteDeCible('https://jouanet.com/carte/hiver'), 'hiver');
  assert.equal(adresseCarteDeCible('https://woodlandvillage.ch/carte/hiver'), null);
  assert.equal(carteDuLien({ type_cible: 'url', cible_url: 'https://jouanet.com/carte/hiver-en' }, cartes)?.nom, 'Carte hivernale 2026');
  assert.equal(carteDuLien({ type_cible: 'carte_digitale', cible_url: 'https://jouanet.com/carte/hiver' }, cartes), null);
  assert.equal(carteDuLien({ type_cible: 'url', cible_url: 'https://jouanet.com/carte/inconnue' }, cartes), null);
});

test('historique : une carte interactive se dit par son adresse', () => {
  const base = { nom: 'Carte', type_cible: 'url', actif: true };
  assert.equal(resumeHistorique({ action: 'modification', avant: { ...base, cible_url: 'https://woodlandvillage.ch/' }, apres: { ...base, cible_url: 'https://jouanet.com/carte/hiver' } }),
    'Destination : woodlandvillage.ch vers la carte interactive hiver');
});
