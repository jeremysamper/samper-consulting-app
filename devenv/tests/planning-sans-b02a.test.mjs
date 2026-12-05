// Indépendance du moteur et de B-02A (lot P0-B-E3, E3-06, prompt section 17).
//
// Variante de test identifiée et réversible : B-02A (déclencheur
// trg_shifts_verif_affectation, 20261203_horaires_affectation_garde.sql) est
// retirée par son propre fichier de retour arrière, le moteur de P0-B-22 reste
// installé. Le manifeste de référence n'est pas touché :
//   - contrôles du moteur dans une seule transaction psql annulée à la fin
//     (le retrait n'est jamais validé) ;
//   - concurrence (deux sessions) : retrait validé le temps du test, B-02A
//     remise par son fichier d'aller dans un finally, puis comparée à son état
//     de départ (définition, déclencheur, droits). La phase intégrité du banc
//     compare ensuite tout le schéma au manifeste.
//
// Phase schéma seulement (un fichier à la fois, aucun test de comportement en
// même temps). Base locale seulement, maisons et profils d'essai (MARQUE),
// sans compte Auth : le jeton est posé par request.jwt.claims, comme les
// sessions de fond de planning-atomique.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { psql, psqlEnFond, sqlTexte, testSchema } from './outils.mjs';
import { planSemaines } from '../../src/modules/planning/planningDuplication.js';
import { propositionDe } from '../../src/modules/planning/ecrituresDuplication.js';
import { horaireDepuisLigne } from '../../src/modules/planning/horairesLignes.js';

const MARQUE = `essai-e3b-${Date.now().toString(36)}`;
const L = sqlTexte;
const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
// La remise passe par la copie que la synchronisation a installée (fichier
// local du manifeste, fins de ligne comprises) : la définition revient octet
// pour octet. Le fichier de supabase/migrations/ redonnerait la même fonction
// avec d'autres fins de ligne, que comparer-schema ne voit pas.
const MANIFESTE = JSON.parse(fs.readFileSync(new URL('../supabase/manifeste-reference.json', import.meta.url), 'utf8'));
const entreeB02A = (MANIFESTE.migrations || MANIFESTE.entrees || []).find((m) => m.id === '20261203_horaires_affectation_garde');
const B02A = new URL(`../supabase/migrations/${entreeB02A.fichierLocal}`, import.meta.url);
const B02A_RETOUR = fichier('20261203_horaires_affectation_garde.rollback.sql');
const sansTransaction = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/)
  .filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
