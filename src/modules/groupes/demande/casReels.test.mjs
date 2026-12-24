import test from 'node:test';
import assert from 'node:assert/strict';
import { baseDeLecture, brouillonDe, completerAncienne, corriger, demandeDepuisGroupe, demandeReportee, ecritures, lireDansLeBrouillon, reprendreReporte, reprendreSaisie } from './changement.js';
import { commeAvant, depuisBase, fusionner, lectureDepart, nouvelleDemande, poser, relireLaNote, texteBrigade, versBase, versGroupes } from './demande.js';
import { lireChangement } from './lireChangement.js';
import { lireDemande } from './lireDemande.js';
import { ecrireEmail } from './messages.js';
import { ajouterMoment, nouveauMoment } from '../deroule.js';

// Des notes telles que l'équipe les tape, et ce que la cuisine, la brigade et le
// client doivent en lire.
const AUJ = '2026-12-23';
const M = (heure, titre, id, plus = {}) => ({ id, heure, fin: '', titre, lieu: '', nb: null, plats: '', liens: {}, ...plus });
const enClair = (deroule) => (deroule || []).map((m) => `${m.heure || '?'}${m.fin ? `>${m.fin}` : ''} ${m.titre}${m.nb ? ` x${m.nb}` : ''}`);

// L'écran d'une demande : chaque lettre relit la note en entier.
const lireNote = (note) => lireDemande(note, { aujourdhui: AUJ });
const parEtapes = (d, etapes) => etapes.reduce(([x, avant], note) => { const lu = lireNote(note); return [fusionner({ ...relireLaNote(x), note }, lu, avant), lu]; }, [d, lireNote(d.noteLue ?? d.note)])[0];
const lettres = (de, a) => {
  const etapes = [];
  if (a.startsWith(de)) for (let i = de.length + 1; i <= a.length; i += 1) etapes.push(a.slice(0, i));
  else etapes.push(a);
  return etapes;
};
const taper = (d, note) => parEtapes(d, lettres(d.note, note));
const coller = (d, note) => parEtapes(d, [note]);
const lue = (note) => coller(nouvelleDemande({ id: 'd' }), note);
const cree = (d) => { const [{ groupe }] = versGroupes(d); return { heure: groupe.heure, deroule: enClair(groupe.deroule), brigade: groupe.commentaires || '' }; };
const JOUR = 'Rey, mariage le 12 juin 2027, 80 personnes, ';

test('une heure de plus que de moments ne décale pas les autres', () => {
  [
    ['mairie 15h apéro 16h30 repas 19h', ['16:30 Apéritif', '19:00 Repas']],
    ['messe 10h apéro 11h30 repas 12h30', ['11:30 Apéritif', '12:30 Repas']],
    ['église 14h apéro 16h repas 19h gâteau 22h', ['16:00 Apéritif', '19:00 Repas', '22:00 Gâteau']],
    ['17h apéro 19h30 repas 22h gâteau', ['17:00 Apéritif', '19:30 Repas', '22:00 Gâteau']],
    ["on arrive à 17h pour l'apéro et repas à 19h30", ['17:00 Apéritif', '19:30 Repas']],
  ].forEach(([suite, moments]) => assert.deepEqual(cree(lue(JOUR + suite)).deroule, moments, suite));
  const seminaire = cree(lue('Séminaire Rey 11 février 2027, 20 personnes, de 9h à 17h avec pause à 10h et lunch à 12h'));
  assert.deepEqual(seminaire.deroule, ['10:00 Pause du matin', '12:00 Repas de midi']);
  // Aucune heure pour la pause ni le repas : rien ne s'invente, la phrase reste.
  const plage = lue('Séminaire Rey 11 février 2027, 20 personnes, de 9h à 17h avec pause et lunch');
  assert.equal(enClair(plage.deroule).some((m) => m.includes('17:00')), false);
  assert.match(texteBrigade(plage), /pause/i);
});

test('un moment dit pour un autre jour reste une phrase, avec son jour', () => {
  [
    'brunch dimanche 10h30 pour 50 personnes', 'brunch le dimanche à 10h', 'brunch le dimanche 13 juin à 10h', 'souper la veille à 19h', 'lunch le lendemain à 12h',
  ].forEach((suite) => {
    const d = poser(lue(`Mariage Rey samedi 12 juin 2027, 80 personnes, apéro 17h, repas 19h30, ${suite}`), { dates: [{ date: '2027-06-12', fin: null, jourDit: null }] });
    const g = cree(d);
    assert.deepEqual([g.heure, g.deroule], ['19:30', ['17:00 Apéritif', '19:30 Repas']], suite);
    assert.ok(g.brigade.toLowerCase().includes(suite.slice(0, 18)), `${suite} : ${g.brigade}`);
  });
  // Le même samedi redit, et le brunch du lendemain, vont au déroulé.
  assert.deepEqual(enClair(lue('Mariage Rey samedi 12 juin 2027, 80 personnes, apéro le samedi à 17h, repas 19h30, brunch du lendemain 10h').deroule), ['17:00 Apéritif', '19:30 Repas', '10:00 Brunch du lendemain']);
  const deuxJours = lue('Séminaire Rey 4 et 5 février 2027, 14 personnes. Lunch 12h, souper le jeudi à 19h');
  assert.match(texteBrigade(deuxJours), /jeudi/);
});

