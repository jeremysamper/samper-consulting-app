import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../services/supabase.js';
import { dbService } from '../services/dbService.js';
import { addDays, isoDate, parseLocalDate } from '../utils/dateHelpers.js';
import { zurichToday } from '../utils/zurichTime.js';
import { reglerGroupes, joursAnticipation } from '../modules/groupes/typesGroupe.js';
import { useReglagesModule } from './useReglagesModule.js';

// Fichier à part de useGroupes.js, volontairement : ce hook est importé par la
// coque (AppLayout), donc embarqué dans le bundle de démarrage. Le garder avec
// useGroupes y aurait tiré tout le CRUD du module, que seul l'écran Groupes
// (chunk chargé à la demande) utilise.

const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);

// ─────────────────────────────────────────────────────────────────────────────
// useGroupesAlerte - groupes des 14 prochains jours pas encore prêts, et
// demandes de groupe qui attendent quelqu'un aujourd'hui (à rappeler, date
// gardée à son terme, saisie à finir). Alimente la pastille du menu : l'alerte
// doit se voir SANS ouvrir le module, sinon elle ne prévient personne.
//
// Un comptage en échec ne remet JAMAIS la pastille à zéro : elle garde sa
// dernière valeur et la lecture est retentée. Une pastille qui disparaît une
// heure sur une coupure wifi, c'est l'alerte qui se tait au pire moment.
//
// GET d'une seule ligne avec count exact, et non HEAD : sur un HEAD, PostgREST
// répond sans corps et postgrest-js rend alors error = null même quand la table
// n'existe pas. Le GET rapporte le code (42P01 / PGRST205), ce qui permet de
// tout arrêter - horloge et canal realtime - tant que la migration de la table
// n'est pas appliquée, au lieu de relancer un 404 à chaque réveil de tablette.
// ─────────────────────────────────────────────────────────────────────────────
const RETRY_ALERTE_MS = 30000;

const demandesASuivre = (requete) => requete.in('statut', ['en_cours', 'a_rappeler', 'option'])
  .or(`statut.eq.en_cours,echeance_date.lte.${zurichToday()}`);

export function useGroupesAlerte(etablissementId, { enabled = true } = {}) {
  // Délai d'alerte de la maison (Réglages > Groupes), 14 jours sans réglage.
  const { reglages } = useReglagesModule(enabled ? etablissementId : null, 'groupes');
  if (enabled && etablissementId) reglerGroupes(reglages);
  const delai = reglages.delai_alerte_jours;
  const pasPrets = useCallback((requete) => {
    const debut = zurichToday();
    const fin = isoDate(addDays(parseLocalDate(debut), delai || joursAnticipation()));
    return requete.eq('annule', false).neq('statut', 'pret').gte('date_evenement', debut).lte('date_evenement', fin);
  }, [delai]);
  const etab = enabled ? etablissementId : null;
  const groupes = useCompte('groupe_evenements', etab, pasPrets);
  const demandes = useCompte('groupe_demandes', etab, demandesASuivre);
  return groupes + demandes;
}

// Combien de lignes d'une table répondent à `filtrer`, tenu à jour.
function useCompte(table, etablissementId, filtrer) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!etablissementId) { setCount(0); return undefined; }
    let mounted = true;
    let retryTimer = null;
    let horloge = null;
    let unsub = null;

    const arreter = () => {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (horloge) { clearInterval(horloge); horloge = null; }
      if (unsub) { unsub(); unsub = null; }
    };

    const compter = async () => {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      const { count: n, error } = await filtrer(supabase.from(table).select('id', { count: 'exact' }).eq('etablissement_id', etablissementId)).limit(1);
      if (!mounted) return;
      if (error) {
        if (RELATION_ABSENTE.has(error.code)) {
          // Rien à réessayer : la table n'apparaîtra pas toute seule.
          setCount(0);
          arreter();
          return;
        }
        retryTimer = setTimeout(compter, RETRY_ALERTE_MS);
        return;
      }
      setCount(n || 0);
    };

    const realtime = dbService.getRealtime();
    unsub = realtime?.subscribeReload
      ? realtime.subscribeReload([table], () => { if (mounted) compter(); })
      : null;
    // La fenêtre glisse avec le calendrier : une tablette laissée allumée doit
    // voir entrer le groupe de J+14 sans qu'on la recharge.
    horloge = setInterval(compter, 60 * 60 * 1000);
    compter();

    return () => {
      mounted = false;
      arreter();
    };
  }, [table, etablissementId, filtrer]);

  return count;
}
