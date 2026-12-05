// QA-B5 (plan B1-QA, QA-L-c) : réserves de B-02A et B-02B, tableau du backlog
// P0-B (« Réserves de B-02A et B-02B »). Chaque test fige le comportement
// présent des gardes et l'annonce ; la règle de l'horaire en cours et celle de
// l'horaire pointé restent des décisions de Jérémy (DJ-QA-8), le test ne les
// tranche pas.
//
// Base locale seulement. Chaque test tient dans une transaction annulée de la
// base locale (profils d'essai, horaires et lignes hôtelières compris) : rien
// ne reste, aucun persona n'est modifié hors de la transaction.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { psql, sqlTexte, testComportement as test } from './outils.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const MARQUE = `essai-qab5-${Date.now().toString(36)}`;
const L = sqlTexte;
const Z = "(now() at time zone 'Europe/Zurich')";
const AUJ = `(${Z})::date`;
const HIER = `(${Z})::date - 1`;
const FUTUR = `(${Z})::date + 9`;
const DESACTIVE = 'refus:23514:HORAIRE_COMPTE_DESACTIVE';
const HORS = 'refus:23514:HORAIRE_HORS_ETABLISSEMENT';

const ESSAI = `create function pg_temp.essai(p_sql text, p_role text default null) returns text language plpgsql as $f$
declare v_etat text; v_detail text; v_message text;
begin
  begin
    if p_role is not null then perform set_config('role', p_role, true); end if;
    execute p_sql;
    if p_role is not null then perform set_config('role', 'none', true); end if;
    return 'ok';
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail, v_message = message_text;
    return 'refus:' || v_etat || ':' || coalesce(nullif(v_detail, ''), split_part(v_message, ':', 1));
  end;
end $f$;`;
const essai = (nom, sql, role = null) => `select '${nom}=' || pg_temp.essai($q$${sql}$q$${role ? `, ${L(role)}` : ''});`;
const horaire = (hid, etab, user, date, debut, fin) =>
  `insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values (${L(hid)}, ${L(etab)}, ${L(user)}, ${date}, ${debut}, ${fin})`;
const profil = (pid, etabs, actif = true) => `insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
  values (${L(pid)}, ${L(`${pid}@essai.test`)}, 'Essai', 'QA-B5', 'cuisinier', array[${etabs.map(L).join(',')}]::text[], ${actif});`;
const etat = (hid) => `(select coalesce((select date::text || ' ' || debut::text || '-' || fin::text || ' ' || coalesce(pointage_debut::text, '-') || '/' || coalesce(pointage_fin::text, '-') from public.shifts where id = ${L(hid)}), 'absent'))`;

function releve(sortie) {
  const r = {};
  for (const l of sortie.split(/\r?\n/)) {
    const m = /^([a-z_0-9]+)=(.*)$/.exec(l);
    if (m) r[m[1]] = m[2];
  }
  return r;
}
const uid = (s) => `${MARQUE}-${s}-${crypto.randomUUID().slice(0, 8)}`;

test('QA-B5, service de nuit (18 h à 2 h) : création toujours contrôlée, correction et prolongation libres tant que le début reste passé, passage vers le futur contrôlé ; le passage de minuit ne change rien', () => {
  const [p, q, h1, h2, h3] = ['p', 'q', 'h1', 'h2', 'h3'].map(uid);
  const r = releve(psql(`begin;
${ESSAI}
${profil(p, [A])}
${profil(q, [A], false)}
${essai('creation_actif', horaire(h1, A, p, HIER, "'18:00'", "'02:00'"))}
${essai('creation_desactive_passee', horaire(h2, A, q, HIER, "'18:00'", "'02:00'"))}
update public.profiles set actif = false where id = ${L(p)};
${essai('correction_fin', `update public.shifts set fin = '03:00' where id = ${L(h1)}`)}
${essai('prolongation', `update public.shifts set fin = '07:30' where id = ${L(h1)}`)}
${essai('correction_debut_passe', `update public.shifts set debut = '17:00' where id = ${L(h1)}`)}
select 'apres_corrections=' || ${etat(h1)};
${essai('vers_futur', `update public.shifts set date = ${FUTUR} where id = ${L(h1)}`)}
${essai('creation_nuit_future_desactive', horaire(h3, A, p, FUTUR, "'18:00'", "'02:00'"))}
select 'final=' || ${etat(h1)} || ',' || ${etat(h2)} || ',' || ${etat(h3)};
rollback;`));
  assert.equal(r.creation_actif, 'ok', 'horaire de nuit (fin avant début sur la même date) accepté pour une personne active');
  assert.equal(r.creation_desactive_passee, DESACTIVE, 'une création est toujours contrôlée, même pour une nuit passée');
  assert.equal(r.correction_fin, 'ok', 'compte désactivé : la fin d\'une nuit passée se corrige (début passé, aucun contrôle)');
  assert.equal(r.prolongation, 'ok', 'compte désactivé : la nuit passée se prolonge au matin suivant sans contrôle');
  assert.equal(r.correction_debut_passe, 'ok', 'un début avancé qui reste passé est une correction');
  assert.match(r.apres_corrections, /^\d{4}-\d{2}-\d{2} 17:00:00-07:30:00 -\/-$/);
  assert.equal(r.vers_futur, DESACTIVE, 'une nuit déplacée vers le futur est contrôlée');
  assert.equal(r.creation_nuit_future_desactive, DESACTIVE);
  assert.equal(r.final.split(',')[0], r.apres_corrections, 'le refus n\'a rien changé');
  assert.equal(r.final.split(',').slice(1).join(','), 'absent,absent');
});

