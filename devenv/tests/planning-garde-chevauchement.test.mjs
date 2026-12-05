// Garde de chevauchement sur shifts (lot P0-B-E3, E3-C2). La garde livrée,
// variante par instruction en portée maison tranchée par le Lead sur
// délégation de Jérémy le 04.12.2026, est la migration
// 20261204c_planning_garde_chevauchement (inscrite non appliquée en
// production), posée par la synchronisation. Le test la retire au départ par
// son retour arrière, mesure les deux variantes de comparaison dans chaque
// portée, puis la garde livrée elle-même, posée par sa migration sur des
// chevauchements déjà là (comme en production), et la remet à la fin depuis
// la copie locale du manifeste : son état (déclencheurs, empreinte de la
// fonction) et le schéma public sont comparés octet pour octet au départ.
// Chaque pose est retirée dans un finally, le schéma public comparé avant et
// après (inventaire).
//   - par ligne (variantes/e3c2-garde-chevauchement.sql) : verrous pris ligne
//     après ligne ;
//   - par instruction (variantes/e3c2-garde-chevauchement-instruction.sql) :
//     clés de toute l'instruction rassemblées, triées, prises dans l'ordre ;
//   - livrée (supabase/migrations/20261204c_planning_garde_chevauchement.sql) :
//     la variante par instruction, portée maison écrite en dur.
// Et la migration elle-même : rejeu, retour arrière, reprise, refus tant que
// la suppression directe est ouverte (a2 absente).
// Verrous mortels (40P01), mesurés dans les deux : un ajout direct de deux
// lignes à dates décroissantes contre planning_appliquer, et une mise à jour
// directe d'un horaire que le moteur remplace au même moment (avec un témoin
// sans garde). Le banc (devenv/scripts/tests-securite.mjs) échoue dès qu'un
// verrou mortel paraît : ces scénarios ne tournent que sur demande explicite,
//   SAMPER_PHASE_TESTS=schema SAMPER_MESURE_VERROUS_MORTELS=1 node --test devenv/tests/planning-garde-chevauchement.test.mjs
// et ne sont pas enregistrés sinon (ni passés, ni ignorés). Le reste tourne
// dans la phase schéma du banc : testSchema est appelé sous son nom, que le
// lanceur cherche dans le texte du fichier.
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
import { clientAnonyme, clientService, gardeChevauchement, inventaire, psql, psqlEnFond, sqlTexte, testSchema } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { planSemaines } from '../../src/modules/planning/planningDuplication.js';
import { ecrireDuplication, propositionDe } from '../../src/modules/planning/ecrituresDuplication.js';
import { horaireDepuisLigne, ligneDepuisHoraire } from '../../src/modules/planning/horairesLignes.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const lireVariante = (fichier) => fs.readFileSync(path.join(ICI, 'variantes', fichier), 'utf8');
const VARIANTES = {
  ligne: {
    pose: lireVariante('e3c2-garde-chevauchement.sql'),
    retrait: lireVariante('e3c2-garde-chevauchement.retrait.sql'),
    attendus: (p) => [`AFTER INSERT OR UPDATE OF user_id, etablissement_id, date, debut, fin ON public.shifts FOR EACH ROW EXECUTE FUNCTION shifts_garde_chevauchement('${p}')`],
  },
  instruction: {
    pose: lireVariante('e3c2-garde-chevauchement-instruction.sql'),
    retrait: lireVariante('e3c2-garde-chevauchement-instruction.retrait.sql'),
    attendus: (p) => [
      `trg_shifts_garde_chevauchement_ins AFTER INSERT ON public.shifts REFERENCING NEW TABLE AS nouveaux FOR EACH STATEMENT EXECUTE FUNCTION shifts_garde_chevauchement_instruction('${p}')`,
      `trg_shifts_garde_chevauchement_maj AFTER UPDATE ON public.shifts REFERENCING OLD TABLE AS anciens NEW TABLE AS nouveaux FOR EACH STATEMENT EXECUTE FUNCTION shifts_garde_chevauchement_instruction('${p}')`,
    ],
  },
};
const PORTEES = ['maison', 'toutes'];
// La garde livrée : posée par sa migration, retirée par son retour arrière.
const OFFICIELLE = {
  attendus: [
    'trg_shifts_verif_chevauchement_ins AFTER INSERT ON public.shifts REFERENCING NEW TABLE AS nouveaux FOR EACH STATEMENT EXECUTE FUNCTION shifts_verif_chevauchement()',
    'trg_shifts_verif_chevauchement_maj AFTER UPDATE ON public.shifts REFERENCING OLD TABLE AS anciens NEW TABLE AS nouveaux FOR EACH STATEMENT EXECUTE FUNCTION shifts_verif_chevauchement()',
  ],
};
// Configurations mesurées : les deux variantes dans les deux portées, puis la
// garde livrée (portée maison).
const CONFIGS = [
  ...Object.keys(VARIANTES).flatMap((nom) => PORTEES.map((portee) => ({ nom, portee }))),
  { nom: 'officielle', portee: 'maison' },
];
// Empreinte de la fonction de B-02A aux fins de ligne près : la copie locale
// garde les fins de ligne de son écriture (LF par la synchronisation, CRLF
// après une extraction Windows), et la définition stockée les suit (P0-B-24-PRE).
const B02A = 'd6d341713305eadc5ea61b863d44837b';
const MESSAGE = 'Cet horaire chevauche un autre horaire de la même personne.';

