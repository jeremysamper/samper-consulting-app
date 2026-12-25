// Doublure du mode PIN : une session ouverte par code est refusée au
// renouvellement quand le serveur l'aurait coupée (balayage de 5 minutes,
// poste révoqué, nouveau code d'invitation) ; les gestes des tablettes et
// des codes suivent les décisions du 11.12.2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consommerJetonPin, creerRpcPin, fonctionConnexionPin, personnesDeLaMaison, sessionPinCoupee } from './pinDemo.js';
import { executerRpc, fonctionBorne } from './rpc.js';

class ErreurRpc extends Error {
  constructor(message, code = 'P0001') {
    super(message);
    this.code = code;
  }
}
const RPC = creerRpcPin({ ErreurRpc });
const profil = (id, role) => ({ id, prenom: id, nom: 'X', role, etablissement_ids: ['etab-demo'], actif: true });
const ctx = (db, uid, aal = 'aal1', methode = 'password') => ({ db, uid, jwt: { aal, amr: [{ method: methode }] } });

// Une tablette verrouillée par la patronne, Hugo entré par son code.
function ouvrir() {
  const db = { profiles: [profil('claire', 'patron'), profil('hugo', 'cuisinier')] };
  const poste = RPC.poste_verrouiller(ctx(db, 'claire'), { p_etablissement_id: 'etab-demo', p_nom: 'Cuisine' });
  const r = fonctionConnexionPin(db, { action: 'entrer', jeton_poste: poste.jeton, user_id: 'hugo', pin: '1357' }, null);
  assert.equal(r.ok, true);
  assert.equal(consommerJetonPin(db, r.token_hash), 'hugo');
  return { db, poste };
}

test('une session admise se renouvelle', () => {
  const { db } = ouvrir();
  assert.equal(sessionPinCoupee(db, 'hugo'), false);
});

test('balayage : une personne désactivée est coupée', () => {
  const { db } = ouvrir();
  db.profiles.find((p) => p.id === 'hugo').actif = false;
  assert.equal(sessionPinCoupee(db, 'hugo'), true);
});

test('balayage : une maison retirée coupe la session', () => {
  const { db } = ouvrir();
  db.profiles.find((p) => p.id === 'hugo').etablissement_ids = ['etab-autre'];
  assert.equal(sessionPinCoupee(db, 'hugo'), true);
});

test('un poste révoqué coupe ses sessions', () => {
  const { db, poste } = ouvrir();
  RPC.poste_revoquer(ctx(db, 'claire'), { p_poste_id: poste.poste_id });
  assert.equal(sessionPinCoupee(db, 'hugo'), true);
});

test("une invitation laisse le code en place ; c'est le nouveau code qui ferme les sessions", () => {
  const { db, poste } = ouvrir();
  const { code } = RPC.pin_inviter(ctx(db, 'claire'), { p_user_id: 'hugo', p_etablissement_id: 'etab-demo' });
  assert.equal(sessionPinCoupee(db, 'hugo'), false);
  const entrer = (pin) => fonctionConnexionPin(db, { action: 'entrer', jeton_poste: poste.jeton, user_id: 'hugo', pin }, null);
  assert.equal(entrer('1357').ok, true);
  assert.equal(fonctionConnexionPin(db, { action: 'inscrire', jeton_poste: poste.jeton, code, pin: '4826' }, null).ok, true);
  assert.equal(sessionPinCoupee(db, 'hugo'), true);
  assert.equal(entrer('1357').ok, false);
  assert.equal(entrer('4826').ok, true);
});

test('un compte sans code reste affiché, et la personne choisit son code elle-même', () => {
  const { db, poste } = ouvrir();
  RPC.pin_effacer(ctx(db, 'claire'), { p_user_id: 'hugo', p_etablissement_id: 'etab-demo' });
  assert.equal(sessionPinCoupee(db, 'hugo'), true);
  const liste = () => fonctionConnexionPin(db, { action: 'personnes', jeton_poste: poste.jeton }, null).personnes;
  assert.deepEqual(liste().map((p) => [p.id, p.a_un_pin]), [['claire', true], ['hugo', false]]);
  assert.deepEqual(fonctionConnexionPin(db, { action: 'entrer', jeton_poste: poste.jeton, user_id: 'hugo', pin: '1357' }, null), { ok: false, erreur: 'PERSONNE_REFUSEE', sans_code: true });
  assert.deepEqual(RPC.pin_mon_etat(ctx(db, 'hugo')), { defini: false, maj_le: null });
  const claims = { sub: 'hugo', amr: [{ method: 'password' }] };
  assert.equal(fonctionConnexionPin(db, { action: 'changer_pin', nouveau_pin: '4826' }, claims).ok, true);
  assert.equal(RPC.pin_mon_etat(ctx(db, 'hugo')).defini, true);
  assert.equal(liste().every((p) => p.a_un_pin), true);
});

