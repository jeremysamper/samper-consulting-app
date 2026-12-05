// Parcours locaux de QA-L-c (plan B1-QA, section 2.1) joués en SQL sur la base
// locale de la chaîne, gardes posées (B-02A, a2, garde de chevauchement) :
//   PV-14 : vitrine.avancer() avec les gardes posées (pg_cron n'est pas recréé :
//           appel direct) ;
//   PV-15 : points avec réglages actifs, puis suppression refusée d'un compte
//           qui a des points (B-01) ;
//   PV-21 : echange_decider vers une personne déjà prise à cette heure (23P01).
//
// Base locale seulement. Chaque test tient dans une transaction annulée :
// profils, horaires, réglages et lignes de la vitrine d'essai ne restent pas.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { persona, psql, sqlTexte as L, testComportement as test } from './outils.mjs';

const A = 'etab-alpha';
const MARQUE = `essai-qalc-${Date.now().toString(36)}`;
const Z = "(now() at time zone 'Europe/Zurich')";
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
const uid = (s) => `${MARQUE}-${s}-${crypto.randomUUID().slice(0, 8)}`;
const profil = (pid, role = 'cuisinier', actif = true) => `insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
  values (${L(pid)}, ${L(`${pid}@essai.test`)}, 'Essai', 'QA-L-c', ${L(role)}, array['${A}']::text[], ${actif});`;
const horaire = (hid, user, date, debut, fin) =>
  `insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values (${L(hid)}, ${L(A)}, ${L(user)}, ${date}, ${debut}, ${fin});`;
const claims = (cle) => `select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: persona(cle).id, role: 'authenticated' }))}, true) is not null;`;

function releve(sortie) {
  const r = {};
  for (const l of sortie.split(/\r?\n/)) {
    const m = /^([a-z_0-9]+)=(.*)$/.exec(l);
    if (m) r[m[1]] = m[2];
  }
  return r;
}

test('PV-14 : vitrine.avancer() écrit en session_replication_role = replica ; avec la garde des affectations, a2 et la garde de chevauchement posées, il avance un horaire d\'une personne désactivée et crée un chevauchement sans aucun refus ; les écritures ordinaires restent gardées ensuite', () => {
  const [p, q, s1, s2, s3, s4] = ['p', 'q', 's1', 's2', 's3', 's4'].map(uid);
  const r = releve(psql(`begin;
${ESSAI}
select 'gardes=' || (select count(*) from pg_trigger where tgrelid = 'public.shifts'::regclass and tgname in ('trg_shifts_verif_affectation', 'trg_shifts_verif_chevauchement_ins', 'trg_shifts_verif_chevauchement_maj') and tgenabled = 'O')
  || '|' || has_table_privilege('authenticated', 'public.shifts', 'delete')::text;
select 'pg_cron=' || (select count(*) from pg_extension where extname = 'pg_cron');
${profil(p)}
${profil(q)}
${horaire(s1, p, `(${Z})::date + 20`, "'09:00'", "'14:00'")}
${horaire(s2, p, `(${Z})::date + 19`, "'10:00'", "'13:00'")}
${horaire(s3, q, `(${Z})::date + 30`, "'09:00'", "'14:00'")}
update public.profiles set actif = false where id = ${L(q)};
insert into vitrine.lignes (table_nom, ligne_id) values ('shifts', ${L(s2)}), ('shifts', ${L(s3)});
select 'avance=' || vitrine.avancer(1);
select 'journal=' || (select lignes || '|' || coalesce(array_to_string(echecs, ' ; '), '') from vitrine.journal order by le desc limit 1);
select 'dates=' || (select (date - (${Z})::date)::text from public.shifts where id = ${L(s2)}) || ',' || (select (date - (${Z})::date)::text from public.shifts where id = ${L(s3)});
select 'chevauchements=' || (select count(*) from public.shifts a join public.shifts b on b.user_id = a.user_id and b.date = a.date and a.id < b.id
  and (a.date + a.debut, a.date + a.fin) overlaps (b.date + b.debut, b.date + b.fin) where a.user_id = ${L(p)});
${essai('ordinaire_chevauchement', horaire(s4, p, `(${Z})::date + 20`, "'11:00'", "'12:00'").replace(/;$/, ''))}
${essai('ordinaire_desactive', `update public.shifts set date = date + 1 where id = ${L(s3)}`)}
rollback;`));
  assert.equal(r.gardes, '3|false', 'gardes actives (O) et DELETE retiré à authenticated (a2) : état de la chaîne');
  assert.equal(r.avance, '2', 'les deux horaires de la vitrine avancent d\'un jour');
  assert.equal(r.dates, '20,31');
  assert.equal(r.chevauchements, '1', 'constat figé : chevauchement créé sans refus (garde contournée, voulu pour la vitrine seule)');
  assert.match(r.journal, /^2\|/, `journal de la vitrine : ${r.journal}`);
  assert.equal(r.ordinaire_chevauchement, 'refus:23P01:HORAIRE_CHEVAUCHEMENT', 'hors de la vitrine, la garde de chevauchement refuse');
  assert.equal(r.ordinaire_desactive, 'refus:23514:HORAIRE_COMPTE_DESACTIVE', 'hors de la vitrine, la garde des affectations refuse');
  console.log(`PV-14 ${JSON.stringify(r)}`);
});

