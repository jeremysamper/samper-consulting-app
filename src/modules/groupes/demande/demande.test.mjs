import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attendAujourdhui, commeAvant, conclure, contactDe, contactDuGroupe, dejaConnue, depuisBase, estFixe, estVide, fusionner, jourChoisi, langueNotee, manques, memeClient, menuDuChoix, nouvelleDemande, poser,
  pourLaBrigade, rassembler, repondre, suiteEnVigueur, suiteProposee, texteBrigade, trierDemandes, versBase, versDevis, versGroupes,
} from './demande.js';
import { etatDuJour, optionValable } from './disponibilite.js';
import { lireDemande } from './lireDemande.js';
import { civilite, dateEnToutesLettres, ecrireEmail, ecrireSms, heureEnClair } from './messages.js';
import { aussiNote, QUESTIONS, questionsPour, questionsRestantes, reponseA, reponsesMaison, SUJETS_MAISON, typeDe } from './questions.js';

const AUJ = '2026-12-23';
const lue = (note, avant = nouvelleDemande({ id: 'd1' })) => fusionner({ ...avant, note }, lireDemande(note, { aujourdhui: AUJ }));

test('un menu dit se choisit parmi ceux de la maison, sinon la brigade le lit', () => {
  const menus = [{ numero: 1, prixPax: 72 }, { numero: 2, prixPax: 98 }, { numero: 3, prixPax: 98 }];
  assert.deepEqual([{ numero: 2 }, { prix: 72 }, { prix: 98 }, { numero: 9 }, null].map((x) => menuDuChoix(x, menus)), [2, 1, null, null, null]);
  const d = { ...nouvelleDemande({ id: 'x' }), nom: 'Mme Rey', menuDit: { numero: 9 } };
  assert.equal(pourLaBrigade(d), 'Menu 9');
  assert.equal(pourLaBrigade({ ...d, menuNumero: 9 }), '');
});

test('la société et la personne : on écrit à la personne', () => {
  assert.deepEqual(civilite('Société de tir de Fully, Mme Rey'), { genre: 'f', nom: 'Rey' });
  assert.deepEqual(civilite('Commune de Sion'), { genre: '', nom: '' });
});

test('pas de SMS pour un numéro fixe', () => {
  ['027 000 45 10', '0270004510', '+41 27 000 45 10', '+41 (0)22 555 12 34', '0041 21 555 12 34', '061 555 12 34'].forEach((n) => assert.equal(estFixe(n), true, n));
  ['079 123 45 67', '0791234567', '+41 78 555 12 34', '06 12 34 56 78', '0612345678', '+33 6 12 34 56 78', '+49 170 555 12 34', '+39 347 555 1234', '', null].forEach((n) => assert.equal(estFixe(n), false, String(n)));
});

test('la note remplit les cases, et les vide quand on l’efface', () => {
  const d = lue('mariage 12 juin 80 personnes');
  assert.equal(d.type, 'mariage');
  assert.equal(d.nbMax, 80);
  assert.deepEqual(d.dates.map((x) => x.date), ['2027-06-12']);
  const e = lue('mariage', d);
  assert.equal(e.nbMax, null);
  assert.deepEqual(e.dates, []);
});

test('une case remplie à la main n’est plus jamais réécrite', () => {
  let d = lue('mariage 12 juin 80 personnes');
  d = poser(d, { nbMin: 90, nbMax: 90 });
  d = lue('mariage 12 juin 80 personnes, Mme Dupont', d);
  assert.equal(d.nbMax, 90);
  assert.equal(d.nom, 'Mme Dupont');
  // Les cases qui vont ensemble : la date tenue tient la période.
  d = poser(d, { dates: [{ date: '2027-07-03', fin: null, jourDit: null }] });
  assert.equal(lue('un samedi de juin', d).periode, null);
});

test('le jour touché au calendrier vaut tant que la note n’en dit pas un autre', () => {
  const d = nouvelleDemande({ id: 'd', date: '2027-06-12' });
  assert.deepEqual(lue('80 personnes', d).dates.map((x) => x.date), ['2027-06-12']);
  assert.deepEqual(lue('80 personnes le 19 juin', d).dates.map((x) => x.date), ['2027-06-19']);
  assert.equal(estVide(d), true);
  assert.equal(estVide(lue('80 personnes', d)), false);
});

