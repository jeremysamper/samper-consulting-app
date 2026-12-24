// node --test : la navigation des réglages par sujet (03.12.2026). Elle ne
// fait que présenter le registre : aucune section n'y gagne ni n'y perd de
// garde, chaque section a un domicile, et la recherche range les requêtes
// du brief dans l'ordre attendu. Fonctions pures : aucun appel réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ID_COMPTE, SUJETS, _pourTests, chercher, fratrieDe, navigationVisible, ongletDe, scoreDe, motsDe, titreEntree } from './navigationReglages.js';
import { RENVOIS, SECTIONS, sectionsVisibles } from './registreReglages.js';
import { ECRANS_HACCP } from '../haccp/HACCP.constants.js';
import { ROLES_SAISIE_HACCP } from '../haccp/gardesHaccp.js';
import { navItems, roles } from '../moduleConfig.js';
import { getPermissionsForRole } from '../../data/demoData.js';

const { PRESENTATION, PRECISES, ENTREES, PRESENTATION_RENVOIS } = _pourTests;
const ROLES = Object.keys(roles);
const TOUS = [...new Set(navItems.map((n) => n.permKey))];
const HOTEL = ['hebergement', 'etages', 'demandes', 'activites', 'passations', 'repas', 'technique', 'spa'];
const etab = (modulesActifs = TOUS) => ({ id: 'etab-test', nom: 'Maison', modulesActifs });
const ctxDe = (role, { etablissement = etab(), shellMode = 'ordinateur' } = {}) => (
  { user: { id: 'u', role }, permissions: getPermissionsForRole(role), etablissement, shellMode }
);
const idsDe = (nav) => nav.sujets.flatMap((s) => s.groupes.flatMap((g) => g.items.map((d) => d.id)));
const premiers = (nav, requete, n = 3) => chercher(nav.index, requete).flatMap((g) => g.items).slice(0, n).map((d) => d.id);

// Toute référence d'un sujet nomme une section, une entrée commune, une
// destination précise ou un renvoi du registre : pas de faute de frappe.
test('chaque référence des sujets existe', () => {
  const connus = new Set([...SECTIONS.map((s) => s.id), ...Object.keys(ENTREES), ...Object.keys(PRECISES), ...RENVOIS.map((r) => r.id)]);
  for (const s of SUJETS) {
    for (const g of s.groupes) for (const id of g.items) assert.ok(connus.has(id), `${s.id} > ${g.id} : ${id}`);
    for (const id of s.recherche || []) assert.ok(connus.has(id), `${s.id} (recherche) : ${id}`);
    for (const [mot, ids] of s.exemples) for (const id of ids) assert.ok(connus.has(id), `${s.id} exemple « ${mot} » : ${id}`);
  }
  for (const id of Object.keys(PRESENTATION)) assert.ok(SECTIONS.some((s) => s.id === id), `présentation sans section : ${id}`);
  for (const id of Object.keys(PRESENTATION_RENVOIS)) assert.ok(RENVOIS.some((r) => r.id === id), `présentation sans renvoi : ${id}`);
  for (const [id, d] of Object.entries(PRECISES)) if (d.section) assert.ok(SECTIONS.some((s) => s.id === d.section), `${id} vise ${d.section}`);
});

// Chaque section du registre a un domicile (une ligne, ou une entrée commune
// rangée dans un sujet), sauf Mon compte, qui a son accès direct. Chaque
// renvoi est rangé aussi.
test('chaque section et chaque renvoi a un domicile', () => {
  const ranges = new Set(SUJETS.flatMap((s) => s.groupes.flatMap((g) => g.items)));
  for (const s of SECTIONS) {
    if (s.id === ID_COMPTE) continue;
    const entree = PRESENTATION[s.id]?.entree;
    assert.ok(ranges.has(s.id) || (entree && ranges.has(entree)), `section sans domicile : ${s.id}`);
  }
  for (const r of RENVOIS) assert.ok(ranges.has(r.id), `renvoi sans domicile : ${r.id}`);
});

