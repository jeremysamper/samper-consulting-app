// Nettoie le schéma exporté de la production (supabase db dump, schéma seul)
// et écrit le schéma de référence de la base locale.
//
//   node devenv/scripts/nettoyer-schema.mjs <dossier de l'export brut>
//
// L'export brut reste hors du dépôt. Chaque remplacement attend un nombre
// exact d'occurrences : si la production a changé, le script s'arrête au
// lieu de laisser passer une adresse non prévue. À la fin, le résultat est
// relu : aucune adresse de la production, aucun hôte externe hors liste.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REF_PROD, HOTE_SIMULACRE, PORT_SIMULACRE, hotesExternes } from './garde-local.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const SORTIE_SCHEMA = path.join(ICI, '..', 'supabase', 'migrations', '20261202000000_schema_reference.sql');
const SORTIE_ROLES = path.join(ICI, '..', 'supabase', 'migrations', '20261202000001_reglages_roles.sql');

const brut = process.argv[2];
if (!brut) {
  console.error('Usage : node devenv/scripts/nettoyer-schema.mjs <dossier de l\'export brut>');
  process.exit(2);
}
const depot = path.resolve(ICI, '..', '..');
if (path.resolve(brut).toLowerCase().startsWith(depot.toLowerCase())) {
  console.error('Refus : l\'export brut doit rester hors du dépôt.');
  process.exit(2);
}

const SIMULACRE = `http://${HOTE_SIMULACRE}:${PORT_SIMULACRE}`;
const REMPLACEMENTS = [
  {
    raison: 'Notifications appelées par net.http_post (caisse_ligne_pret_avis, push_nouvelle_resa) : vers le simulacre local',
    de: `'https://${REF_PROD}.supabase.co/functions/v1/notifications'`,
    vers: `'${SIMULACRE}/functions/v1/notifications'`,
    attendu: 2,
  },
  {
    raison: 'Adresse des photos publiques reconnue par caisse_qr_articles : stockage local',
    de: `'https://${REF_PROD}.supabase.co/storage/v1/object/public/%'`,
    vers: `'http://127.0.0.1:54321/storage/v1/object/public/%'`,
    attendu: 1,
  },
  {
    raison: 'Contact par défaut de push_config : adresse locale',
    de: `DEFAULT 'https://samperconsulting-app.com'::"text"`,
    vers: `DEFAULT 'http://127.0.0.1:5173'::"text"`,
    attendu: 1,
  },
  {
    raison: 'Serveur par défaut des passerelles SMS : simulacre local',
    de: `DEFAULT 'https://api.sms-gate.app/3rdparty/v1'::"text"`,
    vers: `DEFAULT '${SIMULACRE}/sms/3rdparty/v1'::"text"`,
    attendu: 1,
  },
];

function remplacer(texte) {
  const journal = [];
  for (const r of REMPLACEMENTS) {
    const n = texte.split(r.de).length - 1;
    if (n !== r.attendu) {
      throw new Error(`« ${r.raison} » : ${n} occurrence(s) trouvée(s), ${r.attendu} attendue(s). Le schéma de la production a changé : relire avant de continuer.`);
    }
    texte = texte.split(r.de).join(r.vers);
    journal.push(`${r.attendu} x ${r.raison}`);
  }
  return { texte, journal };
}

const brutSchema = fs.readFileSync(path.join(brut, 'schema.sql'), 'utf8');
const brutRoles = fs.readFileSync(path.join(brut, 'roles.sql'), 'utf8');
const { texte, journal } = remplacer(brutSchema);

// Relecture du résultat : rien ne doit plus désigner la production ni un hôte externe.
const restes = [];
if (texte.includes(REF_PROD)) restes.push(`identifiant du projet de production (${REF_PROD})`);
for (const h of hotesExternes(texte)) restes.push(`hôte externe ${h}`);
if (/eyJ[A-Za-z0-9_-]{20,}/.test(texte)) restes.push('jeton JWT');
if (/\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]/.test(texte)) restes.push('clé de service tierce');
if (/PASSWORD\s+'/i.test(brutRoles) || /SCRAM-SHA-256\$/.test(brutRoles)) restes.push('mot de passe dans les rôles');
if (restes.length) {
  console.error('Refus : le schéma nettoyé contient encore :\n  - ' + restes.join('\n  - '));
  process.exit(1);
}

const entete = `-- Schéma de référence de la base locale (lot P0-A, Samper Human Intelligence).
-- Source : supabase db dump de la production, schéma seul, sans aucune ligne
-- de données, exporté le 02.12.2026 (CLI 3.5.0) et nettoyé par
-- devenv/scripts/nettoyer-schema.mjs :
${journal.map((l) => '--   ' + l).join('\n')}
-- Ce fichier ne s'applique qu'à la base locale de devenv/. Il ne rejoint
-- jamais supabase/migrations/, l'historique de la production.

`;
fs.writeFileSync(SORTIE_SCHEMA, entete + texte);

const lignesRoles = brutRoles.split(/\r?\n/).filter((l) => /^ALTER ROLE "(anon|authenticated|authenticator)" SET "statement_timeout"/.test(l));
fs.writeFileSync(SORTIE_ROLES, `-- Délais des rôles de l'API, repris de supabase db dump --role-only (02.12.2026).\n${lignesRoles.join('\n')}\n`);

console.log(`Schéma de référence écrit (${(texte.length / 1024).toFixed(0)} Ko), ${journal.length} remplacements, ${lignesRoles.length} réglages de rôles.`);