test('ce qui manque avant de créer le groupe', () => {
  assert.deepEqual(manques(lue('')), ['date', 'nombre', 'nom']);
  assert.deepEqual(manques(lue('le 12 ou le 19 juin, 80 personnes, Mme Rey')), ['choix']);
  assert.deepEqual(manques(lue('le 12 juin, 80 personnes, Mme Rey')), []);
});

test('la suite proposée, et son échéance', () => {
  const suite = (note, etat) => suiteEnVigueur(lue(note), { etat, aujourdhui: AUJ });
  assert.deepEqual(suite('mariage 12 juin 80 personnes Mme Rey'), { suite: 'option', rdv: false, date: '2026-12-30', heure: '' });
  assert.equal(suite('anniversaire 12 juin 30 personnes Mme Rey').suite, 'confirmee');
  assert.equal(suite('30 personnes Mme Rey').suite, 'a_rappeler');
  assert.equal(suite('anniversaire 12 juin 30 personnes Mme Rey', 'complet').suite, 'a_rappeler');
  assert.equal(suite('anniversaire 12 juin 30 personnes Mme Rey', 'option').suite, 'option');
  assert.deepEqual(suite('groupe de 30 le 12 juin, rappeler lundi à 14h'), { suite: 'a_rappeler', rdv: false, date: '2026-12-28', heure: '14:00' });
  assert.equal(suite("mariage 12 juin, option jusqu'au 15 janvier").date, '2027-01-15');
  // Une option ne dépasse pas la veille du repas.
  assert.equal(suite('séminaire le 27 décembre, 12 personnes').date, '2026-12-26');
  // Le choix de la main l'emporte.
  assert.equal(suiteEnVigueur({ ...lue('mariage 12 juin'), suite: 'confirmee' }, { aujourdhui: AUJ }).suite, 'confirmee');
  assert.equal(suiteProposee(lue('')), 'a_rappeler');
});

test('ce que la brigade lira : clair, sans doublon, jamais un prix', () => {
  const texte = pourLaBrigade(lue('mariage 12 juin, entre 80 et 100 personnes, Mme Dupont, gâteau apporté, DJ, terrasse si beau temps, budget 90 francs par personne'));
  assert.equal(texte, 'Entre 80 et 100 personnes annoncées\nGâteau : apporté\nMusique : DJ\nTerrasse si beau temps');
  const surprise = pourLaBrigade(lue("50 ans de Paul, c'est une surprise, 40 personnes le 6 mars"));
  assert.equal(surprise, "C’est une surprise. Gardez le secret jusqu’à l’arrivée.\n50 ans de Paul");
  // Le mot « surprise » jeté dans la note, et un âge que personne ne nomme.
  assert.equal(pourLaBrigade(lue('anniversaire 70 ans, surprise, 25 personnes le 6 mars')), "C’est une surprise. Gardez le secret jusqu’à l’arrivée.\nPour ses 70 ans");
  assert.equal(pourLaBrigade(lue('car de 48 touristes, 11h45, départ impératif 13h30, le 4 mai')), 'Transport : en car\nDépart impératif 13h30');
  const seminaire = repondre(lue('séminaire 25 personnes, projecteur, 12 chambres'), 'facture', ['Raiffeisen, Sion']);
  assert.equal(pourLaBrigade(seminaire), 'Matériel : projecteur\nChambres : 12');
});

test('vers le groupe : le haut de la fourchette, un contact lisible, un groupe par jour', () => {
  const d = lue('séminaire Raiffeisen du 12 au 14 avril, 20 à 25 personnes dont 3 végétariens, 079 123 45 67, a.rey@raiffeisen.ch');
  const g = versGroupes(d);
  assert.equal(g.length, 3);
  assert.deepEqual(g.map((x) => x.groupe.dateEvenement), ['2027-04-12', '2027-04-13', '2027-04-14']);
  assert.equal(g[0].groupe.nbPax, 25);
  assert.equal(g[0].groupe.contact, '079 123 45 67, a.rey@raiffeisen.ch');
  assert.deepEqual(g[0].convives, { nbEnfants: null, nbVegetariens: 3 });
  assert.equal(g[1].groupe.commentaires, 'Jour 2 sur 3\nEntre 20 et 25 personnes annoncées');
  // Tant que le client hésite entre deux dates, aucun groupe.
  assert.deepEqual(versGroupes(lue('groupe le 12 ou le 19 juin, 20 personnes')), []);
  // Le texte relu à l'écran l'emporte, même vidé.
  assert.equal(versGroupes({ ...lue('groupe le 12 juin, 20 personnes, terrasse'), brigade: '' })[0].groupe.commentaires, '');
});