// La navigation ne montre que ce que le registre ouvre déjà : les sections
// atteignables (une ligne, ou une pilule de l'entrée qu'elle ouvre) sont
// exactement les sections visibles, pour chaque rôle et chaque poste.
test('ni plus ni moins de sections que le registre, pour chaque rôle', () => {
  for (const role of ROLES) {
    for (const shellMode of ['ordinateur', 'tablette', 'telephone']) {
      const ctx = ctxDe(role, { shellMode });
      const nav = navigationVisible(ctx);
      const sections = sectionsVisibles(ctx);
      const attendues = new Set(sections.map((s) => s.id));
      const atteintes = new Set(nav.index.filter((d) => d.section).flatMap((d) => fratrieDe(d.section, sections).map((s) => s.id)));
      for (const id of atteintes) assert.ok(attendues.has(id), `${role}/${shellMode} atteint ${id} sans y avoir droit`);
      for (const id of attendues) {
        if (id === ID_COMPTE) { assert.ok(nav.compte, `${role}/${shellMode} : Mon compte`); continue; }
        assert.ok(atteintes.has(id), `${role}/${shellMode} perd ${id}`);
      }
    }
  }
});

test('huit sujets au plus, aucun sujet vide', () => {
  assert.ok(SUJETS.length <= 8);
  for (const role of ROLES) {
    const nav = navigationVisible(ctxDe(role));
    assert.ok(nav.sujets.length <= 8, role);
    for (const s of nav.sujets) {
      assert.ok(s.groupes.length > 0, `${role} : ${s.id}`);
      for (const g of s.groupes) assert.ok(g.items.length > 0, `${role} : ${s.id} > ${g.id}`);
    }
  }
});

// Un exemple de l'index ne nomme jamais ce que la personne ne peut pas
// ouvrir : chacun a une destination visible dans son sujet.
test('les exemples ne nomment que des destinations visibles', () => {
  for (const role of ROLES) {
    for (const modules of [TOUS, TOUS.filter((m) => !HOTEL.includes(m))]) {
      const nav = navigationVisible(ctxDe(role, { etablissement: etab(modules) }));
      const visibles = new Set(nav.index.map((d) => d.id));
      for (const s of nav.sujets) {
        assert.ok(s.exemples.length <= 4, `${role} : ${s.id} a trop d'exemples`);
        const source = SUJETS.find((x) => x.id === s.id);
        const [premier = ''] = s.exemples;
        assert.equal(premier, premier.charAt(0).toUpperCase() + premier.slice(1), `${role} : ${s.id} commence par une minuscule`);
        for (const mot of s.exemples) {
          const ids = source.exemples.find(([m]) => m.toLowerCase() === mot.toLowerCase())[1];
          assert.ok(ids.some((id) => visibles.has(id)), `${role} : « ${mot} » (${s.id}) sans destination visible`);
        }
      }
    }
  }
});

test('QR codes et liens : sept usages pour le consultant, les QR permanents en tête', () => {
  const nav = navigationVisible(ctxDe('consultant'));
  const qr = nav.sujets.find((s) => s.id === 'qr');
  assert.deepEqual(qr.groupes[0].items.map((d) => d.id), ['qr_imprimes', 'qr_carte', 'qr_chevalet', 'qr_commande', 'qr_resa_table', 'qr_resa_spa', 'qr_chambre']);
  for (const d of qr.groupes[0].items) {
    assert.ok(d.scan, `${d.id} dit ce que le client obtient`);
    assert.ok(d.action, `${d.id} porte son libellé d'action`);
  }
  // Ouvrir la carte demande de la choisir : rien n'est publié ni créé ici.
  assert.equal(nav.destination('qr_carte').type, 'carte');
  assert.deepEqual(nav.destination('qr_chevalet').ancres, ['qr-tables', 'publication']);
  assert.equal(nav.destination('qr_chambre').cible, 'qr-chambres');
});