test('un compte masqué disparaît de la connexion et de la borne, dans sa maison seulement', () => {
  const { db, poste } = ouvrir();
  db.profiles.find((p) => p.id === 'hugo').etablissement_ids.push('etab-autre');
  const a = { p_etablissement_id: 'etab-demo' };
  assert.deepEqual(RPC.connexion_masques_lire(ctx(db, 'claire'), a), []);
  assert.throws(() => RPC.connexion_masques_definir(ctx(db, 'hugo'), { ...a, p_user_ids: ['claire'] }), { message: 'DROIT_REFUSE' });
  assert.deepEqual(RPC.connexion_masques_definir(ctx(db, 'claire'), { ...a, p_user_ids: ['hugo', 'inconnu'] }), ['hugo']);
  assert.deepEqual(fonctionConnexionPin(db, { action: 'personnes', jeton_poste: poste.jeton }, null).personnes.map((p) => p.id), ['claire']);
  assert.equal(fonctionConnexionPin(db, { action: 'entrer', jeton_poste: poste.jeton, user_id: 'hugo', pin: '1357' }, null).erreur, 'PERSONNE_REFUSEE');
  assert.deepEqual(personnesDeLaMaison(db, 'etab-autre').map((p) => p.id), ['hugo']);
  assert.deepEqual(RPC.connexion_masques_definir(ctx(db, 'claire'), { ...a, p_user_ids: [] }), []);
});

test('une personne masquée dans le Planning ne s\'affiche ni à la connexion ni à la borne', () => {
  const { db, poste } = ouvrir();
  db.profiles.find((p) => p.id === 'hugo').etablissement_ids.push('etab-autre');
  db.planning_masques = [{ etablissement_id: 'etab-demo', user_id: 'hugo' }];
  assert.deepEqual(fonctionConnexionPin(db, { action: 'personnes', jeton_poste: poste.jeton }, null).personnes.map((p) => p.id), ['claire']);
  assert.equal(fonctionConnexionPin(db, { action: 'entrer', jeton_poste: poste.jeton, user_id: 'hugo', pin: '1357' }, null).erreur, 'PERSONNE_REFUSEE');
  assert.deepEqual(personnesDeLaMaison(db, 'etab-autre').map((p) => p.id), ['hugo']);
  assert.deepEqual(RPC.connexion_masques_lire(ctx(db, 'claire'), { p_etablissement_id: 'etab-demo' }), []);
  db.planning_masques = [];
  assert.deepEqual(personnesDeLaMaison(db, 'etab-demo').map((p) => p.id), ['claire', 'hugo']);
});

test('le même code entre dans l\'app et pointe à la borne', () => {
  const { db, poste } = ouvrir();
  db.etablissements = [{ id: 'etab-demo', nom: 'Maison' }];
  db.shifts = [];
  const c = { ...ctx(db, 'claire'), inserer: (t, l) => { (db[t] ||= []).push(l); return l; }, maj: (t, l, v) => Object.assign(l, v) };
  const { jeton } = executerRpc(c, 'borne_declarer', { p_etablissement_id: 'etab-demo', p_nom: 'Entrée' });
  const borne = (corps) => fonctionBorne(c, { jeton_borne: jeton, ...corps });
  assert.deepEqual(borne({ action: 'borne_personnes' }).personnes.map((p) => p.id), ['claire', 'hugo']);
  const pointer = (pin, n) => borne({ action: 'pointer', user_id: 'hugo', pin, client_uuid: 'essai-' + n });
  assert.deepEqual([pointer('9753', 1).raison, pointer('1357', 2).raison], ['code_faux', 'arrivee']);
  // Rejoué : la même réponse, aucun second pointage.
  assert.deepEqual(pointer('1357', 2), { ok: true, raison: 'arrivee', doublon: true });
  assert.equal(db.shifts.length, 1);
  fonctionConnexionPin(db, { action: 'changer_pin', nouveau_pin: '4826' }, { sub: 'hugo', amr: [{ method: 'password' }] });
  assert.equal(pointer('1357', 3).raison, 'code_faux');
  assert.equal(pointer('4826', 4).raison, 'deja');
  assert.equal(fonctionConnexionPin(db, { action: 'entrer', jeton_poste: poste.jeton, user_id: 'hugo', pin: '4826' }, null).ok, true);
});