test('vers un devis', () => {
  const v = versDevis(lue('mariage 12 juin 80 personnes dont 6 enfants, Mme Dupont 079 123 45 67'), 'g1');
  assert.equal(v.groupeEvenementId, 'g1');
  assert.deepEqual(v.convives, { adultes: 74, enfants: 6, vegetariens: null });
  assert.equal(v.clientTelephone, '079 123 45 67');
  assert.equal(versDevis(lue('')).nbPax, null);
});

test('le même client : numéro, adresse, sinon le nom', () => {
  const d = lue('Mme Dupont 079 123 45 67');
  assert.equal(memeClient(d, { nom: 'Autre', telephone: '+41 79 123 45 67' }), 'fort');
  assert.equal(memeClient(d, { nom: 'dupont', telephone: '' }), 'nom');
  assert.equal(memeClient(d, { nom: 'Rey', telephone: '079 000 00 00' }), '');
  assert.equal(memeClient(lue(''), { nom: '', telephone: '', email: '' }), '');
  assert.deepEqual(contactDuGroupe({ nom: 'Rey', contact: 'Julie 079 123 45 67, julie@rey.ch' }), { nom: 'Rey', telephone: '079 123 45 67', email: 'julie@rey.ch' });
  assert.equal(contactDe(d), '079 123 45 67');
});

test('un doublon se voit avant de confirmer', () => {
  const d = lue('mariage 12 juin 80 personnes, Mme Dupont 079 123 45 67');
  const groupe = { id: 'g', nom: 'Dupont', contact: '', typeGroupe: 'mariage', dateEvenement: '2027-06-12' };
  assert.equal(dejaConnue(d, { groupes: [groupe], aujourdhui: AUJ }).genre, 'groupe');
  assert.equal(dejaConnue(d, { groupes: [{ ...groupe, annule: true }], aujourdhui: AUJ }), null);
  assert.equal(dejaConnue(d, { groupes: [{ ...groupe, typeGroupe: 'groupe', dateEvenement: '2027-09-01' }], aujourdhui: AUJ }), null);
  const autre = { ...lue('anniversaire 079 123 45 67'), id: 'd2' };
  assert.equal(dejaConnue(d, { demandes: [autre], aujourdhui: AUJ }).demande.id, 'd2');
  // Classée sans suite, elle ne revient que faute de mieux.
  const classee = { ...autre, statut: 'perdue', motif: 'Trop cher' };
  assert.equal(dejaConnue(d, { demandes: [classee], aujourdhui: AUJ }).demande.id, 'd2');
  assert.equal(dejaConnue(d, { groupes: [groupe], demandes: [classee], aujourdhui: AUJ }).genre, 'groupe');
  assert.equal(dejaConnue(d, { demandes: [{ ...classee, motif: 'Doublon' }], aujourdhui: AUJ }), null);
  // Le groupe que cette demande a créé n'est pas un doublon d'elle-même.
  assert.equal(dejaConnue({ ...d, groupeIds: ['g'] }, { groupes: [groupe], aujourdhui: AUJ }), null);
});

test('une demande rouverte garde ses dates, seul ce qui change se relit', () => {
  const lundi = lireDemande('mariage samedi, 80 personnes', { aujourdhui: '2026-12-21' });
  const d = fusionner({ ...nouvelleDemande({ id: 'd1' }), note: 'mariage samedi, 80 personnes' }, lundi);
  assert.equal(d.dates[0].date, '2026-12-26');
  // Jeudi 31, un collègue la complète : « samedi » reste celui de lundi.
  const relue = (t) => lireDemande(t, { aujourdhui: '2026-12-31' });
  const suite = fusionner(d, relue('mariage samedi, 95 personnes, Mme Dupont'), relue('mariage samedi, 80 personnes'));
  assert.equal(suite.dates[0].date, '2026-12-26');
  assert.equal(suite.nbMax, 95);
  assert.equal(suite.nom, 'Mme Dupont');
});

