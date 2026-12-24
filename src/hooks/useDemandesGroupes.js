import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { supabase } from '../services/supabase.js';
import { dbService } from '../services/dbService.js';
import {
  demandesGardees, envoyerDemandes, garderDemande, oublierDemande, subscribePendingDemandes, surDemandeEnvoyee, versionDemandes,
} from '../services/offline/demandesGroupesSync.js';
import { depuisBase, estOuverte, rassembler, versBase } from '../modules/groupes/demande/demande.js';

// ─────────────────────────────────────────────────────────────────────────────
// useDemandesGroupes - les demandes de groupe d'un établissement (table
// groupe_demandes) : celles qui attendent quelqu'un, copies de l'appareil
// comprises, et leur enregistrement.
//
// status : 'loading' | 'ready' | 'error' | 'absent' (migration pas appliquée :
// les demandes restent sur l'appareil). Une lecture en échec garde la dernière
// liste. `actif` : le rôle prend des demandes ; les autres n'en lisent aucune
// (la base ne les leur rend pas non plus).
// ─────────────────────────────────────────────────────────────────────────────

const TABLE = 'groupe_demandes';
const OUVERTES = ['en_cours', 'a_rappeler', 'option'];
const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const REPRISE_MS = 8000;
const JOURS_CLASSEES = 90;

export function useDemandesGroupes(etabId, actif = true) {
  const [serveur, setServeur] = useState([]);
  const [status, setStatus] = useState(actif ? 'loading' : 'ready');
  const relire = useRef(null);
  const version = useSyncExternalStore(subscribePendingDemandes, versionDemandes, versionDemandes);

  useEffect(() => {
    if (!etabId || !actif) { setServeur([]); setStatus('ready'); return undefined; }
    let vivant = true;
    let minuterie = null;
    let lue = false;
    const lire = async () => {
      clearTimeout(minuterie);
      const { data, error } = await supabase.from(TABLE).select('*')
        .eq('etablissement_id', etabId).in('statut', OUVERTES)
        .order('updated_at', { ascending: false }).limit(300);
      if (!vivant) return;
      if (error) {
        if (RELATION_ABSENTE.has(error.code)) { setServeur([]); setStatus('absent'); return; }
        console.error('[groupe_demandes] lecture', error);
        if (!lue) setStatus('error');
        minuterie = setTimeout(lire, REPRISE_MS);
        return;
      }
      lue = true;
      setServeur((data || []).map(depuisBase).filter(Boolean));
      setStatus('ready');
    };
    relire.current = lire;
    setStatus('loading');
    lire();
    const temps = dbService.getRealtime();
    const arreter = temps?.subscribeReload ? temps.subscribeReload([TABLE], () => { if (vivant) lire(); }) : null;
    // La ligne envoyée remplace aussitôt sa copie : elle ne clignote pas entre
    // l'envoi et la relecture.
    const oublier = surDemandeEnvoyee((ligne) => {
      if (!vivant || ligne.etablissement_id !== etabId) return;
      const d = depuisBase(ligne);
      setServeur((liste) => [d, ...liste.filter((x) => x.id !== d.id)].filter(estOuverte));
    });
    return () => { vivant = false; relire.current = null; clearTimeout(minuterie); arreter?.(); oublier(); };
  }, [etabId, actif]);

  const demandes = useMemo(
    () => (actif && etabId ? rassembler(serveur, demandesGardees(etabId).map(depuisBase)).filter(estOuverte) : []),
    // `version` : les copies de l'appareil ont changé.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serveur, version, etabId, actif]
  );

  const garder = useCallback((d) => garderDemande(versBase(d, etabId)), [etabId]);

  // Garde sur l'appareil, puis envoie. Rend 'envoyee', 'attente' (pas de
  // réseau), 'absente' ou 'refusee' : dans tous les cas, rien n'est perdu.
  const enregistrer = useCallback(async (d) => {
    garderDemande(versBase(d, etabId));
    const bilan = await envoyerDemandes();
    return bilan[d.id] || 'attente';
  }, [etabId]);

  const supprimer = useCallback(async (id) => {
    const { data, error } = await supabase.from(TABLE).delete().eq('id', id).select('id');
    if (error && !RELATION_ABSENTE.has(error.code)) {
      console.error('[groupe_demandes] suppression', error);
      return { error: "La demande n’a pas été supprimée. Réessayez dans un instant." };
    }
    // La base ne lève rien quand le rôle ne peut pas supprimer : aucune ligne.
    if (!error && !data?.length && (await supabase.from(TABLE).select('id').eq('id', id).maybeSingle()).data) {
      return { error: 'Votre rôle ne permet pas de supprimer cette demande.' };
    }
    oublierDemande(id);
    setServeur((liste) => liste.filter((x) => x.id !== id));
    return { error: null };
  }, []);

  // Celles que l'on a classées, pour le client qui rappelle finalement.
  const lireClassees = useCallback(async () => {
    const depuis = new Date(Date.now() - JOURS_CLASSEES * 86400000).toISOString();
    const { data, error } = await supabase.from(TABLE).select('*')
      .eq('etablissement_id', etabId).eq('statut', 'perdue').gte('updated_at', depuis)
      .order('updated_at', { ascending: false }).limit(100);
    if (error) return { data: null, error: 'Les demandes classées sont illisibles pour le moment.' };
    return { data: (data || []).map(depuisBase).filter(Boolean), error: null };
  }, [etabId]);

  return useMemo(
    () => ({ demandes, status, garder, enregistrer, oublier: oublierDemande, supprimer, lireClassees, relire: () => relire.current?.() }),
    [demandes, status, garder, enregistrer, supprimer, lireClassees]
  );
}