test('une maison sans hôtel ni spa ne voit ni le sujet hôtel ni leurs QR', () => {
  const nav = navigationVisible(ctxDe('consultant', { etablissement: etab(TOUS.filter((m) => !HOTEL.includes(m))) }));
  assert.ok(!nav.sujets.some((s) => s.id === 'hotel'));
  const ids = idsDe(nav);
  for (const id of ['qr_resa_spa', 'qr_chambre', 'spa_en_ligne', 'demandes']) assert.ok(!ids.includes(id), id);
  const qr = nav.sujets.find((s) => s.id === 'qr');
  assert.ok(!qr.exemples.includes('chambres'));
});

test('gardes fines : pourboires et double authentification', () => {
  for (const role of ROLES) {
    const nav = navigationVisible(ctxDe(role));
    const ids = new Set(nav.index.map((d) => d.id));
    if (role !== 'consultant') assert.ok(!ids.has('qr_connexion'), `${role} voit la double authentification`);
    if (!['consultant', 'patron'].includes(role)) assert.ok(!ids.has('caisse_pourboires'), `${role} voit les pourboires`);
  }
  assert.ok(navigationVisible(ctxDe('consultant')).index.some((d) => d.id === 'qr_connexion'));
  const resp = navigationVisible(ctxDe('resp_cuisine'));
  assert.ok(resp.index.some((d) => d.id === 'caisse'), 'resp_cuisine règle la caisse');
  assert.ok(!resp.index.some((d) => d.id === 'caisse_pourboires'));
});

test('serveur et cuisinier : seulement leurs réglages personnels', () => {
  for (const role of ['serveur', 'cuisinier']) {
    const nav = navigationVisible(ctxDe(role));
    const sujets = nav.sujets.map((s) => s.id);
    assert.ok(sujets.includes('apparence'), role);
    for (const id of ['finances', 'hotel']) assert.ok(!sujets.includes(id), `${role} voit ${id}`);
    assert.ok(nav.compte, `${role} : Mon compte`);
  }
});

test('Apparence : trois portées, de la plus proche à la plus large', () => {
  const nav = navigationVisible(ctxDe('consultant'));
  const ap = nav.sujets.find((s) => s.id === 'apparence');
  assert.deepEqual(ap.groupes.map((g) => g.portee), ['appareil', 'appareil', 'personne', 'maison']);
  const serveur = navigationVisible(ctxDe('serveur')).sujets.find((s) => s.id === 'apparence');
  assert.ok(!serveur.groupes.some((g) => g.portee === 'maison'), "le serveur ne règle rien pour toute l'équipe");
});

// Requêtes du brief, consultant, tous les modules : la première destination
// attendue, et les variantes d'écriture qui doivent mener au même endroit.
test('recherche : requêtes du brief', () => {
  const nav = navigationVisible(ctxDe('consultant'));
  const tete = (q) => chercher(nav.index, q)[0];
  for (const q of ['QR', 'code QR', 'QR code', 'qrcode', 'QR-code', 'qr codes']) {
    // Le sujet d'abord (sa ligne ouvre la liste entière), puis les sept usages,
    // les QR permanents en tête (16.12.2026).
    assert.equal(tete(q).id, 'qr', q);
    assert.deepEqual(tete(q).items.slice(0, 8).map((d) => d.id), ['qr', 'qr_imprimes', 'qr_carte', 'qr_chevalet', 'qr_commande', 'qr_resa_table', 'qr_resa_spa', 'qr_chambre'], q);
  }
  // Ambiguïté dite : « QR table » propose le chevalet et la réservation.
  assert.deepEqual(premiers(nav, 'QR table', 2).sort(), ['qr_chevalet', 'qr_resa_table']);
  assert.deepEqual(premiers(nav, 'chevalet table', 1), ['qr_chevalet']);
  assert.deepEqual(premiers(nav, 'QR réservation table', 1), ['qr_resa_table']);
  assert.deepEqual(premiers(nav, 'QR spa', 1), ['qr_resa_spa']);
  assert.deepEqual(premiers(nav, 'QR chambre', 1), ['qr_chambre']);
  assert.deepEqual(premiers(nav, 'carte digitale', 1), ['qr_imprimes']);
  assert.deepEqual(premiers(nav, 'QR permanent', 1), ['qr_imprimes']);
  for (const q of ['Pourboire', 'pourboires', 'POURBOIRES']) assert.deepEqual(premiers(nav, q, 1), ['caisse_pourboires'], q);
  for (const q of ['no show', 'no-show', 'noshow', 'client absent']) assert.deepEqual(premiers(nav, q, 1), ['caisse_no_show'], q);
  assert.deepEqual(premiers(nav, 'mode sombre', 1), ['apparence_theme']);
  assert.deepEqual(premiers(nav, 'contraste', 1), ['apparence_contraste']);
  assert.deepEqual(premiers(nav, 'agrandir le texte', 1), ['apparence_texte']);
  assert.deepEqual(premiers(nav, 'logo', 1), ['logo']);
  assert.equal(tete('Visuel').id, 'apparence');
  for (const q of ['mise à jour', 'version', "Version de l'app", 'forcer la mise à jour', 'écran blanc']) assert.deepEqual(premiers(nav, q, 1), ['mise_a_jour'], q);
  for (const q of ['paramètres', 'modules', "Connexion de l'établissement", 'tablette partagée', 'identifiant']) assert.deepEqual(premiers(nav, q, 1), ['compte_etablissement'], q);
  for (const q of ['Comptes', 'rôles', 'code PIN', 'utilisateurs', 'droits']) assert.deepEqual(premiers(nav, q, 1), ['comptes'], q);
  assert.deepEqual(chercher(nav.index, 'xyz'), []);
  assert.deepEqual(chercher(nav.index, '   '), []);
});