test('la date lui était gardée : il rappelle pour dire oui', () => {
  const d = lue('mariage 12 juin 80 personnes, Mme Dupont 079 123 45 67, rappeler demain');
  assert.equal(suiteProposee(d, 'libre'), 'a_rappeler');
  assert.equal(suiteProposee(conclure(d, { statut: 'a_rappeler' }), 'libre'), 'option');
  assert.equal(suiteProposee(conclure(d, { statut: 'option' }), 'libre'), 'confirmee');
  assert.equal(suiteProposee(conclure(d, { statut: 'option' }), 'complet'), 'a_rappeler');
});

test('ils viennent visiter : un rendez-vous, et la date reste gardée jusque-là', () => {
  const d = lue('mariage le 12 juin, 80 personnes, Mme Dupont 079 123 45 67, ils viennent visiter samedi à 10h');
  assert.deepEqual(suiteEnVigueur(d, { etat: 'libre', aujourdhui: AUJ }), { suite: 'a_rappeler', rdv: true, date: '2026-12-26', heure: '10:00' });
  const notee = conclure(d, { statut: 'a_rappeler', rdv: true, echeanceDate: '2026-12-26', echeanceHeure: '10:00' });
  assert.equal(optionValable(notee, '2026-12-26'), true);
  assert.equal(optionValable(notee, '2026-12-27'), false);
  assert.equal(etatDuJour({ date: '2027-06-12', aujourdhui: AUJ, options: [notee] }).etat, 'option');
  // Un simple rappel ne garde rien.
  assert.equal(optionValable({ ...notee, rdv: false }, '2026-12-24'), false);
  // Le jour venu, ou s'il rappelle avant : c'est pour dire oui.
  assert.equal(suiteProposee(notee, 'libre'), 'confirmee');
  assert.equal(depuisBase({ ...versBase(notee, 'etab'), created_at: null, updated_at: null }).rdv, true);
});

test('ce que la note dit d’un rappel sert une fois, ce qu’on y ajoute ensuite compte', () => {
  const premiere = 'mariage le 12 juin, 80 personnes, Mme Dupont, rappeler demain';
  const d = conclure(lue(premiere), { statut: 'a_rappeler', echeanceDate: '2026-12-24' });
  const relue = (t) => lireDemande(t, { aujourdhui: '2026-12-24', faits: d.faits });
  // Rouverte le lendemain, complétée d'une allergie : le vieux « demain » ne revient pas.
  const suite = `${premiere}, une allergie aux noix`;
  const e = fusionner({ ...d, note: suite }, relue(suite), relue(premiere));
  assert.equal(suiteEnVigueur(e, { etat: 'libre', aujourdhui: '2026-12-24' }).suite, 'option');
  // « Elle vient visiter le 9 janvier à 10h » : un rendez-vous.
  const visite = `${premiere}, elle vient visiter le 9 janvier à 10h`;
  const f = fusionner({ ...d, note: visite }, relue(visite), relue(premiere));
  assert.deepEqual(suiteEnVigueur(f, { etat: 'libre', aujourdhui: '2026-12-24' }), { suite: 'a_rappeler', rdv: true, date: '2027-01-09', heure: '10:00' });
  // Le même mot, redit : un nouveau rappel.
  const redite = `${premiere}, pas là, rappeler demain`;
  assert.equal(suiteEnVigueur(fusionner({ ...d, note: redite }, relue(redite), relue(premiere)), { etat: 'libre', aujourdhui: '2026-12-24' }).date, '2026-12-25');
  // Un délai de plus après le premier.
  const gardee = conclure(lue("mariage le 12 juin, option jusqu'au 5 janvier"), { statut: 'option', echeanceDate: '2027-01-05' });
  const plusTard = "mariage le 12 juin, option jusqu'au 5 janvier, finalement jusqu'au 20 janvier";
  const g = fusionner({ ...gardee, note: plusTard }, lireDemande(plusTard, { aujourdhui: AUJ, faits: gardee.faits }), lireDemande(gardee.note, { aujourdhui: AUJ, faits: gardee.faits }));
  assert.deepEqual(suiteEnVigueur(g, { etat: 'libre', aujourdhui: AUJ }), { suite: 'option', rdv: false, date: '2027-01-20', heure: '' });
  // Un rappel lu il y a trois jours et jamais noté se propose pour aujourd'hui.
  assert.equal(suiteEnVigueur(lue('mariage, rappeler demain'), { aujourdhui: '2026-12-27' }).date, '2026-12-27');
});