test('QA-B5, horaire en cours (début passé, fin future) d\'une personne partie : la prolongation de la fin passe sans contrôle (comportement présent, règle à arbitrer, DJ-QA-8) ; un début repoussé dans le futur est contrôlé', () => {
  const [p, h] = ['p', 'h'].map(uid);
  const debut = `(${Z} - interval '1 hour')`;
  const r = releve(psql(`begin;
${ESSAI}
${profil(p, [A])}
${essai('creation', horaire(h, A, p, `${debut}::date`, `date_trunc('minute', ${debut})::time`, `date_trunc('minute', ${Z} + interval '1 hour')::time`))}
update public.profiles set actif = false where id = ${L(p)};
${essai('prolongation', `update public.shifts set fin = date_trunc('minute', ${Z} + interval '5 hours')::time where id = ${L(h)}`)}
select 'fin_prolongee=' || ((select fin from public.shifts where id = ${L(h)}) = date_trunc('minute', ${Z} + interval '5 hours')::time);
${essai('debut_futur', `update public.shifts set debut = date_trunc('minute', ${Z} + interval '30 minutes')::time, date = (${Z} + interval '30 minutes')::date where id = ${L(h)}`)}
${essai('meme_personne_memes_heures', `update public.shifts set user_id = ${L(p)}, fin = fin where id = ${L(h)}`)}
rollback;`));
  assert.equal(r.creation, 'ok');
  assert.equal(r.prolongation, 'ok', 'constat figé : la fin d\'un horaire en cours d\'une personne désactivée se prolonge (correction non contrôlée)');
  assert.equal(r.fin_prolongee, 'true');
  assert.equal(r.debut_futur, DESACTIVE, 'un début placé dans le futur fait de l\'horaire une nouvelle affectation');
  assert.equal(r.meme_personne_memes_heures, 'ok', 'même personne, mêmes heures : aucune affectation nouvelle');
});

test('QA-B5, changement d\'heure : la garde compare l\'heure locale de Zurich (timestamp sans fuseau) ; à la bascule d\'octobre, la seconde 02:30 est vue passée dès 02:45 du premier passage ; à celle de mars, 02:30 (heure qui n\'existe pas) est future à 01:45 et passée à 03:05, sans erreur', () => {
  const def = psql("select pg_get_functiondef('public.shifts_verif_affectation()'::regprocedure);");
  assert.ok(def.includes("(new.date + new.debut) > (pg_catalog.now() at time zone 'Europe/Zurich')"), 'expression de la garde inchangée (sinon ce test ne décrit plus la garde)');
  const r = releve(psql(`select 'oct_futur_vu=' || ((date '2026-10-25' + time '02:30') > (timestamptz '2026-10-25 00:45:00+00' at time zone 'Europe/Zurich'));
select 'oct_instant_reel_futur=' || (timestamptz '2026-10-25 01:30:00+00' > timestamptz '2026-10-25 00:45:00+00');
select 'oct_second_passage_futur_vu=' || ((date '2026-10-25' + time '02:30') > (timestamptz '2026-10-25 01:15:00+00' at time zone 'Europe/Zurich'));
select 'mars_avant=' || ((date '2027-03-28' + time '02:30') > (timestamptz '2027-03-28 00:45:00+00' at time zone 'Europe/Zurich'));
select 'mars_apres=' || ((date '2027-03-28' + time '02:30') > (timestamptz '2027-03-28 01:05:00+00' at time zone 'Europe/Zurich'));
select 'mars_local_0105=' || (timestamptz '2027-03-28 01:05:00+00' at time zone 'Europe/Zurich')::text;`));
  assert.equal(r.oct_futur_vu, 'false', 'octobre, 02:45 CEST (premier passage) : un horaire à 02:30 est vu passé');
  assert.equal(r.oct_instant_reel_futur, 'true', 'alors que la seconde 02:30 (01:30 UTC) est encore à venir');
  assert.equal(r.oct_second_passage_futur_vu, 'true', 'au second passage, à 02:15 CET, 02:30 est vu futur');
  assert.equal(r.mars_avant, 'true', 'mars, 01:45 CET : 02:30 (heure sautée) est futur');
  assert.equal(r.mars_apres, 'false', 'mars, 03:05 CEST : 02:30 est passé');
  assert.equal(r.mars_local_0105, '2027-03-28 03:05:00');
});