test("l'heure d'arrivée reste écrite quand le repas a la sienne", () => {
  [
    ['on arrive à 18h, repas à 19h30, gâteau à 22h', /arrive à 18h/i], ['14h mairie, 15h apéro, 19h souper', /14h mairie/i],
    ['10h messe, 11h30 apéro, 12h30 repas', /10h messe/i], ['nous serons chez vous à 17h, apéro 18h, souper 19h30', /17h/],
  ].forEach(([suite, attendue]) => assert.match(cree(lue(JOUR + suite)).brigade, attendue, suite));
});

test("« après la cérémonie à 16h » : l'heure va au moment, pas à son repère", () => {
  assert.deepEqual(enClair(lue(`${JOUR}apéritif après la cérémonie à 16h, repas à 19h30`).deroule), ['16:00 Apéritif', '19:30 Repas']);
  assert.match(texteBrigade(lue(`${JOUR}apéritif après la cérémonie à 16h, repas à 19h30`)), /après la cérémonie/i);
  assert.deepEqual(enClair(lue(`${JOUR}apéro 17h, repas 19h, soirée après le repas dès 22h`).deroule), ['17:00 Apéritif', '19:00 Repas', '22:00 Soirée']);
  assert.deepEqual(enClair(lue('Séminaire Rey 11 février 2027, 20 personnes, pause avant le lunch à 11h, lunch à 12h30').deroule), ['11:00 Pause du matin', '12:30 Repas de midi']);
  assert.deepEqual(enClair(lue(`${JOUR}apéro à 17h avant le repas à 19h30`).deroule), ['17:00 Apéritif', '19:30 Repas']);
});