const MARQUE = `essai-e3c2-${Date.now().toString(36)}`;
const L = sqlTexte;
const MAISONS = ['pt', 'conc', 'm1', 'm2', 'vm'];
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

function poserGarde(nom, portee) {
  if (!PORTEES.includes(portee)) throw new Error(`portée inconnue : ${portee}`);
  if (nom === 'officielle') {
    assert.equal(portee, 'maison', 'la garde livrée n\'a que la portée maison');
    psql(gardeChevauchement.pose());
    const defs = psql(`select string_agg(pg_get_triggerdef(oid), E'\\n' order by tgname) from pg_trigger
      where tgrelid = 'public.shifts'::regclass and tgname like 'trg\\_shifts\\_verif\\_chevauchement%';`);
    assert.equal(defs.split('\n').length, OFFICIELLE.attendus.length, defs);
    for (const a of OFFICIELLE.attendus) assert.ok(defs.includes(a), `${a}\n${defs}`);
    return;
  }
  // Remplacement par fonction : une chaîne de remplacement interpréterait les $.
  psql(VARIANTES[nom].pose.replaceAll("'__PORTEE__'", () => `'${portee}'`));
  const defs = psql(`select string_agg(pg_get_triggerdef(oid), E'\\n' order by tgname) from pg_trigger
    where tgrelid = 'public.shifts'::regclass and tgname like 'trg\\_shifts\\_garde\\_chevauchement%';`);
  const attendus = VARIANTES[nom].attendus(portee);
  assert.equal(defs.split('\n').length, attendus.length, defs);
  for (const a of attendus) assert.ok(defs.includes(a), `${a}\n${defs}`);
}
const retirerGarde = (nom) => psql(nom === 'officielle' ? gardeChevauchement.retrait() : VARIANTES[nom].retrait);
// État de la garde livrée au départ (posée par la synchronisation) et schéma
// public au départ, relus dans before() avant le retrait.
let OFFICIELLE_DEPART = null;
let INVENTAIRE_DEPART = null;
const officielleAbsente = () => gardeChevauchement.etat() === '0|absente';
const gardePosee = () => psql(`select count(*) from pg_trigger where tgname like 'trg\\_shifts\\_garde\\_chevauchement%';`) !== '0'
  || psql(`select (to_regprocedure('public.shifts_garde_chevauchement()') is not null or to_regprocedure('public.shifts_garde_chevauchement_instruction()') is not null)::text;`) === 'true';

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

// Ce fichier ne déclare que des tests de la phase schéma. Le banc le charge
// aussi dans la phase comportement, où ses crochets tourneraient pendant les
// tests parallèles : retirer la garde livrée à ce moment-là la retirerait sous
// leurs pieds (constaté le 04.12.2026 : l'ordre inverse de
// planning-concurrence-e3 a vu un ajout direct passer sans garde). En phase
// comportement, before() et after() ne font donc rien.
const PHASE_COMPORTEMENT = process.env.SAMPER_PHASE_TESTS === 'comportement';

