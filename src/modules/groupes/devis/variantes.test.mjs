import test from 'node:test';
import assert from 'node:assert/strict';
import { CAS, TAUX, DATE_CAS } from './casDevis.fixture.mjs';
import {
  ajouterBloc, ajouterLigne, calculer, majLigne, nettoyer, normaliser, preparerEnregistrement, retirerBloc, varianteEnErreur,
} from './gestes.js';
import {
  affichageDe, ajouterVariante, blocEnOption, contenuAccepte, contenuPourGroupe, dupliquerPourVariante, etatOption,
  etatsInitiaux, fusionnerVue, memeContenu, nbVariantesDuBloc, passerBlocEnOption, passerEnOption, poserAffichage,
  poserNotesClient, preparerAcceptation, renommerVariante, retirerDeVariante, retirerOption, retirerOptionsDuBloc,
  supprimerVariante, varianteAffichee, vueDeVariante,
} from './variantes.js';
import { payloadComparatif, payloadDevisV2, texteDuDocument, titreDevis } from './documentDevis.js';

// Options, variantes, acceptation et document client des devis (lot 5) :
// fonctions pures, sur les cas chiffrés du plan (casDevis.fixture.mjs).

const ctx = { taux: TAUX, date: DATE_CAS };
const cas = (id) => JSON.parse(JSON.stringify(CAS.find((c) => c.id === id).saisie));
const cts = (n) => Math.round(n * 100);
const geste = (contenu, vid, f) => fusionnerVue(contenu, vid, f(vueDeVariante(contenu, vid)));

// ── Options ────────────────────────────────────────────────────────────────
test('passer une ligne en option, la retenir, revenir : le total suit, rien d’autre ne bouge', () => {
  const c = normaliser(cas('cas3'));
  const total = calculer(c, ctx).total;
  const opt = passerEnOption(c, 'l7');
  assert.deepEqual(opt.blocs[2].lignes[2].option, { etat: 'proposee' });
  assert.equal(cts(calculer(opt, ctx).total), cts(total - 600), 'une option proposée sort du total');
  assert.deepEqual(calculer(opt, ctx).optionsHorsTotal.map((o) => [o.libelle, o.montant]), [['Prolongation horaire', 600]]);
  assert.equal(cts(calculer(etatOption(opt, 'l7', 'retenue'), ctx).total), cts(total), 'retenue, elle compte');
  assert.equal(cts(calculer(etatOption(opt, 'l7', 'refusee'), ctx).total), cts(total - 600));
  const retour = retirerOption(opt, 'l7');
  assert.equal(retour.blocs[2].lignes[2].option, null);
  assert.ok(memeContenu(nettoyer(retour), nettoyer(c)), 'revenir rend le contenu de départ');
});

test('bloc en option : un menu sous son id, un bloc de lignes ligne par ligne', () => {
  const c = normaliser(cas('cas1A'));
  const menu = c.blocs.find((b) => b.type === 'menu');
  const m = passerBlocEnOption(c, menu.id);
  assert.ok(blocEnOption(m.blocs.find((b) => b.id === menu.id)));
  assert.equal(calculer(m, ctx).total, 0, 'le menu proposé ne compte plus');
  assert.ok(!blocEnOption(retirerOptionsDuBloc(m, menu.id).blocs.find((b) => b.id === menu.id)));

  const l = passerBlocEnOption(normaliser(cas('cas3')), 'b3');
  assert.ok(l.blocs[2].lignes.every((x) => x.option?.etat === 'proposee'));
  assert.ok(blocEnOption(l.blocs[2]));
  assert.ok(retirerOptionsDuBloc(l, 'b3').blocs[2].lignes.every((x) => x.option === null));
});

// ── Variantes ──────────────────────────────────────────────────────────────
const deuxVariantes = () => {
  const r = ajouterVariante(normaliser(cas('cas3')), 'v1', 'Proposition premium');
  return { contenu: renommerVariante(r.contenu, 'v1', 'Proposition standard'), id: r.id };
};

test('ajouter une variante : elle copie la liste de blocs, tous partagés', () => {
  const { contenu, id } = deuxVariantes();
  assert.equal(id, 'v2');
  assert.deepEqual(contenu.variantes.map((v) => [v.id, v.nom, v.blocs.join(',')]), [
    ['v1', 'Proposition standard', 'b1,b2,b3,b4'], ['v2', 'Proposition premium', 'b1,b2,b3,b4'],
  ]);
  assert.equal(contenu.blocs.length, 4, 'aucun bloc copié');
  assert.equal(nbVariantesDuBloc(contenu, 'b2'), 2);
  // Un bloc partagé modifié change les deux variantes.
  const modifie = geste(contenu, 'v2', (v) => majLigne(v, 'l2', { prixUnitaire: 165 }));
  const totaux = calculer(modifie, ctx).variantes.map((v) => cts(v.total));
  assert.deepEqual(totaux, [cts(29450 + 92 * 20), cts(29450 + 92 * 20)]);
  // Une ligne ajoutée à un bloc partagé y entre pour les deux.
  assert.equal(normaliser(modifie).variantes.length, 2);
});

