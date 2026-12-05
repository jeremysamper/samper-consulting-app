// Garde d'ordre de B-02A (lot P0-B-24-PRE, décision 8 du Product Architect,
// 04.12.2026).
//
// 20261203_horaires_affectation_garde refuse de s'appliquer tant que le moteur
// atomique, planning_supprimer et la fermeture a2 ne sont pas effectivement en
// place. Les six configurations de la décision 8, plus trois où le nom des
// fonctions est là mais pas leurs propriétés (la garde ne se contente pas d'un
// nom) et deux héritages du droit DELETE (PUBLIC, rôle hérité).
//
// Chaque configuration se construit dans une transaction psql annulée à la
// fin, par les fichiers de retour arrière du dépôt ou par un droit réaccordé :
// rien n'est jamais validé. Le schéma de départ est relu après chaque essai.
// Phase schéma seulement (DDL sur des objets partagés), base locale seulement,
// aucune donnée.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { psql, testComportement, testSchema } from './outils.mjs';

const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const sansTransaction = (nom) => fs.readFileSync(fichier(nom), 'utf8').split(/\r?\n/)
  .filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');

const B02A = sansTransaction('20261203_horaires_affectation_garde.sql');
const RETRAIT_B02A = sansTransaction('20261203_horaires_affectation_garde.rollback.sql');
// Le retour arrière de a2 refuse tant que la garde de chevauchement ou B-02A
// sont posées (QALD-2) : la garde part avant lui, B-02A aussi.
const RETRAIT_GARDE = sansTransaction('20261204c_planning_garde_chevauchement.rollback.sql');
const RETRAIT_A2 = sansTransaction('20261204b_planning_fermeture_suppression.rollback.sql');
const RETRAIT_SUPPRIMER = sansTransaction('20261204_planning_supprimer.rollback.sql');
const RETRAIT_MOTEUR = sansTransaction('20261204_planning_operations_atomiques.rollback.sql');

const APPLIQUER = 'public.planning_appliquer(uuid, text, text, jsonb, jsonb)';
const ANNULER = 'public.planning_annuler(uuid)';
const SUPPRIMER = 'public.planning_supprimer(text, jsonb)';
const SUPPRESSION_DIRECTE = 'suppression directe de public.shifts encore permise à authenticated';

// B-02A (déclencheur, fonction aux fins de ligne près, droits), prérequis
// (fonctions, droits) et droit DELETE. La copie locale installée par la
// synchronisation garde les CRLF de l'extraction Windows, le fichier du dépôt
// est joué ici en LF : seule la fin de ligne diffère.
const ETAT = `select (select count(*) from pg_trigger where tgrelid = 'public.shifts'::regclass and tgname = 'trg_shifts_verif_affectation' and not tgisinternal)
  || '|' || coalesce((select md5(replace(pg_get_functiondef(p.oid), chr(13), '')) || '/' || coalesce(array_to_string(p.proacl, ','), '') from pg_proc p where p.oid = to_regprocedure('public.shifts_verif_affectation()')), 'absente')
  || '|' || coalesce((select string_agg(p.proname || ':' || p.prosecdef || ':' || coalesce(array_to_string(p.proacl, ','), ''), ';' order by p.proname)
       from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('planning_appliquer', 'planning_annuler', 'planning_supprimer')), '')
  || '|' || has_table_privilege('authenticated', 'public.shifts', 'DELETE')
  || '|' || coalesce((select array_to_string(relacl, ',') from pg_class where oid = 'public.shifts'::regclass), '')
  || '|' || (select count(*) from pg_roles where rolname like 'essai\\_b02a\\_%');`;

/** Joue B-02A après une préparation, dans une transaction annulée. */
function essayer(preparation) {
  try {
    const sortie = psql(`begin;
${preparation}
${B02A}
select 'etat=' || (${ETAT.replace(/^select /, '').replace(/;$/, '')});
rollback;`);
    const ligne = sortie.split(/\r?\n/).find((l) => l.startsWith('etat='));
    return { refus: null, etat: ligne?.slice(5) };
  } catch (e) {
    return { refus: String(e.stderr || e.message), etat: null };
  }
}