before(async () => {
  if (PHASE_COMPORTEMENT) return;
  // Départ : B-02A en place (la garde des affectations, comparée par son
  // empreinte), variante absente.
  assert.equal(psql(`select count(*) || '|' || coalesce((select md5(replace(pg_get_functiondef(oid), chr(13), '')) from pg_proc where oid = to_regprocedure('public.shifts_verif_affectation()')), '')
    from pg_trigger where tgrelid = 'public.shifts'::regclass and tgname = 'trg_shifts_verif_affectation' and tgenabled = 'O';`), `1|${B02A}`, 'B-02A absente ou changée : arrêt');
  assert.equal(gardePosee(), false, 'variante déjà posée au départ : arrêt');
  // Garde livrée posée par la synchronisation : relue, puis retirée par son
  // retour arrière le temps des mesures (les chevauchements déjà là se posent
  // sans elle, comme en production avant la migration).
  const officielle = gardeChevauchement.etat();
  assert.match(officielle, /^2\|[0-9a-f]{32}$/, `garde livrée absente au départ : arrêt (${officielle})`);
  INVENTAIRE_DEPART = inventaire();
  OFFICIELLE_DEPART = officielle;
  retirerGarde('officielle');
  assert.equal(officielleAbsente(), true, 'garde livrée retirée pour les mesures');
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
  for (const { nom, portee } of CONFIGS) pointeurs[`${nom}-${portee}`] = await compteEssai(`pointeur-${nom}-${portee}`, 'cuisinier', [H.pt]);
  const jeton = crypto.randomBytes(32).toString('hex');
  borne = { jeton, id: psql(`insert into public.bornes_pointage (etablissement_id, nom, jeton_empreinte)
    values (${L(H.pt)}, ${L(`${MARQUE}-borne`)}, public.pointage_empreinte(${L(jeton)})) returning id;`) };
});

after(async () => {
  if (PHASE_COMPORTEMENT) return;
  // Filet : la variante ne reste jamais posée, même après un échec ; la garde
  // livrée revient depuis la copie locale du manifeste, si before() l'a
  // retirée.
  if (gardePosee()) Object.keys(VARIANTES).forEach(retirerGarde);
  if (OFFICIELLE_DEPART && gardeChevauchement.etat() !== OFFICIELLE_DEPART) {
    retirerGarde('officielle');
    psql(gardeChevauchement.pose());
  }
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
  if (OFFICIELLE_DEPART) {
    assert.equal(gardeChevauchement.etat(), OFFICIELLE_DEPART, 'garde livrée remise, même empreinte qu\'au départ');
    assert.equal(inventaire(), INVENTAIRE_DEPART, 'schéma public remis octet pour octet, garde livrée comprise');
  }
});

