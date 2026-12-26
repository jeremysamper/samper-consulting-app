import test from 'node:test';
import assert from 'node:assert/strict';
import { creerRpcFiche, poserIdentiteCaisse } from './ficheEtablissementDemo.js';

class ErreurRpc extends Error { constructor(m, code) { super(m); this.code = code; } }
const RPC = creerRpcFiche({ ErreurRpc });
const base = () => ({
  profiles: [
    { id: 'c', role: 'consultant', etablissement_ids: [] }, { id: 'p', role: 'patron', etablissement_ids: ['a'] },
    { id: 's', role: 'serveur', etablissement_ids: ['a'] },
  ],
  etablissements: [{ id: 'a', nom: 'A', adresse: 'Rue 1, 1950 Sion' }, { id: 'b', nom: 'B' }],
  facturation_reglages: [], caisse_reglages: [{ etablissement_id: 'a', config: { grille: 'dense', legal: { raison_sociale: 'Ancien SA' } } }],
  etablissement_notes: [{ etablissement_id: 'a', notes: 'Pour moi' }],
});
const ctx = (db, uid) => ({ db, uid, maj: (_t, l, v) => Object.assign(l, v), inserer: (t, l) => { db[t].push(l); return l; } });
const ecrire = (db, uid, fiche, etab = 'a') => RPC.etablissement_fiche_enregistrer(ctx(db, uid), { p_etab: etab, p_fiche: fiche });

test('qui lit la fiche, et qui voit les notes', () => {
  const db = base();
  assert.equal(RPC.etablissement_fiche_lire(ctx(db, 'c'), { p_etab: 'a' }).notes, 'Pour moi');
  const patron = RPC.etablissement_fiche_lire(ctx(db, 'p'), { p_etab: 'a' });
  assert.equal(patron.notes, null);
  assert.equal(patron.raison_sociale, 'Ancien SA', 'la saisie faite dans la caisse est reprise');
  assert.throws(() => RPC.etablissement_fiche_lire(ctx(db, 's'), { p_etab: 'a' }), { code: '42501' });
  assert.throws(() => RPC.etablissement_fiche_lire(ctx(db, 'p'), { p_etab: 'b' }), { code: '42501' });
});

test('une saisie du patron arrive dans la facturation et dans la caisse', () => {
  const db = base();
  const r = ecrire(db, 'p', { tel: '027 111 11 11', raison_sociale: 'A Sàrl', rue: 'Rue', numero: '1', npa: '1950', localite: 'Sion', iban: 'CH93 0076 2011 6238 5295 7', heures_semaine: 43.5 });
  assert.equal(r.etablissement.ccnt_heures_semaine, 43.5);
  assert.equal(db.facturation_reglages[0].telephone, '027 111 11 11');
  assert.deepEqual(db.caisse_reglages[0].config, { grille: 'dense', legal: { raison_sociale: 'A Sàrl', adresse: 'Rue 1', localite: '1950 Sion' } });
  ecrire(db, 'p', { raison_sociale: '' });
  assert.equal('raison_sociale' in db.caisse_reglages[0].config.legal, false, 'un champ vidé se vide partout');
});

test('le patron ne change ni le nom ni les notes, et une valeur fausse est refusée', () => {
  const db = base();
  assert.throws(() => ecrire(db, 'p', { nom: 'B' }), { code: '42501' });
  assert.throws(() => ecrire(db, 'p', { notes: '' }), { code: '42501' });
  assert.throws(() => ecrire(db, 'c', { heures_semaine: 40 }), { code: '22023' });
  assert.throws(() => ecrire(db, 'c', { iban: 'FR76' }), { code: '22023' });
  assert.equal(db.etablissements[0].nom, 'A');
});

test('un ancien poste ne remet pas une ancienne raison sociale', () => {
  const db = base();
  ecrire(db, 'p', { raison_sociale: 'A Sàrl' });
  const ligne = { etablissement_id: 'a', config: { grille: 'large', legal: { raison_sociale: 'Ancien SA' } } };
  poserIdentiteCaisse(db, ligne);
  assert.deepEqual(ligne.config, { grille: 'large', legal: { raison_sociale: 'A Sàrl' } });
});