test('un nombre sans type : un groupe, sans l’écrire à la place du client', () => {
  assert.equal(typeDe(lue('30 personnes le 12 juin')), 'groupe');
  assert.equal(lue('30 personnes le 12 juin').type, '');
  assert.equal(typeDe(lue('le 12 juin')), '');
});

test('ce que la note dit se voit toujours, même hors des questions de son type', () => {
  const vu = (note) => aussiNote(lue(note)).map((q) => q.id);
  assert.deepEqual(vu('mariage le 12 juin 80 personnes, gâteau apporté, une allergie aux noix, DJ'), ['regimes', 'gateau', 'musique']);
  assert.deepEqual(vu('séminaire 18 personnes dès 8h30 jusqu\'à 17h, 12 chambres, budget 80 francs par personne'), ['fin', 'chambres', 'budget']);
  assert.ok(vu('repas de famille 20 personnes le 6 mars, c\'est une surprise').includes('surprise'));
  assert.ok(vu('enterrement vendredi, 60 personnes, budget 45 francs').includes('budget'));
  // Corrigé à la main : la réponse se lit à sa place, parmi les questions.
  assert.deepEqual(aussiNote(poser(lue('mariage 80 personnes, 12 chambres'), { chambres: 10 })).map((q) => q.id), []);
  // L'heure de fin d'un séminaire arrive jusqu'à la brigade.
  assert.match(pourLaBrigade(lue('séminaire 18 personnes dès 8h30 jusqu\'à 17h')), /^Fin : 17 h$/m);
});

test('une question du client n’est pas une réponse', () => {
  const d = lue('mariage 80 personnes, cocktail dehors, elle demande si on peut amener son gâteau. Y a-t-il un DJ ?');
  assert.deepEqual(d.lues, { moments: ['Apéritif'] });
  assert.equal(pourLaBrigade(d), 'Déroulé : apéritif\nCocktail dehors');
  assert.equal(pourLaBrigade(lue('mariage 80 personnes, gâteau apporté, avec un DJ')), 'Gâteau : apporté\nMusique : DJ');
});

test('des places manquent : on ne propose pas de confirmer', () => {
  const d = lue('repas de groupe le 12 juin, 45 personnes, M. Rey');
  assert.equal(suiteProposee(d, 'libre'), 'confirmee');
  assert.equal(suiteProposee(d, 'juste'), 'option');
});

test('comme l’an dernier : seulement les cases vides', () => {
  const ancien = { nom: 'Raiffeisen', typeGroupe: 'seminaire', contact: '027 111 22 33', allergenesIds: ['gluten'], allergiesNote: '1 sans gluten', menuNumero: 2, dateEvenement: '2026-04-12', nbPax: 30 };
  const d = commeAvant(lue('25 personnes, 079 123 45 67'), ancien);
  assert.equal(d.type, 'seminaire');
  assert.equal(d.telephone, '079 123 45 67');
  assert.equal(d.nbMax, 25);
  assert.equal(d.menuNumero, 2);
  assert.deepEqual(d.allergenesIds, ['gluten']);
  assert.deepEqual(d.dates, []);
});

test('aller et retour par la base', () => {
  const d = { ...repondre(lue('mariage le 12 ou le 19 juin, Mme Dupont 079 123 45 67'), 'pluie', ['Sous une tente']), statut: 'option', echeanceDate: '2026-12-30' };
  const ligne = versBase(d, 'etab');
  assert.equal(ligne.date_debut, '2027-06-12');
  assert.equal(ligne.date_fin, '2027-06-19');
  assert.equal(ligne.client_nom, 'Mme Dupont');
  assert.ok(!('nom' in ligne.contenu) && !('telephone' in ligne.contenu));
  const retour = depuisBase({ ...ligne, created_at: null, updated_at: null });
  assert.deepEqual({ ...retour, creeLe: null, majLe: null }, d);
  // Une ligne abîmée ne casse pas l'écran.
  assert.deepEqual(depuisBase({ id: 'x', statut: '?', contenu: { dates: 'demain', mains: 3 } }).dates, []);
  assert.equal(depuisBase({ id: 'x', statut: '?', contenu: null }).statut, 'en_cours');
  assert.equal(depuisBase(null), null);
});

