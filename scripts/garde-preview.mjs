// Garde des builds Vercel (lots P0-A.1 et P0-B1-E1). PROPOSITION : ce fichier
// n'est branché nulle part tant que Jérémy n'a pas validé le diff B de
// vercel.json décrit dans docs/human-intelligence/P0-B1-E1-LIVRAISON-2026-12-03.md :
//
//   "buildCommand": "node scripts/garde-preview.mjs && npm run build"
//
// Une preview Vercel tourne sur la base de production (variables Preview ou
// repli de src/services/supabase.js), faute de base isolée. Décisions D01 et
// D03 de l'architecte : la protection vaut pour toute l'app, et la garde
// vérifie aussi que les variables correspondent à la cible permise. Fermée par
// défaut :
// - hors de Vercel (poste local, CI sans VERCEL=1) : rien ;
// - toute cible Vercel autre que la production (preview, development, cible
//   absente ou inconnue) : refus. Cela couvre aussi un déploiement en ligne de
//   commande et un build précompilé (`vercel build`), qui passent par la même
//   commande de build ;
// - production : refus si la branche n'est pas main (promotion reconstruite
//   d'une autre branche, branche de production changée, déploiement en ligne
//   de commande ou précompilé sans branche connue), si VITE_SUPABASE_URL vise
//   une autre base que la production, si la clé publique vise un autre projet,
//   ou si une variable VITE_ porte une clé secrète.
// Un build refusé ne publie rien : Vercel garde le déploiement précédent. Les
// valeurs des variables ne sont jamais affichées.
// Le fichier ne dépend d'aucun autre fichier du dépôt (il doit marcher même si
// devenv/ était un jour exclu du déploiement) : l'identifiant du projet est
// recopié ici et un test vérifie qu'il reste égal à celui de devenv/scripts/garde-local.mjs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REF_PRODUCTION = 'ppmtoiqgajwcdkbnrcll';
export const BRANCHE_PRODUCTION = 'main';
const ORIGINE_PRODUCTION = `https://${REF_PRODUCTION}.supabase.co`;

/** Charge utile d'un jeton JWT, ou null. */
function chargeJwt(valeur) {
  const morceaux = String(valeur ?? '').trim().split('.');
  if (morceaux.length !== 3 || !/^eyJ/.test(morceaux[0])) return null;
  try {
    return JSON.parse(Buffer.from(morceaux[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

/** Vrai si la valeur est une clé secrète (clé secrète Supabase, ou jeton de rôle de service). */
export function estCleSecrete(valeur) {
  if (/^sb_secret_/.test(String(valeur ?? '').trim())) return true;
  const charge = chargeJwt(valeur);
  return Boolean(charge && (charge.role === 'service_role' || charge.role === 'supabase_admin'));
}

/** Fautes des variables d'une production Vercel (les valeurs ne sont jamais recopiées). */
export function fautesVariablesProduction(env) {
  const fautes = [];
  for (const [nom, valeur] of Object.entries(env)) {
    if (nom.startsWith('VITE_') && estCleSecrete(valeur)) fautes.push(`${nom} porte une clé secrète, qui partirait dans le navigateur`);
  }
  const url = env.VITE_SUPABASE_URL;
  if (url) {
    let origine = null;
    try { origine = new URL(url).origin; } catch { /* adresse illisible */ }
    if (origine !== ORIGINE_PRODUCTION) fautes.push('VITE_SUPABASE_URL ne désigne pas la base de production');
  }
  const cle = env.VITE_SUPABASE_ANON_KEY;
  const charge = cle ? chargeJwt(cle) : null;
  if (charge && charge.ref && charge.ref !== REF_PRODUCTION) fautes.push('VITE_SUPABASE_ANON_KEY appartient à un autre projet');
  if (charge && charge.role && charge.role !== 'anon') fautes.push('VITE_SUPABASE_ANON_KEY n\'est pas une clé publique (rôle autre que anon)');
  return fautes;
}

/** Renvoie null si le build peut continuer, sinon la raison du refus. */
export function verdictBuildVercel(env = process.env) {
  if (env.VERCEL !== '1') return null; // poste local et CI hors Vercel : inchangés
  const cible = env.VERCEL_ENV || '';
  if (cible !== 'production') {
    return `build Vercel « ${cible || 'cible inconnue'} » refusé : aucune preview tant qu'aucune base isolée n'est branchée (une preview tournerait sur la base de production).`;
  }
  const branche = env.VERCEL_GIT_COMMIT_REF || '';
  if (branche !== BRANCHE_PRODUCTION) {
    return branche
      ? `build de production depuis la branche « ${branche} » refusé : seule ${BRANCHE_PRODUCTION} part en production.`
      : `build de production sans branche connue refusé (déploiement en ligne de commande ou précompilé) : seule ${BRANCHE_PRODUCTION} part en production, par Git.`;
  }
  const fautes = fautesVariablesProduction(env);
  if (fautes.length) return `variables de production incohérentes : ${fautes.join(' ; ')}.`;
  return null;
}

// Nom gardé pour les tests et les documents du lot P0-A.1.
export const verdictPreview = verdictBuildVercel;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raison = verdictBuildVercel();
  if (raison) {
    console.error(`Garde des builds Vercel : build arrêté, ${raison}`);
    process.exit(1);
  }
  if (process.env.VERCEL === '1') console.log('Garde des builds Vercel : production depuis main, variables cohérentes.');
}
