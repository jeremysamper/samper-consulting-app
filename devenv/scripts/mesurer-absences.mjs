// PV-16 (plan B1-QA, QA-L-c ; P0-B-03, section 9) : coût de la lecture
// imbriquée des absences (absences et absences_motifs, lireAbsences du
// Planning, appelée par lirePeriode) sur un gros volume. Base locale seulement,
// verrou vérifié.
//
//   node devenv/scripts/supabase-local.mjs reinitialiser --taille=150
//   node devenv/scripts/mesurer-absences.mjs [--par-personne 20] [--repetitions 5] [--sortie fichier.json]
//
// Absences d'essai marquées posées pour chaque personne active d'Alpha (motif
// réel recopié dans absences_motifs par le déclencheur), sur deux ans, puis
// retirées à la fin. Pour trois comptes (patron : motif lisible ; responsable
// de cuisine : planning sans le droit motifs ; cuisinier : son seul motif) et
// quatre périodes (mois, trimestre, année, deux ans) :
//   à chaud  : la requête exacte de l'écran (COLONNES_ABSENCES_MOTIFS, filtres et
//              tri de lireAbsences, pages de 1000 par toutesLesPages), avec un
//              vrai jeton, après un tour de chauffe ; référence : la même sans
//              l'imbrication (COLONNES_ABSENCES) ;
//   serveur  : plan de la lecture équivalente sous RLS (rôle authenticated,
//              jeton simulé, transaction annulée), durée d'exécution et index.
// Aucun seuil fixé d'avance : le script rapporte.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connecter, persona, psql, sqlTexte as L } from '../tests/outils.mjs';
import { COLONNES_ABSENCES, COLONNES_ABSENCES_MOTIFS } from '../../src/utils/absences.js';
import { toutesLesPages } from '../../src/utils/lirePages.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (nom, defaut) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : defaut; };
const PAR_PERSONNE = Math.max(1, Number(option('--par-personne', 20)) || 20);
const REPETITIONS = Math.max(3, Number(option('--repetitions', 5)) || 5);
const SORTIE = option('--sortie', null);
const A = 'etab-alpha';
const MARQUE = `essai-pv16-${Date.now().toString(36)}`;
const PERIODES = {
  mois: ['2027-03-01', '2027-03-31'],
  trimestre: ['2027-01-01', '2027-03-31'],
  annee: ['2026-12-01', '2027-11-30'],
  deux_ans: ['2026-01-01', '2027-12-31'],
};
const COMPTES = ['patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha'];

execFileSync(process.execPath, [path.join(ICI, 'verrou.mjs'), 'verifier'], { stdio: 'inherit' });

const mediane = (v) => { const t = [...v].sort((a, b) => a - b); return t[Math.floor(t.length / 2)]; };

function lecture(client, colonnes, [debut, fin]) {
  return toutesLesPages((de, a) => client.from('absences').select(colonnes)
    .eq('etablissement_id', A).lte('date_debut', fin).gte('date_fin', debut).order('date_debut').order('id').range(de, a));
}

async function chrono(client, colonnes, periode) {
  const premiere = await lecture(client, colonnes, periode);
  if (premiere.error) throw premiere.error;
  const temps = [];
  let lignes = 0;
  let motifs = 0;
  for (let i = 0; i < REPETITIONS; i += 1) {
    const d = performance.now();
    const r = await lecture(client, colonnes, periode);
    temps.push(performance.now() - d);
    if (r.error) throw r.error;
    lignes = r.data.length;
    motifs = r.data.filter((x) => x.absences_motifs && (Array.isArray(x.absences_motifs) ? x.absences_motifs.length : x.absences_motifs.motif)).length;
  }
  return { ms_mediane: Math.round(mediane(temps)), ms_max: Math.round(Math.max(...temps)), lignes, motifs_lus: motifs };
}

