// Affectations entre établissements (lot P0-B-02, 03.12.2026) : un horaire ou
// une affectation hôtelière ne vise qu'une personne active de sa maison.
//
// Migrations installées dans la base locale :
//   supabase/migrations/20261203_horaires_affectation_garde.sql  (B-02A, shifts)
//   supabase/migrations/20261203_hotel_affectation_garde.sql     (B-02B, chambres,
//     demandes, ordres_travail, activites)
//
// Base locale seulement. Essais en SQL dans des transactions annulées : les
// personas du jeu de données n'y sont modifiés que le temps de la transaction.
// Essais par l'API avec de vrais jetons locaux, sur des profils et des lignes
// d'essai marqués (MARQUE), retirés à la fin. Après chaque refus, l'état réel
// de la base est relu : une ligne absente du retour de l'API n'est pas une
// écriture refusée. Aucun horaire d'un persona n'est validé en base : les
// autres fichiers de test, qui tournent en même temps, relèvent les leurs.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { connecter, clientService, persona, psql, psqlEnFond, sqlTexte, testComportement as test, testSchema } from './outils.mjs';
import { planReprendre } from '../../src/modules/planning/planningDuplication.js';

const A = 'etab-alpha';
const B = 'etab-beta';
const MARQUE = `essai-affect-${Date.now().toString(36)}`;
const L = sqlTexte;
const id = (cle) => persona(cle).id;
const ZURICH = "(now() at time zone 'Europe/Zurich')";
const FUTUR = `(${ZURICH})::date + 17`;
const PASSE = `(${ZURICH})::date - 13`;
const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const HORAIRES = fichier('20261203_horaires_affectation_garde.sql');
const HORAIRES_RETOUR = fichier('20261203_horaires_affectation_garde.rollback.sql');
const HOTEL = fichier('20261203_hotel_affectation_garde.sql');
const HOTEL_RETOUR = fichier('20261203_hotel_affectation_garde.rollback.sql');
// Profils d'essai (pas de compte Auth) : un compte désactivé de Bêta, une
// personne active de Bêta, une personne des deux maisons, une personne partie
// d'Alpha (pour la duplication).
const INACTIF_BETA = `${MARQUE}-inactif-beta`;
const ACTIF_BETA = `${MARQUE}-actif-beta`;
const MULTI = `${MARQUE}-multi`;
const PARTI_ALPHA = `${MARQUE}-parti-alpha`;
const RLS = /row-level security/i;
const claims = (cle) => `select set_config('request.jwt.claims', json_build_object('sub', ${L(id(cle))}, 'role', 'authenticated')::text, true);`;
const c = {};
let service;

/** Valeurs « nom=valeur » d'une sortie psql ; les étiquettes de commande sont écartées. */
function releve(sortie) {
  const r = {};
  for (const l of sortie.split(/\r?\n/)) {
    const m = /^([a-z_0-9]+)=(.*)$/.exec(l);
    if (m) r[m[1]] = m[2];
  }
  return r;
}

/** Texte d'une migration sans ses lignes begin; et commit;, pour la jouer dans une transaction annulée. */
const sansTransaction = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/)
  .filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');

/**
 * Fonction d'essai de la session : exécute un ordre, sous un rôle si demandé,
 * et rend « ok » ou « refus:<SQLSTATE>:<code métier> » au lieu de lever (le
 * code métier vient de DETAIL, sinon du début du message). L'ordre refusé est
 * annulé seul (sous-transaction), le rôle revient à postgres.
 */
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
const horaire = (hid, etab, user, date = FUTUR, debut = '09:00', fin = '14:00') =>
  `insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values (${L(hid)}, ${L(etab)}, ${L(user)}, ${date}, ${L(debut)}, ${L(fin)})`;
const HORS = 'refus:23514:HORAIRE_HORS_ETABLISSEMENT';
// Personne inconnue : la clé étrangère vers profiles (déclencheur AFTER interne,
// qui part avant la garde) refuse, comme avant P0-B-02.
const INCONNUE = 'refus:23503:Key (user_id)=(00000000-0000-4000-8000-00000000ffff) is not present in table "profiles".';
const DESACTIVE = 'refus:23514:HORAIRE_COMPTE_DESACTIVE';
const jourIso = (expr) => psql(`select (${expr})::text;`);