test('un apéritif dit sans heure reste écrit quand on touche « Repas »', () => {
  ['apéro', "vin d'honneur"].forEach((mot) => {
    const d = lue(`Mariage Roux 12 juin 2027, 80 personnes, ${mot}`);
    const touchee = poser(d, { deroule: ajouterMoment(d.deroule, 'Repas') });
    assert.match(texteBrigade(touchee), /ap[eé]r|vin d'honneur/i, mot);
    assert.match(texteBrigade(taper(touchee, `${touchee.note}, tél 079 123 45 67`)), /ap[eé]r|vin d'honneur/i, mot);
  });
  const s = lue("Séminaire Roux 9 mars 2027, 20 personnes, café d'accueil");
  assert.match(texteBrigade(poser(s, { deroule: ajouterMoment(s.deroule, 'Repas de midi') })), /café d'accueil/i);
});

test("un séminaire qui dort sur place arrive à son heure, pas au petit déjeuner", () => {
  const heures = (note) => versGroupes(lue(note)).map((x) => x.groupe.heure);
  assert.deepEqual(heures('Séminaire Rey 4 et 5 février 2027, 14 personnes, arrivée à 14h, souper 19h, petit déjeuner 8h'), ['14:00', '14:00']);
  assert.deepEqual(heures('Séminaire Rey 4 et 5 février 2027, 14 personnes, arrivée 9h, lunch 12h, souper 19h, petit déjeuner 7h30'), ['09:00', '09:00']);
  assert.deepEqual(heures('Séminaire Rey 4 février 2027, 14 personnes, petit déjeuner 8h, lunch 12h'), ['08:00']);
  assert.deepEqual(heures('Séminaire Rey 4 et 5 février 2027, 14 personnes, début 13h30, pause 15h30, souper 19h, petit-déj 7h30, pause 10h, lunch 12h'), ['13:30', '13:30']);
});

test('« par vous », « si possible » : le moment se planifie, la précision se lit', () => {
  [['gâteau par vous', 'Gâteau par vous'], ['gâteau si possible', 'Gâteau si possible'], ['gâteau pour les enfants', 'Gâteau pour les enfants']].forEach(([suite, phrase]) => {
    const g = cree(lue(`${JOUR}apéro 17h, repas 19h30, ${suite}`));
    assert.deepEqual(g.deroule, ['17:00 Apéritif', '19:30 Repas', '? Gâteau'], suite);
    assert.match(g.brigade, new RegExp(phrase, 'i'), suite);
  });
});

test('après un moment corrigé à la main, une note tapée vaut une note collée', () => {
  const NOTE = 'Mariage 12 juin 2027, 80 personnes, apéro à 17h, repas à 19h30, gâteau à 22h';
  const base = lue(NOTE);
  const avecPlat = poser(base, { deroule: base.deroule.map((m) => (m.titre === 'Repas' ? { ...m, plats: 'Filet' } : m)) });
  // « apéro à 17h, » effacé à la touche retour : aucune heure ne passe au voisin.
  const debut = 'Mariage 12 juin 2027, 80 personnes, ';
  const efface = Array.from({ length: 'apéro à 17h, '.length }, (_, i) => debut + 'apéro à 17h, '.slice(0, -1 - i) + NOTE.slice(debut.length + 'apéro à 17h, '.length));
  assert.deepEqual(enClair(parEtapes(avecPlat, efface).deroule), enClair(coller(avecPlat, efface[efface.length - 1]).deroule));
  // Une fin écrite à la main survit au passage par « 1h ».
  const avecFin = poser(base, { deroule: base.deroule.map((m) => (m.titre === 'Apéritif' ? { ...m, fin: '19:00' } : m)) });
  const chiffres = ['1h', 'h', '1h', '18h'].map((h) => NOTE.replace('17h', h));
  assert.equal(enClair(parEtapes(avecFin, chiffres).deroule)[0], '18:00>19:00 Apéritif');
  // « 80 » dans sa case, une fondue écrite : « repas à 19h30 » n'en fait pas une personne.
  const seule = coller(nouvelleDemande({ id: 'f' }), 'Mariage le 12 juin 2027');
  const fondue = poser(poser(seule, { nbMin: 80, nbMax: 80 }), { deroule: [nouveauMoment({ titre: 'Repas', plats: 'Fondue' })] });
  assert.deepEqual(enClair(taper(fondue, `${fondue.note}, repas à 19h30`).deroule), ['19:30 Repas']);
});

// Un mariage confirmé, avec ses plats.
const GROUPE = {
  id: 'g1', dateEvenement: '2027-06-12', heure: '19:30', typeGroupe: 'mariage', menuNumero: null, menuType: null, occasion: '', nom: 'Mme Dupont', contact: '079 123 45 67',
  nbPax: 80, nbEnfants: null, nbVegetariens: null, allergenesIds: [], allergiesNote: '', commentaires: '', modifications: '', statut: 'lu', annule: false, choix: {}, menuPersonnalise: null,
  deroule: [M('17:00', 'Apéritif', 'a', { nb: 120, lieu: 'Terrasse', plats: 'Feuilletés' }), M('19:30', 'Repas', 'r', { plats: 'Bœuf' }), M('22:30', 'Gâteau', 'g', { plats: 'Pièce montée' })],
};
const relire = (d, note, g) => lireDansLeBrouillon({ ...d, note }, lireChangement(note, { aujourdhui: AUJ, base: baseDeLecture(g, [], 1) }), g, 1);
const changer = (d, note, g = GROUPE) => lettres('', note).reduce((x, etape) => relire(x, etape, g), d);
const ecrit = (d, g = GROUPE) => { const lot = ecritures(d, [g], (i) => `n${i}`); const { contenu } = lot[lot.length - 1]; return { heure: contenu.heure, nb: contenu.nbPax, deroule: enClair(contenu.deroule), brigade: contenu.commentaires || '' }; };
const corrige = () => corriger(brouillonDe(GROUPE, 1), { deroule: GROUPE.deroule.map((m) => (m.id === 'r' ? { ...m, lieu: 'Salle' } : m)) });

test('changement : le début d\'une heure ne devient pas un nombre de personnes', () => {
  assert.deepEqual(ecrit(changer(corrige(), 'apéro à 18h')).deroule, ['18:00 Apéritif x120', '19:30 Repas', '22:30 Gâteau']);
  assert.deepEqual(ecrit(changer(corrige(), 'gâteau à 23h')).deroule, ['17:00 Apéritif x120', '19:30 Repas', '23:00 Gâteau']);
  assert.deepEqual(ecrit(changer(corrige(), 'apéro à 18h30, repas à 20h')), { heure: '20:00', nb: 80, deroule: ['18:30 Apéritif x120', '20:00 Repas', '22:30 Gâteau'], brigade: '' });
  // Une note effacée ne laisse rien.
  const note = 'apéro à 18h';
  const videe = Array.from({ length: note.length }, (_, i) => note.slice(0, note.length - 1 - i)).reduce((x, etape) => relire(x, etape, GROUPE), changer(corrige(), note));
  assert.deepEqual(ecrit(videe).deroule, ['17:00 Apéritif x120', '19:30 Repas', '22:30 Gâteau']);
});

test('refaire un groupe : son heure se retrouve même quand un autre moment est dit', () => {
  const refaire = () => demandeDepuisGroupe(GROUPE, { id: 'n' });
  [
    ['14 août 2027 à midi, 60 personnes, gâteau à 15h', '12:00', '15:00 Gâteau'], ['14 août 2027 à 19h, gâteau à 23h', '19:00', '23:00 Gâteau'],
    ['14 août 2027, 60 personnes à 20h. Apéro à 18h', '20:00', '18:00 Apéritif x120'], ['14 août 2027 à midi, apéro à 11h30', '12:00', '11:30 Apéritif x120'],
  ].forEach(([note, heure, moment]) => [taper, coller].forEach((geste) => {
    const g = cree(geste(refaire(), note));
    assert.equal(g.heure, heure, note);
    assert.ok(g.deroule.includes(`${heure} Repas`) && g.deroule.includes(moment), `${note} : ${g.deroule}`);
  }));
});

test('recopier la dernière fois : le repas ne prend pas l\'heure de l\'apéritif', () => {
  const recopier = (note) => { const d = lue(note); const lu = lireNote(note); return cree(fusionner(commeAvant(d, { ...GROUPE, dateEvenement: '2026-06-12' }), lu, lu)); };
  const g = recopier('Mme Dupont, mariage 11 juin 2027, 90 personnes, apéro à 18h');
  // Les 120 invités de l'an dernier ne sont pas ceux de cette fois.
  assert.deepEqual([g.heure, g.deroule], ['19:30', ['18:00 Apéritif', '19:30 Repas', '22:30 Gâteau']]);
  assert.equal(recopier('Mme Dupont, mariage 11 juin 2027, 90 personnes, gâteau à 23h').heure, '19:30');
});

test('rejoindre un groupe complète son déroulé, sans rien effacer', () => {
  const saisie = (note, deroule) => { const d = lue(note); return poser(d, { deroule: deroule(d.deroule) }); };
  const rejoint = (demande) => relire(reprendreSaisie(GROUPE, demande, 1), demande.note, GROUPE);
  const avec = rejoint(saisie('Mme Dupont 079 123 45 67', (x) => ajouterMoment(x, 'Cérémonie')));
  assert.deepEqual(avec.deroule.map((m) => m.plats).filter(Boolean), ['Feuilletés', 'Bœuf', 'Pièce montée']);
  assert.ok(avec.deroule.some((m) => m.titre === 'Cérémonie'));
  const lieu = rejoint(saisie('apéro à 18h, repas à 20h', (x) => x.map((m) => (m.titre === 'Apéritif' ? { ...m, lieu: 'Cave' } : m))));
  const apero = lieu.deroule.find((m) => m.titre === 'Apéritif');
  assert.deepEqual([apero.heure, apero.lieu, apero.nb, apero.plats], ['18:00', 'Cave', 120, 'Feuilletés']);
  // Une heure corrigée à la main l'emporte sur la note qu'elle corrige.
  const main = rejoint(saisie('apéro à 18h, repas à 20h', (x) => x.map((m) => (m.titre === 'Apéritif' ? { ...m, heure: '18:15' } : m))));
  assert.equal(main.deroule.find((m) => m.titre === 'Apéritif').heure, '18:15');
});

test('sans déroulé, une phrase à deux moments va à la brigade et ne déplace rien', () => {
  const nu = { ...GROUPE, deroule: [] };
  ['apéro à 17h suivi du repas', "repas puis soirée jusqu'à 2h", 'repas suivi de la soirée à 22h', "on commence par l'apéro à 17h puis le repas"].forEach((note) => {
    const e = ecrit(relire(brouillonDe(nu, 1), note, nu), nu);
    assert.equal(e.heure, '19:30', note);
    assert.ok(e.brigade.toLowerCase().includes(note.slice(0, 14).toLowerCase()), `${note} : ${e.brigade}`);
  });
});

test("l'heure et le nombre du repas sont ceux du groupe, avec ou sans ligne « Repas »", () => {
  const sansRepas = { ...GROUPE, deroule: [GROUPE.deroule[0]] };
  const vite = (note, g) => { const e = ecrit(relire(brouillonDe(g, 1), note, g), g); return [e.heure, e.nb]; };
  assert.deepEqual(vite('repas à 20h', sansRepas), ['20:00', 80]);
  assert.deepEqual(vite('75 personnes au repas', sansRepas), ['19:30', 75]);
  assert.deepEqual(vite('75 personnes et repas à 20h', sansRepas), ['20:00', 75]);
  assert.deepEqual(vite('apéro à 18h et repas à 20h', sansRepas), ['20:00', 80]);
  const arrivee = { ...GROUPE, heure: '18:00', deroule: [M('18:00', 'Apéritif', 'a'), M('19:30', 'Repas', 'r', { plats: 'Bœuf' })] };
  assert.deepEqual(vite('75 personnes au repas', arrivee), ['18:00', 75]);
  assert.deepEqual(vite('finalement 75 personnes au repas', arrivee), ['18:00', 75]);
});

test('« on décale tout » déplace tout, et du soir à midi les heures se redemandent', () => {
  const g = { ...GROUPE, deroule: [M('15:00', 'Cérémonie', 'c'), M('17:00', 'Apéritif', 'a', { fin: '19:00' }), M('19:30', 'Repas', 'r'), M('23:30', 'Gâteau', 'g')] };
  const vite = (note) => ecrit(relire(brouillonDe(g, 1), note, g), g);
  assert.deepEqual(vite("on décale tout d'une heure").deroule, ['16:00 Cérémonie', '18:00>20:00 Apéritif', '20:30 Repas', '00:30 Gâteau']);
  assert.deepEqual(vite("décalé d'une heure").deroule, ['15:00 Cérémonie', '17:00>19:00 Apéritif', '20:30 Repas', '23:30 Gâteau']);
  const midi = vite('finalement à midi');
  assert.equal(midi.heure, '12:00');
  assert.ok(midi.deroule.includes('12:00 Repas') && midi.deroule.includes('? Gâteau'), String(midi.deroule));
});

test("l'heure effacée puis retapée déplace encore le repas", () => {
  const d = [{ heure: '' }, { heure: '20:30' }].reduce(corriger, brouillonDe(GROUPE, 1));
  assert.ok(enClair(d.deroule).includes('20:30 Repas'));
  const x = [{ heure: '' }, { heure: '20:30' }].reduce(poser, lue(`${JOUR}apéro 17h, repas 19h30`));
  assert.deepEqual([x.heure, enClair(x.deroule)], ['20:30', ['17:00 Apéritif', '20:30 Repas']]);
});

// ── Un appareil encore sur la version d'avant ──────────────────────────────
// Il renvoie la demande avec ses seules clés ; la base garde les nôtres.
const NOTRES = ['deroule', 'menuType', 'menuTypeNumero', 'ancienne', 'vu'];
const passerParLAncien = (d, champs) => {
  const ligne = versBase(d, 'e');
  const gardees = Object.fromEntries(Object.entries(ligne.contenu).filter(([k]) => NOTRES.includes(k)));
  const autres = Object.fromEntries(Object.entries(ligne.contenu).filter(([k]) => !NOTRES.includes(k)));
  return depuisBase({ ...ligne, contenu: { ...gardees, ...autres, ...champs } });
};
const TERRASSE = 'Mme Roux, mariage le 12 juin 2027, 80 personnes, apéro à 17h en terrasse, repas à 19h30';

test('une note corrigée sur une ancienne version se relit ici', () => {
  const corrigee = TERRASSE.replace('19h30', '20h30');
  const revenue = passerParLAncien(lue(TERRASSE), { note: corrigee, heure: '17:00' });
  assert.equal(revenue.noteLue, TERRASSE);
  const g = cree(coller(revenue, `${corrigee}, 079 123 45 67`));
  assert.deepEqual([g.heure, g.deroule], ['20:30', ['17:00 Apéritif', '20:30 Repas']]);
  const gateau = cree(coller(passerParLAncien(lue(TERRASSE), { note: `${TERRASSE}, gâteau à 23h` }), `${TERRASSE}, gâteau à 23h`));
  assert.ok(gateau.deroule.includes('23:00 Gâteau'));
  // Rien n'a changé là-bas : rien ne se relit.
  assert.equal(passerParLAncien(lue(TERRASSE), {}).noteLue, null);
});

test("l'heure corrigée sur une ancienne version déplace le repas", () => {
  assert.deepEqual(enClair(passerParLAncien(lue(TERRASSE), { heure: '20:30' }).deroule), ['17:00 Apéritif', '20:30 Repas']);
});

test('confirmée sur une ancienne version, la demande garde ses heures, ses lieux et ses plats', () => {
  const d = lue(TERRASSE);
  const avec = poser(d, { deroule: d.deroule.map((m) => (m.titre === 'Repas' ? { ...m, plats: 'Tartare de truite\nFilet de bœuf' } : m)) });
  const { reste } = versBase(avec, 'e').contenu;
  assert.ok(reste.some((x) => /17h00\s+Apéritif, Terrasse/.test(x)), String(reste));
  assert.ok(reste.some((x) => x.includes('Tartare de truite, Filet de bœuf')), String(reste));
  // Ici, elles ne se lisent pas deux fois.
  const revenue = depuisBase(versBase(avec, 'e'));
  assert.deepEqual([revenue.reste, texteBrigade(revenue)], [avec.reste, texteBrigade(avec)]);
  assert.equal('repere' in versBase(avec, 'e').contenu, false);
});

test('reporté sur une ancienne version, puis redaté avec l\'heure d\'un moment', () => {
  const bapteme = { ...GROUPE, id: 'b1', typeGroupe: 'anniversaire', occasion: 'Baptême', menuNumero: 3, menuType: 'groupe', deroule: [M('18:00', 'Apéritif', 'a', { lieu: 'Terrasse', plats: 'Feuilletés' }), M('19:30', 'Repas', 'r', { plats: 'Filet' })] };
  const vieille = { ...demandeReportee([bapteme], { id: 'r' }), ancienne: true, occasion: '', deroule: [], menuNumero: null, menuType: null, acquis: {} };
  const redater = (note) => { const d = coller(vieille, note); const [{ contenu }] = reprendreReporte(d, [bapteme], versGroupes(d)); return contenu; };
  const deux = redater('le 19 juin 2027, apéro à 17h, repas à 20h');
  assert.deepEqual([deux.heure, enClair(deux.deroule), deux.deroule.map((m) => m.plats)], ['20:00', ['17:00 Apéritif', '20:00 Repas'], ['Feuilletés', 'Filet']]);
  const un = redater('le 19 juin 2027, apéro à 17h');
  assert.deepEqual([un.typeGroupe, un.heure, un.menuNumero, un.menuType], ['anniversaire', '19:30', 3, 'groupe']);
  assert.deepEqual(enClair(un.deroule), ['17:00 Apéritif', '19:30 Repas']);
  assert.deepEqual(completerAncienne({ ...vieille, ancienne: false }, bapteme).deroule, []);
});

test('le client lit les bonnes heures', () => {
  const d = lue(`${JOUR}mairie 15h apéro 16h30 repas 19h`);
  const { corps } = ecrireEmail(d, { suite: 'groupe', maison: {}, etablissementNom: 'Le Rucher' });
  assert.match(corps, /Apéritif, 16 h 30/);
  assert.match(corps, /Repas, 19 h/);
});

// ── Lire juste, ou laisser la phrase ───────────────────────────────────────
const creeDe = (note) => { const [c, t] = [coller, taper].map((f) => cree(f(nouvelleDemande({ id: 'd' }), note))); assert.deepEqual(t, c, `tapé : ${note}`); return c; };

test("l'heure écrite devant chaque moment reste la sienne, même avec une heure de fin", () => {
  assert.deepEqual(creeDe(`${JOUR}17h apéro / 19h30 repas / 22h gâteau / 2h fin`).deroule, ['17:00 Apéritif', '19:30 Repas', '22:00 Gâteau']);
  const dj = creeDe(`${JOUR}17h apéro 19h repas 22h DJ`);
  assert.deepEqual([dj.heure, dj.deroule], ['19:00', ['17:00 Apéritif', '19:00 Repas']]);
  assert.match(dj.brigade, /22h DJ/);
  // Une phrase d'une autre forme, après une barre ou un tiret.
  ['16h : apéro / 18h45 : souper / livraison des fleurs à 11h', '16h apéro - 18h45 souper - le DJ arrive à 21h', 'mairie 15h | 16h apéro | 18h45 souper', '16h apéro \u2013 18h45 souper \u2013 photos à 18h'].forEach((suite) => {
    const g = creeDe(JOUR + suite);
    assert.deepEqual([g.heure, g.deroule], ['18:45', ['16:00 Apéritif', '18:45 Repas']], suite);
    assert.match(g.brigade.replace(/ h /g, 'h'), /11h|21h|15h|18h/, suite);
  });
  assert.deepEqual(creeDe('Séminaire Rey 10 mars 2027, 20 personnes, 8h30 accueil 10h pause 12h lunch 15h pause 17h fin').deroule, ['08:30 Accueil des invités', '10:00 Pause du matin', '12:00 Repas de midi', "15:00 Pause de l'après-midi"]);
});

test("une durée ou un écart n'est pas une heure de la nuit", () => {
  [
    // Une seule heure sûre : pas de déroulé, la phrase dit le reste.
    ['apéro 17h, repas 2h après', '17:00', [], /2h après/],
    ['repas à 19h, apéro 1h avant', '19:00', [], /1h avant/],
    ['apéro 17h, repas 19h, gâteau 2h après', '19:00', ['17:00 Apéritif', '19:00 Repas'], /2h après/],
    ['apéro de 1h30 dès 17h, repas 19h', '19:00', ['17:00 Apéritif', '19:00 Repas'], /1h30/],
    ['repas à 19h, apéro une heure avant', '19:00', ['19:00 Repas'], /une heure avant/],
    ['apéro 17h, repas 19h, gâteau avant minuit', '19:00', ['17:00 Apéritif', '19:00 Repas'], /avant minuit/],
  ].forEach(([suite, heure, moments, phrase]) => {
    const g = creeDe(JOUR + suite);
    assert.deepEqual([g.heure, g.deroule.filter((m) => !m.startsWith('?'))], [heure, moments], suite);
    assert.match(g.brigade, phrase, suite);
  });
  assert.deepEqual(creeDe(`${JOUR}apéro 17h, repas 19h, bal de 22h à 2h, gâteau à minuit`).deroule.slice(-1), ['00:00 Gâteau']);
});

test('le brunch du lendemain ne se lit pas le matin du mariage', () => {
  ['brunch pour 40 personnes le lendemain à 10h', 'brunch à 10h le lendemain', 'le lendemain brunch à 10h', "brunch le jour d'après à 10h"].forEach((suite) => {
    const { heure, deroule } = creeDe(`${JOUR}apéro 17h, repas 19h30, ${suite}`);
    assert.deepEqual([heure, deroule.map((m) => m.replace(/ x40$/, ''))], ['19:30', ['17:00 Apéritif', '19:30 Repas', '10:00 Brunch du lendemain']], suite);
  });
});

test("un séminaire de deux jours commence à son accueil, pas à l'arrivée d'un autre", () => {
  const heure = (suite) => creeDe(`Séminaire Rey 4 et 5 février 2027, 14 personnes, ${suite}`).heure;
  assert.equal(heure('accueil 8h30, début 9h, lunch 12h, souper 19h'), '08:30');
  assert.equal(heure('accueil 9h, lunch 12h, arrivée du conférencier 14h, souper 19h'), '09:00');
  assert.equal(heure("accueil 9h, lunch 12h, début de l'apéro 18h, souper 19h"), '09:00');
  assert.equal(heure('pause 10h, lunch 12h, début 13h30'), '13:30');
});

test('une annulation tapée sur un groupe reste écrite', () => {
  ['plus de gâteau', 'gâteau avant le repas', "gâteau avec l'apéro"].forEach((note) => {
    const e = ecrit(relire(brouillonDe(GROUPE, 1), note, GROUPE), GROUPE);
    assert.ok(e.brigade.toLowerCase().includes(note), `${note} : ${e.brigade}`);
  });
  const e = ecrit(relire(brouillonDe(GROUPE, 1), 'apéro de 2h', GROUPE), GROUPE);
  assert.ok(e.deroule.some((m) => m.startsWith('17:00')), String(e.deroule));
  assert.match(e.brigade, /2h/);
});

test("trente-deux enfants et six moniteurs ne font pas un groupe de six", () => {
  const d = lue('Camp de ski, 32 enfants et 6 moniteurs, mercredi 10 mars 2027, repas 12h');
  assert.equal(d.enfants, 32);
  assert.notEqual(d.nbMax, 6);
});

// ── Ce qui est corrigé à la main tient ─────────────────────────────────────
const changerDans = (d, titre, champs) => poser(d, { deroule: d.deroule.map((m) => (m.titre === titre ? { ...m, ...champs } : m)) });

test('une phrase ajoutée ne défait aucune correction', () => {
  const NOTES = [`${JOUR}apéro 17h, repas 19h30`, `${JOUR}cérémonie 15h, apéro 16h30, repas 19h, gâteau 22h`, "Séminaire Rey 9 mars 2027, 20 personnes, café d'accueil 8h30, pause 10h, lunch 12h, pause 15h30", 'Groupe Rey 5 juin 2027, 30 personnes, repas à midi, gâteau à 15h'];
  const GESTES = [
    ['repas à 20 h 15', (d) => poser(d, { deroule: d.deroule.map((m) => (/^Repas/.test(m.titre) ? { ...m, heure: '20:15' } : m)) })],
    ['premier renommé', (d) => poser(d, { deroule: d.deroule.map((m, i) => (i ? m : { ...m, titre: 'Bienvenue' })) })],
    ['premier retiré', (d) => poser(d, { deroule: d.deroule.slice(1) })],
    ['case Heure', (d) => poser(d, { heure: '20:15' })],
  ];
  const SUITES = [', 3 végétariens', ', tél. 079 123 45 67', ', une allergie aux noix', ', budget 95 francs'];
  NOTES.forEach((note) => GESTES.forEach(([geste, faire]) => SUITES.forEach((suite) => {
    const avant = faire(lue(note));
    const [c, t] = [coller, taper].map((f) => f(avant, note + suite));
    const quoi = `${note} ; ${geste} ; ${suite}`;
    assert.deepEqual([c.heure, enClair(c.deroule)], [avant.heure, enClair(avant.deroule)], quoi);
    assert.deepEqual([t.heure, enClair(t.deroule), texteBrigade(t)], [c.heure, enClair(c.deroule), texteBrigade(c)], `tapé : ${quoi}`);
    const revenue = depuisBase(JSON.parse(JSON.stringify(versBase(c, 'e'))));
    assert.deepEqual([revenue.heure, enClair(revenue.deroule), texteBrigade(revenue)], [c.heure, enClair(c.deroule), texteBrigade(c)], `rouvert : ${quoi}`);
  })));
});

test("le DJ de 16 h ne déplace pas le repas écrit à la main", () => {
  const depart = poser(lue(JOUR.slice(0, -2)), { deroule: [M('17:00', 'Apéritif', 'a'), M('19:30', 'Repas', 'r', { plats: 'Filet de bœuf' })] });
  ['le DJ arrive à 16h', 'livraison des fleurs à 14h', 'salle disponible dès 10h'].forEach((suite) => {
    const g = cree(taper(depart, `${depart.note}, ${suite}`));
    assert.deepEqual([g.heure, g.deroule], ['19:30', ['17:00 Apéritif', '19:30 Repas']], suite);
    assert.match(g.brigade, new RegExp(suite.slice(-3)), suite);
  });
  assert.equal(cree(taper(depart, `${depart.note}, on mange à 20h`)).heure, '20:00');
});

test("un moment renommé à la main ne revient pas sous son ancien nom", () => {
  const d = changerDans(lue(`${JOUR}apéro à 17h, repas à 19h30`), 'Repas', { titre: 'Raclette', heure: '20:00' });
  const g = cree(taper(d, `${d.note}, 3 végétariens`));
  assert.deepEqual(g.deroule, ['17:00 Apéritif', '20:00 Raclette']);
  assert.doesNotMatch(g.brigade, /19h30/);
});

test("l'heure d'un séminaire est celle de l'arrivée : sa pause et son lunch gardent la leur", () => {
  const note = 'Séminaire Rey 11 février 2027, 20 personnes, lunch à 12h, pause à 15h';
  const d = poser(lue(note), { heure: '08:30' });
  assert.deepEqual([d.heure, enClair(d.deroule)], ['08:30', ['12:00 Repas de midi', "15:00 Pause de l'après-midi"]]);
  // Le champ envoie une heure à chaque chiffre : seule la dernière compte.
  const chiffres = ['00:00', '08:00', '08:03', '08:30'].reduce((x, heure) => poser(x, { heure }), lue(note));
  assert.deepEqual(enClair(chiffres.deroule), enClair(d.deroule));
  assert.deepEqual(enClair(poser(lue(note), { heure: '12:15' }).deroule)[0], '12:15 Repas de midi');
});

test("dans un groupe, l'heure mise à la main reste celle du repas", () => {
  const d = corriger(relire(brouillonDe(GROUPE, 1), 'repas à 20h', GROUPE), { heure: '20:15' });
  const e = ecrit(relire(d, 'repas à 20h, 3 végétariens', GROUPE), GROUPE);
  assert.equal(e.heure, '20:15');
  assert.ok(e.deroule.includes('20:15 Repas'), String(e.deroule));
});

test("l'heure du repas effacée puis retapée entraîne celle du groupe", () => {
  const d = lue(`${JOUR}apéro 17h, repas 19h30`);
  assert.equal(changerDans(changerDans(d, 'Repas', { heure: '' }), 'Repas', { heure: '20:00' }).heure, '20:00');
});

test("rejoindre un groupe garde l'heure corrigée, même si la lecture arrive après l'écran", () => {
  const note = 'Mme Dupont 079 123 45 67, apéro à 18h, repas à 20h';
  const saisie = changerDans(lue(note), 'Apéritif', { heure: '18:15' });
  const ouvert = reprendreSaisie(GROUPE, saisie, 1);
  // L'écran s'ouvre sans la lecture, qui se charge à part (ChangerGroupe.jsx).
  const vide = { ...lireDansLeBrouillon(ouvert, {}, GROUPE, 1), repere: ouvert.repere, dejaDits: ouvert.dejaDits };
  assert.equal(relire(vide, note, GROUPE).deroule.find((m) => m.titre === 'Apéritif').heure, '18:15');
});

test("une espace en fin de mot n'écrit pas le moment deux fois", () => {
  const d = poser(lue(JOUR.slice(0, -2)), { deroule: [M('17:00', 'Apéritif', 'a', { lieu: 'Terrasse ' }), M('19:30', 'Repas ', 'r')] });
  assert.equal(texteBrigade(depuisBase(JSON.parse(JSON.stringify(versBase(d, 'e'))))), texteBrigade(d));
});

test('« samedi », complété sur une ancienne version, garde son samedi', () => {
  const lire = (note) => lireDemande(note, { aujourdhui: '2027-01-11' });
  const note = 'Mme Roux 079 111 22 33, 30 personnes';
  const depart = lectureDepart({ note: `${note}, samedi`, noteLue: note }, lire);
  assert.deepEqual(depart.dates, lire(`${note}, samedi`).dates);
  assert.deepEqual(depart.deroule, lire(note).deroule);
});

test("l'heure et la note changées ensemble sur une ancienne version déplacent le repas", () => {
  const d = changerDans(lue(TERRASSE), 'Repas', { plats: 'Tartare' });
  const revenue = passerParLAncien(poser(d, { heure: '19:30' }), { heure: '20:30', note: `${TERRASSE}. 079 123 45 67` });
  assert.ok(enClair(revenue.deroule).includes('20:30 Repas'), String(enClair(revenue.deroule)));
});
