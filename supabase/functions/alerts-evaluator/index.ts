// ================================================================
// Edge Function « alerts-evaluator »
//
// Évalue toutes les règles d'alerte actives et crée/résout les
// instances en conséquence. Appelée par le cron Vercel toutes les
// heures (0 * * * *).
//
// Sécurité : verify_jwt=false - auth via header CRON_SECRET.
//
// Pointages oubliés : en tête de passage, clore_pointages_oublies() clôt
// d'office les départs non pointés des établissements qui l'ont réglé
// (reglages_maison.pointage.cloture_auto_h). Un échec est journalisé et ne
// fait jamais échouer l'évaluation.
//
// Notifications : en fin de passage, la fonction notifications (action
// alertes, secret interne de push_config) envoie les instances neuves
// aux appareils abonnés de leurs destinataires. Un échec de cet appel
// ne fait pas échouer l'évaluation : les instances restent 'a_envoyer'
// et partent au passage suivant (moins de 3 h après leur création).
//
// POST body optionnel :
//   { ruleId?: string }   - évaluer une règle précise (debug)
// ================================================================
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { createInstanceIfNeeded } from './helpers/create-instance.ts';
import { resolveStaleInstances } from './helpers/resolve-stale.ts';
import { REGLES_DU_JOUR, aujourdhuiZurich, lireFermetures, maisonFermee } from './helpers/fermetures.ts';
import { evalPointage }       from './evaluators/pointage.ts';
import { evalHaccp }          from './evaluators/haccp.ts';
import { evalReservation }    from './evaluators/reservation.ts';
import { evalStock }          from './evaluators/stock.ts';
import { evalVentes }         from './evaluators/ventes.ts';
import { evalPertes }         from './evaluators/pertes.ts';
import { evalPersonnalisee }  from './evaluators/personnalisee.ts';
import { evalDemandesEnLigne } from './evaluators/demandes-en-ligne.ts';
import type { AlertItem, AlertRule, EvalResult } from './types.ts';
import { appliquerCors } from '../_shared/cors.ts';

// ── CORS ─────────────────────────────────────────────────────────
const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

// ── Client admin ─────────────────────────────────────────────────
function adminClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
}

// ── Clôture d'office des pointages oubliés ───────────────────────
// Requête SQL courte (aucune attente) : le délai de l'appelant n'en
// souffre pas. Fonction absente (migration pas encore appliquée), erreur
// ou exception : journalisé, l'évaluation continue.
async function clorePointagesOublies(
  sb: ReturnType<typeof adminClient>,
): Promise<{ clos: number } | { error: string }> {
  try {
    const { data, error } = await sb.rpc('clore_pointages_oublies');
    if (error) {
      console.error('[alerts] clôture des pointages oubliés :', error.message);
      return { error: error.message };
    }
    const clos = typeof data === 'number' ? data : 0;
    if (clos > 0) console.log(`[alerts] ${clos} pointage(s) clos d'office`);
    return { clos };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[alerts] clôture des pointages oubliés :', message);
    return { error: message };
  }
}

// ── Dispatch évaluateur ───────────────────────────────────────────
async function evaluate(
  sb: ReturnType<typeof adminClient>,
  rule: AlertRule,
): Promise<EvalResult> {
  switch (rule.rule_type) {
    case 'pointage_manquant':        return evalPointage(sb, rule);
    case 'haccp_manquant':           return evalHaccp(sb, rule);
    case 'reservation_non_confirmee': return evalReservation(sb, rule);
    case 'stock_critique':           return evalStock(sb, rule);
    case 'ventes_inactives':         return evalVentes(sb, rule);
    case 'pertes_elevees':           return evalPertes(sb, rule);
    case 'personnalisee':            return evalPersonnalisee(sb, rule);
    case 'demandes_en_ligne':        return evalDemandesEnLigne(sb, rule);
    default:
      console.warn(`[alerts] rule_type inconnu : ${rule.rule_type}`);
      return { shouldFire: false };
  }
}

// ── Vérification du planning journalier ──────────────────────────
/**
 * Pour les règles 'daily', vérifie si l'heure courante À ZURICH correspond à
 * l'heure configurée (schedule_time, heure de Zurich), et le jour de même.
 * Auparavant l'heure était lue en UTC : une règle « 20:00 » partait à 22:00
 * l'été et 21:00 l'hiver. Aucune règle n'existait encore au changement.
 */
const TZ = 'Europe/Zurich';
const ISO_DAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function zurichHourAndDay(now: Date): { hour: number; isoDay: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hour: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(now);
  const hour = parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const isoDay = ISO_DAY[parts.find((p) => p.type === 'weekday')?.value ?? 'Mon'] ?? 1;
  return { hour, isoDay };
}

function shouldRunDaily(rule: AlertRule): boolean {
  if (!rule.schedule_time) return false;

  const { hour, isoDay } = zurichHourAndDay(new Date());
  const scheduleHour = parseInt(rule.schedule_time.split(':')[0], 10);

  if (hour !== scheduleHour) return false;

  // Jours ISO 1=Lun…7=Dim ; null ou vide = tous les jours
  if (rule.schedule_days && rule.schedule_days.length > 0) {
    if (!rule.schedule_days.includes(isoDay)) return false;
  }

  return true;
}

// ── Envoi des notifications ──────────────────────────────────────
/**
 * Demande à la fonction notifications d'envoyer les instances en attente
 * (push_etat = 'a_envoyer'). Le secret interne ne quitte pas les
 * fonctions : lu ici en service_role, vérifié là-bas. Ne lève jamais.
 */
