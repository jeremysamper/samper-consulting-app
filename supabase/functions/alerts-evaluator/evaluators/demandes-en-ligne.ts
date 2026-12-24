// ================================================================
// evaluators/demandes-en-ligne.ts
//
// Condition : demandes de réservation en ligne (tables et soins) des
// dernières 24 heures restées sans suite. Le journal anti-abus
// spa_demandes_en_ligne note l'issue de chaque demande (migration
// 20261210b, spa-mailer v19) :
//   - echec : erreur du serveur ; le visiteur a vu un message d'erreur et
//     aucune réservation n'a été posée ;
//   - sans issue après 15 minutes : la fonction s'est arrêtée avant de la
//     noter ; la réservation a pu être posée ou non.
// Les refus métier (créneau pris, complet, fermé) ne comptent pas. Les
// lignes d'avant 20261210b (sans nature) sont ignorées.
//
// La veille lit l'issue plutôt que de rapprocher le journal des
// réservations : une réservation supprimée par l'équipe ou un refus métier
// ne donne pas de fausse alerte.
//
// Une alerte par jour (clé jour:AAAA-MM-JJ, date de Zurich) ; celle de la
// veille est résolue au passage suivant. Le texte ne porte ni adresse ni
// nom : le détail reste au journal (30 jours).
//
// rule_config : aucun.
// ================================================================
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { AlertRule, EvalResult } from '../types.ts';
import { aujourdhuiZurich } from '../helpers/fermetures.ts';

const FENETRE_MS = 24 * 3600 * 1000;
const SANS_ISSUE_APRES_MS = 15 * 60 * 1000;

type LigneDemande = { nature: string | null; issue: string | null; created_at: string };

export async function evalDemandesEnLigne(
  sb: SupabaseClient,
  rule: AlertRule,
  maintenant: Date = new Date(),
): Promise<EvalResult> {
  const depuis = new Date(maintenant.getTime() - FENETRE_MS).toISOString();
  const { data, error } = await sb
    .from('spa_demandes_en_ligne')
    .select('nature, issue, created_at')
    .eq('etablissement_id', rule.etablissement_id)
    .gte('created_at', depuis)
    .not('nature', 'is', null)
    .or('issue.is.null,issue.eq.echec');

  if (error) {
    console.error('[alerts/demandes-en-ligne]', error.message);
    return { shouldFire: false };
  }

  const limite = maintenant.getTime() - SANS_ISSUE_APRES_MS;
  let echecs = 0;
  let sansIssue = 0;
  let tables = 0;
  for (const d of (data ?? []) as LigneDemande[]) {
    if (d.issue === 'echec') echecs++;
    else if (d.issue === null && Date.parse(d.created_at) < limite) sansIssue++;
    else continue;
    if (d.nature === 'table') tables++;
  }

  const total = echecs + sansIssue;
  if (total === 0) return { shouldFire: false };

  const soins = total - tables;
  const detail = [
    tables ? `${tables} table${tables > 1 ? 's' : ''}` : '',
    soins ? `${soins} soin${soins > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(', ');
  const phrases = [
    `En 24 heures, ${total} demande${total > 1 ? 's' : ''} de réservation en ligne ${total > 1 ? 'sont restées' : 'est restée'} sans réponse (${detail}).`,
  ];
  if (echecs) {
    phrases.push(echecs > 1
      ? `Le serveur a signalé une erreur pour ${echecs} demandes. Ces réservations n’ont pas été enregistrées.`
      : `Pour 1 demande, le serveur a signalé une erreur au visiteur. La réservation n’a pas été enregistrée.`);
  }
  if (sansIssue) {
    phrases.push(sansIssue > 1
      ? `Pour ${sansIssue} demandes, nous ne savons pas si la réservation a bien été enregistrée.`
      : `Pour 1 demande, nous ne savons pas si la réservation a bien été enregistrée.`);
  }

  return {
    shouldFire: true,
    items: [{
      dedupeKey: `jour:${aujourdhuiZurich(maintenant)}`,
      title: `${total} demande${total > 1 ? 's' : ''} en ligne sans réponse`,
      message: phrases.join(' '),
      linkModule: tables > 0 ? 'previsions' : 'spa',
    }],
  };
}