// Chevauchements déjà là, posés avant la garde.
function historiques(nom, portee) {
  const P = pointeurs[`${nom}-${portee}`];
  const demain = jour(JOUR, 1);
  const hier = jour(JOUR, -1);
  const rang = CONFIGS.findIndex((c) => c.nom === nom && c.portee === portee);
  const code = (k) => String(1000 + ((rang * 10 + k) % 9000));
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

// Attend que n sessions de la base soient en attente d'un verrou. Rend la
// durée d'attente, ou null si le scénario ne s'établit pas dans le délai.
async function attenteVerrous(n, delai = 3000) {
  const t0 = Date.now();
  for (;;) {
    const k = Number(psql(`select count(*) from pg_stat_activity where datname = current_database() and backend_type = 'client backend' and wait_event_type = 'Lock';`));
    if (k >= n) return Date.now() - t0;
    if (Date.now() - t0 > delai) return null;
    await pause(50);
  }
}
const issue = (e) => (e ? `${e.code}${e.details && e.code !== '40P01' ? ` ${e.details}` : ''}` : 'passe');

// Ajout direct de deux lignes à dates décroissantes contre le moteur. Un
// verrou de départ tient le quatrième jour de la semaine copiée : le moteur,
// qui prend ses clés dans l'ordre des jours, s'y arrête en tenant la veille et
// les trois premiers jours. L'ajout direct écrit le lendemain de la semaine,
// puis son premier jour. Par ligne, il prend les clés du lendemain (libres),
// puis attend la veille (tenue par le moteur) ; le moteur, libéré, attend
// alors ces clés-là : cycle. Par instruction, l'ajout attend la veille sans
// rien tenir.
async function verrouInsertion(t, nom, portee) {
  const maison = H.vm;
  const X = personne([maison], `vi-x-${nom}-${portee}`);
  const Y = personne([maison], `vi-y-${nom}-${portee}`);
  for (let i = 0; i < 6; i += 1) poser(maison, X, jour(SOURCE, i), '09:00', '14:00');
  const op = operation(maison, { remplacer: false, personneId: X });
  const { plan, remplaces } = await planDe(patron, maison, { remplacer: false, personneId: X });
  assert.equal(plan.aCreer.length, 6);
  const bloqueur = await enFond(`vi-${nom}-${portee}`, `select pg_advisory_xact_lock(pg_catalog.hashtextextended(${L(`planning|${maison}|${jour(CIBLE, 3)}`)}, 0));`, 4);
  const t0 = Date.now();
  const moteur = appliquer(patron, op, plan, remplaces).then(({ err }) => ({ err, ms: Date.now() - t0 }));
  const attenteMoteur = await attenteVerrous(1);
  const lignes = [jour(CIBLE, 6), jour(CIBLE, 0)].map((date) => ligneDepuisHoraire({ etablissementId: maison, userId: Y, date, debut: '07:00', fin: '08:30', poste: 'cuisinier' }, nouvelId('vi')));
  const direct = responsable.client.from('shifts').insert(lignes).select('id').then(({ error }) => ({ err: error, ms: Date.now() - t0 }));
  const attenteDeux = await attenteVerrous(2);
  const [m, d] = await Promise.all([moteur, direct]);
  await bloqueur.fin;
  assert.ok(attenteMoteur !== null && attenteDeux !== null, `scénario établi avant la fin du verrou de départ (${attenteMoteur} ms, ${attenteDeux} ms)`);
  const mortels = [m.err, d.err].filter((e) => e?.code === '40P01').length;
  if (nom === 'ligne') {
    assert.equal(mortels, 1, `un verrou mortel attendu : moteur ${issue(m.err)}, ajout direct ${issue(d.err)}`);
  } else {
    assert.equal(m.err, null, `moteur : ${issue(m.err)}`);
    assert.equal(d.err, null, `ajout direct : ${issue(d.err)}`);
    assert.equal(operationValidee(op), '1');
  }
  t.diagnostic(`moteur ${issue(m.err)} après ${m.ms} ms ; ajout direct à dates décroissantes ${issue(d.err)} après ${d.ms} ms ; verrous mortels ${mortels}`);
  return { moteur: issue(m.err), direct: issue(d.err), mortels };
}

// Mise à jour directe d'un horaire que le moteur remplace au même moment. Un
// verrou de départ tient le profil de la personne : le moteur s'y arrête après
// avoir pris ses clés du jour, avant de verrouiller l'horaire. La mise à jour
// verrouille l'horaire (sa ligne), puis la garde attend une clé du jour, que
// le moteur tient ; le moteur, libéré, attend la ligne : cycle, dans les deux
// variantes. Sans garde (témoin), la mise à jour ne prend aucune clé : elle
// passe, et le moteur refuse ensuite son aperçu périmé.
async function verrouMiseAJour(t, nom, portee) {
  const maison = H.vm;
  const X = personne([maison], `vm-${nom}-${portee}`);
  poser(maison, X, jour(SOURCE, 2), '09:00', '14:00');
  const T = poser(maison, X, jour(CIBLE, 2), '15:00', '19:00');
  const op = operation(maison, { remplacer: true, personneId: X });
  const { plan, remplaces } = await planDe(patron, maison, { remplacer: true, personneId: X });
  assert.deepEqual(plan.aSupprimer, [T]);
  const bloqueur = await enFond(`vm-${nom}-${portee}`, `select 1 from public.profiles where id = ${L(X)} for update;`, 4);
  const t0 = Date.now();
  const moteur = appliquer(patron, op, plan, remplaces).then(({ err }) => ({ err, ms: Date.now() - t0 }));
  const attenteMoteur = await attenteVerrous(1);
  const direct = patron.client.from('shifts').update({ debut: '16:00' }).eq('id', T).select('id').then(({ error }) => ({ err: error, ms: Date.now() - t0 }));
  const attenteDeux = nom === 'sans-garde' ? 0 : await attenteVerrous(2);
  const [m, d] = await Promise.all([moteur, direct]);
  await bloqueur.fin;
  assert.ok(attenteMoteur !== null && attenteDeux !== null, `scénario établi avant la fin du verrou de départ (${attenteMoteur} ms, ${attenteDeux} ms)`);
  const mortels = [m.err, d.err].filter((e) => e?.code === '40P01').length;
  const t2 = ligne(T);
  const etat = t2 ? `horaire gardé, début ${t2.debut}` : 'horaire remplacé par la copie';
  if (nom === 'sans-garde') {
    assert.equal(d.err, null, `mise à jour directe : ${issue(d.err)}`);
    assert.equal(`${m.err?.code} ${m.err?.details}`, '40001 PLANNING_APERCU_PERIME', `moteur : ${issue(m.err)}`);
    assert.equal(mortels, 0);
  } else {
    assert.equal(mortels, 1, `un verrou mortel attendu : moteur ${issue(m.err)}, mise à jour ${issue(d.err)}`);
  }
  // Rien de perdu : soit l'horaire et sa mise à jour, soit la copie du moteur.
  assert.ok(t2 ? t2.debut === (d.err ? '15:00:00' : '16:00:00') : operationValidee(op) === '1', etat);
  t.diagnostic(`moteur ${issue(m.err)} après ${m.ms} ms ; mise à jour directe ${issue(d.err)} après ${d.ms} ms ; verrous mortels ${mortels} ; ${etat}`);
  return { moteur: issue(m.err), direct: issue(d.err), mortels };
}

const MESURE_VERROUS = process.env.SAMPER_MESURE_VERROUS_MORTELS === '1';

if (MESURE_VERROUS) testSchema('témoin sans garde : mise à jour directe d\'un horaire que le moteur remplace au même moment, aucun verrou mortel', async (t) => {
  assert.equal(gardePosee(), false);
  assert.equal(officielleAbsente(), true);
  await verrouMiseAJour(t, 'sans-garde', 'aucune');
});

for (const { nom, portee } of CONFIGS) {
  const titre = nom === 'officielle'
    ? 'garde livrée (20261204c, par instruction, portée maison), posée par sa migration sur des chevauchements déjà là'
    : `variante E3-C2 par ${nom}, portée ${portee} (prototype local de comparaison)`;
  testSchema(`${titre} : pointages et clés inchangées passent sur un chevauchement déjà là, refus stable, concurrence fermée${MESURE_VERROUS ? ', verrous mortels mesurés' : ''} ; remise octet pour octet`, async (t) => {
    assert.equal(officielleAbsente(), true, 'garde livrée retirée pendant les mesures');
    const avant = inventaire();
    const d = historiques(nom, portee);
    poserGarde(nom, portee);
    try {
      await t.test('clé inchangée jamais contrôlée ; clé changée contrôlée', (st) => cleInchangee(st, d));
      await t.test('pointages, borne et clôture d\'office passent', (st) => pointages(st, d));
      await t.test('refus stable, rien sur une autre maison', (st) => refusStable(st, portee));
      await t.test('moteur et ajout direct, les deux ordres', (st) => concurrence(st, portee));
      await t.test('même personne dans deux maisons', (st) => deuxMaisons(st, portee));
      if (MESURE_VERROUS) {
        await t.test('verrou mortel : ajout direct à dates décroissantes contre le moteur', (st) => verrouInsertion(st, nom, portee));
        await t.test('verrou mortel : mise à jour directe d\'un horaire que le moteur remplace', (st) => verrouMiseAJour(st, nom, portee));
      }
    } finally {
      retirerGarde(nom);
    }
    assert.equal(gardePosee(), false);
    assert.equal(officielleAbsente(), true);
    assert.equal(inventaire(), avant, 'schéma public remis octet pour octet');
    t.diagnostic(`schéma public : ${avant}`);
  });
}

// La migration elle-même, garde livrée retirée au départ (before) : pose,
// rejeu, retour arrière, retour rejoué, reprise, dans une transaction annulée ;
// puis refus tant que la suppression directe est ouverte.
const sansTransaction = (sql) => sql.split(/\r?\n/).filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
const lignesSortie = (sortie) => Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_0-9]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const lireMigration = (nom) => fs.readFileSync(path.join(ICI, '..', '..', 'supabase', 'migrations', nom), 'utf8');
// Corps de la fonction comparé sans ses CR (L-QAP0-9) : sansTransaction rejoue
// en LF, une copie de travail en CRLF (core.autocrlf) installe des corps avec CR.
const ETAT_GARDE_EXPR = `(select count(*) || '|' || coalesce(string_agg(pg_get_triggerdef(t.oid), ';' order by t.tgname), '') from pg_trigger t
    where t.tgrelid = 'public.shifts'::regclass and t.tgname like 'trg\\_shifts\\_verif\\_chevauchement%')
  || '#' || coalesce((select md5(replace(pg_get_functiondef(oid), chr(13), '')) || '|' || array_to_string(proacl, ',') from pg_proc where oid = to_regprocedure('public.shifts_verif_chevauchement()')), 'absente')`;
