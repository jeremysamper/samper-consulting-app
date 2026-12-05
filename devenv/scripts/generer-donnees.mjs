// Générateur reproductible des personas et des données synthétiques de la
// base locale (lot P0-A). Aucune donnée réelle : noms tirés de deux listes
// génériques, adresses en .test (domaine réservé, jamais routé).
//
//   node devenv/scripts/generer-donnees.mjs [--taille 8] [--graine 20261202] [--reference 2026-12-07] [--sortie devenv/supabase/seed]
//
// --taille     collaborateurs par maison (personas compris) : 8, 20, 40, 80 ou 150
// --graine     même graine et même référence = mêmes fichiers, octet pour octet
// --reference  lundi de la semaine courante des plannings (deux semaines avant, une après)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = path.dirname(fileURLToPath(import.meta.url));
export const MOT_DE_PASSE_LOCAL = 'local-test-2026'; // base locale seulement, jamais un mot de passe réel
export const TAILLES = [8, 20, 40, 80, 150];

function lireOptions(argv) {
  const o = { taille: 8, graine: 20261202, reference: '2026-12-07', sortie: path.join(ICI, '..', 'supabase', 'seed') };
  for (let i = 0; i < argv.length; i++) {
    const [cle, val] = argv[i].includes('=') ? argv[i].split('=') : [argv[i], argv[i + 1]];
    const suivant = () => { if (!argv[i].includes('=')) i++; return val; };
    if (cle === '--taille') o.taille = Number(suivant());
    else if (cle === '--graine') o.graine = Number(suivant());
    else if (cle === '--reference') o.reference = suivant();
    else if (cle === '--sortie') o.sortie = suivant();
  }
  if (!TAILLES.includes(o.taille)) throw new Error(`--taille doit valoir ${TAILLES.join(', ')}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.reference) || new Date(o.reference + 'T12:00:00Z').getUTCDay() !== 1) {
    throw new Error('--reference doit être un lundi au format AAAA-MM-JJ');
  }
  return o;
}

// Pseudo-hasard déterministe (mulberry32).
function hasard(graine) {
  let a = graine >>> 0;
  const suivant = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { nombre: suivant, entier: (min, max) => min + Math.floor(suivant() * (max - min + 1)), choix: (l) => l[Math.floor(suivant() * l.length)] };
}

const PRENOMS = ['Alix', 'Basile', 'Camille', 'Dorian', 'Elsa', 'Fabien', 'Gaëlle', 'Hugo', 'Inès', 'Jules', 'Léa', 'Malik', 'Nora', 'Oscar', 'Pauline', 'Quentin', 'Rose', 'Sacha', 'Théo', 'Yasmine'];
const NOMS = ['Arnaud', 'Blanc', 'Carron', 'Dubois', 'Favre', 'Girard', 'Huguenin', 'Jaquet', 'Lambert', 'Martin', 'Nicolet', 'Perrin', 'Rochat', 'Simon', 'Vuille'];

export const ETABLISSEMENTS = [
  { id: 'etab-alpha', nom: 'Maison Alpha', type: 'Restaurant', couleur: '#1e6b40' },
  { id: 'etab-beta', nom: 'Maison Bêta', type: 'Hôtel', couleur: '#2874a6' },
];
const A = 'etab-alpha';
const B = 'etab-beta';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Personas : chacun des onze rôles, consultant transversal, multi-site,
// compte désactivé, compte sans établissement, compte sans profil.
export const PERSONAS = [
  { n: 1, cle: 'consultant', email: 'consultant@samper.test', role: 'consultant', etabs: [A, B] },
  { n: 2, cle: 'patron_multi', email: 'patron.multi@samper.test', role: 'patron', etabs: [A, B] },
  { n: 10, cle: 'patron_alpha', email: 'patron@alpha.test', role: 'patron', etabs: [A] },
  { n: 11, cle: 'resp_cuisine_alpha', email: 'resp.cuisine@alpha.test', role: 'resp_cuisine', etabs: [A] },
  { n: 12, cle: 'cuisinier_alpha', email: 'cuisinier@alpha.test', role: 'cuisinier', etabs: [A] },
  { n: 13, cle: 'cuisiniere_b_alpha', email: 'cuisiniere.b@alpha.test', role: 'cuisinier', etabs: [A] },
  { n: 14, cle: 'serveur_alpha', email: 'serveur@alpha.test', role: 'serveur', etabs: [A] },
  { n: 15, cle: 'hote_alpha', email: 'hote@alpha.test', role: 'hote', etabs: [A] },
  { n: 16, cle: 'praticien_spa_alpha', email: 'praticien.spa@alpha.test', role: 'praticien_spa', etabs: [A] },
  { n: 17, cle: 'desactive_alpha', email: 'desactive@alpha.test', role: 'cuisinier', etabs: [A], actif: false },
  { n: 20, cle: 'patron_beta', email: 'patron@beta.test', role: 'patron', etabs: [B] },
  { n: 21, cle: 'resp_cuisine_beta', email: 'resp.cuisine@beta.test', role: 'resp_cuisine', etabs: [B] },
  { n: 22, cle: 'cuisinier_beta', email: 'cuisinier@beta.test', role: 'cuisinier', etabs: [B] },
  { n: 23, cle: 'receptionniste_beta', email: 'receptionniste@beta.test', role: 'receptionniste', etabs: [B] },
  { n: 24, cle: 'gouvernante_beta', email: 'gouvernante@beta.test', role: 'gouvernante', etabs: [B] },
  { n: 25, cle: 'femme_de_chambre_beta', email: 'femme.chambre@beta.test', role: 'femme_de_chambre', etabs: [B] },
  { n: 26, cle: 'technicien_beta', email: 'technicien@beta.test', role: 'technicien', etabs: [B] },
  { n: 30, cle: 'sans_etablissement', email: 'sans.etablissement@samper.test', role: 'cuisinier', etabs: [] },
  { n: 31, cle: 'sans_profil', email: 'sans.profil@samper.test', role: null, etabs: [] },
].map((p) => ({ ...p, id: uuid(p.n), actif: p.actif !== false, compte: true }));

const ROLES_RENFORT = { [A]: ['cuisinier', 'serveur', 'cuisinier', 'hote'], [B]: ['femme_de_chambre', 'cuisinier', 'serveur', 'receptionniste'] };

// Gabarits horaires par rôle : une ou deux tranches par jour travaillé.
const HORAIRES = {
  resp_cuisine: [['08:30', '14:30', 30], ['17:30', '22:30', 0]],
  cuisinier: [['09:00', '14:30', 30], ['17:30', '22:30', 0]],
  serveur: [['11:00', '15:00', 0], ['18:00', '23:00', 30]],
  hote: [['11:00', '15:00', 0], ['18:00', '22:30', 0]],
  praticien_spa: [['10:00', '19:00', 60]],
  receptionniste: [['07:00', '15:00', 30]],
  gouvernante: [['07:00', '15:30', 30]],
  femme_de_chambre: [['08:00', '15:00', 30]],
  technicien: [['08:00', '17:00', 60]],
  patron: [['10:00', '18:00', 60]],
};

const sql = (v) => (v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const tableau = (l) => `array[${l.map(sql).join(', ')}]::text[]`;
const jour = (reference, decalage) => {
  const d = new Date(reference + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + decalage);
  return d.toISOString().slice(0, 10);
};
const minutes = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
const heure = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function insertion(table, colonnes, lignes, suffixe = '') {
  if (!lignes.length) return '';
  const blocs = [];
  for (let i = 0; i < lignes.length; i += 200) {
    blocs.push(`insert into ${table} (${colonnes.join(', ')}) values\n  ${lignes.slice(i, i + 200).map((l) => `(${l.join(', ')})`).join(',\n  ')}${suffixe};`);
  }
  return blocs.join('\n') + '\n';
}

export function generer({ taille, graine, reference }) {
  const h = hasard(graine);

  // Collaborateurs : personas de chaque maison, complétés par des renforts sans compte.
  const equipe = PERSONAS.filter((p) => p.role).map((p) => ({ ...p }));
  let n = 100;
  for (const etab of [A, B]) {
    const presents = equipe.filter((p) => p.etabs.length === 1 && p.etabs[0] === etab).length;
    for (let k = presents; k < taille; k++) {
      n += 1;
      equipe.push({ n, cle: `renfort_${n}`, id: uuid(n), email: `collab.${n}@${etab === A ? 'alpha' : 'beta'}.test`, role: ROLES_RENFORT[etab][k % 4], etabs: [etab], actif: true, compte: false });
    }
  }
  for (const p of equipe) {
    p.prenom = h.choix(PRENOMS);
    p.nom = h.choix(NOMS);
  }

  // Personas : comptes d'authentification et profils.
  const comptes = PERSONAS.map((p) => [
    sql('00000000-0000-0000-0000-000000000000'), sql(p.id), sql('authenticated'), sql('authenticated'), sql(p.email),
    `extensions.crypt(${sql(MOT_DE_PASSE_LOCAL)}, extensions.gen_salt('bf'))`, 'now()',
    sql('{"provider":"email","providers":["email"]}') + '::jsonb', sql('{}') + '::jsonb', 'now()', 'now()', "''", "''", "''", "''",
  ]);
  const identites = PERSONAS.map((p) => [sql(p.id), sql(p.id), `jsonb_build_object('sub', ${sql(p.id)}, 'email', ${sql(p.email)}, 'email_verified', true)`, sql('email'), 'now()', 'now()', 'now()']);
  const profils = equipe.map((p) => [sql(p.id), sql(p.email), sql(p.prenom), sql(p.nom), sql(p.role), tableau(p.etabs), sql(p.actif)]);

  let personas = `-- Généré par devenv/scripts/generer-donnees.mjs (taille ${taille}, graine ${graine}, référence ${reference}).\n-- Données fictives ; mot de passe de tous les comptes : celui de MOT_DE_PASSE_LOCAL, base locale seulement.\n\n`;
  personas += insertion('public.etablissements', ['id', 'nom', 'type', 'couleur', 'actif', 'timezone'], ETABLISSEMENTS.map((e) => [sql(e.id), sql(e.nom), sql(e.type), sql(e.couleur), 'true', sql('Europe/Zurich')]));
  personas += insertion('auth.users', ['instance_id', 'id', 'aud', 'role', 'email', 'encrypted_password', 'email_confirmed_at', 'raw_app_meta_data', 'raw_user_meta_data', 'created_at', 'updated_at', 'confirmation_token', 'email_change', 'email_change_token_new', 'recovery_token'], comptes);
  personas += insertion('auth.identities', ['provider_id', 'user_id', 'identity_data', 'provider', 'last_sign_in_at', 'created_at', 'updated_at'], identites);
  personas += insertion('public.profiles', ['id', 'email', 'prenom', 'nom', 'role', 'etablissement_ids', 'actif'], profils);

  // Données : contrats, plannings de quatre semaines avec pointages passés, absences.
  const contrats = [];
  const shifts = [];
  const absences = [];
  let numShift = 0;
  for (const etab of [A, B]) {
    const membres = equipe.filter((p) => p.etabs.includes(etab) && p.role !== 'consultant' && p.actif);
    const sansPatronMulti = membres.filter((p) => p.cle !== 'patron_multi');
    for (const p of sansPatronMulti) {
      const taux = h.choix([100, 100, 100, 80, 60, 50]);
      contrats.push([sql(etab), sql(p.id), sql(taux), sql(42), sql(25), sql(jour(reference, -h.entier(30, 900))), sql(p.role === 'patron' ? 'Contrat de direction' : null)]);
    }

    // Absences : une acceptée, une demandée, une refusée.
    const enCuisine = sansPatronMulti.filter((p) => ['cuisinier', 'femme_de_chambre', 'serveur'].includes(p.role));
    const conges = [];
    if (enCuisine[1]) conges.push({ p: enCuisine[1], debut: 1, fin: 3, motif: 'vacances', statut: 'acceptee' });
    if (enCuisine[0]) conges.push({ p: enCuisine[0], debut: 9, fin: 10, motif: 'conge', statut: 'demande' });
    if (enCuisine[2]) conges.push({ p: enCuisine[2], debut: 4, fin: 4, motif: 'formation', statut: 'refusee' });
    for (const c of conges) absences.push([sql(etab), sql(c.p.id), sql(c.motif), sql(jour(reference, c.debut)), sql(jour(reference, c.fin)), sql(c.statut)]);
    const absent = (p, d) => conges.some((c) => c.statut === 'acceptee' && c.p.id === p.id && d >= c.debut && d <= c.fin);

    for (const p of sansPatronMulti) {
      const gabarit = HORAIRES[p.role];
      if (!gabarit) continue;
      const repos = h.entier(0, 6); // deux jours de repos consécutifs par semaine
      for (let d = -14; d < 14; d++) {
        const jds = ((d % 7) + 7) % 7;
        if (jds === repos || jds === (repos + 1) % 7 || absent(p, d)) continue;
        for (const [debut, fin, pause] of gabarit) {
          numShift += 1;
          const passe = d < 0;
          const pd = passe ? heure(minutes(debut) + h.entier(-6, 9)) : null;
          const pf = passe ? heure(minutes(fin) + h.entier(-5, 20)) : null;
          shifts.push([sql(`shift-${etab.slice(5)}-${String(numShift).padStart(5, '0')}`), sql(etab), sql(p.id), sql(jour(reference, d)), sql(debut), sql(fin), sql(pause), sql(p.role), sql(gabarit.length > 1 ? (debut < '16:00' ? 'midi' : 'soir') : 'simple'), sql('confirmé'), sql(pd), sql(pf)]);
        }
      }
    }
  }

  let donnees = `-- Généré par devenv/scripts/generer-donnees.mjs (taille ${taille}, graine ${graine}, référence ${reference}).\n\n`;
  donnees += insertion('public.contrats_travail', ['etablissement_id', 'profile_id', 'taux', 'heures_semaine', 'vacances_jours', 'debut', 'note'], contrats);
  donnees += insertion('public.absences', ['etablissement_id', 'user_id', 'motif', 'date_debut', 'date_fin', 'statut'], absences);
  donnees += insertion('public.shifts', ['id', 'etablissement_id', 'user_id', 'date', 'debut', 'fin', 'pause', 'poste', 'type_shift', 'statut', 'pointage_debut', 'pointage_fin'], shifts);
  // Paramètres du semis, lus par les tests et la vérification de reproductibilité.
  donnees += `\ninsert into devenv.identite (cle, valeur) values ('reference', ${sql(reference)}), ('graine', ${sql(String(graine))}), ('taille', ${sql(String(taille))})\non conflict (cle) do update set valeur = excluded.valeur;\n`;

  return { personas, donnees, comptes: { collaborateurs: equipe.length, personas: PERSONAS.length, contrats: contrats.length, shifts: shifts.length, absences: absences.length } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = lireOptions(process.argv.slice(2));
  const { personas, donnees, comptes } = generer(o);
  fs.mkdirSync(o.sortie, { recursive: true });
  fs.writeFileSync(path.join(o.sortie, '20-personas.sql'), personas);
  fs.writeFileSync(path.join(o.sortie, '30-donnees.sql'), donnees);
  console.log(`Données générées (taille ${o.taille}, référence ${o.reference}) : ${JSON.stringify(comptes)}`);
}