const lignesSortie = (s) => Object.fromEntries(s.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const MOTEUR = ['planning_appliquer', 'planning_annuler', 'planning_verifier_acteur', 'planning_resultat', 'planning_refus'];

// État de B-02A : déclencheur, fonction, définition et droits. Corps comparé
// sans ses CR (L-QAP0-9) : sansTransaction rejoue en LF, une copie de travail en
// CRLF (core.autocrlf) installe des corps avec CR.
const ETAT_B02A = `(select count(*) from pg_trigger where tgrelid = 'public.shifts'::regclass and tgname = 'trg_shifts_verif_affectation' and not tgisinternal)
  || ':' || coalesce((select md5(replace(pg_get_functiondef(p.oid), chr(13), '')) || '/' || coalesce(array_to_string(p.proacl, ','), '') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'shifts_verif_affectation'), 'absente')
  || ':' || coalesce((select md5(pg_get_triggerdef(t.oid)) from pg_trigger t where t.tgrelid = 'public.shifts'::regclass and t.tgname = 'trg_shifts_verif_affectation'), 'absent')`;

const jour = (debut, i) => {
  const d = new Date(`${debut}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + i);
  return d.toISOString().slice(0, 10);
};

function preparer() {
  const JOUR = psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
  const CIBLE = psql(`select date_trunc('week', (now() at time zone 'Europe/Zurich')::date + 14)::date::text;`);
  const SOURCE = jour(CIBLE, -7);
  const maisons = Object.fromEntries(['ecartee', 'desactivee', 'droits', 'annul', 'duel', 'ailleurs'].map((m) => [m, `${MARQUE}-${m}`]));
  const profils = [];
  const profil = (libelle, role, maisonsDe) => {
    const id = randomUUID();
    profils.push(id);
    psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
      values (${L(id)}, ${L(`${MARQUE}-${libelle}-${id.slice(0, 8)}@essai.test`)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${maisonsDe.map(L).join(',')}]::text[], true);`);
    return id;
  };
  psql(`insert into public.etablissements (id, nom) values ${Object.values(maisons).map((h) => `(${L(h)}, ${L(`Maison ${h}`)})`).join(', ')};`);
  const dedans = Object.values(maisons).filter((m) => m !== maisons.ailleurs);
  const acteurs = {
    patron: profil('patron', 'patron', dedans),
    responsable: profil('responsable', 'resp_cuisine', dedans),
    cuisinier: profil('cuisinier', 'cuisinier', dedans),
    patronAilleurs: profil('patron-ailleurs', 'patron', [maisons.ailleurs]),
  };
  // Deux semaines par personne : source lundi et mardi 9 h à 14 h, cible lundi
  // 10 h à 15 h et mardi 8 h à 12 h, à remplacer.
  let n = 0;
  const semaines = (maison, personnes) => {
    const lignes = [];
    personnes.forEach((p) => {
      lignes.push([p, jour(SOURCE, 0), '09:00', '14:00'], [p, jour(SOURCE, 1), '09:00', '14:00'], [p, jour(CIBLE, 0), '10:00', '15:00'], [p, jour(CIBLE, 1), '08:00', '12:00']);
    });
    psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste) values
${lignes.map(([p, d, de, fi]) => `(${L(`${MARQUE}-h-${(n += 1)}`)}, ${L(maison)}, ${L(p)}, ${L(d)}, ${L(de)}, ${L(fi)}, 'cuisinier')`).join(',\n')};`);
  };
  const equipe = {};
  for (const m of ['ecartee', 'desactivee', 'droits', 'annul', 'duel']) {
    equipe[m] = [profil(`${m}-a`, 'cuisinier', [maisons[m]]), profil(`${m}-b`, 'cuisinier', [maisons[m]])];
    semaines(maisons[m], equipe[m]);
  }
  // Une personne retirée de la maison après la pose de ses horaires : la seule
  // garde d'une écriture directe pour elle était B-02A.
  const externe = profil('externe', 'cuisinier', [maisons.ecartee]);
  semaines(maisons.ecartee, [externe]);
  psql(`update public.profiles set etablissement_ids = array[${L(maisons.ailleurs)}] where id = ${L(externe)};`);
  const lire = (maison) => JSON.parse(psql(`select coalesce(json_agg(s order by s.date, s.debut, s.id), '[]') from public.shifts s where s.etablissement_id = ${L(maison)};`)).map(horaireDepuisLigne);
  const planDe = (maison) => {
    const existants = lire(maison);
    const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, personneId: null, remplacer: true, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
    const op = { id: randomUUID(), etablissementId: maison, type: 'semaines', params: { debutSource: SOURCE, offsets: [7], personneId: null, remplacer: true } };
    return { op, plan, proposition: propositionDe(plan, existants.filter((s) => plan.aSupprimer.includes(s.id))) };
  };
  const nettoyer = () => {
    const ms = Object.values(maisons).map(L).join(',');
    psql(`delete from public.planning_operations where etablissement_id in (${ms});
delete from public.shifts where etablissement_id in (${ms});
delete from public.profiles where id in (${profils.map(L).join(',')});
delete from public.etablissements where id in (${ms});`);
  };
  return { JOUR, SOURCE, CIBLE, maisons, acteurs, equipe, externe, planDe, nettoyer };
}

const comme = (acteur) => `set local role authenticated;
select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: acteur, role: 'authenticated' }))}, true);`;
const appel = (op, proposition) => `select public.planning_appliquer(${L(op.id)}::uuid, ${L(op.etablissementId)}, ${L(op.type)}, ${L(JSON.stringify(op.params))}::jsonb, ${L(JSON.stringify(proposition))}::jsonb)::text`;
// Ce qu'une maison contient, avec les versions : un refus le laisse identique.
const etat = (maison) => `(select count(*) || ':' || coalesce(md5(string_agg(to_jsonb(s)::text, ',' order by s.id)), '') from public.shifts s where s.etablissement_id = ${L(maison)})`;
// Ids, personnes, jours et heures : ce qu'une annulation remet.
const cases = (maison) => `(select count(*) || ':' || coalesce(md5(string_agg(id || '|' || user_id || '|' || date || '|' || debut || '|' || fin, ',' order by id)), '') from public.shifts where etablissement_id = ${L(maison)})`;
const ESSAYER = `create function pg_temp.essayer(p_sql text) returns text language plpgsql as $essai$
declare
  v text;
  e_etat text;
  e_detail text;
  e_indice text;
