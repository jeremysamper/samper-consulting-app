// Contract de P0-B-03 et anciens clients RH (lot P0-B-E3, prompt section 18).
//
// Ancien client : d8e05704, parent de 3a16075c, dernier front qui lit
// absences.motif pour ses soldes d'heures. Son vrai calcul (soldesHeures.js,
// utils/absences.js et leurs imports relatifs, extraits du commit par git show
// hors du dépôt) reçoit les lignes que son select('*') lirait, dans quatre
// états de la base locale : avant Expand, Expand seul, Expand avec le nouveau
// front, Contract appliqué. Le nouveau calcul (HEAD) reçoit le motif de
// absences_motifs, comme lireAbsences.
//
// Les lectures REST et temps réel d'un ancien bundle sous Contract (valeur
// neutre, jamais d'erreur, jamais le motif réel) sont déjà démontrées par
// absences.test.mjs ; l'option « colonne illisible » y est écartée (ancien
// bundle en 42501 sur select('*') et insert().select()).
//
// Phase schéma : les retours arrière du Contract et de l'Expand sont joués
// dans une transaction annulée à la fin. Données d'essai (MARQUE) posées puis
// retirées.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { psql, sqlTexte, testSchema } from './outils.mjs';
import { soldePersonne as soldeNouveau } from '../../src/modules/planning/soldesHeures.js';

const ANCIEN = 'd8e057049956f0734edf56be13fd03e48297c977';
const MARQUE = `essai-e3rh-${Date.now().toString(36)}`;
const L = sqlTexte;
const RACINE = fileURLToPath(new URL('../..', import.meta.url));
const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const sansTransaction = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/)
  .filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
const CONTRACT_RETOUR = fichier('20261203_absences_motifs_contract.rollback.sql');
const EXPAND_RETOUR = fichier('20261203_absences_motifs_expand.rollback.sql');

// Extrait un module du commit et ses imports relatifs, récursivement.
function extraire(commit, depart, dossier) {
  const vus = new Set();
  const pile = [depart];
  while (pile.length) {
    const rel = pile.pop();
    if (vus.has(rel)) continue;
    vus.add(rel);
    const texte = execFileSync('git', ['show', `${commit}:${rel}`], { cwd: RACINE, encoding: 'utf8' });
    const cible = path.join(dossier, rel);
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    fs.writeFileSync(cible, texte);
    for (const m of texte.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      pile.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
    }
  }
  return vus;
}

// Mêmes champs que mapContratFromDB de l'ancien contratsService.js (qui
// importe le client Supabase, non extrait).
const contratAncien = (r) => ({
  id: r.id, etablissementId: r.etablissement_id, profileId: r.profile_id, taux: Number(r.taux), heuresSemaine: Number(r.heures_semaine),
  vacancesJours: Number(r.vacances_jours), debut: r.debut, fin: r.fin || null, note: r.note || '',
});