test('PV-15 : réglages des points actifs, un pointage à l\'heure verse des points ; la suppression du compte est ensuite refusée (23503, points_mouvements en RESTRICT), points et profil intacts', () => {
  const [p, h] = ['p', 'h'].map(uid);
  const r = releve(psql(`begin;
${ESSAI}
insert into public.points_reglages (etablissement_id, actif) values (${L(A)}, true)
  on conflict (etablissement_id) do update set actif = true;
${profil(p)}
${horaire(h, p, `(${Z})::date`, `date_trunc('minute', ${Z})::time`, `(date_trunc('minute', ${Z}) + interval '4 hours')::time`)}
-- Service planifié avant ce jour (points_programme) : sans suivi, created_at fait foi, il est reculé.
update public.shifts set created_at = now() - interval '2 days' where id = ${L(h)};
update public.shifts set pointage_debut = debut where id = ${L(h)};
select 'points=' || (select count(*) || '|' || coalesce(sum(points), 0) from public.points_mouvements where user_id = ${L(p)});
${essai('suppression', `delete from public.profiles where id = ${L(p)}`)}
${essai('suppression_service', `delete from public.profiles where id = ${L(p)}`, 'service_role')}
select 'apres=' || (select count(*) from public.profiles where id = ${L(p)}) || '|' || (select count(*) from public.points_mouvements where user_id = ${L(p)});
rollback;`));
  const [nb, total] = r.points.split('|').map(Number);
  assert.ok(nb >= 1 && total > 0, `points versés au pointage à l'heure : ${r.points}`);
  assert.match(r.suppression, /^refus:23503:/, r.suppression);
  assert.match(r.suppression_service, /^refus:23503:/, 'le rôle de service aussi');
  assert.equal(r.apres, `1|${nb}`, 'profil et points intacts');
});

test('PV-21 : echange_decider vers une personne déjà prise à cette heure est refusé (23P01, garde de chevauchement) ; horaire et échange inchangés ; vers une personne libre, accepté', () => {
  const [p1, p2, p3, s1, s2, s3] = ['p1', 'p2', 'p3', 's1', 's2', 's3'].map(uid);
  const [prise, libre] = [crypto.randomUUID(), crypto.randomUUID()];
  const titulaire = `(select user_id from public.shifts where id = ${L(s1)})`;
  const r = releve(psql(`begin;
${ESSAI}
${profil(p1)}
${profil(p2)}
${profil(p3)}
${horaire(s1, p1, `(${Z})::date + 15`, "'15:00'", "'19:00'")}
${horaire(s2, p2, `(${Z})::date + 15`, "'16:00'", "'20:00'")}
${horaire(s3, p1, `(${Z})::date + 16`, "'15:00'", "'19:00'")}
insert into public.echanges_horaires (id, etablissement_id, shift_id, demandeur, repreneur, statut) values
  (${L(prise)}, ${L(A)}, ${L(s1)}, ${L(p1)}, ${L(p2)}, 'repris'),
  (${L(libre)}, ${L(A)}, ${L(s3)}, ${L(p1)}, ${L(p3)}, 'repris');
${claims('patron_alpha')}
${essai('vers_prise', `select public.echange_decider(${L(prise)}::uuid, true)`, 'authenticated')}
select 'apres_refus=' || (${titulaire} = ${L(p1)})::text || '|' || (select statut from public.echanges_horaires where id = ${L(prise)});
${essai('vers_libre', `select public.echange_decider(${L(libre)}::uuid, true)`, 'authenticated')}
select 'apres=' || ((select user_id from public.shifts where id = ${L(s3)}) = ${L(p3)})::text || '|' || (select statut from public.echanges_horaires where id = ${L(libre)});
rollback;`));
  assert.equal(r.vers_prise, 'refus:23P01:HORAIRE_CHEVAUCHEMENT', r.vers_prise);
  assert.equal(r.apres_refus, 'true|repris', 'horaire et échange inchangés après le refus');
  assert.equal(r.vers_libre, 'ok');
  assert.equal(r.apres, 'true|valide');
});
