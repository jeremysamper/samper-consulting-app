// Garde de chevauchement sur shifts (lot P0-B-E3, E3-C2) : prototype en
// variante locale, jamais livré. La variante (variantes/e3c2-garde-
// chevauchement.sql) est posée dans chaque portée, maison puis toutes, puis
// retirée dans un finally ; le schéma public est comparé octet pour octet
// avant et après (inventaire). Toute garde sur shifts attend l'arbitrage.
//
// Exigences du superviseur, une par test :
//   - une mise à jour qui ne change ni la personne, ni le jour, ni le début,
//     ni la fin, ni la maison n'est jamais contrôlée : pointage, statut et
//     note passent sur un chevauchement déjà là ;
//   - pointer_arrivee, pointer_depart, pointer_borne, pointer_offline,
//     pointer_hors_planning, clore_pointages_oublies et la fin automatique
//     passent ;
//   - refus stable, qui ne dit rien d'une autre maison.
// Et ce que la garde doit fermer : les deux ordres de concurrence entre le
// moteur et un ajout direct, et en portée toutes la même personne dans deux
// maisons.
//
// Base locale seulement. Maisons d'essai créées et retirées par le test
// (MARQUE), comptes du serveur d'authentification local (@essai.test),
// profils d'essai sans compte. Plans et écritures de l'écran.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto, { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { clientAnonyme, clientService, inventaire, psql, psqlEnFond, sqlTexte, testSchema as test } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { planSemaines } from '../../src/modules/planning/planningDuplication.js';
import { ecrireDuplication, propositionDe } from '../../src/modules/planning/ecrituresDuplication.js';
import { horaireDepuisLigne, ligneDepuisHoraire } from '../../src/modules/planning/horairesLignes.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const POSE = fs.readFileSync(path.join(ICI, 'variantes', 'e3c2-garde-chevauchement.sql'), 'utf8');
const RETRAIT = fs.readFileSync(path.join(ICI, 'variantes', 'e3c2-garde-chevauchement.retrait.sql'), 'utf8');
const PORTEES = ['maison', 'toutes'];
const B02A = 'b4fffa2c4e626454d4d7e31c0b58d1da';
const MESSAGE = 'Cet horaire chevauche un autre horaire de la même personne.';

const MARQUE = `essai-e3c2-${Date.now().toString(36)}`;
const L = sqlTexte;
const MAISONS = ['pt', 'conc', 'm1', 'm2'];
const H = Object.fromEntries(MAISONS.map((m) => [m, `${MARQUE}-${m}`]));
const TOUTES = Object.values(H);
const comptes = [];
const clients = [];
const equipe = [];
const pointeurs = {};
let service;
let anonyme;
let patron;
let responsable;
let patronSeul;
let JOUR;
let SOURCE;
let CIBLE;
let borne;
let n = 0;
const nouvelId = (s) => `${MARQUE}-${s}-${(n += 1)}`;
const jour = (debut, i) => {
  const d = new Date(`${debut}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + i);
  return d.toISOString().slice(0, 10);
};
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const codeDe = (e) => (e ? `${e.code || ''} ${e.details || ''}`.trim() : 'aucune');

function poserGarde(portee) {
  if (!PORTEES.includes(portee)) throw new Error(`portée inconnue : ${portee}`);
  // Remplacement par fonction : une chaîne de remplacement interpréterait les $.
  psql(POSE.replace("'__PORTEE__'", () => `'${portee}'`));
  const def = psql(`select pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'public.shifts'::regclass and tgname = 'trg_shifts_garde_chevauchement';`);
  assert.ok(def.includes(`AFTER INSERT OR UPDATE OF user_id, etablissement_id, date, debut, fin ON public.shifts FOR EACH ROW EXECUTE FUNCTION shifts_garde_chevauchement('${portee}')`), def);
}
const retirerGarde = () => psql(RETRAIT);
const gardePosee = () => psql(`select count(*) from pg_trigger where tgname = 'trg_shifts_garde_chevauchement';`) !== '0'
  || psql(`select (to_regprocedure('public.shifts_garde_chevauchement()') is not null)::text;`) === 'true';

async function compteEssai(libelle, role, maisons = TOUTES) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${maisons.map(L).join(',')}]::text[], true);`);
  const client = clientAnonyme();
  clients.push(client);
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, client };
}