test("une session ouverte avant cette doublure n'est pas coupée", () => {
  assert.equal(sessionPinCoupee({ profiles: [] }, 'hugo'), false);
});

// Décision du 11.12.2026 : un patron entre par code sans double
// authentification. Avant, la doublure écartait un profil marqué totp: false.
function avecPatronSansFacteur() {
  const { db, poste } = ouvrir();
  db.profiles.push({ ...profil('marc', 'patron'), totp: false }, profil('jeremy', 'consultant'));
  return { db, poste };
}

test('un patron sans facteur est sur la liste et entre par code', () => {
  const { db, poste } = avecPatronSansFacteur();
  const liste = fonctionConnexionPin(db, { action: 'personnes', jeton_poste: poste.jeton }, null);
  assert.ok(liste.personnes.some((p) => p.id === 'marc'));
  const r = fonctionConnexionPin(db, { action: 'entrer', jeton_poste: poste.jeton, user_id: 'marc', pin: '1357' }, null);
  assert.equal(r.ok, true);
  assert.equal(consommerJetonPin(db, r.token_hash), 'marc');
  assert.equal(sessionPinCoupee(db, 'marc'), false);
});

test("le code d'un patron sans facteur vient du consultant ou de lui-même", () => {
  const { db, poste } = avecPatronSansFacteur();
  const peut = (uid) => RPC.pin_personnes_maison(ctx(db, uid), { p_etablissement_id: 'etab-demo' })
    .find((p) => p.user_id === 'marc').peut_inviter;
  assert.equal(peut('jeremy'), true);
  assert.equal(peut('marc'), true);
  assert.equal(peut('claire'), false);
  const { code } = RPC.pin_inviter(ctx(db, 'jeremy', 'aal2'), { p_user_id: 'marc', p_etablissement_id: 'etab-demo' });
  const r = fonctionConnexionPin(db, { action: 'inscrire', jeton_poste: poste.jeton, code, pin: '4826' }, null);
  assert.equal(r.ok, true);
});

// Décision du 11.12.2026 : le patron connecté par mot de passe gère les
// tablettes et les codes sans double authentification ; le consultant la
// garde ; une session PIN ne fait aucun de ces gestes (SESSION_PIN, point
// « Gestes sensibles » des précisions de la base).
test('un patron connecté par mot de passe gère les tablettes sans double authentification', () => {
  const { db, poste } = ouvrir();
  assert.ok(RPC.poste_renouveler(ctx(db, 'claire'), { p_poste_id: poste.poste_id }).expire_le);
  assert.ok(RPC.pin_inviter(ctx(db, 'claire'), { p_user_id: 'hugo', p_etablissement_id: 'etab-demo' }).code);
  RPC.poste_revoquer(ctx(db, 'claire'), { p_poste_id: poste.poste_id });
  assert.ok(db.demo_pin_postes[0].revoque_le);
});

test('une session PIN, même passée en aal2, ne fait aucun geste sensible', () => {
  const { db, poste } = ouvrir();
  for (const pin of [ctx(db, 'claire', 'aal1', 'otp'), ctx(db, 'claire', 'aal2', 'otp')]) {
    const refus = { message: 'SESSION_PIN', code: '42501' };
    assert.throws(() => RPC.poste_verrouiller(pin, { p_etablissement_id: 'etab-demo' }), refus);
    assert.throws(() => RPC.poste_renouveler(pin, { p_poste_id: poste.poste_id }), refus);
    assert.throws(() => RPC.poste_revoquer(pin, { p_poste_id: poste.poste_id }), refus);
    assert.throws(() => RPC.pin_inviter(pin, { p_user_id: 'hugo', p_etablissement_id: 'etab-demo' }), refus);
  }
  assert.equal(db.demo_pin_postes[0].revoque_le, null);
});

test('une session PIN garde la liste des tablettes, leur nom et les comptes masqués', () => {
  const { db, poste } = ouvrir();
  const pin = ctx(db, 'claire', 'aal1', 'otp');
  assert.equal(RPC.postes_lister(pin, { p_etablissement_id: 'etab-demo' }).length, 1);
  assert.ok(RPC.pin_personnes_maison(pin, { p_etablissement_id: 'etab-demo' }).length > 0);
  RPC.poste_renommer(pin, { p_poste_id: poste.poste_id, p_nom: 'Bar' });
  assert.deepEqual(RPC.connexion_masques_definir(pin, { p_etablissement_id: 'etab-demo', p_user_ids: ['hugo'] }), ['hugo']);
  assert.equal(db.demo_pin_postes[0].nom, 'Bar');
});