test('la copie de l’appareil passe avant celle du serveur tant qu’elle n’est pas partie', () => {
  const r = rassembler([{ id: 'a', nom: 'serveur' }, { id: 'b', nom: 'b' }], [{ id: 'a', nom: 'appareil' }, { id: 'c', nom: 'c' }]);
  assert.deepEqual(r.map((d) => [d.id, d.nom, Boolean(d.enAttente)]), [['a', 'appareil', true], ['b', 'b', false], ['c', 'c', true]]);
});

test('l’accueil : ce qui attend aujourd’hui d’abord', () => {
  const d = (id, statut, echeanceDate, echeanceHeure = '') => ({ ...nouvelleDemande({ id }), statut, echeanceDate, echeanceHeure });
  const liste = [d('plus-tard', 'option', '2026-12-30'), d('commencee', 'en_cours', null), d('midi', 'a_rappeler', AUJ, '12:00'), d('retard', 'option', '2026-12-20'), d('matin', 'a_rappeler', AUJ, '09:00'), d('finie', 'confirmee', AUJ), d('perdue', 'perdue', AUJ)];
  assert.deepEqual(trierDemandes(liste, AUJ).map((x) => x.id), ['retard', 'matin', 'midi', 'commencee', 'plus-tard']);
  assert.deepEqual(liste.filter((x) => attendAujourdhui(x, AUJ)).map((x) => x.id), ['commencee', 'midi', 'retard', 'matin']);
});

// ── Questions ──────────────────────────────────────────────────────────────
test('chaque question existe dans les quatre langues, et chaque type a les siennes', () => {
  QUESTIONS.forEach((q) => ['fr', 'en', 'de', 'it', 'sujet'].forEach((l) => assert.ok(q[l], `${q.id} ${l}`)));
  ['mariage', 'anniversaire', 'seminaire', 'groupe', 'apero_dinatoire'].forEach((type) => assert.ok(questionsPour({ type, occasion: '' }).length >= 5, type));
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
  assert.equal(new Set(SUJETS_MAISON.map((s) => s.id)).size, SUJETS_MAISON.length);
});

test('un repas de deuil ne parle ni de budget ni d’additions séparées', () => {
  const ids = questionsPour(lue('enterrement vendredi, 60 personnes, famille Bonvin')).map((q) => q.id);
  assert.ok(!ids.includes('budget') && !ids.includes('addition') && !ids.includes('trajet'));
});

test('une question répondue par la note ou d’un toucher ne se pose plus', () => {
  let d = lue('mariage 12 juin, gâteau apporté, un enfant allergique au gluten');
  let restantes = questionsRestantes(d).map((q) => q.id);
  assert.ok(!restantes.includes('gateau') && !restantes.includes('regimes'));
  assert.ok(restantes.includes('pluie'));
  d = repondre(d, 'pluie', ["À l'intérieur"]);
  restantes = questionsRestantes(d).map((q) => q.id);
  assert.ok(!restantes.includes('pluie'));
  // Décocher à la main l'emporte sur la note.
  assert.ok(questionsRestantes(repondre(d, 'gateau', [])).map((q) => q.id).includes('gateau'));
});

test('les réponses de la maison : celles qu’il demande passent devant', () => {
  const maison = { acompte: '30 % à la réservation.', parking: '30 places gratuites.', chiens: '  ' };
  assert.deepEqual(reponsesMaison(maison, ['Y a-t-il un parking']).map((r) => [r.id, r.demande]), [['parking', true], ['acompte', false]]);
  assert.equal(reponseA('Do you have parking', maison), '30 places gratuites.');
  assert.equal(reponseA('Dürfen wir unseren Hund mitbringen', maison), null);
});

// ── Messages ───────────────────────────────────────────────────────────────
test('dates et heures dans la langue du client', () => {
  assert.equal(dateEnToutesLettres('2027-06-12', 'fr'), 'samedi 12 juin 2027');
  assert.equal(dateEnToutesLettres('2027-05-01', 'fr'), 'samedi 1er mai 2027');
  assert.match(dateEnToutesLettres('2027-06-12', 'en'), /^Saturday,? 12 June 2027$/);
  assert.match(dateEnToutesLettres('2027-06-12', 'de'), /^Samstag, 12\. Juni 2027$/);
  assert.equal(heureEnClair('19:30', 'fr'), '19 h 30');
  assert.equal(heureEnClair('19:00', 'fr'), '19 h');
  assert.equal(heureEnClair('19:00', 'de'), '19.00 Uhr');
});