begin
  execute p_sql into v;
  return 'ok|' || coalesce(v, '');
exception when others then
  get stacked diagnostics e_etat = returned_sqlstate, e_detail = pg_exception_detail, e_indice = pg_exception_hint;
  return 'refus|' || e_etat || '|' || coalesce(e_detail, '') || '|' || coalesce(e_indice, '');
end
$essai$;`;
const refus = (r) => (r.startsWith('refus|') ? r.split('|').slice(1, 3).join(' ') : null);

testSchema('variante sans B-02A : le moteur refuse seul la personne retirée de la maison et la personne désactivée, l\'annulation refuse seule de remettre une personne désactivée depuis, garde ses droits, son atomicité, son idempotence et son annulation ; aucune référence SQL à B-02A ; une écriture directe pour une personne hors maison ne passe que sans B-02A', (t) => {
  const d = preparer();
  try {
    const etatAvant = psql(`select ${ETAT_B02A};`);
    assert.match(etatAvant, /^1:/, 'B-02A installée dans la base locale');
    const ecartee = d.planDe(d.maisons.ecartee);
    const desactivee = d.planDe(d.maisons.desactivee);
    const droits = d.planDe(d.maisons.droits);
    const annul = d.planDe(d.maisons.annul);
    const [, partieApres] = d.equipe.annul;
    assert.ok(ecartee.plan.aCreer.some((s) => s.userId === d.externe), 'l\'aperçu de l\'écran copie l\'horaire de la personne retirée');
    const [, retiree] = d.equipe.desactivee;
    const ligne = (insertPour) => `insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste) values (${L(`${MARQUE}-direct`)}, ${L(d.maisons.ecartee)}, ${L(insertPour)}, ${L(jour(d.CIBLE, 3))}, '09:00', '12:00', 'cuisinier') returning id`;
    const r = lignesSortie(psql(`begin;