testSchema('Contract de P0-B-03 : le vrai calcul de l\'ancien client donne un solde juste avant Expand et avec Expand seul, faux et sans réserve sous Contract ; le nouveau calcul reste juste, ou se réserve sans le droit', async (t) => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-ancien-rh-'));
  const extraits = [...extraire(ANCIEN, 'src/modules/planning/soldesHeures.js', dossier), ...extraire(ANCIEN, 'src/utils/absences.js', dossier)];
  const ancien = await import(pathToFileURL(path.join(dossier, 'src/modules/planning/soldesHeures.js')).href);
  const { mapAbsenceFromDB, estAcceptee } = await import(pathToFileURL(path.join(dossier, 'src/utils/absences.js')).href);
  assert.ok(ancien.MOTIFS_CREDITES.has('vacances'), 'l\'ancien calcul crédite les vacances');

  const maison = `${MARQUE}-maison`;
  const p = randomUUID();
  const debut = '2026-11-01';
  const fin = '2026-11-30';
  psql(`insert into public.etablissements (id, nom) values (${L(maison)}, ${L(`Maison ${maison}`)});
insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
  values (${L(p)}, ${L(`${MARQUE}-p@essai.test`)}, 'Essai', 'rh', 'cuisinier', array[${L(maison)}]::text[], true);
insert into public.contrats_travail (etablissement_id, profile_id, taux, heures_semaine, vacances_jours, debut)
  values (${L(maison)}, ${L(p)}, 100, 42, 25, '2026-01-01');
insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut)
  values (${L(`${MARQUE}-vac`)}, ${L(maison)}, ${L(p)}, 'vacances', '2026-11-02', '2026-11-03', 'acceptee');`);
  try {
    const lire = (etiquette) => `select ${L(etiquette)} || '=' || coalesce((select json_agg(a order by a.id) from public.absences a where a.etablissement_id = ${L(maison)})::text, '[]');`;
    const sortie = psql(`begin;
select 'contrats=' || coalesce((select json_agg(c) from public.contrats_travail c where c.etablissement_id = ${L(maison)})::text, '[]');
select 'motifs=' || coalesce((select json_agg(m) from public.absences_motifs m where m.absence_id = ${L(`${MARQUE}-vac`)})::text, '[]');
select 'contract_applique=' || (public.absences_motif_neutre() is not null);
${lire('contract')}
${sansTransaction(CONTRACT_RETOUR)}
${lire('expand')}
${sansTransaction(EXPAND_RETOUR)}
select 'table_motifs=' || (to_regclass('public.absences_motifs') is not null);
${lire('avant')}
rollback;`);
    const r = Object.fromEntries(sortie.split('\n').filter((l) => /^[a-z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    assert.equal(r.contract_applique, 'true', 'Contract appliqué dans la base locale');
    assert.equal(r.table_motifs, 'false', 'avant Expand : plus de table confidentielle');
    const contrats = JSON.parse(r.contrats).map(contratAncien);
    const motifReel = JSON.parse(r.motifs)[0]?.motif;
    assert.equal(motifReel, 'vacances', 'le motif réel vit dans absences_motifs');

    const absencesAnciennes = (etat) => JSON.parse(r[etat]).map(mapAbsenceFromDB).filter(estAcceptee);
    const calculAncien = (etat) => ancien.soldePersonne({ userId: p, debut, fin, contrats, shifts: [], absences: absencesAnciennes(etat) });
    const avant = calculAncien('avant');
    const expand = calculAncien('expand');
    const contract = calculAncien('contract');
    // Nouveau front : motif de absences_motifs pour le lecteur habilité, null sinon.
    const absencesNouvelles = (motif) => JSON.parse(r.contract).map((row) => ({ ...mapAbsenceFromDB(row), motif })).filter(estAcceptee);
    const nouveau = soldeNouveau({ userId: p, debut, fin, contrats, shifts: [], absences: absencesNouvelles(motifReel) });
    const nouveauSansDroit = soldeNouveau({ userId: p, debut, fin, contrats, shifts: [], absences: absencesNouvelles(null) });
    const fmt = (s) => `${s.joursDus} jours dus, ${s.heuresDues == null ? 'null' : s.heuresDues.toFixed(1)} h dues, solde ${s.solde == null ? 'null' : s.solde.toFixed(1)}`;
    t.diagnostic(`ancien client (${extraits.length} modules de ${ANCIEN.slice(0, 8)}) : avant Expand ${fmt(avant)} ; Expand seul ${fmt(expand)} ; Contract ${fmt(contract)} ; nouveau front sous Contract ${fmt(nouveau)} ; sans le droit des motifs : réservé=${nouveauSansDroit.reserve}, solde ${nouveauSansDroit.solde}`);

    assert.equal(JSON.parse(r.avant)[0].motif, 'vacances');
    assert.equal(JSON.parse(r.expand)[0].motif, 'vacances', 'Expand seul : absences.motif garde le motif réel');
    assert.equal(JSON.parse(r.contract)[0].motif, 'absence', 'Contract : valeur neutre');
    assert.equal(avant.joursDus, 28, '30 jours moins 2 jours de vacances crédités');
    assert.deepEqual(expand, avant, 'Expand seul : l\'ancien client calcule comme avant');
    assert.equal(contract.joursDus, 30, 'Contract : les 2 jours de vacances ne sont plus crédités');
    assert.ok(Math.abs((contract.heuresDues - avant.heuresDues) - 12) < 1e-9, '12 heures dues de trop (2 jours de 6 h)');
    assert.ok(Math.abs((avant.solde - contract.solde) - 12) < 1e-9, 'solde faux de 12 heures');
    assert.equal(contract.avecContrat, true);
    assert.equal('reserve' in contract, false, 'l\'ancien calcul n\'a aucune réserve : le chiffre faux est montré comme exact');
    assert.equal(nouveau.solde, avant.solde, 'nouveau front sous Contract : solde juste');
    assert.equal(nouveau.joursDus, avant.joursDus);
    assert.equal(nouveauSansDroit.reserve, true, 'sans le droit des motifs : solde réservé');
    assert.equal(nouveauSansDroit.solde, null, 'aucun chiffre montré');
    assert.equal(psql(`select public.absences_motif_neutre() is not null;`), 't', 'transaction annulée : Contract toujours en place');
  } finally {
    psql(`delete from public.absences where etablissement_id = ${L(maison)};
delete from public.contrats_travail where etablissement_id = ${L(maison)};
delete from public.profiles where id = ${L(p)};
delete from public.etablissements where id = ${L(maison)};`);
    fs.rmSync(dossier, { recursive: true, force: true });
  }
});