function personne(maisons, libelle) {
  const id = randomUUID();
  equipe.push(id);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(id)}, ${L(`${MARQUE}-${libelle}-${id.slice(0, 8)}@essai.test`)}, 'Essai', ${L(libelle)}, 'cuisinier', array[${maisons.map(L).join(',')}]::text[], true);`);
  return id;
}

function poser(maison, user, date, debut, fin, extra = {}) {
  const id = nouvelId('h');
  const cols = Object.keys(extra);
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste${cols.map((c) => `, ${c}`).join('')})
    values (${L(id)}, ${L(maison)}, ${L(user)}, ${L(date)}, ${L(debut)}, ${L(fin)}, 'cuisinier'${cols.map((c) => `, ${L(extra[c])}`).join('')});`);
  return id;
}
const ligne = (id) => JSON.parse(psql(`select row_to_json(s)::text from public.shifts s where s.id = ${L(id)};`) || 'null');

async function lireMaison(client, maison) {
  const { data, error } = await client.from('shifts').select('*').eq('etablissement_id', maison).order('date').order('debut').order('id');
  if (error) throw error;
  return data.map(horaireDepuisLigne);
}
async function planDe(acteur, maison, { remplacer, personneId }) {
  const existants = await lireMaison(acteur.client, maison);
  const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, personneId, remplacer, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  return { plan, remplaces: existants.filter((s) => plan.aSupprimer.includes(s.id)) };
}
const operation = (maison, { remplacer, personneId }) => ({ id: randomUUID(), etablissementId: maison, type: 'semaines', params: { debutSource: SOURCE, offsets: [7], personneId, remplacer } });
async function tenter(f) {
  try {
    return { res: await f(), err: null };
  } catch (err) {
    return { res: null, err };
  }
}
const pont = (client) => ({
  async planningAppliquer({ operationId, etablissementId, type, params, proposition }) {
    const { data, error } = await client.rpc('planning_appliquer', { p_operation_id: operationId, p_etablissement_id: etablissementId, p_type: type, p_params: params, p_proposition: proposition });
    if (error) throw error;
    return data;
  },
  mapShiftFromDB: horaireDepuisLigne,
});
const appliquer = (acteur, op, plan, remplaces) => tenter(() => ecrireDuplication(pont(acteur.client), { operation: op, plan, remplaces }));
const operationValidee = (op) => psql(`select count(*) from public.planning_operations where id = ${L(op.id)};`);

const plage = (t) => `tsrange(${t}.date + ${t}.debut, ${t}.date + ${t}.fin + case when ${t}.fin < ${t}.debut then interval '1 day' else interval '0' end, '[)')`;
const chevauchements = (p) => psql(`select count(*) from public.shifts a join public.shifts b on a.user_id = b.user_id and a.id < b.id
  and ${plage('a')} && ${plage('b')} where a.user_id = ${L(p)};`);

async function enFond(etiquette, sql, secondes = 3) {
  const nom = `${MARQUE}-${etiquette}`.slice(0, 60);
  const fin = psqlEnFond(`set application_name = ${L(nom)};
begin;
${sql}
select pg_sleep(${secondes});
commit;`);
  const t0 = Date.now();
  while (psql(`select count(*) from pg_stat_activity where application_name = ${L(nom)} and wait_event = 'PgSleep';`) !== '1') {
    if (Date.now() - t0 > 20000) throw new Error(`session de fond ${etiquette} absente`);
    await pause(100);
  }
  return { fin };
}
const commeCompte = (acteur, sql) => `set local role authenticated;
select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: acteur.id, role: 'authenticated' }))}, true);
${sql}`;
const insertSql = (maison, user, date, debut, fin) => `insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste)
  values (${L(nouvelId('fond'))}, ${L(maison)}, ${L(user)}, ${L(date)}, ${L(debut)}, ${L(fin)}, 'cuisinier');`;
const insererParApi = (acteur, maison, user, date, debut, fin) => acteur.client.from('shifts')
  .insert(ligneDepuisHoraire({ etablissementId: maison, userId: user, date, debut, fin, poste: 'cuisinier' }, nouvelId('api'))).select('id');