test('dupliquer un bloc pour une variante : copie propre à elle, l’autre garde l’original', () => {
  const { contenu } = deuxVariantes();
  const r = dupliquerPourVariante(contenu, 'v2', 'b2');
  assert.ok(r.id && r.id !== 'b2');
  const c = r.contenu;
  assert.deepEqual(c.variantes[0].blocs, ['b1', 'b2', 'b3', 'b4']);
  assert.deepEqual(c.variantes[1].blocs, ['b1', r.id, 'b3', 'b4'], 'à la même place');
  const copie = c.blocs.find((b) => b.id === r.id);
  assert.notEqual(copie.lignes[0].id, 'l2', 'lignes à ids neufs');
  // Premium : le menu passe à 165 dans la copie seulement.
  const premium = geste(c, 'v2', (v) => majLigne(v, copie.lignes[0].id, { prixUnitaire: 165 }));
  const calc = calculer(premium, ctx);
  assert.deepEqual(calc.variantes.map((v) => cts(v.total)), [cts(29450), cts(29450 + 92 * 20)]);
  assert.equal(cts(calc.total), cts(29450), 'avant l’acceptation, le total enregistré est celui de la première variante');
});

test('retirer un bloc d’une variante sans le supprimer ; supprimer le bloc l’ôte de toutes', () => {
  const { contenu } = deuxVariantes();
  const r = retirerDeVariante(contenu, 'v2', 'b1');
  assert.deepEqual(r.variantes[1].blocs, ['b2', 'b3', 'b4']);
  assert.deepEqual(r.variantes[0].blocs, ['b1', 'b2', 'b3', 'b4']);
  assert.ok(r.blocs.some((b) => b.id === 'b1'));
  assert.equal(nbVariantesDuBloc(r, 'b1'), 1);
  assert.deepEqual(retirerDeVariante(r, 'v1', 'b1').variantes[0].blocs, ['b1', 'b2', 'b3', 'b4'], 'jamais retiré de sa dernière variante');
  const sup = geste(contenu, 'v2', (v) => retirerBloc(v, 'b4'));
  assert.ok(!sup.blocs.some((b) => b.id === 'b4'));
  assert.ok(sup.variantes.every((v) => !v.blocs.includes('b4')));
});

test('un bloc neuf entre dans la variante affichée seulement ; supprimer une variante garde les blocs partagés', () => {
  const { contenu } = deuxVariantes();
  const r = ajouterBloc(vueDeVariante(contenu, 'v2'), { titre: 'Animation' });
  const c = fusionnerVue(contenu, 'v2', ajouterLigne(r.contenu, r.id, { libelle: 'DJ', prixUnitaire: 800, tvaCode: 'CH-NORMAL', tvaTaux: 8.1 }).contenu);
  assert.deepEqual(c.variantes[1].blocs, ['b1', 'b2', 'b3', 'b4', r.id]);
  assert.ok(!c.variantes[0].blocs.includes(r.id));
  const s = supprimerVariante(c, 'v2');
  assert.equal(s.variantes.length, 1);
  assert.ok(!s.blocs.some((b) => b.id === r.id), 'le bloc propre part avec sa variante');
  assert.deepEqual(s.blocs.map((b) => b.id), ['b1', 'b2', 'b3', 'b4']);
  assert.equal(varianteAffichee(c, 'v9'), 'v1');
});

test('enregistrer : une ligne sans taux dans une autre variante refuse, et nomme la variante', () => {
  const { contenu } = deuxVariantes();
  const r = ajouterBloc(vueDeVariante(contenu, 'v2'), { titre: 'Animation' });
  const c = fusionnerVue(contenu, 'v2', ajouterLigne(r.contenu, r.id, { libelle: 'DJ', prixUnitaire: 800 }).contenu);
  assert.equal(calculer(c, ctx).erreurs.length, 0, 'la première variante se calcule');
  const p = preparerEnregistrement({ form: { clientNom: 'Client' }, contenu: c, ...ctx });
  assert.equal(p.varianteId, 'v2');
  assert.match(p.erreur, /^Dans la variante « Proposition premium » : une ligne est sans taux de TVA/);
  assert.equal(varianteEnErreur(c, ctx).id, 'v2');
  assert.equal(varianteEnErreur(normaliser(cas('cas3')), ctx), null);
  assert.ok(preparerEnregistrement({ form: { clientNom: 'Client' }, contenu, ...ctx }).donnees, 'sans erreur, il enregistre');
});

