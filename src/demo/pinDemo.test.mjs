// Doublure du mode PIN : une session ouverte par code est refusée au
// renouvellement quand le serveur l'aurait coupée (balayage de 5 minutes,
// poste révoqué, nouveau code d'invitation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consommerJetonPin, creerRpcPin, fonctionConnexionPin, sessionPinCoupee } from './pinDemo.js';

class ErreurRpc extends Error {
  constructor(message, code = 'P0001') {
    super(message);
    this.code = code;
  }
}
const RPC = creerRpcPin({ ErreurRpc });
const profil = (id, role) => ({ id, prenom: id, nom: 'X', role, etablissement_ids: ['etab-demo'], actif: true });
const ctx = (db, uid, aal = 'aal1') => ({ db, uid, jwt: { aal } });

// Une tablette verrouillée par la patronne, Hugo entré par son code.
function ouvrir() {
  const db = { profiles: [profil('claire', 'patron'), profil('hugo', 'cuisinier')] };
  const poste = RPC.poste_verrouiller(ctx(db, 'claire', 'aal2'), { p_etablissement_id: 'etab-demo', p_nom: 'Cuisine' });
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
  RPC.poste_revoquer(ctx(db, 'claire', 'aal2'), { p_poste_id: poste.poste_id });
  assert.equal(sessionPinCoupee(db, 'hugo'), true);
});

test('un nouveau code ferme les sessions de la personne', () => {
  const { db } = ouvrir();
  RPC.pin_inviter(ctx(db, 'claire', 'aal2'), { p_user_id: 'hugo', p_etablissement_id: 'etab-demo' });
  assert.equal(sessionPinCoupee(db, 'hugo'), true);
});

test("une session ouverte avant cette doublure n'est pas coupée", () => {
  assert.equal(sessionPinCoupee({ profiles: [] }, 'hugo'), false);
});