test('recherche : « menu » réunit les quatre sens, « code » ne mène pas aux QR', () => {
  const nav = navigationVisible(ctxDe('consultant'));
  const exacts = chercher(nav.index, 'menu').flatMap((g) => g.items).filter((d) => d.score === 100).map((d) => d.id);
  assert.deepEqual(exacts.sort(), ['cartes', 'menu_maison', 'menu_perso', 'renvoi_groupes_menus']);
  const code = chercher(nav.index, 'code').flatMap((g) => g.items.map((d) => d.id));
  assert.ok(!code.some((id) => id.startsWith('qr_')), code.join(', '));
  assert.ok(code.includes('mon_compte_code'));
});

test('recherche : un même écran au même endroit ne sort qu’une fois', () => {
  const nav = navigationVisible(ctxDe('consultant'));
  for (const q of ['QR', 'menu', 'caisse', 'planning', 'réservation']) {
    const cles = chercher(nav.index, q).flatMap((g) => g.items.map((d) => d.cle));
    assert.equal(new Set(cles).size, cles.length, q);
  }
  // La commande par QR est rangée sous QR et sous la caisse : un seul résultat.
  const ids = chercher(nav.index, 'commande par qr').flatMap((g) => g.items.map((d) => d.id));
  assert.equal(ids.filter((id) => id === 'qr_commande').length, 1);
});

test('chaque résultat porte son chemin', () => {
  const nav = navigationVisible(ctxDe('consultant'));
  const theme = chercher(nav.index, 'mode sombre')[0].items[0];
  assert.deepEqual(theme.chemin, ['Apparence et navigation', 'Thème']);
  assert.equal(theme.portee, 'appareil');
  const pourboires = chercher(nav.index, 'pourboires')[0].items[0];
  assert.deepEqual(pourboires.chemin, ['Salle et caisse', 'Caisse', 'Pourboires']);
});

test('score : exact, titre, alias, détail, chemin', () => {
  const d = { titre: 'Moyens de paiement', resultat: 'Régler les moyens de paiement', alias: ['paiement twint'], detail: "Les moyens proposés à l'encaissement", chemin: ['Salle et caisse'] };
  assert.equal(scoreDe(d, motsDe('moyens de paiement')), 100);
  assert.equal(scoreDe(d, motsDe('paiement')), 80);
  assert.equal(scoreDe(d, motsDe('twint')), 60);
  assert.equal(scoreDe(d, motsDe('encaissement')), 40);
  assert.equal(scoreDe(d, motsDe('salle')), 20);
  assert.equal(scoreDe({ ...d, secondaire: true }, motsDe('paiement')), 75);
  assert.equal(scoreDe(d, motsDe('pourboire')), 0);
});