before(async () => {
  service = clientService();
  for (const cle of ['consultant', 'patron_alpha', 'gouvernante_beta', 'receptionniste_beta']) c[cle] = await connecter(cle);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif) values
    (${L(INACTIF_BETA)}, ${L(`${INACTIF_BETA}@essai.test`)}, 'Essai', 'Inactif', 'femme_de_chambre', array['${B}']::text[], false),
    (${L(ACTIF_BETA)}, ${L(`${ACTIF_BETA}@essai.test`)}, 'Essai', 'Actif', 'femme_de_chambre', array['${B}']::text[], true),
    (${L(MULTI)}, ${L(`${MULTI}@essai.test`)}, 'Essai', 'Multi', 'cuisinier', array['${A}', '${B}']::text[], true),
    (${L(PARTI_ALPHA)}, ${L(`${PARTI_ALPHA}@essai.test`)}, 'Essai', 'Parti', 'cuisinier', array['${A}']::text[], true);`);
});

after(() => {
  psql(`delete from public.shifts where id like ${L(`${MARQUE}%`)} or user_id like ${L(`${MARQUE}%`)};
    delete from public.chambres where numero like ${L(`${MARQUE}%`)};
    delete from public.demandes where titre like ${L(`${MARQUE}%`)};
    delete from public.ordres_travail where titre like ${L(`${MARQUE}%`)};
    delete from public.activites where titre like ${L(`${MARQUE}%`)};
    delete from public.profiles where id like ${L(`${MARQUE}%`)};`);
  const restes = psql(`select (select count(*) from public.shifts where id like ${L(`${MARQUE}%`)} or user_id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.chambres where numero like ${L(`${MARQUE}%`)})
    + (select count(*) from public.demandes where titre like ${L(`${MARQUE}%`)})
    + (select count(*) from public.ordres_travail where titre like ${L(`${MARQUE}%`)})
    + (select count(*) from public.activites where titre like ${L(`${MARQUE}%`)})
    + (select count(*) from public.profiles where id like ${L(`${MARQUE}%`)});`);
  assert.equal(restes, '0', 'aucune ligne d\'essai ne reste');
});

// ---------------------------------------------------------------------------
// B-02A : horaires (shifts), en SQL
// ---------------------------------------------------------------------------

test('horaires, ajout : personne active de la maison et multisite permis ; autre maison, compte désactivé, sans maison, personne inconnue refusés ; base relue', () => {
  const k = `${MARQUE}-ajout`;
  const r = releve(psql(`begin;
${ESSAI}
${essai('actif', horaire(`${k}-1`, A, id('cuisinier_alpha')))}
${essai('autre_maison', horaire(`${k}-2`, A, id('cuisinier_beta')))}
${essai('desactive', horaire(`${k}-3`, A, id('desactive_alpha')))}
${essai('desactive_passe', horaire(`${k}-4`, A, id('desactive_alpha'), PASSE))}
${essai('sans_maison', horaire(`${k}-5`, A, id('sans_etablissement')))}
${essai('inconnue', horaire(`${k}-6`, A, '00000000-0000-4000-8000-00000000ffff'))}
${essai('multi_alpha', horaire(`${k}-7`, A, id('patron_multi')))}
${essai('multi_beta', horaire(`${k}-8`, B, id('patron_multi')))}
${essai('consultant_beta', horaire(`${k}-9`, B, id('consultant')))}
select 'poses=' || string_agg(id, ',' order by id) from public.shifts where id like ${L(`${k}%`)};
rollback;`));
  assert.equal(r.actif, 'ok');
  assert.equal(r.autre_maison, HORS);
  assert.equal(r.desactive, DESACTIVE);
  assert.equal(r.desactive_passe, DESACTIVE, 'tout ajout est contrôlé, même daté dans le passé');
  assert.equal(r.sans_maison, HORS);
  assert.equal(r.inconnue, INCONNUE);
  assert.equal(r.multi_alpha, 'ok');
  assert.equal(r.multi_beta, 'ok');
  assert.equal(r.consultant_beta, 'ok');
  assert.equal(r.poses, [1, 7, 8, 9].map((n) => `${k}-${n}`).join(','), 'seuls les ajouts permis sont en base');
});

test('horaires, réattribution : vers une autre maison, un compte désactivé ou sans maison refusée, même sur un horaire passé ; changement de maison refusé ; vers un collègue actif permise', () => {
  const k = `${MARQUE}-reattrib`;
  // Horaire passé que la collègue peut reprendre sans chevauchement : la garde
  // de chevauchement (20261204c) refuserait sinon la réattribution, qui n'est
  // pas ce que ce test mesure.
  const plage = (t) => `tsrange(${t}.date + ${t}.debut, ${t}.date + ${t}.fin + case when ${t}.fin < ${t}.debut then interval '1 day' else interval '0' end, '[)')`;
  const passe = psql(`select s.id from public.shifts s where s.user_id = ${L(id('cuisinier_alpha'))} and s.date < (${ZURICH})::date
    and not exists (select 1 from public.shifts o where o.user_id = ${L(id('cuisiniere_b_alpha'))} and o.etablissement_id = s.etablissement_id
      and o.date between s.date - 1 and s.date + 1 and ${plage('o')} && ${plage('s')})
    order by s.date desc, s.id limit 1;`);
  assert.ok(passe, 'un horaire passé du cuisinier d\'Alpha existe, que sa collègue peut reprendre sans chevauchement');
  const titulaires = `(select string_agg(id || '>' || user_id || '@' || etablissement_id, ',' order by id) from public.shifts where id in (${L(`${k}-1`)}, ${L(passe)}))`;
  const r = releve(psql(`begin;
${ESSAI}
${horaire(`${k}-1`, A, id('cuisinier_alpha'))};
select 'avant=' || ${titulaires};
${essai('vers_autre_maison', `update public.shifts set user_id = ${L(id('cuisinier_beta'))} where id = ${L(`${k}-1`)}`)}
${essai('vers_desactive', `update public.shifts set user_id = ${L(id('desactive_alpha'))} where id = ${L(`${k}-1`)}`)}
${essai('vers_sans_maison', `update public.shifts set user_id = ${L(id('sans_etablissement'))} where id = ${L(`${k}-1`)}`)}
${essai('passe_vers_desactive', `update public.shifts set user_id = ${L(id('desactive_alpha'))} where id = ${L(passe)}`)}
${essai('autre_maison_meme_personne', `update public.shifts set etablissement_id = ${L(B)} where id = ${L(`${k}-1`)}`)}
select 'apres_refus=' || ${titulaires};
${essai('vers_collegue', `update public.shifts set user_id = ${L(id('cuisiniere_b_alpha'))} where id = ${L(`${k}-1`)}`)}
${essai('passe_vers_collegue', `update public.shifts set user_id = ${L(id('cuisiniere_b_alpha'))} where id = ${L(passe)}`)}
select 'apres=' || ${titulaires};
rollback;`));
  for (const cle of ['vers_autre_maison', 'vers_sans_maison', 'autre_maison_meme_personne']) assert.equal(r[cle], HORS, cle);
  for (const cle of ['vers_desactive', 'passe_vers_desactive']) assert.equal(r[cle], DESACTIVE, cle);
  assert.equal(r.apres_refus, r.avant, 'aucun refus n\'a changé la base');
  assert.equal(r.vers_collegue, 'ok');
  assert.equal(r.passe_vers_collegue, 'ok');
  assert.equal(r.apres, r.avant.replaceAll(id('cuisinier_alpha'), id('cuisiniere_b_alpha')));
});

test('horaires, correction : un horaire passé d\'un compte désactivé ou parti se corrige ; sa date ne passe pas dans le futur (20.11 vers 20.12) ; ses horaires futurs restent, se reprennent, ne se replanifient pas', () => {
  const k = `${MARQUE}-correction`;
  const p = L(id('cuisinier_alpha'));
  const passe = psql(`select id from public.shifts where user_id = ${p} and date < (${ZURICH})::date - 1 and pointage_debut is not null order by date desc, id limit 1;`);
  assert.ok(passe, 'un horaire passé et pointé du cuisinier d\'Alpha existe');
  const etat = `(select date - (${ZURICH})::date || '|' || debut || '|' || fin || '|' || coalesce(note, '') || '|' || coalesce(pointage_fin::text, '') from public.shifts where id = ${L(passe)})`;
  const futur = `(select count(*) || '|' || string_agg(user_id || '|' || debut || '|' || coalesce(poste, ''), ',') from public.shifts where id = ${L(`${k}-f`)})`;
  // Vers un autre jour passé : 28 jours plus tôt, hors des quatre semaines
  // semées, la date ne tombe sur aucun autre horaire de la même personne (la
  // garde de chevauchement, 20261204c, refuserait la correction).
  const phase = (nom) => `
select '${nom}_avant=' || ${etat};
${essai(`${nom}_note`, `update public.shifts set note = 'corrigé ${nom}', pointage_fin = '16:10' where id = ${L(passe)}`)}
${essai(`${nom}_heures`, `update public.shifts set debut = debut - interval '30 minutes', fin = fin + interval '15 minutes' where id = ${L(passe)}`)}
${essai(`${nom}_vers_passe`, `update public.shifts set date = date - 28 where id = ${L(passe)}`)}
select '${nom}_corrige=' || ${etat};
${essai(`${nom}_vers_futur`, `update public.shifts set date = ${FUTUR} where id = ${L(passe)}`)}
${essai(`${nom}_heures_futur`, `update public.shifts set date = ((${ZURICH}) + interval '3 hours')::date, debut = ((${ZURICH}) + interval '3 hours')::time, fin = ((${ZURICH}) + interval '4 hours')::time where id = ${L(passe)}`)}
select '${nom}_final=' || ${etat};
select '${nom}_futur=' || ${futur};
${essai(`${nom}_futur_poste`, `update public.shifts set poste = 'à reprendre ${nom}', note = 'à reprendre' where id = ${L(`${k}-f`)}`)}
${essai(`${nom}_futur_heures`, `update public.shifts set debut = '10:00' where id = ${L(`${k}-f`)}`)}
${essai(`${nom}_futur_date`, `update public.shifts set date = date + 1 where id = ${L(`${k}-f`)}`)}
select '${nom}_futur_apres=' || ${futur};`;
  const r = releve(psql(`begin;
${ESSAI}
${horaire(`${k}-f`, A, id('cuisinier_alpha'))};
update public.profiles set actif = false where id = ${p};
${phase('desactive')}
update public.profiles set actif = true, etablissement_ids = array['${B}']::text[] where id = ${p};
${phase('parti')}
${essai('reprise', `update public.shifts set user_id = ${L(id('cuisiniere_b_alpha'))} where id = ${L(`${k}-f`)}`)}
select 'repris=' || ${futur};
rollback;`));
  for (const [nom, refus] of [['desactive', DESACTIVE], ['parti', HORS]]) {
    assert.equal(r[`${nom}_note`], 'ok', `${nom} : note et pointage corrigés`);
    assert.equal(r[`${nom}_heures`], 'ok', `${nom} : heures corrigées`);
    assert.equal(r[`${nom}_vers_passe`], 'ok', `${nom} : date vers un autre jour passé`);
    assert.notEqual(r[`${nom}_corrige`], r[`${nom}_avant`], `${nom} : la correction est en base`);
    assert.equal(r[`${nom}_vers_futur`], refus, `${nom} : la date seule passe dans le futur`);
    assert.equal(r[`${nom}_heures_futur`], refus, `${nom} : aujourd'hui, début dans trois heures`);
    assert.equal(r[`${nom}_final`], r[`${nom}_corrige`], `${nom} : les refus n'ont rien changé`);
    assert.match(r[`${nom}_futur`], /^1\|/, `${nom} : l'horaire futur existant reste en place`);
    assert.equal(r[`${nom}_futur_poste`], 'ok', `${nom} : poste et note d'un horaire futur restent modifiables`);
    assert.equal(r[`${nom}_futur_heures`], refus, `${nom} : un horaire futur ne se replanifie pas`);
    assert.equal(r[`${nom}_futur_date`], refus, `${nom} : un horaire futur ne se déplace pas`);
    assert.match(r[`${nom}_futur_apres`], new RegExp(`^1\\|${id('cuisinier_alpha')}\\|09:00:00\\|à reprendre ${nom}$`));
  }
  assert.equal(r.reprise, 'ok', 'reprise par un collègue actif');
  assert.match(r.repris, new RegExp(`^1\\|${id('cuisiniere_b_alpha')}\\|`));
});