/** Ce que la garde dit manquer, lu dans le message du refus. */
function manques(refus) {
  assert.match(refus, /HORAIRES_AFFECTATION_SANS_PREREQUIS/, `refus nommé attendu : ${refus}`);
  const m = /Garde d'affectation des horaires refusée : (.*)\.\s*$/m.exec(refus);
  assert.ok(m, `message de refus illisible : ${refus}`);
  return m[1].split(' ; ').sort();
}

let depart;

testSchema('état de départ : B-02A, moteur, planning_supprimer et a2 en place (base synchronisée)', () => {
  depart = psql(ETAT);
  const [trigger, fonction, , delete_] = depart.split('|');
  assert.equal(trigger, '1', 'déclencheur B-02A posé');
  assert.notEqual(fonction, 'absente', 'fonction B-02A posée');
  assert.equal(delete_, 'false', 'a2 en place : authenticated sans droit DELETE sur shifts');
  for (const f of [APPLIQUER, ANNULER, SUPPRIMER]) {
    assert.equal(psql(`select to_regprocedure('${f}') is not null;`), 't', f);
  }
});

const CONFIGURATIONS = [
  {
    nom: '1. B-02A seule (ni moteur, ni planning_supprimer, ni a2) : refus',
    preparation: [RETRAIT_GARDE, RETRAIT_B02A, RETRAIT_A2, RETRAIT_SUPPRIMER, RETRAIT_MOTEUR],
    manque: [`${APPLIQUER} absente`, `${ANNULER} absente`, `${SUPPRIMER} absente`, SUPPRESSION_DIRECTE],
  },
  {
    nom: '2. moteur atomique seul, suppression directe encore ouverte : refus',
    preparation: [RETRAIT_GARDE, RETRAIT_B02A, RETRAIT_A2, RETRAIT_SUPPRIMER],
    manque: [`${SUPPRIMER} absente`, SUPPRESSION_DIRECTE],
  },
  {
    nom: '3. planning_supprimer présente, a2 absente : refus',
    preparation: [RETRAIT_GARDE, RETRAIT_B02A, RETRAIT_A2],
    manque: [SUPPRESSION_DIRECTE],
  },
  {
    nom: '5. a2 installée puis droit DELETE réaccordé à authenticated : refus',
    preparation: [RETRAIT_B02A, 'grant delete on table public.shifts to authenticated;'],
    manque: [SUPPRESSION_DIRECTE],
  },
  {
    nom: '5 bis. droit DELETE accordé à PUBLIC (héritage de tout rôle) : refus',
    preparation: [RETRAIT_B02A, 'grant delete on table public.shifts to public;'],
    manque: [SUPPRESSION_DIRECTE],
  },
  {
    nom: '5 ter. droit DELETE reçu d\'un rôle dont authenticated hérite : refus',
    preparation: [RETRAIT_B02A, `create role essai_b02a_heritage nologin;
grant delete on table public.shifts to essai_b02a_heritage;
grant essai_b02a_heritage to authenticated with inherit true;`],
    manque: [SUPPRESSION_DIRECTE],
  },
  {
    nom: '7. planning_supprimer présente mais non exécutable par authenticated : refus (la garde lit les droits, pas le nom)',
    preparation: [RETRAIT_B02A, `revoke execute on function ${SUPPRIMER} from authenticated;`],
    manque: [`${SUPPRIMER} sans SECURITY DEFINER ou aux droits d'exécution inattendus`],
  },
  {
    nom: '7 bis. planning_annuler exécutable par anon : refus',
    preparation: [RETRAIT_B02A, `grant execute on function ${ANNULER} to anon;`],
    manque: [`${ANNULER} sans SECURITY DEFINER ou aux droits d'exécution inattendus`],
  },
  {
    nom: '7 ter. planning_appliquer passée en SECURITY INVOKER : refus',
    preparation: [RETRAIT_B02A, `alter function ${APPLIQUER} security invoker;`],
    manque: [`${APPLIQUER} sans SECURITY DEFINER ou aux droits d'exécution inattendus`],
  },
];