// ── Acceptation ────────────────────────────────────────────────────────────
test('acceptation : variante retenue, options tranchées, « proposée » refusée par défaut', () => {
  const c4 = normaliser(cas('cas4'));
  const etats = etatsInitiaux(calculer(c4, ctx).options);
  assert.deepEqual(etats, { l2: 'retenue', l3: 'refusee', l4: 'refusee' });
  const definitif = contenuAccepte(c4, { etats });
  assert.deepEqual(definitif.blocs[1].lignes.map((l) => l.option.etat), ['retenue', 'refusee', 'refusee']);
  const calc = calculer(definitif, ctx);
  assert.equal(cts(calc.total), cts(2325));
  assert.equal(cts(calc.tva), cts(174.21));
  // Retenir le vin à l'acceptation : il entre dans la projection.
  const avecVin = calculer(contenuAccepte(c4, { etats: { ...etats, l4: 'retenue' } }), ctx);
  assert.equal(cts(avecVin.total), cts(2325 + 550));
  assert.ok(avecVin.lignes.some((l) => l.libelle === 'Vin'));

  // Cas 3 en deux variantes, la seconde retenue : son total devient le total.
  const { contenu } = deuxVariantes();
  const r = dupliquerPourVariante(contenu, 'v2', 'b2');
  const premium = geste(r.contenu, 'v2', (v) => majLigne(v, r.contenu.blocs.find((b) => b.id === r.id).lignes[0].id, { prixUnitaire: 165 }));
  const devis = { contenu: nettoyer(premium), total: 29450 };
  const p = preparerAcceptation(devis, { varianteRetenue: 'v2', etats: {}, ...ctx });
  assert.equal(p.change, true);
  assert.equal(p.contenu.varianteRetenue, 'v2');
  assert.equal(cts(p.total), cts(29450 + 92 * 20));
  assert.equal(cts(p.lignes.reduce((s, l) => s + cts(l.quantite * l.prixUnitaire) / 100, 0)), cts(p.total), 'projection = total');

  // Une variante, aucune option : rien ne change, le statut seul s'écrit.
  const simple = { contenu: nettoyer(normaliser(cas('cas3'))), total: 29450 };
  assert.equal(preparerAcceptation(simple, { ...ctx }).change, false);
  // Un devis v1 : statut seul, comme avant.
  assert.equal(preparerAcceptation({ contenu: null, total: 10 }, { ...ctx }).change, false);
});

test('un menu en option refusée ne part pas en cuisine', () => {
  const c = normaliser(cas('cas1A'));
  const menu = c.blocs.find((b) => b.type === 'menu');
  const refuse = contenuAccepte(passerEnOption(c, menu.id), { etats: { [menu.id]: 'refusee' } });
  const g = contenuPourGroupe(refuse);
  assert.ok(!g.variantes.find((v) => v.id === g.varianteRetenue).blocs.includes(menu.id));
  const retenu = contenuAccepte(passerEnOption(c, menu.id), { etats: { [menu.id]: 'retenue' } });
  assert.equal(contenuPourGroupe(retenu), retenu);
});

// ── Réglages du document ───────────────────────────────────────────────────
test('affichage et notes pour le client : défauts, et aucune clé neuve sans geste', () => {
  const c = normaliser(cas('cas3'));
  assert.deepEqual(affichageDe(c), { prixUnitaires: true, detailMenus: true, tvaParLigne: false, sousTotaux: true });
  assert.deepEqual(affichageDe(poserAffichage(c, { tvaParLigne: true })).tvaParLigne, true);
  assert.ok(!('notesClient' in nettoyer(poserNotesClient(c, '   '))), 'des notes vides ne créent pas de clé');
  assert.ok(memeContenu(nettoyer(c), nettoyer(nettoyer(c))), 'nettoyer est stable');
});