test('horaires : « futur » se lit sur l\'heure du serveur à Zurich, quel que soit le fuseau de la session', () => {
  const k = `${MARQUE}-heure`;
  // Personne d'essai sans horaire, posée dans la transaction : un horaire semé
  // du jour recouperait l'horaire du test (garde de chevauchement, 20261204c).
  const p = L(`${k}-p`);
  const debutPasse = `(${ZURICH}) - interval '2 hours'`;
  const debutFutur = `(${ZURICH}) + interval '2 hours'`;
  const tour = (fuseau) => `
set local timezone = '${fuseau}';
${essai(`${fuseau.replace(/\W/g, '_').toLowerCase()}_fin`, `update public.shifts set fin = fin + interval '1 minute' where id = ${L(`${k}-1`)}`)}
${essai(`${fuseau.replace(/\W/g, '_').toLowerCase()}_futur`, `update public.shifts set date = (${debutFutur})::date, debut = (${debutFutur})::time where id = ${L(`${k}-1`)}`)}`;
  const r = releve(psql(`begin;
${ESSAI}
insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
  values (${p}, ${L(`${k}-p@essai.test`)}, 'Essai', 'Heure', 'cuisinier', array['${A}']::text[], true);
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin)
  values (${L(`${k}-1`)}, ${L(A)}, ${p}, (${debutPasse})::date, (${debutPasse})::time, (${debutPasse})::time + interval '1 hour');
update public.profiles set actif = false where id = ${p};
${tour('Europe/Zurich')}
${tour('Pacific/Kiritimati')}
${tour('Pacific/Pago_Pago')}
${tour('UTC')}
rollback;`));
  for (const f of ['europe_zurich', 'pacific_kiritimati', 'pacific_pago_pago', 'utc']) {
    assert.equal(r[`${f}_fin`], 'ok', `${f} : un horaire commencé il y a deux heures se corrige`);
    assert.equal(r[`${f}_futur`], DESACTIVE, `${f} : son début déplacé dans deux heures est réévalué`);
  }
});