${ESSAYER}
select 'refs=' || count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (${MOTEUR.map(L).join(',')}) and pg_get_functiondef(p.oid) ~* '(verif_affectation|HORAIRE_HORS_ETABLISSEMENT|HORAIRE_COMPTE_DESACTIVE)';
select 'dependances=' || count(*) from pg_depend dep join pg_proc f on f.oid = dep.refobjid where f.proname = 'shifts_verif_affectation' and dep.classid = 'pg_proc'::regclass;
${sansTransaction(B02A_RETOUR)}
select 'b02a=' || ${ETAT_B02A};
select 'moteur=' || count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in (${MOTEUR.map(L).join(',')});
select 'ecartee_avant=' || ${etat(d.maisons.ecartee)};
${comme(d.acteurs.patron)}
select 'ecartee=' || pg_temp.essayer(${L(appel(ecartee.op, ecartee.proposition))});
reset role;
select set_config('request.jwt.claims', '', true);
select 'ecartee_apres=' || ${etat(d.maisons.ecartee)};
update public.profiles set actif = false where id = ${L(retiree)};
select 'desactivee_avant=' || ${etat(d.maisons.desactivee)};
${comme(d.acteurs.patron)}
select 'desactivee=' || pg_temp.essayer(${L(appel(desactivee.op, desactivee.proposition))});
reset role;
select set_config('request.jwt.claims', '', true);
select 'desactivee_apres=' || ${etat(d.maisons.desactivee)};
select 'droits_avant=' || ${etat(d.maisons.droits)};
select 'cases_avant=' || ${cases(d.maisons.droits)};
${comme(d.acteurs.cuisinier)}
select 'cuisinier=' || pg_temp.essayer(${L(appel(droits.op, droits.proposition))});
${comme(d.acteurs.patronAilleurs)}
select 'ailleurs=' || pg_temp.essayer(${L(appel(droits.op, droits.proposition))});
reset role;
select set_config('request.jwt.claims', '', true);
select 'droits_apres_refus=' || ${etat(d.maisons.droits)};
${comme(d.acteurs.patron)}
select 'passe=' || pg_temp.essayer(${L(appel(droits.op, droits.proposition))});
reset role;
select set_config('request.jwt.claims', '', true);
select 'etat_passe=' || ${etat(d.maisons.droits)};
select 'journal=' || count(*) from public.planning_operations where id = ${L(droits.op.id)};
${comme(d.acteurs.patron)}
select 'rejeu=' || pg_temp.essayer(${L(appel(droits.op, droits.proposition))});
reset role;
select set_config('request.jwt.claims', '', true);
select 'etat_rejeu=' || ${etat(d.maisons.droits)};
${comme(d.acteurs.patron)}
select 'annule=' || pg_temp.essayer(${L(`select public.planning_annuler(${L(droits.op.id)}::uuid)::text`)});
select 'annule_rejeu=' || pg_temp.essayer(${L(`select public.planning_annuler(${L(droits.op.id)}::uuid)::text`)});
reset role;
select set_config('request.jwt.claims', '', true);
select 'cases_annule=' || ${cases(d.maisons.droits)};
${comme(d.acteurs.patron)}
select 'annul_passe=' || pg_temp.essayer(${L(appel(annul.op, annul.proposition))});
reset role;
select set_config('request.jwt.claims', '', true);
update public.profiles set actif = false where id = ${L(partieApres)};
select 'annul_avant=' || ${etat(d.maisons.annul)};
${comme(d.acteurs.patron)}
select 'annul_refus=' || pg_temp.essayer(${L(`select public.planning_annuler(${L(annul.op.id)}::uuid)::text`)});
reset role;
select set_config('request.jwt.claims', '', true);
select 'annul_apres=' || ${etat(d.maisons.annul)};
${comme(d.acteurs.patron)}
select 'direct_sans=' || pg_temp.essayer(${L(ligne(d.externe))});
reset role;
select set_config('request.jwt.claims', '', true);
rollback;
begin;
${ESSAYER}
${comme(d.acteurs.patron)}
select 'direct_avec=' || pg_temp.essayer(${L(ligne(d.externe))});
rollback;`));
    t.diagnostic(`références au moteur : ${r.refs} ; personne retirée : ${refus(r.ecartee)} ; désactivée : ${refus(r.desactivee)} ; cuisinier : ${refus(r.cuisinier)} ; patron d'ailleurs : ${refus(r.ailleurs)} ; écriture directe hors maison sans B-02A : ${r.direct_sans.split('|')[0]}, avec : ${refus(r.direct_avec)}`);
    assert.equal(r.refs, '0', 'aucune fonction du moteur ne nomme B-02A ni ses refus');
    assert.equal(r.dependances, '0', 'aucun objet ne dépend de la fonction de B-02A');
    assert.equal(r.b02a, '0:absente:absent', 'variante : B-02A retirée par son fichier de retour arrière');
    assert.equal(r.moteur, String(MOTEUR.length), 'le moteur reste installé et valide sans B-02A');
    assert.equal(refus(r.ecartee), '23514 PLANNING_PERSONNE_ECARTEE', 'personne retirée de la maison : refus du moteur');
    assert.equal(r.ecartee_apres, r.ecartee_avant, 'refus entier : la maison est intacte');
    assert.equal(refus(r.desactivee), '23514 PLANNING_PERSONNE_ECARTEE', 'personne désactivée après l\'aperçu : refus du moteur');
    assert.equal(r.desactivee_apres, r.desactivee_avant, 'refus entier : la semaine cible reste intacte');
    assert.equal(refus(r.cuisinier), '42501 PLANNING_NON_AUTORISE');
    assert.equal(refus(r.ailleurs), '42501 PLANNING_NON_AUTORISE');
    assert.equal(r.droits_apres_refus, r.droits_avant);
    assert.match(r.passe, /^ok\|/, `opération valide : ${r.passe}`);
    assert.notEqual(r.etat_passe, r.droits_avant);
    assert.equal(r.journal, '1');
    assert.match(r.rejeu, /"rejoue": true/, 'rejeu idempotent');
    assert.equal(r.etat_rejeu, r.etat_passe, 'le rejeu n\'écrit rien');
    assert.match(r.annule, /^ok\|/, `annulation : ${r.annule}`);
    assert.match(r.annule_rejeu, /"rejoue": true/);
    assert.equal(r.cases_annule, r.cases_avant, 'annulation exacte : ids, personnes, jours et heures');
    assert.match(r.annul_passe, /^ok\|/, `opération à annuler : ${r.annul_passe}`);
    assert.equal(refus(r.annul_refus), '40001 PLANNING_ANNULATION_CONFLIT', 'sans B-02A, l\'annulation ne remet pas l\'horaire d\'une personne désactivée depuis');
    assert.ok(r.annul_refus.split('|')[3].split(',').includes('personne'), `raison personne : ${r.annul_refus}`);
    assert.equal(r.annul_apres, r.annul_avant, 'refus entier : rien n\'a bougé');
    assert.match(r.direct_sans, /^ok\|/, 'sans B-02A, une écriture directe pour une personne hors maison passe : B-02A garde les écritures directes, pas le moteur');
    assert.equal(refus(r.direct_avec), '23514 HORAIRE_HORS_ETABLISSEMENT', 'avec B-02A, la même écriture est refusée');
    assert.equal(psql(`select ${ETAT_B02A};`), etatAvant, 'transaction annulée : B-02A intacte');
  } finally {
    d.nettoyer();
  }
});

