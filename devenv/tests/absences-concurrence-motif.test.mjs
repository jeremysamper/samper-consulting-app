// QA-B7 (plan B1-QA, QA-L-c) : P0-B-03, identités et réserves restantes.
// Suppression concurrente d'une absence pendant la correction de son motif,
// dans les deux ordres ; requête de correspondance des deux tables, prête pour
// un contrôle planifié (devenv/controles/absences-correspondance.sql). La clé
// étrangère composite reste une étude (B2) : rien n'est posé ici.
//
// Base locale seulement. Profil et absences d'essai marqués (MARQUE), retirés à
// la fin ; deux sessions réelles (psql en fond et l'API avec un vrai jeton).
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connecter, persona, psql, psqlEnFond, sqlTexte as L, testComportement as test } from './outils.mjs';

const A = 'etab-alpha';
const MARQUE = `essai-qab7-${Date.now().toString(36)}`;
const PERSONNE = `${MARQUE}-salarie`;
const CONTROLE = fs.readFileSync(new URL('../controles/absences-correspondance.sql', import.meta.url), 'utf8');
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
const c = {};
let n = 0;

function absence(motif = 'conge') {
  const id = `${MARQUE}-abs-${(n += 1)}`;
  psql(`insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut)
    values (${L(id)}, ${L(A)}, ${L(PERSONNE)}, ${L(motif)}, '2027-06-0${n}', '2027-06-0${n}', 'acceptee');`);
  return id;
}
const etat = (id) => psql(`select (select count(*) from public.absences where id = ${L(id)}) || '/' || (select count(*) from public.absences_motifs where absence_id = ${L(id)});`);
const controle = () => psql(CONTROLE.replace(/--[^\n]*\n/g, '\n').trim().replace(/;?\s*$/, ';')).trim();

before(async () => {
  c.patron = await connecter('patron_alpha');
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(PERSONNE)}, ${L(`${PERSONNE}@essai.test`)}, 'Essai', 'QA-B7', 'cuisinier', array['${A}']::text[], true);`);
});

after(() => {
  psql(`delete from public.absences where id like ${L(`${MARQUE}%`)};
    delete from public.absences_motifs where absence_id like ${L(`${MARQUE}%`)};
    delete from public.profiles where id = ${L(PERSONNE)};`);
  assert.equal(psql(`select (select count(*) from public.absences where id like ${L(`${MARQUE}%`)}) + (select count(*) from public.absences_motifs where absence_id like ${L(`${MARQUE}%`)}) + (select count(*) from public.profiles where id = ${L(PERSONNE)});`), '0');
});

test('QA-B7, suppression d\'abord : la correction du motif lancée pendant la suppression attend, puis ne recrée rien (aucune ligne confidentielle orpheline) ; constat : l\'appel rend un succès sans effet', async () => {
  const id = absence();
  assert.equal(etat(id), '1/1');
  const suppression = psqlEnFond(`begin;
delete from public.absences where id = ${L(id)};
select pg_sleep(1.5);
commit;`);
  await attendre(400);
  const debut = Date.now();
  const r = await c.patron.rpc('absence_motif_corriger', { p_absence_id: id, p_motif: 'formation' });
  const attente = Date.now() - debut;
  await suppression;
  assert.equal(r.error, null, `constat figé : aucune erreur rendue (${JSON.stringify(r.error)})`);
  assert.ok(attente >= 600, `la correction a attendu la fin de la suppression (${attente} ms)`);
  assert.equal(etat(id), '0/0', 'absence et ligne confidentielle supprimées, rien de recréé');
});

test('QA-B7, correction d\'abord : la suppression lancée pendant la correction attend, puis retire l\'absence et sa ligne confidentielle', async () => {
  const id = absence();
  const correction = psqlEnFond(`begin;
select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: persona('patron_alpha').id, role: 'authenticated' }))}, true) is not null;
set local role authenticated;
select public.absence_motif_corriger(${L(id)}, 'formation');
reset role;
select pg_sleep(1.5);
commit;`);
  await attendre(400);
  const debut = Date.now();
  const r = await c.patron.from('absences').delete().eq('id', id).select('id');
  const attente = Date.now() - debut;
  await correction;
  assert.equal(r.error, null, JSON.stringify(r.error));
  assert.equal(r.data?.length, 1, 'la suppression a porté');
  assert.ok(attente >= 600, `la suppression a attendu la fin de la correction (${attente} ms)`);
  assert.equal(etat(id), '0/0');
});

test('QA-B7, requête de correspondance (devenv/controles/absences-correspondance.sql) : quatre zéros sur la base locale ; un désalignement posé hors des déclencheurs (rôle de réplication, transaction annulée) est vu', () => {
  assert.equal(controle(), '0|0|0|0', 'base locale alignée');
  const id = absence('vacances');
  const vu = psql(`begin;
set local session_replication_role = replica;
update public.absences_motifs set user_id = ${L(persona('cuisinier_alpha').id)} where absence_id = ${L(id)};
delete from public.absences_motifs where absence_id = ${L(absence('ferie'))};
${CONTROLE.replace(/--[^\n]*\n/g, '\n').trim().replace(/;?\s*$/, ';')}
rollback;`).split(/\r?\n/).find((l) => /^\d+\|\d+\|\d+\|\d+$/.test(l));
  assert.equal(vu, '1|0|0|1', 'une absence sans ligne et une personne différente sont comptées');
  assert.equal(controle(), '0|0|0|0', 'transaction annulée : base de nouveau alignée');
});