const refusAttendu = (error, quoi) => {
  assert.equal(error?.code, '23P01', `${quoi} : ${codeDe(error)} ${error?.message || ''}`);
  assert.equal(error?.details, 'HORAIRE_CHEVAUCHEMENT', quoi);
  assert.equal(error?.message, MESSAGE, quoi);
};

before(async () => {
  // Départ : B-02A en place (la garde des affectations, comparée par son
  // empreinte), variante absente.
  assert.equal(psql(`select count(*) || '|' || coalesce((select md5(pg_get_functiondef(oid)) from pg_proc where oid = to_regprocedure('public.shifts_verif_affectation()')), '')
    from pg_trigger where tgrelid = 'public.shifts'::regclass and tgname = 'trg_shifts_verif_affectation' and tgenabled = 'O';`), `1|${B02A}`, 'B-02A absente ou changée : arrêt');
  assert.equal(gardePosee(), false, 'variante déjà posée au départ : arrêt');
  service = clientService();
  anonyme = clientAnonyme();
  clients.push(anonyme);
  JOUR = psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
  CIBLE = psql(`select date_trunc('week', (now() at time zone 'Europe/Zurich')::date + 14)::date::text;`);
  SOURCE = jour(CIBLE, -7);
  psql(`insert into public.etablissements (id, nom) values ${TOUTES.map((h) => `(${L(h)}, ${L(`Maison ${h}`)})`).join(', ')};
insert into public.reglages_maison (etablissement_id, pointage) values (${L(H.pt)}, '{"cloture_auto_h": 8}'::jsonb);`);
  patron = await compteEssai('patron', 'patron');
  responsable = await compteEssai('responsable', 'resp_cuisine');
  patronSeul = await compteEssai('patron-seul', 'patron', [H.m1]);
  for (const portee of PORTEES) pointeurs[portee] = await compteEssai(`pointeur-${portee}`, 'cuisinier', [H.pt]);
  const jeton = crypto.randomBytes(32).toString('hex');
  borne = { jeton, id: psql(`insert into public.bornes_pointage (etablissement_id, nom, jeton_empreinte)
    values (${L(H.pt)}, ${L(`${MARQUE}-borne`)}, public.pointage_empreinte(${L(jeton)})) returning id;`) };
});