test('horaires : le rôle de service et une fonction SECURITY DEFINER (echange_decider) passent par les mêmes contrôles ; base relue', () => {
  const k = `${MARQUE}-service`;
  const versInactif = crypto.randomUUID();
  const versCollegue = crypto.randomUUID();
  const titulaire = (n) => `(select user_id from public.shifts where id = ${L(`${k}-${n}`)})`;
  const r = releve(psql(`begin;
${ESSAI}
${essai('service_autre_maison', horaire(`${k}-1`, A, id('cuisinier_beta')), 'service_role')}
${essai('service_desactive', horaire(`${k}-2`, A, id('desactive_alpha')), 'service_role')}
${essai('service_actif', horaire(`${k}-3`, A, id('cuisinier_alpha')), 'service_role')}
${essai('service_reattrib', `update public.shifts set user_id = ${L(id('cuisinier_beta'))} where id = ${L(`${k}-3`)}`, 'service_role')}
${horaire(`${k}-4`, A, id('cuisinier_alpha'), FUTUR, '15:00', '19:00')};
insert into public.echanges_horaires (id, etablissement_id, shift_id, demandeur, repreneur, statut) values
  (${L(versInactif)}, ${L(A)}, ${L(`${k}-3`)}, ${L(id('cuisinier_alpha'))}, ${L(id('desactive_alpha'))}, 'repris'),
  (${L(versCollegue)}, ${L(A)}, ${L(`${k}-4`)}, ${L(id('cuisinier_alpha'))}, ${L(id('cuisiniere_b_alpha'))}, 'repris');
select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: id('patron_alpha'), role: 'authenticated' }))}, true) is not null;
${essai('echange_vers_inactif', `select public.echange_decider(${L(versInactif)}::uuid, true)`, 'authenticated')}
select 'apres_refus=' || ${titulaire(3)} || '|' || (select statut from public.echanges_horaires where id = ${L(versInactif)});
${essai('echange_vers_collegue', `select public.echange_decider(${L(versCollegue)}::uuid, true)`, 'authenticated')}
select 'apres=' || ${titulaire(4)} || '|' || (select statut from public.echanges_horaires where id = ${L(versCollegue)});
select 'poses=' || string_agg(id, ',' order by id) from public.shifts where id like ${L(`${k}%`)};
rollback;`));
  assert.equal(r.service_autre_maison, HORS);
  assert.equal(r.service_desactive, DESACTIVE);
  assert.equal(r.service_actif, 'ok');
  assert.equal(r.service_reattrib, HORS);
  assert.equal(r.echange_vers_inactif, DESACTIVE, 'echange_decider (SECURITY DEFINER) ne réattribue pas à un compte désactivé');
  assert.equal(r.apres_refus, `${id('cuisinier_alpha')}|repris`, 'horaire et échange inchangés après le refus');
  assert.equal(r.echange_vers_collegue, 'ok');
  assert.equal(r.apres, `${id('cuisiniere_b_alpha')}|valide`);
  assert.equal(r.poses, `${k}-3,${k}-4`);
});

test('horaires, concurrence : un retrait de maison en cours ne bloque pas l\'ajout (horaire futur gardé, à reprendre) ; validé avant, il le fait refuser', async () => {
  const k = `${MARQUE}-concurrence`;
  const pid = `${MARQUE}-profil-concurrence`;
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(pid)}, ${L(`${pid}@essai.test`)}, 'Essai', 'Concurrence', 'cuisinier', array['${A}']::text[], true);`);
  try {
    // Session 1 : un consultant retire Alpha du profil, transaction ouverte 6 s.
    const retrait = psqlEnFond(`begin;
update public.profiles set etablissement_ids = '{}'::text[] where id = ${L(pid)};
select pg_sleep(6), ${L(MARQUE)};
commit;`);
    const retraitEnCours = () => psql(`select count(*) from pg_stat_activity where query like '%pg_sleep(6)%' and query like ${L(`%${MARQUE}%`)} and pid <> pg_backend_pid();`);
    let enCours = '0';
    for (let n = 0; n < 50 && enCours === '0'; n += 1) {
      await new Promise((ok) => setTimeout(ok, 100));
      enCours = retraitEnCours();
    }
    assert.equal(enCours, '1', 'le retrait est en cours, non validé');
    // Session 2 : un gestionnaire ajoute un horaire futur pendant ce temps.
    const pendant = releve(psql(`begin;
${ESSAI}
select 'lu=' || array_to_string(etablissement_ids, ',') from public.profiles where id = ${L(pid)};
${essai('ajout', horaire(`${k}-1`, A, pid))}
commit;`));
    const toujoursEnCours = retraitEnCours();
    await retrait;
    assert.equal(pendant.lu, A, 'l\'ajout lit l\'état validé : le profil a encore Alpha');
    assert.equal(pendant.ajout, 'ok');
    assert.equal(toujoursEnCours, '1', 'l\'ajout s\'est terminé sans attendre la validation du retrait');
    assert.equal(psql(`select array_to_string(etablissement_ids, ',') || '|' || (select count(*) from public.shifts where id = ${L(`${k}-1`)}) from public.profiles where id = ${L(pid)};`), '|1',
      'retrait validé, horaire futur gardé (affectation à reprendre)');
    // Retrait validé avant : l'ajout suivant est refusé, rien n'est écrit.
    const ensuite = releve(psql(`begin;