async function envoyerNotifications(
  sb: ReturnType<typeof adminClient>,
): Promise<unknown> {
  try {
    const { data: cfg } = await sb
      .from('push_config')
      .select('secret_interne')
      .eq('id', 1)
      .maybeSingle();
    if (!cfg?.secret_interne) return { error: 'push_config absent' };

    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/notifications`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ action: 'alertes', secret: cfg.secret_interne }),
      signal:  AbortSignal.timeout(25_000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) console.error(`[alerts] notifications a répondu ${res.status}`);
    return body;
  } catch (err) {
    console.error('[alerts] appel notifications :', err);
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Handler principal ────────────────────────────────────────────
Deno.serve(async (req: Request) => appliquerCors(req, await traiter(req)));

async function traiter(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  // Vérification CRON_SECRET. Sans secret configuré, tout appel est refusé :
  // la fonction écrit en service_role et n'a pas d'autre garde.
  const cronSecret = Deno.env.get('CRON_SECRET');
  const authHeader = req.headers.get('authorization') ?? '';
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    if (!cronSecret) console.error('[alerts] CRON_SECRET non défini : appel refusé');
    return json({ error: 'Unauthorized' }, 401);
  }

  const sb = adminClient();

  // Pointages oubliés clos d'office avant toute évaluation. Jamais bloquant.
  const cloture = await clorePointagesOublies(sb);

  // Body optionnel - permet de cibler une règle précise en debug
  let ruleIdFilter: string | undefined;
  try {
    const body = await req.json();
    ruleIdFilter = body?.ruleId;
  } catch { /* body vide = ok */ }

  // Chargement des règles actives
  let query = sb
    .from('alert_rules')
    .select('*')
    .eq('is_active', true);
  if (ruleIdFilter) query = query.eq('id', ruleIdFilter);

  const { data: rules, error: rulesErr } = await query;
  if (rulesErr) {
    console.error('[alerts] chargement des règles :', rulesErr.message);
    return json({ error: rulesErr.message }, 500);
  }

  const results: Array<{
    ruleId: string;
    name: string;
    action: 'fired' | 'resolved' | 'skipped' | 'error';
  }> = [];

  // Fermetures de la maison (reglages_maison) : un jour fermé, les règles
  // liées au jour ne s'évaluent pas (aucune instance créée ni résolue).
  const fermetures = await lireFermetures(sb);
  const aujourdhui = aujourdhuiZurich();

  for (const rule of (rules as AlertRule[])) {
    try {
      // Filtrage horaire pour les règles daily
      if (rule.schedule_type === 'daily' && !shouldRunDaily(rule)) {
        results.push({ ruleId: rule.id, name: rule.name, action: 'skipped' });
        continue;
      }
      if (REGLES_DU_JOUR.has(rule.rule_type) && maisonFermee(fermetures.get(rule.etablissement_id), aujourdhui)) {
        results.push({ ruleId: rule.id, name: rule.name, action: 'skipped' });
        continue;
      }

      const result = await evaluate(sb, rule);

      // Un evaluator renvoie soit une liste de sujets (items), soit une
      // alerte unique sans sujet - normalisées ici en une seule forme.
      const items: AlertItem[] = !result.shouldFire
        ? []
        : (result.items ?? [{
            dedupeKey:  null,
            title:      result.title ?? rule.name,
            message:    result.message ?? '',
            linkModule: result.linkModule,
          }]);

      for (const item of items) {
        await createInstanceIfNeeded({
          sb,
          ruleId:          rule.id,
          etablissementId: rule.etablissement_id,
          title:           item.title || rule.name,
          message:         item.message ?? '',
          severity:        rule.severity,
          linkModule:      item.linkModule ?? null,
          targetRoles:     rule.target_roles ?? ['consultant', 'patron'],
          targetUserIds:   item.targetUserIds ?? [],
          dedupeKey:       item.dedupeKey ?? null,
        });
      }

      // Sujets sortis de l'alerte (employé qui a fini par pointer, relevé
      // saisi…) → instances résolues. Liste vide = tout est résolu.
      await resolveStaleInstances(sb, rule.id, items.map((i) => i.dedupeKey ?? null));

      results.push({
        ruleId: rule.id,
        name:   rule.name,
        action: items.length > 0 ? 'fired' : 'resolved',
      });

      // Mise à jour last_evaluated_at (+ last_triggered_at si fired)
      const nowIso = new Date().toISOString();
      const update: Record<string, string> = { last_evaluated_at: nowIso };
      if (result.shouldFire) update.last_triggered_at = nowIso;
      await sb.from('alert_rules').update(update).eq('id', rule.id);

    } catch (err) {
      console.error(`[alerts] rule ${rule.id} erreur :`, err);
      results.push({ ruleId: rule.id, name: rule.name, action: 'error' });
    }
  }

  const fired    = results.filter((r) => r.action === 'fired').length;
  const resolved = results.filter((r) => r.action === 'resolved').length;
  const skipped  = results.filter((r) => r.action === 'skipped').length;

  console.log(
    `[alerts] évaluation terminée - ${fired} fired, ${resolved} resolved, ${skipped} skipped`,
  );

  const push = await envoyerNotifications(sb);
  console.log('[alerts] notifications :', JSON.stringify(push).slice(0, 300));

  return json({ ok: true, fired, resolved, skipped, details: results, push, cloture });
}