for (const c of CONFIGURATIONS) {
  testSchema(`garde d'ordre de B-02A, ${c.nom} ; rien ne change`, () => {
    assert.ok(depart, 'état de départ relevé');
    const r = essayer(c.preparation.join('\n'));
    assert.ok(r.refus, `B-02A aurait dû être refusée (état obtenu : ${r.etat})`);
    assert.deepEqual(manques(r.refus), [...c.manque].sort());
    assert.equal(psql(ETAT), depart, 'refus : schéma et droits inchangés, aucun rôle d\'essai restant');
  });
}

testSchema('garde d\'ordre de B-02A, 4. moteur, planning_supprimer et a2 effectifs : application autorisée, état identique à celui de la synchronisation', () => {
  assert.ok(depart, 'état de départ relevé');
  const r = essayer(RETRAIT_B02A);
  assert.equal(r.refus, null, `B-02A refusée à tort : ${r.refus}`);
  assert.equal(r.etat, depart, 'déclencheur, fonction (aux fins de ligne près) et droits identiques');
  assert.equal(psql(ETAT), depart);
});

testSchema('garde d\'ordre de B-02A, 6. rejeu dans l\'état final conforme : réussite idempotente, deux fois de suite', () => {
  assert.ok(depart, 'état de départ relevé');
  const r = essayer(B02A);
  assert.equal(r.refus, null, `rejeu refusé : ${r.refus}`);
  assert.equal(r.etat, depart, 'rejeu idempotent');
  assert.equal(psql(ETAT), depart);
});

// Ordre de reconstruction locale : B-02A après a2, le moteur sans dépendance à B-02A.
testComportement('manifeste : B-02A dépend d\'a2 et vient après elle, le moteur ne dépend plus de B-02A', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../supabase/manifeste-reference.json', import.meta.url), 'utf8'));
  const ids = m.migrations.map((x) => x.id);
  const b02a = m.migrations.find((x) => x.id === '20261203_horaires_affectation_garde');
  const moteur = m.migrations.find((x) => x.id === '20261204_planning_operations_atomiques');
  assert.ok(b02a.dependances.includes('20261204b_planning_fermeture_suppression'), 'B-02A dépend techniquement d\'a2 (garde d\'ordre)');
  assert.ok(ids.indexOf('20261203_horaires_affectation_garde') > ids.indexOf('20261204b_planning_fermeture_suppression'), 'B-02A après a2 dans la séquence locale');
  assert.ok(!moteur.dependances.includes('20261203_horaires_affectation_garde'), 'le moteur ne dépend pas de B-02A');
});

// Cinq notions distinctes (remarque 3) : l'étape de production ne se déduit pas
// des dépendances, mais ne les contredit jamais.
testComportement('manifeste : chaque migration du Planning d\'E3 porte son étape de production, ses prérequis, sa validation et son retour arrière ; aucune dépendance technique livrée après la migration qui en dépend', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../supabase/manifeste-reference.json', import.meta.url), 'utf8'));
  const ETAPES = {
    '20261204_planning_operations_atomiques': 1,
    '20261204_planning_supprimer': 2,
    '20261204_compatibilite_clients': 2,
    '20261204b_planning_fermeture_suppression': 4,
    '20261203_horaires_affectation_garde': 5,
    '20261204c_planning_garde_chevauchement': 6,
  };
  const parId = Object.fromEntries(m.migrations.map((x) => [x.id, x]));
  for (const [id, etape] of Object.entries(ETAPES)) {
    const l = parId[id]?.livraison;
    assert.ok(l, `${id} : livraison absente`);
    assert.equal(l.etapeProduction, etape, `${id} : étape de production (Partie 3, section 7)`);
    assert.ok(Array.isArray(l.prerequisFonctionnels) && l.prerequisFonctionnels.length > 0, `${id} : prérequis fonctionnels`);
    assert.ok(l.validation && l.retourArriere, `${id} : validation et retour arrière`);
    for (const d of parId[id].dependances) {
      const ld = parId[d]?.livraison;
      if (ld) assert.ok(ld.etapeProduction <= etape, `${id} dépend de ${d}, livrée plus tard`);
    }
  }
  assert.ok(m.notionsLivraison?.dependances && m.notionsLivraison['livraison.retourArriere'], 'légende des cinq notions');
});