${ESSAI}
${essai('ajout', horaire(`${k}-2`, A, pid))}
commit;`));
    assert.equal(ensuite.ajout, HORS);
    assert.equal(psql(`select string_agg(id, ',' order by id) from public.shifts where user_id = ${L(pid)};`), `${k}-1`);
  } finally {
    psql(`delete from public.shifts where user_id = ${L(pid)}; delete from public.profiles where id = ${L(pid)};`);
  }
});

// ---------------------------------------------------------------------------
// B-02A : horaires, par l'API (vrais jetons)
// ---------------------------------------------------------------------------

test('API, duplication réelle : « Reprendre la semaine » avec un horaire d\'une personne partie part en une insertion refusée en entier, base inchangée ; sans cet horaire, le reste de l\'équipe passe (transaction annulée)', async () => {
  // Semaine source : la dernière semaine du jeu de données. Semaine cible : le
  // premier lundi futur après elle (vide). La personne partie a un horaire
  // dans la semaine source, posé quand elle était encore active.
  const source = psql(`select date_trunc('week', max(date))::date::text from public.shifts where etablissement_id = ${L(A)} and id not like 'essai%';`);
  const cible = psql(`select (date_trunc('week', greatest(${L(source)}::date + 7, (${ZURICH})::date + 7)))::date::text;`);
  const recul = Math.round((Date.parse(cible) - Date.parse(source)) / (7 * 86400000));
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste)
    values (${L(`${MARQUE}-dup-source`)}, ${L(A)}, ${L(PARTI_ALPHA)}, ${L(source)}::date + 2, '09:00', '14:00', 'cuisinier');
    update public.profiles set actif = false where id = ${L(PARTI_ALPHA)};`);
  const finCible = jourIso(`${L(cible)}::date + 6`);
  const compterCible = () => psql(`select count(*) from public.shifts where etablissement_id = ${L(A)} and date between ${L(cible)} and ${L(finCible)};`);
  const avant = compterCible();

  const { data: lus, error: lecture } = await c.patron_alpha.from('shifts').select('*').eq('etablissement_id', A).gte('date', source).lte('date', jourIso(`${L(source)}::date + 6`));
  assert.equal(lecture, null);
  const existants = lus.map((s) => ({ id: s.id, etablissementId: s.etablissement_id, userId: s.user_id, date: s.date, debut: s.debut.slice(0, 5), fin: s.fin.slice(0, 5), pause: s.pause || 0, poste: s.poste || '', typeShift: s.type_shift || 'simple', statut: s.statut || 'confirmé', note: s.note || '', pointageDebut: s.pointage_debut, pointageFin: s.pointage_fin }));
  const plan = planReprendre({ semaine: cible, recul, existants, estAbsent: null, etablissementId: A, aPartirDu: jourIso(`(${ZURICH})::date`) });
  const partis = plan.aCreer.filter((s) => s.userId === PARTI_ALPHA).length;
  assert.equal(partis, 1, 'le plan du front recopie l\'horaire de la personne partie');
  assert.ok(plan.aCreer.length - partis >= 10, `le plan copie aussi l'équipe (${plan.aCreer.length - partis} horaires)`);

  // Même charge que bridge.db.createShifts : une seule requête insert([...]).
  const charge = plan.aCreer.map((s, i) => ({
    id: `${MARQUE}-dup-${i}`, etablissement_id: s.etablissementId, user_id: s.userId, date: s.date, debut: s.debut, fin: s.fin,
    pause: s.pause ?? 0, poste: s.poste || null, type_shift: s.typeShift || 'simple', statut: s.statut || 'confirmé',
    pointage_debut: null, pointage_fin: null, note: s.note || null,
  }));
  const refus = await c.patron_alpha.from('shifts').insert(charge).select('id');
  assert.equal(refus.error?.code, '23514');
  assert.equal(refus.error?.details, 'HORAIRE_COMPTE_DESACTIVE');
  assert.equal(refus.error?.message, 'Ce compte est désactivé : un nouvel horaire ne peut pas lui être attribué.');
  assert.equal(compterCible(), avant, 'insertion groupée refusée en entier : aucun horaire de l\'équipe n\'est créé');

  // Sans l'horaire de la personne partie, la même charge passe : sous le rôle
  // authenticated et le jeton du patron (policies et garde), dans une
  // transaction annulée, pour ne valider aucun horaire de l'équipe pendant que
  // les autres fichiers de test relèvent les leurs.
  const equipe = charge.filter((s) => s.user_id !== PARTI_ALPHA);
  const reussite = releve(psql(`begin;
${claims('patron_alpha')}
set local role authenticated;
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, poste, type_shift, statut, pointage_debut, pointage_fin, note)
  select id, etablissement_id, user_id, date, debut, fin, pause, poste, type_shift, statut, pointage_debut, pointage_fin, note
    from json_populate_recordset(null::public.shifts, ${L(JSON.stringify(equipe))});
select 'poses=' || count(*) from public.shifts where etablissement_id = ${L(A)} and date between ${L(cible)} and ${L(finCible)};
rollback;`));
  assert.equal(Number(reussite.poses), Number(avant) + equipe.length, 'sans l\'horaire de la personne partie, la même copie passe');
  assert.equal(compterCible(), avant);
});