test('QA-B5, horaire déjà pointé : déplacé vers un autre jour passé, même personne, il passe, pointage gardé (la garde ne lit pas le pointage, comportement présent, règle à arbitrer avec Time Control) ; vers le futur, contrôlé', () => {
  const [p, h] = ['p', 'h'].map(uid);
  const r = releve(psql(`begin;
${ESSAI}
${profil(p, [A])}
${essai('creation', horaire(h, A, p, `${HIER} - 2`, "'09:00'", "'14:00'"))}
update public.shifts set pointage_debut = '09:04', pointage_fin = '14:02' where id = ${L(h)};
select 'pointe=' || ${etat(h)};
${essai('actif_vers_passe', `update public.shifts set date = ${HIER} - 6 where id = ${L(h)}`)}
update public.profiles set actif = false where id = ${L(p)};
${essai('desactive_vers_passe', `update public.shifts set date = ${HIER} - 9 where id = ${L(h)}`)}
select 'apres=' || ${etat(h)} || '|' || ((select date from public.shifts where id = ${L(h)}) = ${HIER} - 9);
${essai('desactive_vers_futur', `update public.shifts set date = ${FUTUR} where id = ${L(h)}`)}
rollback;`));
  assert.equal(r.creation, 'ok');
  assert.match(r.pointe, / 09:04:00\/14:02:00$/);
  assert.equal(r.actif_vers_passe, 'ok', 'constat figé : un horaire pointé change de jour (passé) sans refus');
  assert.equal(r.desactive_vers_passe, 'ok', 'constat figé : même pour une personne désactivée, tant que la date reste passée');
  assert.match(r.apres, / 09:04:00\/14:02:00\|true$/, 'pointage gardé avec la nouvelle date');
  assert.equal(r.desactive_vers_futur, DESACTIVE);
});

const HOTEL = [
  { table: 'chambres', ligne: (lid) => `insert into public.chambres (id, etablissement_id, numero) values (${L(lid)}, ${L(B)}, ${L(`${MARQUE}-${lid.slice(-8)}`)})` },
  { table: 'demandes', ligne: (lid) => `insert into public.demandes (id, etablissement_id, pole, titre) values (${L(lid)}, ${L(B)}, 'etages', ${L(`${MARQUE}-demande`)})` },
  { table: 'ordres_travail', ligne: (lid) => `insert into public.ordres_travail (id, etablissement_id, titre) values (${L(lid)}, ${L(B)}, ${L(`${MARQUE}-ordre`)})` },
  { table: 'activites', ligne: (lid) => `insert into public.activites (id, etablissement_id, titre, debut, fin) values (${L(lid)}, ${L(B)}, ${L(`${MARQUE}-activite`)}, now() + interval '2 days', now() + interval '2 days 1 hour')` },
];

test('QA-B5, maison figée : chambres, demandes, ordres_travail et activites ne changent jamais de maison (23514, code ETABLISSEMENT_FIXE ou préfixé), même pour le rôle de service ; un horaire qui change de maison passe par la garde', () => {
  const lignes = HOTEL.map((t) => ({ ...t, lid: crypto.randomUUID() }));
  const [p, h] = ['p', 'h'].map(uid);
  const r = releve(psql(`begin;
${ESSAI}
${lignes.map((t) => `${essai(`pose_${t.table}`, t.ligne(t.lid))}
${essai(`maison_${t.table}`, `update public.${t.table} set etablissement_id = ${L(A)} where id = ${L(t.lid)}`)}
${essai(`service_${t.table}`, `update public.${t.table} set etablissement_id = ${L(A)} where id = ${L(t.lid)}`, 'service_role')}
select 'reste_${t.table}=' || (select etablissement_id from public.${t.table} where id = ${L(t.lid)});`).join('\n')}
${profil(p, [A])}
${essai('horaire_pose', horaire(h, A, p, HIER, "'09:00'", "'14:00'"))}
${essai('horaire_vers_beta', `update public.shifts set etablissement_id = ${L(B)} where id = ${L(h)}`)}
${essai('horaire_vers_beta_service', `update public.shifts set etablissement_id = ${L(B)} where id = ${L(h)}`, 'service_role')}
rollback;`));
  for (const t of lignes) {
    assert.equal(r[`pose_${t.table}`], 'ok', `${t.table} : ligne d'essai posée`);
    assert.match(r[`maison_${t.table}`], /^refus:23514:([A-Z_]+_)?ETABLISSEMENT_FIXE$/, `${t.table} : ${r[`maison_${t.table}`]}`);
    assert.match(r[`service_${t.table}`], /^refus:23514:([A-Z_]+_)?ETABLISSEMENT_FIXE$/, `${t.table}, rôle de service : ${r[`service_${t.table}`]}`);
    assert.equal(r[`reste_${t.table}`], B, `${t.table} : maison inchangée`);
  }
  assert.equal(r.horaire_pose, 'ok');
  assert.equal(r.horaire_vers_beta, HORS, 'shifts : etablissement_id fait partie des colonnes surveillées par la garde');
  assert.equal(r.horaire_vers_beta_service, HORS, 'le rôle de service aussi');
});