test('le consultant garde la double authentification', () => {
  const { db } = ouvrir();
  db.profiles.push(profil('jeremy', 'consultant'));
  assert.throws(() => RPC.poste_verrouiller(ctx(db, 'jeremy'), { p_etablissement_id: 'etab-demo' }), { message: 'AAL2_REQUIS' });
  assert.ok(RPC.poste_verrouiller(ctx(db, 'jeremy', 'aal2'), { p_etablissement_id: 'etab-demo' }).jeton);
  // Il n'entre jamais par code : l'aal2 seule le garde, quelle que soit la méthode.
  assert.ok(RPC.pin_inviter(ctx(db, 'jeremy', 'aal2', 'otp'), { p_user_id: 'hugo', p_etablissement_id: 'etab-demo' }).code);
});

// Compte de l'établissement (24.12.2026) : l'identifiant et le mot de passe
// ouvrent l'appareil, le code PIN ouvre la personne.
test("l'identifiant de l'établissement ouvre un appareil, puis chacun entre par son code", () => {
  const db = { profiles: [profil('claire', 'patron'), profil('hugo', 'cuisinier'), profil('jeremy', 'consultant')], etablissements: [{ id: 'etab-demo', nom: 'Maison' }, { id: 'etab-autre', nom: 'Autre' }] };
  const a = (reste) => ({ p_etablissement_id: 'etab-demo', ...reste });
  assert.equal(RPC.etablissement_acces_lire(ctx(db, 'claire'), a()), null);
  const definir = (reste, qui = ctx(db, 'claire')) => RPC.etablissement_acces_definir(qui, a(reste));
  assert.throws(() => definir({ p_identifiant: 'maison' }), { message: 'MOT_DE_PASSE_REQUIS' });
  assert.throws(() => definir({ p_identifiant: 'ma maison', p_mot_de_passe: 'long-assez-2026' }), { message: 'IDENTIFIANT_INVALIDE' });
  assert.throws(() => definir({ p_identifiant: 'maison', p_mot_de_passe: 'court' }), { message: 'MOT_DE_PASSE_COURT' });
  assert.throws(() => definir({ p_identifiant: 'maison', p_mot_de_passe: 'long-assez-2026' }, ctx(db, 'hugo')), { message: 'DROIT_REFUSE' });
  assert.throws(() => definir({ p_identifiant: 'maison', p_mot_de_passe: 'long-assez-2026' }, ctx(db, 'jeremy')), { message: 'AAL2_REQUIS' });
  assert.throws(() => definir({ p_identifiant: 'maison', p_mot_de_passe: 'long-assez-2026' }, ctx(db, 'claire', 'aal1', 'otp')), { message: 'SESSION_PIN' });
  const pose = definir({ p_identifiant: ' Maison ', p_mot_de_passe: 'long-assez-2026' });
  assert.equal(pose.identifiant, 'maison');
  assert.equal('mot_de_passe' in pose, false);
  assert.throws(() => RPC.etablissement_acces_definir(ctx(db, 'jeremy', 'aal2'), { p_etablissement_id: 'etab-autre', p_identifiant: 'maison', p_mot_de_passe: 'long-assez-2026' }), { message: 'IDENTIFIANT_PRIS', code: '23505' });
  // Mot de passe vide : celui en place reste.
  definir({ p_identifiant: 'maison-2' });
  const essai = (identifiant, mot) => fonctionConnexionPin(db, { action: 'ouvrir', identifiant, mot_de_passe: mot, nom: 'iPad' }, null);
  assert.deepEqual(essai('maison-2', 'faux'), { ok: false, erreur: 'IDENTIFIANTS_FAUX' });
  assert.deepEqual(essai('maison', 'long-assez-2026'), { ok: false, erreur: 'IDENTIFIANTS_FAUX' });
  const r = essai('MAISON-2', 'long-assez-2026');
  assert.equal(r.poste.etablissement_nom, 'Maison');
  assert.equal(fonctionConnexionPin(db, { action: 'entrer', jeton_poste: r.jeton, user_id: 'hugo', pin: '1357' }, null).ok, true);
  assert.deepEqual(RPC.postes_lister(ctx(db, 'claire'), a()).map((p) => p.nom), ['iPad']);
  // Retiré : plus d'ouverture, l'appareil déjà connecté le reste.
  RPC.etablissement_acces_retirer(ctx(db, 'claire'), a());
  assert.equal(essai('maison-2', 'long-assez-2026').erreur, 'IDENTIFIANTS_FAUX');
  assert.equal(fonctionConnexionPin(db, { action: 'personnes', jeton_poste: r.jeton }, null).ok, true);
});