// ── Document client (PDF v2) ───────────────────────────────────────────────
const reglages = { raisonSociale: 'Auberge du Lac', rue: 'Quai', numero: '2', npa: '1000', localite: 'Lausanne', assujettiTva: true, numeroTva: 'CHE-123.456.789 TVA', acomptePct: 30, conditions: 'Annulation gratuite jusqu’à 30 jours.' };
const devisDe = (contenu, extra = {}) => ({
  id: 'd1', numero: 'DEV-2026-0012', clientNom: 'Famille Rochat', clientContact: 'Anne Rochat', clientEmail: 'a@exemple.ch',
  dateDevis: '2027-01-10', valideJusqu: '2027-02-10', dateEvenement: DATE_CAS, heure: '18:00', typeGroupe: 'mariage',
  notes: 'NOTE INTERNE : marge serrée', conditions: '', contenu: nettoyer(contenu), ...extra,
});

test('PDF du cas 4 : options hors total avec leur montant, aucune note interne, version imprimée', () => {
  const c = normaliser(cas('cas4'));
  c.blocs[1].lignes[0].noteInterne = 'NOTE INTERNE ligne';
  const p = payloadDevisV2(devisDe(poserNotesClient(c, 'Parking réservé pour vos invités.')), { reglages, etablissementNom: 'Auberge', ...ctx, version: 2 });
  assert.equal(p.titre, 'Devis DEV-2026-0012, version 2');
  assert.equal(cts(p.total), cts(2325));
  assert.equal(cts(p.tva), cts(174.21));
  assert.deepEqual(p.options, [{ libelle: 'Animation', montant: 600 }, { libelle: 'Vin', montant: 550 }]);
  const lignes = p.categories.flatMap((cat) => cat.blocs.flatMap((b) => b.lignes.map((l) => l.libelle)));
  assert.deepEqual(lignes, ['Menu', 'Apéritif'], 'les options non retenues ne sont pas dans les blocs');
  assert.equal(p.categories.flatMap((cat) => cat.blocs).find((b) => b.titre === 'Options').lignes[0].detail, 'Option retenue');
  assert.deepEqual(p.recapTva, [{ libelle: '8,1 %', ht: 2150.79, tva: 174.21, ttc: 2325 }]);
  assert.deepEqual(p.acompte, { libelle: 'Acompte demandé, 30 %', montant: 697.5, solde: 1627.5 });
  const texte = texteDuDocument(p);
  assert.ok(texte.includes('Options proposées, non comprises dans le total'));
  assert.ok(texte.includes('Parking réservé pour vos invités.'));
  assert.ok(texte.includes('Annulation gratuite'));
  assert.ok(texte.includes("Ce devis est valable jusqu'au 10.02.2027."));
  assert.ok(!/NOTE INTERNE/.test(JSON.stringify(p)), 'les notes internes ne sortent jamais');
});

test('PDF : détail des menus (plats gardés seulement), réglages d’affichage, variante et comparatif', () => {
  const c1 = normaliser(cas('cas1A'));
  const p = payloadDevisV2(devisDe(c1), { reglages, ...ctx, version: 1 });
  const menu = p.categories[0].blocs[0];
  const plats = menu.plats.flatMap((r) => r.plats);
  const retires = c1.blocs[0].plats.filter((x) => x.retire).map((x) => x.libelle);
  assert.ok(retires.length > 0 && retires.every((x) => !plats.includes(x)), 'un plat retiré ne s’imprime pas');
  const sansDetail = payloadDevisV2(devisDe(poserAffichage(c1, { detailMenus: false })), { reglages, ...ctx });
  assert.deepEqual(sansDetail.categories[0].blocs[0].plats, []);
  assert.equal(titreDevis({ numero: 'DEV-1' }, null), 'Devis DEV-1');

  const { contenu } = deuxVariantes();
  const r = dupliquerPourVariante(contenu, 'v2', 'b2');
  const premium = geste(r.contenu, 'v2', (v) => majLigne(v, r.contenu.blocs.find((b) => b.id === r.id).lignes[0].id, { prixUnitaire: 165 }));
  const d = devisDe(premium);
  const pv2 = payloadDevisV2(d, { reglages, ...ctx, varianteId: 'v2', version: 1 });
  assert.equal(pv2.variante, 'Proposition premium');
  assert.equal(cts(pv2.total), cts(29450 + 92 * 20));
  const comp = payloadComparatif(d, { reglages, ...ctx, version: 1 });
  assert.deepEqual(comp.variantes.map((v) => [v.nom, cts(v.total)]), [['Proposition standard', cts(29450)], ['Proposition premium', cts(31290)]]);
  assert.equal(comp.documents.length, 2);
  assert.equal(payloadComparatif(devisDe(c1), { reglages, ...ctx }), null, 'pas de comparatif à une variante');
  // Un devis v1 n'a pas de document v2.
  assert.equal(payloadDevisV2({ ...d, contenu: null }, { reglages, ...ctx }), null);
});