testSchema('variante sans B-02A, concurrence : deux duplications de la même semaine en même temps, une seule passe, l\'autre est refusée en entier ; B-02A remise à l\'identique', async (t) => {
  const d = preparer();
  const etatAvant = psql(`select ${ETAT_B02A};`);
  assert.match(etatAvant, /^1:/);
  const { op, proposition, plan } = d.planDe(d.maisons.duel);
  const op2 = { ...op, id: randomUUID() };
  const casesAttendues = plan.aCreer.map((s) => `${s.userId}|${s.date}|${s.debut}:00|${s.fin}:00`).sort().join(',');
  const casesCible = () => psql(`select coalesce(string_agg(user_id || '|' || date || '|' || debut || '|' || fin, ',' order by user_id, date, debut), '') from public.shifts
    where etablissement_id = ${L(d.maisons.duel)} and date between ${L(d.CIBLE)}::date and ${L(d.CIBLE)}::date + 6;`).split(',').filter(Boolean).sort().join(',');
  let remise = null;
  try {
    psql(fs.readFileSync(B02A_RETOUR, 'utf8'));
    assert.equal(psql(`select ${ETAT_B02A};`), '0:absente:absent', 'retrait validé le temps du test');
    const session = (acteur, o) => psqlEnFond(`begin;
${comme(acteur)}
${appel(o, proposition)};
commit;`).then(() => null, (e) => e.message);
    const [x, y] = await Promise.all([session(d.acteurs.patron, op), session(d.acteurs.responsable, op2)]);
    const refusees = [x, y].filter(Boolean);
    t.diagnostic(`première : ${x ? x.match(/PLANNING_[A-Z_]+/)?.[0] : 'passe'} ; seconde : ${y ? y.match(/PLANNING_[A-Z_]+/)?.[0] : 'passe'}`);
    assert.equal(refusees.length, 1, 'une seule passe');
    assert.match(refusees[0], /PLANNING_APERCU_PERIME/);
    assert.equal(casesCible(), casesAttendues, 'la semaine est copiée une fois, sans doublon');
    assert.equal(psql(`select count(*) from public.planning_operations where etablissement_id = ${L(d.maisons.duel)};`), '1');
  } finally {
    try {
      psql(fs.readFileSync(B02A, 'utf8'));
      remise = psql(`select ${ETAT_B02A};`);
    } finally {
      d.nettoyer();
    }
  }
  assert.equal(remise, etatAvant, 'B-02A remise par son fichier : déclencheur, définition et droits identiques');
});
