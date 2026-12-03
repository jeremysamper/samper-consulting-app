// Garde des previews Vercel (lot P0-A.1, ticket 04). PROPOSITION : ce fichier
// n'est branché nulle part tant que Jérémy n'a pas validé le diff de
// vercel.json décrit dans docs/human-intelligence/P0-A.1-04-PROTECTIONS-2026-12-03.md.
//
//   node scripts/garde-preview.mjs && npm run build
//
// Une preview Vercel tourne sur la base de production (variables Preview ou
// repli de src/services/supabase.js). Les branches du chantier Human
// Intelligence ne doivent donc jamais en produire une. La garde fait échouer
// le build d'une preview quand :
// - la branche suit un motif réservé (hi-*, feat/hi-*, hi/**), ou
// - la branche est inconnue (VERCEL_GIT_COMMIT_REF absent) : fermé par défaut.
// Un build qui échoue ne publie rien (Vercel garde le déploiement précédent).
// En production et en local, la garde ne fait rien.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MOTIFS_INTERDITS = [/^hi-/, /^feat\/hi-/, /^hi\//];

/** Renvoie null si le build peut continuer, sinon la raison du refus. */
export function verdictPreview(env = process.env) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview') return null;
  const branche = env.VERCEL_GIT_COMMIT_REF || '';
  if (!branche) return 'preview sans branche connue (VERCEL_GIT_COMMIT_REF absent) : refus par défaut.';
  if (MOTIFS_INTERDITS.some((m) => m.test(branche))) return `la branche « ${branche} » est réservée au chantier Human Intelligence : aucune preview sur la base de production.`;
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raison = verdictPreview();
  if (raison) {
    console.error(`Garde des previews : build arrêté, ${raison}`);
    process.exit(1);
  }
}