test('aucun appel réseau pour construire ni pour chercher', () => {
  const avant = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('appel réseau'); };
  try {
    for (const role of ROLES) {
      const nav = navigationVisible(ctxDe(role));
      for (const q of ['QR', 'menu', 'pourboires', 'mode sombre']) chercher(nav.index, q);
    }
  } finally {
    globalThis.fetch = avant;
  }
});

// Chaque sujet et chaque ligne a son picto : attitré, ou celui du module de
// sa section. La grille (picto de repli) ne sert qu'aux modules de
// l'établissement, où elle est voulue.
test('chaque sujet et chaque destination a son picto', async () => {
  const { PICTOS_SUJETS, pictoDe } = await import('./pictosReglages.js');
  const { LayoutGrid } = await import('lucide-react');
  for (const s of SUJETS) assert.ok(PICTOS_SUJETS[s.id], `sujet sans picto : ${s.id}`);
  for (const role of ROLES) {
    const nav = navigationVisible(ctxDe(role));
    for (const d of nav.index) {
      const picto = pictoDe(d);
      assert.ok(picto, `${role} : ${d.id} sans picto`);
      assert.notEqual(picto, LayoutGrid, `${role} : ${d.id} tombe sur la grille`);
    }
  }
});

// ── Six mots sans réponse utile (contre-audit du 09.12.2026, lot D) ─────────
// Un test par mot. Chaque mot ne sort que pour qui peut ouvrir la destination.

const trouves = (nav, requete) => chercher(nav.index, requete).flatMap((g) => g.items.map((d) => d.id));

test('recherche : thermomètre mène à HACCP', () => {
  for (const role of ['consultant', 'patron', 'resp_cuisine']) {
    const nav = navigationVisible(ctxDe(role));
    for (const q of ['thermomètre', 'Thermomètres', 'thermometre']) assert.deepEqual(premiers(nav, q, 1), ['haccp'], `${role} : ${q}`);
  }
  // Qui ne règle pas le HACCP ne le voit pas sortir.
  for (const role of ['cuisinier', 'serveur']) assert.ok(!trouves(navigationVisible(ctxDe(role)), 'thermomètre').includes('haccp'), role);
});

test('recherche : marge mène aux objectifs', () => {
  for (const role of ['consultant', 'patron']) {
    const nav = navigationVisible(ctxDe(role));
    for (const q of ['marge', 'Marges']) assert.deepEqual(premiers(nav, q, 1), ['objectifs'], `${role} : ${q}`);
  }
  assert.ok(!trouves(navigationVisible(ctxDe('serveur')), 'marge').includes('objectifs'));
});

test('recherche : formation mène à la formation de la maison, pour le consultant seul', () => {
  const consultant = navigationVisible(ctxDe('consultant'));
  assert.deepEqual(premiers(consultant, 'formation', 2), ['caisse_formation', 'renvoi_caisse_mode_test']);
  assert.deepEqual(premiers(consultant, 'mode formation', 1), ['caisse_formation']);
  assert.equal(consultant.destination('caisse_formation').cle, 'section:caisse#test');
  // Le patron et le responsable cuisine passent un poste en mode test : ils
  // n'ouvrent pas la formation, elle ne sort donc pas pour eux.
  for (const role of ['patron', 'resp_cuisine']) {
    const nav = navigationVisible(ctxDe(role));
    assert.deepEqual(premiers(nav, 'formation', 1), ['renvoi_caisse_mode_test'], role);
    assert.equal(nav.destination('caisse_formation'), null, role);
  }
  // Maison sans caisse : ni l'une ni l'autre.
  const sansCaisse = navigationVisible(ctxDe('consultant', { etablissement: etab(TOUS.filter((m) => m !== 'caisse')) }));
  const ids = trouves(sansCaisse, 'formation');
  assert.ok(!ids.includes('caisse_formation') && !ids.includes('renvoi_caisse_mode_test'));
  // Le mode test d'un poste se trouve toujours par son nom.
  assert.deepEqual(premiers(consultant, 'mode test', 1), ['renvoi_caisse_mode_test']);
});