test('API, rôles : la gouvernante planifie sa maison, pas une autre ni un compte désactivé ; la réception reste refusée (droit) ; le rôle de service passe par la garde ; sans accès, le refus des policies ne dit rien de la personne ; base relue', async () => {
  const k = `${MARQUE}-api`;
  const date = jourIso(FUTUR);
  const ligne = (n, etab, user) => ({ id: `${k}-${n}`, etablissement_id: etab, user_id: user, date, debut: '08:00', fin: '15:00' });
  const compter = () => psql(`select count(*) from public.shifts where id like ${L(`${k}%`)};`);

  const permis = await c.gouvernante_beta.from('shifts').insert(ligne(1, B, ACTIF_BETA)).select('id');
  assert.equal(permis.error, null, JSON.stringify(permis.error));
  const autreMaison = await c.gouvernante_beta.from('shifts').insert(ligne(2, B, id('cuisinier_alpha'))).select('id');
  assert.equal(autreMaison.error?.details, 'HORAIRE_HORS_ETABLISSEMENT');
  const inactif = await c.gouvernante_beta.from('shifts').insert(ligne(3, B, INACTIF_BETA)).select('id');
  assert.equal(inactif.error?.details, 'HORAIRE_COMPTE_DESACTIVE');
  const reattrib = await c.gouvernante_beta.from('shifts').update({ user_id: INACTIF_BETA }).eq('id', `${k}-1`).select('id');
  assert.equal(reattrib.error?.details, 'HORAIRE_COMPTE_DESACTIVE');
  const reception = await c.receptionniste_beta.from('shifts').insert(ligne(4, B, ACTIF_BETA)).select('id');
  assert.equal(reception.error?.code, '42501', 'la réception n\'a pas le droit Modifier du planning (inchangé)');
  const serviceHors = await service.from('shifts').insert(ligne(5, A, id('cuisinier_beta'))).select('id');
  assert.equal(serviceHors.error?.details, 'HORAIRE_HORS_ETABLISSEMENT');
  const consultant = await c.consultant.from('shifts').insert([ligne(6, A, MULTI), ligne(7, B, MULTI)]).select('id');
  assert.equal(consultant.error, null, 'multisite : une personne des deux maisons, dans chacune');
  // Sans accès à la maison visée : les policies refusent avant la garde (code
  // et message d'avant P0-B-02), le même refus que la personne y soit active,
  // désactivée ou inconnue (pas de renseignement sur une autre maison).
  const refusSansAcces = [];
  for (const [n, user] of [[8, id('cuisinier_beta')], [9, INACTIF_BETA], [10, '00000000-0000-4000-8000-00000000ffff']]) {
    const sansAcces = await c.patron_alpha.from('shifts').insert(ligne(n, B, user)).select('id');
    assert.equal(sansAcces.error?.code, '42501', `personne ${n}`);
    assert.match(sansAcces.error?.message || '', RLS, `personne ${n}`);
    refusSansAcces.push(JSON.stringify([sansAcces.error.code, sansAcces.error.message, sansAcces.error.details, sansAcces.error.hint]));
  }
  assert.equal(new Set(refusSansAcces).size, 1, `même refus pour les trois personnes : ${refusSansAcces.join(' / ')}`);
  // Dans une fonction SECURITY DEFINER (policies sans effet, ici le
  // propriétaire postgres) avec le jeton d'un compte sans accès à Bêta : la
  // garde refuse l'accès, la même réponse pour toute personne existante ; une
  // personne inconnue est refusée avant par la clé étrangère.
  const definer = releve(psql(`begin;
${ESSAI}
${claims('patron_alpha')}
${essai('actif', horaire(`${k}-d1`, B, id('cuisinier_beta')))}
${essai('inactif', horaire(`${k}-d2`, B, INACTIF_BETA))}
${essai('inconnu', horaire(`${k}-d3`, B, '00000000-0000-4000-8000-00000000ffff'))}
rollback;`));
  for (const cas of ['actif', 'inactif']) assert.equal(definer[cas], 'refus:42501:HORAIRE_ETABLISSEMENT_NON_AUTORISE', cas);
  assert.equal(definer.inconnu, INCONNUE);

  assert.equal(psql(`select string_agg(id || '>' || user_id, ',' order by id) from public.shifts where id like ${L(`${k}%`)};`),
    [`${k}-1>${ACTIF_BETA}`, `${k}-6>${MULTI}`, `${k}-7>${MULTI}`].join(','));
  psql(`delete from public.shifts where id like ${L(`${k}%`)};`);
  assert.equal(compter(), '0');
});

// ---------------------------------------------------------------------------
// B-02B : affectations hôtelières
// ---------------------------------------------------------------------------

const TABLES_HOTEL = [
  {
    table: 'chambres', col: 'attribuee_a', code: 'CHAMBRE_ATTRIBUTION', voisin: 'CHAMBRE_ATTRIBUTION_HORS_ETABLISSEMENT',
    ligne: (lid, p) => `insert into public.chambres (id, etablissement_id, numero, attribuee_a) values (${L(lid)}, ${L(B)}, ${L(`${MARQUE}-${lid.slice(0, 8)}`)}, ${p})`,
    autre: `notes = 'ménage fait'`, temoin: 'notes',
  },
  {
    table: 'demandes', col: 'assignee_a', code: 'DEMANDE_ASSIGNATION', voisin: 'ASSIGNEE_INCONNU',
    ligne: (lid, p) => `insert into public.demandes (id, etablissement_id, pole, titre, assignee_a) values (${L(lid)}, ${L(B)}, 'etages', ${L(`${MARQUE}-demande`)}, ${p})`,
    autre: `statut = 'faite'`, temoin: 'statut',
  },
  {
    table: 'ordres_travail', col: 'assigne_a', code: 'ORDRE_ASSIGNATION', voisin: 'ASSIGNE_INCONNU',
    ligne: (lid, p) => `insert into public.ordres_travail (id, etablissement_id, titre, assigne_a) values (${L(lid)}, ${L(B)}, ${L(`${MARQUE}-ordre`)}, ${p})`,
    autre: `statut = 'termine'`, temoin: 'statut',
  },
  {
    table: 'activites', col: 'responsable', code: 'ACTIVITE_RESPONSABLE', voisin: 'RESPONSABLE_INCONNU',
    ligne: (lid, p) => `insert into public.activites (id, etablissement_id, titre, debut, fin, responsable) values (${L(lid)}, ${L(B)}, ${L(`${MARQUE}-activite`)}, now() + interval '2 days', now() + interval '2 days 1 hour', ${p})`,
    autre: 'annulee = true', temoin: 'annulee',
  },
];