function planServeur(cle, [debut, fin]) {
  const sortie = psql(`begin;
select set_config('request.jwt.claims', json_build_object('sub', ${L(persona(cle).id)}, 'role', 'authenticated')::text, true) is not null;
set local role authenticated;
explain (analyze, buffers, format json)
select a.id, a.etablissement_id, a.user_id, a.date_debut, a.date_fin, a.statut, a.created_by, a.created_at, a.updated_at,
       m.motifs as absences_motifs
  from public.absences a
  left join lateral (select json_build_object('motif', x.motif) as motifs from public.absences_motifs x where x.absence_id = a.id) m on true
 where a.etablissement_id = ${L(A)} and a.date_debut <= ${L(fin)} and a.date_fin >= ${L(debut)}
 order by a.date_debut, a.id limit 1000;
rollback;`);
  const j = JSON.parse(sortie.slice(sortie.indexOf('['), sortie.lastIndexOf(']') + 1))[0];
  const index = new Set();
  const parcourir = (n) => { if (n['Index Name']) index.add(n['Index Name']); (n.Plans || []).forEach(parcourir); };
  parcourir(j.Plan);
  return { ms_execution: Math.round(j['Execution Time']), ms_planification: Math.round(j['Planning Time']), lignes: j.Plan['Actual Rows'], index: [...index].sort() };
}

const resultat = { date: new Date().toISOString(), taille: psql("select valeur from devenv.identite where cle = 'taille';"), par_personne: PAR_PERSONNE, repetitions: REPETITIONS };
try {
  psql(`insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut)
  select ${L(MARQUE)} || '-' || p.n || '-' || g, ${L(A)}, p.id,
         (array['conge', 'formation', 'absence', 'vacances', 'ferie'])[1 + (g % 5)],
         date '2026-01-05' + (g * 36 + p.n % 30)::int, date '2026-01-05' + (g * 36 + p.n % 30)::int + (g % 4),
         case when g % 10 = 0 then 'demande' else 'acceptee' end
    from (select id, row_number() over (order by id) as n from public.profiles where actif and ${L(A)} = any (etablissement_ids) and role <> 'consultant') p,
         generate_series(1, ${PAR_PERSONNE}) g;
  analyze public.absences; analyze public.absences_motifs;`);
  resultat.volume = {
    absences_alpha: Number(psql(`select count(*) from public.absences where etablissement_id = ${L(A)};`)),
    motifs_alpha: Number(psql(`select count(*) from public.absences_motifs where etablissement_id = ${L(A)};`)),
    personnes_alpha: Number(psql(`select count(*) from public.profiles where actif and ${L(A)} = any (etablissement_ids) and role <> 'consultant';`)),
  };
  resultat.chaud = {};
  resultat.serveur = {};
  for (const cle of COMPTES) {
    const client = await connecter(cle);
    resultat.chaud[cle] = {};
    for (const [nom, periode] of Object.entries(PERIODES)) {
      resultat.chaud[cle][nom] = { imbriquee: await chrono(client, COLONNES_ABSENCES_MOTIFS, periode), simple: await chrono(client, COLONNES_ABSENCES, periode) };
    }
    resultat.serveur[cle] = { annee: planServeur(cle, PERIODES.annee), deux_ans: planServeur(cle, PERIODES.deux_ans) };
  }
} finally {
  psql(`delete from public.absences where id like ${L(`${MARQUE}%`)};`);
  resultat.restes = Number(psql(`select (select count(*) from public.absences where id like ${L(`${MARQUE}%`)}) + (select count(*) from public.absences_motifs where absence_id like ${L(`${MARQUE}%`)});`));
}
const texte = `${JSON.stringify(resultat, null, 2)}\n`;
if (SORTIE) { fs.mkdirSync(path.dirname(path.resolve(SORTIE)), { recursive: true }); fs.writeFileSync(SORTIE, texte); }
process.stdout.write(texte);
if (resultat.restes !== 0) { console.error('PV-16 : des absences d\'essai restent.'); process.exitCode = 1; }