const DONNEES_EXPR = `(select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, ',' order by s.id), '')) from public.shifts s)`;

testSchema('migration 20261204c (garde livrée) : pose, rejeu idempotent, retour arrière qui retire déclencheurs et fonction, retour rejouable, reprise identique, aucune donnée touchée ; refusée tant que la suppression directe est ouverte (a2 absente), rien ne change', () => {
  const GARDE = gardeChevauchement.pose();
  const RETOUR = gardeChevauchement.retrait();
  const avant = inventaire();
  const r = lignesSortie(psql(`begin;
select 'depart=' || ${ETAT_GARDE_EXPR};
select 'donnees=' || ${DONNEES_EXPR};
${sansTransaction(GARDE)}
select 'pose=' || ${ETAT_GARDE_EXPR};
${sansTransaction(GARDE)}
select 'rejeu=' || ${ETAT_GARDE_EXPR};
${sansTransaction(RETOUR)}
select 'retour=' || ${ETAT_GARDE_EXPR};
${sansTransaction(RETOUR)}
select 'retour_rejeu=' || ${ETAT_GARDE_EXPR};
${sansTransaction(GARDE)}
select 'reprise=' || ${ETAT_GARDE_EXPR};
select 'donnees_fin=' || ${DONNEES_EXPR};
rollback;`));
  assert.equal(r.depart, '0|#absente', 'garde livrée retirée au départ (before)');
  assert.match(r.pose, /^2\|.*trg_shifts_verif_chevauchement_ins.*trg_shifts_verif_chevauchement_maj .*#[0-9a-f]{32}\|postgres=X\/postgres$/, `pose : deux déclencheurs, fonction sans droit d'exécution hors propriétaire (${r.pose})`);
  assert.equal(r.rejeu, r.pose, 'rejeu idempotent');
  assert.equal(r.retour, r.depart, 'retour arrière : déclencheurs et fonction retirés');
  assert.equal(r.retour_rejeu, r.retour, 'retour arrière rejouable');
  assert.equal(r.reprise, r.pose, 'reprise identique, octet pour octet');
  assert.equal(r.donnees_fin, r.donnees, 'aucun horaire touché');
  assert.equal(inventaire(), avant, 'transaction annulée : schéma inchangé');

  // Droit DELETE rendu sans la procédure de retour arrière de a2, qui refuse
  // tant que B-02A est posée (QALD-2).
  let refus = null;
  try {
    psql(`begin;
grant delete on table public.shifts to authenticated;
${sansTransaction(GARDE)}
rollback;`);
  } catch (e) { refus = String(e.stderr || e.message); }
  assert.match(String(refus), /PLANNING_GARDE_SANS_FERMETURE/, 'refus nommé tant que authenticated garde le droit DELETE');
  assert.equal(inventaire(), avant, 'refus : rien n\'a changé');
  assert.equal(psql(`select has_table_privilege('authenticated', 'public.shifts', 'DELETE');`), 'f', 'a2 toujours en place');
});