test('on salue par le titre, jamais par une devinette', () => {
  assert.deepEqual(civilite('Mme Dupont'), { genre: 'f', nom: 'Dupont' });
  assert.deepEqual(civilite('Herr Müller'), { genre: 'm', nom: 'Müller' });
  assert.deepEqual(civilite('Julie Dupont'), { genre: '', nom: '' });
  assert.deepEqual(civilite('Monsieur et Madame Rey'), { genre: '', nom: '' });
  assert.deepEqual(civilite('Raiffeisen'), { genre: '', nom: '' });
});

test('l’e-mail : ce qui est noté, la suite, ses questions, les nôtres', () => {
  const d = lue('Mariage le 12 juin 2027 à 16h30, 80 personnes dont 6 enfants. Avez-vous un parking ? Peut-on danser ? Mme Dupont 079 123 45 67');
  const m = ecrireEmail(d, { suite: 'option', echeanceDate: '2026-12-30', maison: { parking: '30 places gratuites.' }, etablissementNom: 'Le Rucher' });
  assert.equal(m.sujet, 'Mariage, samedi 12 juin 2027');
  assert.match(m.corps, /^Bonjour Madame Dupont,/);
  assert.match(m.corps, /Samedi 12 juin 2027, à 16 h 30\n80 personnes, dont 6 enfants/);
  assert.match(m.corps, /jusqu’au 30 décembre/);
  assert.match(m.corps, /Avez-vous un parking \? 30 places gratuites\./);
  assert.match(m.corps, /Peut-on danser \? \[à compléter\]/);
  assert.match(m.corps, /\n1\. Que prévoyez-vous chez nous[^\n]+\n2\. La cérémonie a-t-elle lieu sur place \?/);
  assert.match(m.corps, /Le Rucher$/);
  assert.ok(!/budget/i.test(m.corps));
  // Un rendez-vous : le jour, l'heure, et les questions se posent sur place.
  const visite = ecrireEmail(d, { suite: 'rdv', echeanceDate: '2027-01-09', echeanceHeure: '10:00', maison: {}, etablissementNom: '' }).corps;
  assert.match(visite, /Nous nous réjouissons de vous rencontrer le samedi 9 janvier à 10 h\./);
  assert.ok(!/nous manque/.test(visite));
  // Dates refusées : aucune question de plus.
  assert.ok(!/nous manque/.test(ecrireEmail(d, { suite: 'perdue', maison: {}, etablissementNom: '' }).corps));
});

test('une surprise ne s’écrit pas', () => {
  const m = ecrireEmail(lue('anniversaire le 12 juin, 30 personnes'), { suite: 'confirmee', maison: {}, etablissementNom: 'X' });
  assert.ok(!/surprise/i.test(m.corps));
});

test('le SMS tient en quelques phrases, dans sa langue', () => {
  const d = lue('mariage le 12 ou le 19 juin 2027, 80 personnes');
  assert.equal(ecrireSms(d, { suite: 'option', echeanceDate: '2026-12-30', etablissementNom: 'Le Rucher' }),
    'Bonjour, merci pour votre demande : mariage, samedi 12 juin 2027 ou samedi 19 juin 2027, 80 personnes. Nous gardons ces dates pour vous jusqu’au 30 décembre. Il suffit de répondre à ce message pour choisir la vôtre. Le Rucher');
  const de = ecrireSms({ ...lue('Hochzeit 12. Juni 2027, 70 Personen'), langue: 'de' }, { suite: 'confirmee', etablissementNom: 'Le Rucher' });
  assert.equal(de, 'Guten Tag, vielen Dank für Ihre Anfrage: Hochzeit, Samstag, 12. Juni 2027, 70 Personen. Ihre Reservation ist bestätigt. Le Rucher');
  const visite = (langue) => ecrireSms({ ...lue('80 personnes'), langue }, { suite: 'rdv', echeanceDate: '2027-01-09', echeanceHeure: '10:00', etablissementNom: '' }).split('. ')[1];
  assert.match(visite('en'), /^We look forward to meeting you on Saturday,? 9 January at 10:00\.$/);
  assert.equal(visite('it'), 'Saremo lieti di incontrarvi sabato 9 gennaio alle 10:00.');
});