for (const t of TABLES_HOTEL) {
  test(`hôtel, ${t.table}.${t.col} : vide permis ; personne active de la maison permise ; autre maison et compte désactivé refusés ; personne inchangée non contrôlée ; base relue`, () => {
    const [actif, vide, hors, inactif] = [1, 2, 3, 4].map(() => crypto.randomUUID());
    const fdc = L(ACTIF_BETA);
    const ligneDe = (lid) => `(select coalesce(${t.col}, '-') || '|' || coalesce(${t.temoin}::text, '-') from public.${t.table} where id = ${L(lid)})`;
    const maj = (valeur) => `update public.${t.table} set ${t.col} = ${valeur} where id = ${L(actif)}`;
    const r = releve(psql(`begin;
${ESSAI}
${essai('ajout_actif', t.ligne(actif, fdc))}
${essai('ajout_vide', t.ligne(vide, 'null'))}
${essai('ajout_autre_maison', t.ligne(hors, L(id('cuisinier_alpha'))))}
${essai('ajout_inactif', t.ligne(inactif, L(INACTIF_BETA)))}
update public.profiles set actif = false where id = ${fdc};
select 'avant=' || ${ligneDe(actif)};
${essai('autre_champ', `update public.${t.table} set ${t.autre} where id = ${L(actif)}`)}
select 'garde=' || ${ligneDe(actif)};
${essai('vers_inactif', maj(L(INACTIF_BETA)))}
${essai('vers_autre_maison', maj(L(id('cuisinier_alpha'))))}
${essai('service_vers_inactif', maj(L(INACTIF_BETA)), 'service_role')}
select 'apres_refus=' || ${ligneDe(actif)};
${essai('vers_actif', maj(L(id('gouvernante_beta'))))}
${essai('vers_vide', `update public.${t.table} set ${t.col} = null where id = ${L(vide)}`)}
${essai('vide_vers_actif', `update public.${t.table} set ${t.col} = ${L(id('receptionniste_beta'))} where id = ${L(vide)}`)}
select 'poses=' || count(*) from public.${t.table} where id in (${[actif, vide, hors, inactif].map(L).join(', ')});
select 'final=' || ${ligneDe(actif)} || ',' || ${ligneDe(vide)};
rollback;`));
    assert.equal(r.ajout_actif, 'ok');
    assert.equal(r.ajout_vide, 'ok');
    assert.equal(r.ajout_autre_maison, `refus:23503:${t.voisin}`);
    assert.equal(r.ajout_inactif, `refus:23514:${t.code}_COMPTE_DESACTIVE`);
    assert.equal(r.autre_champ, 'ok', 'une ligne qui garde une personne désactivée reste modifiable');
    assert.ok(r.garde.startsWith(`${ACTIF_BETA}|`) && r.garde !== r.avant, `personne gardée, autre champ écrit : ${r.garde}`);
    assert.equal(r.vers_inactif, `refus:23514:${t.code}_COMPTE_DESACTIVE`);
    assert.equal(r.vers_autre_maison, `refus:23503:${t.voisin}`);
    assert.equal(r.service_vers_inactif, `refus:23514:${t.code}_COMPTE_DESACTIVE`, 'le rôle de service aussi');
    assert.equal(r.apres_refus, r.garde, 'aucun refus n\'a changé la ligne');
    assert.equal(r.vers_actif, 'ok');
    assert.equal(r.vers_vide, 'ok');
    assert.equal(r.vide_vers_actif, 'ok');
    assert.equal(r.poses, '2');
    assert.equal(r.final.split(',').map((x) => x.split('|')[0]).join(','), `${id('gouvernante_beta')},${id('receptionniste_beta')}`);
  });
}

test('hôtel, par l\'API : gouvernante et réception affectent l\'équipe active de leur maison ; un compte désactivé est refusé ; base relue', async () => {
  const lignes = {
    chambres: psql(`insert into public.chambres (etablissement_id, numero) values (${L(B)}, ${L(`${MARQUE}-api`)}) returning id;`).split('\n')[0],
    demandes: psql(`insert into public.demandes (etablissement_id, pole, titre) values (${L(B)}, 'etages', ${L(`${MARQUE}-api`)}) returning id;`).split('\n')[0],
    ordres_travail: psql(`insert into public.ordres_travail (etablissement_id, titre) values (${L(B)}, ${L(`${MARQUE}-api`)}) returning id;`).split('\n')[0],
    activites: psql(`insert into public.activites (etablissement_id, titre, debut, fin) values (${L(B)}, ${L(`${MARQUE}-api`)}, now() + interval '2 days', now() + interval '2 days 1 hour') returning id;`).split('\n')[0],
  };
  const qui = { chambres: 'gouvernante_beta', demandes: 'receptionniste_beta', ordres_travail: 'gouvernante_beta', activites: 'receptionniste_beta' };
  for (const t of TABLES_HOTEL) {
    const client = c[qui[t.table]];
    const lid = lignes[t.table];
    const lire = () => psql(`select coalesce(${t.col}, '-') from public.${t.table} where id = ${L(lid)};`);
    const permis = await client.from(t.table).update({ [t.col]: ACTIF_BETA }).eq('id', lid).select('id');
    assert.equal(permis.error, null, `${t.table} : ${JSON.stringify(permis.error)}`);
    assert.equal(lire(), ACTIF_BETA, `${t.table} : affectation écrite`);
    const refus = await client.from(t.table).update({ [t.col]: INACTIF_BETA }).eq('id', lid).select('id');
    assert.equal(refus.error?.code, '23514', `${t.table} : compte désactivé refusé`);
    assert.match(refus.error?.message || '', new RegExp(`^${t.code}_COMPTE_DESACTIVE:`));
    assert.equal(lire(), ACTIF_BETA, `${t.table} : rien n'a changé`);
  }
  // Chambre posée dans une maison sans accès : le refus des policies, le même
  // que la personne y soit active ou désactivée.
  const refusSansAcces = [];
  for (const [n, user] of [[1, ACTIF_BETA], [2, INACTIF_BETA]]) {
    const sansAcces = await c.patron_alpha.from('chambres').insert({ etablissement_id: B, numero: `${MARQUE}-sans-acces-${n}`, attribuee_a: user }).select('id');
    assert.equal(sansAcces.error?.code, '42501', `chambre ${n}`);
    assert.match(sansAcces.error?.message || '', RLS, `chambre ${n}`);
    refusSansAcces.push(JSON.stringify([sansAcces.error.code, sansAcces.error.message, sansAcces.error.details]));
  }
  assert.equal(new Set(refusSansAcces).size, 1, refusSansAcces.join(' / '));
  assert.equal(psql(`select count(*) from public.chambres where numero like ${L(`${MARQUE}-sans-acces%`)};`), '0');
  // Fonction SECURITY DEFINER, jeton d'un compte sans accès à Bêta : refus d'accès de la garde.
  const definer = releve(psql(`begin;
${ESSAI}
${claims('patron_alpha')}
${essai('actif', `insert into public.chambres (etablissement_id, numero, attribuee_a) values (${L(B)}, ${L(`${MARQUE}-definer-1`)}, ${L(ACTIF_BETA)})`)}
${essai('inactif', `insert into public.chambres (etablissement_id, numero, attribuee_a) values (${L(B)}, ${L(`${MARQUE}-definer-2`)}, ${L(INACTIF_BETA)})`)}
rollback;`));
  assert.equal(definer.actif, 'refus:42501:CHAMBRE_ATTRIBUTION_ETABLISSEMENT_NON_AUTORISE');
  assert.equal(definer.inactif, definer.actif);
});