after(async () => {
  // Filet : la variante ne reste jamais posée, même après un échec.
  if (gardePosee()) retirerGarde();
  for (const client of clients) {
    await client.removeAllChannels?.();
    client.realtime?.disconnect?.();
  }
  const maisons = TOUTES.map(L).join(',');
  const ids = [...equipe, ...comptes].map(L).join(',') || `''`;
  psql(`delete from public.planning_operations where etablissement_id in (${maisons});
delete from public.pointages_offline where user_id in (${ids}) or etablissement_id in (${maisons});
delete from public.etablissements where id in (${maisons});
do $menage$
declare t record; passe int := 0; restes int;
begin
  loop
    passe := passe + 1;
    restes := 0;
    for t in select c.table_name, c.column_name from information_schema.columns c
               join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
              where c.table_schema = 'public' and c.table_name <> 'profiles'
                and c.column_name in ('user_id', 'profile_id', 'demandeur', 'repreneur') loop
      begin
        execute format('delete from public.%I where %I::text in (${ids.replace(/'/g, "''")})', t.table_name, t.column_name);
      exception when foreign_key_violation then restes := restes + 1;
      end;
    end loop;
    exit when restes = 0 or passe > 6;
  end loop;
end $menage$;
delete from public.profiles where id in (${ids});`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  const restes = psql(`select (select count(*) from public.profiles where email like ${L(`${MARQUE}%`)})
    + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)})
    + (select count(*) from public.shifts where id like ${L(`${MARQUE}%`)} or etablissement_id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.etablissements where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.bornes_pointage where nom like ${L(`${MARQUE}%`)});`);
  assert.equal(restes, '0', 'aucun compte, horaire, maison ni borne d\'essai ne reste');
  assert.equal(gardePosee(), false, 'variante retirée');
});

// Chevauchements déjà là, posés avant la garde.
function historiques(portee) {
  const P = pointeurs[portee];
  const demain = jour(JOUR, 1);
  const hier = jour(JOUR, -1);
  const code = (k) => String(1000 + ((PORTEES.indexOf(portee) * 10 + k) % 9000));
  const q = { Q1: personne([H.pt], 'borne-arrivee'), Q2: personne([H.pt], 'borne-depart'), Q3: personne([H.pt], 'borne-hors') };
  Object.entries(q).forEach(([, id], k) => psql(`insert into public.pointage_codes (user_id, etablissement_id, code_empreinte)
    values (${L(id)}, ${L(H.pt)}, public.pointage_empreinte(${L(`${H.pt}:${code(k + 1)}`)}));`));
  const d = {
    P,
    S1: poser(H.pt, P.id, JOUR, '00:00', '23:59'),
    S2: poser(H.pt, P.id, JOUR, '00:00', '23:59'),
    S3: poser(H.pt, P.id, demain, '08:00', '12:00'),
    S4: poser(H.pt, P.id, demain, '08:00', '12:00'),
    S5: poser(H.pt, P.id, hier, '08:00', '10:00', { pointage_debut: '08:00' }),
    S6: poser(H.pt, P.id, hier, '08:00', '10:00'),
    q,
    codes: { Q1: code(1), Q2: code(2), Q3: code(3) },
    S7: poser(H.pt, q.Q1, JOUR, '00:00', '23:59'),
    S8: poser(H.pt, q.Q1, JOUR, '00:00', '23:59'),
    S11: poser(H.pt, q.Q3, JOUR, '00:00', '23:59', { pointage_debut: '00:00', pointage_fin: '23:59' }),
    S12: poser(H.pt, q.Q3, JOUR, '00:00', '23:59', { pointage_debut: '00:00', pointage_fin: '23:59' }),
  };
  // Départ à la borne : arrivée pointée il y a une heure, deux horaires
  // identiques (la nuit comprise, le créneau reste le même pour les deux).
  const [dateA, heureA, finA] = psql(`select to_char(a, 'YYYY-MM-DD') || '|' || to_char(a, 'HH24:MI') || '|' || to_char(a + interval '6 hours', 'HH24:MI')
    from (select date_trunc('minute', now() at time zone 'Europe/Zurich') - interval '1 hour' as a) x;`).split('|');
  d.S9 = poser(H.pt, q.Q2, dateA, heureA, finA, { pointage_debut: heureA });
  d.S10 = poser(H.pt, q.Q2, dateA, heureA, finA);
  for (const p of [P.id, q.Q1, q.Q2, q.Q3]) assert.ok(Number(chevauchements(p)) >= 1, `chevauchement déjà là pour ${p}`);
  return d;
}

async function cleInchangee(t, d) {
  const avantNb = chevauchements(d.P.id);
  // Statut et note seuls.
  const a = await patron.client.from('shifts').update({ statut: 'confirmé', note: 'relu' }).eq('id', d.S2).select('id');
  assert.equal(a.error, null, codeDe(a.error));
  assert.equal(a.data?.length, 1);
  // Les colonnes clés nommées avec la même valeur (un écran qui renvoie la
  // ligne entière) : le déclencheur part, la fonction rend la main.
  const l = ligne(d.S3);
  const b = await patron.client.from('shifts').update({ user_id: l.user_id, etablissement_id: l.etablissement_id, date: l.date, debut: l.debut, fin: l.fin, note: 'renvoyée entière' }).eq('id', d.S3).select('id');
  assert.equal(b.error, null, codeDe(b.error));
  assert.equal(ligne(d.S3).note, 'renvoyée entière');
  // Une clé change et le créneau recoupe encore : refusé.
  const c = await patron.client.from('shifts').update({ fin: '11:00' }).eq('id', d.S4).select('id');
  refusAttendu(c.error, 'fin raccourcie, chevauchement encore là');
  assert.equal(ligne(d.S4).fin, '12:00:00');
  // Une clé change vers un créneau libre (bornes jointives) : passe.
  const e = await patron.client.from('shifts').update({ debut: '12:00', fin: '16:00' }).eq('id', d.S4).select('id');
  assert.equal(e.error, null, codeDe(e.error));
  t.diagnostic(`statut et note : ${codeDe(a.error)} ; ligne renvoyée entière : ${codeDe(b.error)} ; fin raccourcie : ${codeDe(c.error)} ; vers 12:00-16:00 : ${codeDe(e.error)} ; chevauchements de la personne ${avantNb} puis ${chevauchements(d.P.id)}`);
}

async function pointages(t, d) {
  const P = d.P;
  const arr = await P.client.rpc('pointer_arrivee', { shift_id: d.S1 });
  assert.equal(arr.error, null, `pointer_arrivee : ${codeDe(arr.error)} ${arr.error?.message || ''}`);
  const dep = await P.client.rpc('pointer_depart', { shift_id: d.S1 });
  assert.equal(dep.error, null, `pointer_depart : ${codeDe(dep.error)} ${dep.error?.message || ''}`);
  const maintenant = new Date().toISOString();
  const offA = await P.client.rpc('pointer_offline', { p_shift_id: d.S2, p_type: 'arrivee', p_event_at: maintenant, p_client_uuid: randomUUID(), p_etablissement_id: H.pt });
  assert.equal(offA.error, null, codeDe(offA.error));
  assert.equal(offA.data?.status, 'applied', JSON.stringify(offA.data?.status));
  const offD = await P.client.rpc('pointer_offline', { p_shift_id: d.S2, p_type: 'depart', p_event_at: maintenant, p_client_uuid: randomUUID(), p_etablissement_id: H.pt });
  assert.equal(offD.data?.status, 'applied', `${codeDe(offD.error)} ${JSON.stringify(offD.data?.status)}`);
  const idHors = randomUUID();
  const hors = await P.client.rpc('pointer_hors_planning', { p_shift_id: idHors, p_etablissement_id: H.pt });
  assert.equal(hors.error, null, `pointer_hors_planning : ${codeDe(hors.error)} ${hors.error?.message || ''}`);
  assert.equal(hors.data?.debut, hors.data?.fin, 'horaire hors planning vide');
  const horsDep = await P.client.rpc('pointer_depart', { shift_id: idHors });
  assert.equal(horsDep.error, null, codeDe(horsDep.error));
  // Clôture d'office (fin automatique) d'une arrivée d'hier restée ouverte,
  // sur un horaire qui en recoupe un autre.
  const clos = Number(psql('select public.clore_pointages_oublies();'));
  const s5 = ligne(d.S5);
  assert.ok(clos >= 1, `clôture : ${clos}`);
  assert.equal(`${s5.pointage_fin}|${s5.pointage_fin_auto}`, '10:00:00|true', 'fin posée d\'office');
  // Borne : arrivée, départ, hors planning.
  const parBorne = (k) => anonyme.rpc('pointer_borne', { p_jeton: borne.jeton, p_code: d.codes[k] });
  const b1 = await parBorne('Q1');
  assert.equal(`${b1.data?.ok}|${b1.data?.raison}`, 'true|arrivee', `borne, arrivée : ${codeDe(b1.error)} ${JSON.stringify(b1.data)}`);
  const b2 = await parBorne('Q2');
  assert.equal(`${b2.data?.ok}|${b2.data?.raison}`, 'true|depart', `borne, départ : ${codeDe(b2.error)} ${JSON.stringify(b2.data)}`);
  assert.ok(ligne(d.S9).pointage_fin, 'départ posé');
  const b3 = await parBorne('Q3');
  assert.equal(`${b3.data?.ok}|${b3.data?.raison}|${b3.data?.hors_planning}`, 'true|arrivee|true', `borne, hors planning : ${codeDe(b3.error)} ${JSON.stringify(b3.data)}`);
  t.diagnostic(`pointer_arrivee, pointer_depart : passent ; pointer_offline : ${offA.data?.status}, ${offD.data?.status} ; hors planning : ${hors.data?.debut}-${hors.data?.fin} ; clôture d'office : ${clos} ; borne : ${b1.data?.raison}, ${b2.data?.raison}, ${b3.data?.raison} hors planning ${b3.data?.hors_planning}`);
}

async function refusStable(t, portee) {
  const R = personne([H.m1, H.m2], `refus-${portee}`);
  const date = jour(CIBLE, 3 + PORTEES.indexOf(portee));
  const autre = poser(H.m2, R, date, '10:00', '15:00');
  const memeMaison = await insererParApi(patron, H.m2, R, date, '14:00', '18:00');
  refusAttendu(memeMaison.error, 'même maison');
  const deuxMaisons = await insererParApi(patron, H.m1, R, date, '12:00', '16:00');
  // Recoupe l'horaire de l'autre maison, touche sans le recouper celui de
  // 12:00 posé juste avant dans la maison 1 (portée maison).
  const seul = await insererParApi(patronSeul, H.m1, R, date, '10:30', '12:00');
  if (portee === 'maison') {
    assert.equal(deuxMaisons.error, null, codeDe(deuxMaisons.error));
    assert.equal(seul.error, null, codeDe(seul.error));
  } else {
    refusAttendu(deuxMaisons.error, 'deux maisons, patron des deux');
    refusAttendu(seul.error, 'deux maisons, patron d\'une seule');
    const champs = (e) => JSON.stringify({ code: e.code, message: e.message, details: e.details, hint: e.hint });
    assert.equal(champs(seul.error), champs(memeMaison.error), 'même refus qu\'en une seule maison');
    for (const indice of [H.m2, 'm2', autre, '10:00', '15:00', 'Maison']) assert.ok(!JSON.stringify(seul.error).includes(indice), `rien sur l'autre maison : ${indice}`);
  }
  t.diagnostic(`même maison : ${codeDe(memeMaison.error)} ; deux maisons : ${codeDe(deuxMaisons.error)} ; patron d'une seule maison : ${codeDe(seul.error)} (« ${seul.error?.message || 'passe'} »)`);
}

async function concurrence(t, portee) {
  const maison = H.conc;
  const lundi = jour(CIBLE, 0);
  // Ordre 1 : le moteur a tout écrit, pas encore validé ; un ajout direct arrive.
  const p1 = personne([maison], `ordre1-${portee}`);
  poser(maison, p1, jour(SOURCE, 0), '09:00', '14:00');
  poser(maison, p1, lundi, '10:00', '15:00');
  const op1 = operation(maison, { remplacer: true, personneId: p1 });
  const { plan: plan1, remplaces: remplaces1 } = await planDe(patron, maison, { remplacer: true, personneId: p1 });
  const fond1 = await enFond(`o1-${portee}`, commeCompte(patron, `select public.planning_appliquer(${L(op1.id)}::uuid, ${L(maison)}, 'semaines', ${L(JSON.stringify(op1.params))}::jsonb, ${L(JSON.stringify(propositionDe(plan1, remplaces1)))}::jsonb);`));
  const t1 = Date.now();
  const direct1 = await insererParApi(responsable, maison, p1, lundi, '07:00', '09:30');
  const ms1 = Date.now() - t1;
  await fond1.fin;
  refusAttendu(direct1.error, 'ordre 1, ajout direct après le moteur');
  assert.ok(ms1 >= 1500, `l'ajout direct attend la fin du moteur (${ms1} ms)`);
  assert.equal(operationValidee(op1), '1');
  assert.equal(chevauchements(p1), '0');
  // Ordre 2 : un ajout direct écrit, pas encore validé ; le moteur arrive.
  const p2 = personne([maison], `ordre2-${portee}`);
  poser(maison, p2, jour(SOURCE, 0), '09:00', '14:00');
  const op2 = operation(maison, { remplacer: false, personneId: p2 });
  const { plan: plan2, remplaces: remplaces2 } = await planDe(patron, maison, { remplacer: false, personneId: p2 });
  assert.equal(plan2.aCreer.length, 1);
  const fond2 = await enFond(`o2-${portee}`, commeCompte(responsable, insertSql(maison, p2, lundi, '07:00', '09:30')));
  const t2 = Date.now();
  const moteur2 = await appliquer(patron, op2, plan2, remplaces2);
  const ms2 = Date.now() - t2;
  await fond2.fin;
  assert.ok(moteur2.err, 'ordre 2 : le moteur refuse');
  assert.equal(`${moteur2.err.code} ${moteur2.err.details}`, '40001 PLANNING_APERCU_PERIME', codeDe(moteur2.err));
  assert.ok(ms2 >= 1500, `le moteur attend la fin de l'ajout direct (${ms2} ms)`);
  assert.equal(operationValidee(op2), '0');
  assert.equal(chevauchements(p2), '0');
  t.diagnostic(`ordre 1 : ajout direct ${codeDe(direct1.error)} après ${ms1} ms ; ordre 2 : moteur ${codeDe(moteur2.err)} après ${ms2} ms ; chevauchements 0 et 0`);
}

async function deuxMaisons(t, portee) {
  // Le moteur d'une maison, la même personne déjà prise dans l'autre.
  const pm = personne([H.m1, H.m2], `moteur-${portee}`);
  const lundi = jour(CIBLE, 0);
  poser(H.m1, pm, jour(SOURCE, 0), '09:00', '14:00');
  poser(H.m2, pm, lundi, '10:00', '15:00');
  const op = operation(H.m1, { remplacer: false, personneId: pm });
  const { plan, remplaces } = await planDe(patronSeul, H.m1, { remplacer: false, personneId: pm });
  assert.equal(plan.aCreer.length, 1, 'l\'écran ne voit pas l\'autre maison');
  const r = await appliquer(patronSeul, op, plan, remplaces);
  // Deux ajouts directs en même temps, un par maison.
  const pc = personne([H.m1, H.m2], `paralleles-${portee}`);
  const date = jour(CIBLE, 2);
  const fond = await enFond(`dm-${portee}`, commeCompte(patron, insertSql(H.m1, pc, date, '10:00', '15:00')));
  const t0 = Date.now();
  const second = await insererParApi(patron, H.m2, pc, date, '12:00', '16:00');
  const ms = Date.now() - t0;
  await fond.fin;
  if (portee === 'maison') {
    assert.equal(r.err, null, codeDe(r.err));
    assert.equal(chevauchements(pm), '1', 'portée maison : la copie recoupe l\'horaire de l\'autre maison (limite)');
    assert.equal(second.error, null, codeDe(second.error));
    assert.ok(ms < 1500, `portée maison : rien n'attend (${ms} ms)`);
    assert.equal(chevauchements(pc), '1', 'portée maison : deux maisons, deux horaires qui se recoupent (limite)');
  } else {
    refusAttendu(r.err, 'portée toutes, moteur');
    assert.equal(operationValidee(op), '0', 'rien d\'écrit par le moteur');
    assert.equal(chevauchements(pm), '0');
    refusAttendu(second.error, 'portée toutes, ajouts parallèles');
    assert.ok(ms >= 1500, `le second ajout attend le premier (${ms} ms)`);
    assert.equal(chevauchements(pc), '0');
  }
  t.diagnostic(`moteur de la maison 1, personne prise dans la maison 2 : ${codeDe(r.err)} ; ajouts parallèles dans deux maisons : ${codeDe(second.error)} après ${ms} ms ; chevauchements ${chevauchements(pm)} et ${chevauchements(pc)}`);
}

for (const portee of PORTEES) {
  test(`variante E3-C2, portée ${portee} (prototype local, jamais livré) : pointages et clés inchangées passent sur un chevauchement déjà là, refus stable, concurrence fermée ; remise octet pour octet`, async (t) => {
    const avant = inventaire();
    const d = historiques(portee);
    poserGarde(portee);
    try {
      await t.test('clé inchangée jamais contrôlée ; clé changée contrôlée', (st) => cleInchangee(st, d));
      await t.test('pointages, borne et clôture d\'office passent', (st) => pointages(st, d));
      await t.test('refus stable, rien sur une autre maison', (st) => refusStable(st, portee));
      await t.test('moteur et ajout direct, les deux ordres', (st) => concurrence(st, portee));
      await t.test('même personne dans deux maisons', (st) => deuxMaisons(st, portee));
    } finally {
      retirerGarde();
    }
    assert.equal(gardePosee(), false);
    assert.equal(inventaire(), avant, 'schéma public remis octet pour octet');
    t.diagnostic(`schéma public : ${avant}`);
  });
}