// ── Un groupe déjà confirmé ────────────────────────────────────────────────
test('le client a déjà sa réservation : un message court, sans questions', () => {
  const d = lue('Mariage le 12 juin 2027 à 18h, 45 personnes. Mme Dupont 079 123 45 67');
  const corps = (suite) => ecrireEmail(d, { suite, maison: {}, etablissementNom: 'Le Rucher' });
  assert.equal(corps('groupe').sujet, 'Votre réservation, samedi 12 juin 2027');
  assert.match(corps('groupe').corps, /Voici le récapitulatif de votre réservation :[\s\S]*Dites-nous si quelque chose a changé\./);
  assert.match(corps('change').corps, /Votre réservation est à jour\./);
  assert.match(corps('annulee').corps, /l’annulation de votre réservation :[\s\S]*une autre occasion\./);
  assert.match(corps('reportee').corps, /le report de votre réservation :[\s\S]*la nouvelle date/);
  ['groupe', 'change', 'annulee', 'reportee'].forEach((suite) => {
    ['fr', 'en', 'de', 'it'].forEach((langue) => {
      const m = ecrireEmail({ ...d, langue }, { suite, maison: {}, etablissementNom: 'Le Rucher' });
      const sms = ecrireSms({ ...d, langue }, { suite, etablissementNom: 'Le Rucher' });
      assert.ok(!/\b(?:undefined|null)\b/.test(`${m.sujet} ${m.corps} ${sms}`), `${suite} ${langue}`);
      // Aucune question : la demande est derrière lui.
      assert.ok(!/\n1\. /.test(m.corps), `${suite} ${langue}`);
      assert.match(sms, /Le Rucher$/);
    });
  });
  assert.equal(ecrireSms(d, { suite: 'annulee', etablissementNom: 'Le Rucher' }),
    'Bonjour, votre réservation est annulée : mariage, samedi 12 juin 2027, à 18 h, 45 personnes. Nous serons heureux de vous accueillir à une autre occasion. Le Rucher');
});

test('un autre jour touché au calendrier garde la durée du séjour', () => {
  const trois = lue('séminaire du 9 au 11 février, 18 personnes');
  assert.deepEqual(jourChoisi(trois, '2027-02-16'), { date: '2027-02-16', fin: '2027-02-18', jourDit: null });
  assert.deepEqual(jourChoisi(lue('mariage le 12 juin'), '2027-06-19'), { date: '2027-06-19', fin: null, jourDit: null });
  // La durée dite avant la date.
  assert.equal(jourChoisi(lue('séminaire de trois jours, 18 personnes'), '2027-02-16').fin, '2027-02-18');
});

test('la langue du client se retrouve dans la note de la brigade', () => {
  assert.equal(langueNotee('Langue du client : allemand\nTerrasse'), 'de');
  assert.equal(langueNotee('Terrasse'), '');
  assert.equal(langueNotee(null), '');
});

test('ce que le déroulé ne contient pas reste dans la note de la brigade', () => {
  const m = (titre, heure = '') => ({ id: titre, heure, fin: '', titre, lieu: '', nb: null, plats: '', liens: {} });
  const seminaire = { ...nouvelleDemande({ id: 's' }), type: 'seminaire', lues: { pauses: ["Café d'accueil", 'Le matin'], repas: ['Midi', 'Apéritif'] } };
  assert.equal(texteBrigade({ ...seminaire, deroule: [] }), "Pauses : café d'accueil, le matin\nRepas : midi, apéritif");
  assert.equal(texteBrigade({ ...seminaire, deroule: [m('Repas de midi', '12:00')] }), "Pauses : café d'accueil, le matin\nRepas : apéritif");
  const mariage = lue("Mariage Roux 12 juin 2027, 80 personnes, vin d'honneur");
  assert.match(texteBrigade({ ...mariage, deroule: [m('Repas', '19:00')] }), /apéritif/i);
  assert.doesNotMatch(texteBrigade({ ...mariage, deroule: [m('Apéritif', '17:00'), m('Repas', '19:00')] }), /apéritif/i);
});