// ---------------------------------------------------------------------------
// Fonctions, déclencheurs, migrations
// ---------------------------------------------------------------------------

test('fonctions des gardes : SECURITY DEFINER, search_path vide, aucun droit d\'exécution hors propriétaire, pas d\'appel en RPC ; déclencheurs AFTER par ligne, après les BEFORE et les policies', async () => {
  for (const f of ['shifts_verif_affectation', 'hotel_verif_affectation']) {
    assert.equal(psql(`select prosecdef || '|' || array_to_string(proconfig, ';') || '|' || pg_get_userbyid(proowner) || '|' || coalesce(array_to_string(proacl, ';'), 'défaut')
      from pg_proc where oid = 'public.${f}()'::regprocedure;`), 'true|search_path=""|postgres|postgres=X/postgres', f);
    for (const role of ['anon', 'authenticated', 'service_role']) {
      assert.equal(psql(`select has_function_privilege('${role}', 'public.${f}()', 'execute');`), 'f', `${f} : ${role}`);
    }
    const rpc = await service.rpc(f);
    assert.ok(rpc.error, `${f} n'est pas appelable en RPC, même par le rôle de service`);
  }
  // tgtype : 1 par ligne, 2 BEFORE (absent : AFTER), 4 INSERT, 16 UPDATE ;
  // tgenabled O : actif hors réplication (vitrine.avancer le contourne, voulu).
  for (const [table, garde] of [['shifts', 'trg_shifts_verif_affectation'], ['chambres', 'trg_chambres_verif_affectation'], ['demandes', 'trg_demandes_verif_affectation'], ['ordres_travail', 'trg_ordres_travail_verif_affectation'], ['activites', 'trg_activites_verif_affectation']]) {
    assert.equal(psql(`select (tgtype & 1) || ':' || (tgtype & 2) || ':' || (tgtype & 4) || ':' || (tgtype & 16) || ':' || tgenabled::text from pg_trigger where tgrelid = 'public.${table}'::regclass and tgname = ${L(garde)};`),
      '1:0:4:16:O', `${table} : AFTER INSERT OR UPDATE, par ligne`);
  }
});

testSchema('migrations : rejeu idempotent, retour arrière (la garde disparaît, l\'ajout hors maison repasse), rejeu du retour, reprise ; aucune donnée touchée', () => {
  const k = `${MARQUE}-migration`;
  const ETAT = `(select count(*) from pg_trigger where tgname in ('trg_shifts_verif_affectation', 'trg_chambres_verif_affectation', 'trg_demandes_verif_affectation', 'trg_ordres_travail_verif_affectation', 'trg_activites_verif_affectation'))
    || ':' || (to_regprocedure('public.shifts_verif_affectation()') is not null) || ':' || (to_regprocedure('public.hotel_verif_affectation()') is not null)`;
  // Horaires du jeu de données (les autres fichiers de test écrivent les leurs en parallèle).
  const DONNEES = `(select count(*) || ':' || md5(string_agg(id || user_id || date || debut || fin, ',' order by id)) from public.shifts where id like 'shift-%')`;
  const r = releve(psql(`begin;
${ESSAI}
select 'depart=' || ${ETAT};
select 'donnees=' || ${DONNEES};
${sansTransaction(HORAIRES)}
${sansTransaction(HOTEL)}
select 'rejeu=' || ${ETAT};
${sansTransaction(HORAIRES_RETOUR)}
${sansTransaction(HOTEL_RETOUR)}
select 'retour=' || ${ETAT};
${essai('sans_garde', horaire(`${k}-1`, A, id('cuisinier_beta')))}
delete from public.shifts where id = ${L(`${k}-1`)};
${sansTransaction(HORAIRES_RETOUR)}
${sansTransaction(HOTEL_RETOUR)}
select 'retour_rejeu=' || ${ETAT};
${sansTransaction(HORAIRES)}
${sansTransaction(HOTEL)}
select 'reprise=' || ${ETAT};
${essai('avec_garde', horaire(`${k}-2`, A, id('cuisinier_beta')))}
select 'donnees_fin=' || ${DONNEES};
rollback;`));
  assert.equal(r.depart, '5:true:true', 'migrations installées dans la base locale');
  assert.equal(r.rejeu, '5:true:true');
  assert.equal(r.retour, '0:false:false');
  assert.equal(r.sans_garde, 'ok', 'sans la garde, un horaire hors maison repasse (comportement d\'avant)');
  assert.equal(r.retour_rejeu, '0:false:false');
  assert.equal(r.reprise, '5:true:true');
  assert.equal(r.avec_garde, HORS);
  assert.equal(r.donnees_fin, r.donnees, 'ni l\'aller ni le retour ne touchent aux horaires');
  assert.equal(psql(`select ${ETAT};`), r.depart, 'état d\'origine après l\'annulation');
});