test('recherche : hors ligne mène aux espèces sans réseau, plus à la réservation en ligne', () => {
  for (const role of ['consultant', 'patron', 'resp_cuisine']) {
    const nav = navigationVisible(ctxDe(role));
    for (const q of ['hors ligne', 'Hors-ligne', 'horsligne', 'sans réseau', 'offline']) {
      const ids = trouves(nav, q);
      assert.equal(ids[0], 'caisse_hors_ligne', `${role} : ${q}`);
      assert.ok(!ids.includes('reservation_en_ligne') && !ids.includes('spa_en_ligne'), `${role} : ${q}`);
    }
    assert.equal(nav.destination('caisse_hors_ligne').cle, 'section:caisse#especes-sans-reseau');
  }
  // Qui ne règle pas la caisse n'a aucune réponse, et surtout pas le faux ami.
  for (const role of ['hote', 'serveur', 'cuisinier']) assert.deepEqual(trouves(navigationVisible(ctxDe(role)), 'hors ligne'), [], role);
  // « en ligne » mène toujours aux réservations en ligne.
  const consultant = navigationVisible(ctxDe('consultant'));
  assert.deepEqual(premiers(consultant, 'réservation en ligne', 1), ['reservation_en_ligne']);
  assert.ok(trouves(consultant, 'en ligne').includes('spa_en_ligne'));
});

test('recherche : imprimante, aucun réglage ne porte ce nom et la phrase dit où la choisir', () => {
  for (const role of ROLES) {
    const nav = navigationVisible(ctxDe(role));
    for (const q of ['imprimante', 'Imprimantes', 'impression']) {
      assert.deepEqual(chercher(nav.index, q), [], `${role} : ${q}`);
      assert.match(nav.sansReglage(q), /^Choisissez votre imprimante dans la fenêtre d’impression/, `${role} : ${q}`);
    }
    // Un mot ordinaire garde le refus habituel.
    for (const q of ['xyz', '', 'pourboires']) assert.equal(nav.sansReglage(q), null, `${role} : ${q}`);
  }
});

test("recherche : étiquette, la phrase ne nomme l'écran qu'à qui y imprime", () => {
  const COURTE = 'Vous n’avez pas de réglage d’étiquettes à faire dans Jouanet.';
  const phrase = (role, options) => navigationVisible(ctxDe(role, options)).sansReglage('Étiquettes');
  for (const role of ROLES) {
    const nav = navigationVisible(ctxDe(role));
    for (const q of ['étiquette', 'Étiquettes', 'etiquette']) assert.deepEqual(chercher(nav.index, q), [], `${role} : ${q}`);
    if (ROLES_SAISIE_HACCP.includes(role)) {
      // Le nom de l'écran est celui que HACCP affiche : s'il change, la phrase suit.
      assert.ok(phrase(role).includes(`« ${ECRANS_HACCP.etiquettes} »`), role);
    } else {
      assert.equal(phrase(role), COURTE, role);
    }
  }
  // HACCP éteint dans la maison : la phrase ne le nomme plus.
  assert.equal(phrase('patron', { etablissement: etab(TOUS.filter((m) => m !== 'haccp')) }), COURTE);
});

test('Comptes : une ligne et deux pilules, pour le consultant et le patron seulement', () => {
  for (const role of ROLES) {
    const nav = navigationVisible(ctxDe(role));
    const ligne = nav.destination('comptes');
    if (!['consultant', 'patron'].includes(role)) { assert.equal(ligne, null, role); continue; }
    assert.equal(ligne.section, 'roles', `${role} : Utilisateurs s'ouvre en premier`);
    assert.equal(ligne.sujet, 'equipe');
    assert.deepEqual(fratrieDe('parametres', nav.sections).map(ongletDe), ['Utilisateurs', 'Établissement']);
    assert.equal(titreEntree('parametres'), 'Comptes');
    assert.equal(nav.destination('compte_etablissement').section, 'parametres');
  }
});
