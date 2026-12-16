import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { zurichLundi } from '../../utils/zurichTime.js';
import { estRelationAbsente, publicationsParSemaine } from './publicationPlanning.js';

// ─────────────────────────────────────────────────────────────────────────────
// usePublicationsPlanning : publications du planning d'une maison (table
// planning_publications, lot C de l'audit, par ajout seul).
//
// Lues à partir de la semaine en cours : une semaine passée ne se publie plus
// et ne porte rien côté employé. Quand rien n'est publié à partir de là, une
// seconde lecture dit si la maison a déjà publié une fois (« Horaire
// provisoire » n'apparaît qu'après sa première publication).
//
// status 'loading' | 'ready' | 'error' | 'absent' (table pas encore créée :
// l'écran ne montre rien de la publication). Une lecture en échec garde ce qui
// était lu et se retente.
//
// publier(semaines) ajoute une ligne par semaine : l'écran n'envoie que la
// maison et le lundi, la base calcule le reste (instantané, écarts,
// destinataires) et refuse ce qu'elle refuse. Rend { ajoutees, error }.
// ─────────────────────────────────────────────────────────────────────────────

const TABLE = 'planning_publications';
const COLONNES = 'id, semaine, numero, publie_at, publie_par, instantane, destinataires, push_etat';
const RETRY_MIN_MS = 4000;
const RETRY_MAX_MS = 30000;

export function usePublicationsPlanning(etablissementId) {
  const [lignes, setLignes] = useState([]);
  const [publieAvant, setPublieAvant] = useState(false);
  const [status, setStatus] = useState(etablissementId ? 'loading' : 'ready');
  const reloadRef = useRef(null);

  useEffect(() => {
    if (!etablissementId) {
      setLignes([]);
      setPublieAvant(false);
      setStatus('ready');
      return undefined;
    }
    let mounted = true;
    let retryTimer = null;
    let retryDelay = RETRY_MIN_MS;
    let loadedOnce = false;

    const echec = (error) => {
      console.error('[usePublicationsPlanning] lecture', error);
      if (!loadedOnce) setStatus('error');
      retryTimer = setTimeout(reload, retryDelay);
      retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
    };

    const reload = async () => {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      const depuis = zurichLundi();
      const { data, error } = await supabase
        .from(TABLE)
        .select(COLONNES)
        .eq('etablissement_id', etablissementId)
        .gte('semaine', depuis)
        .order('semaine')
        .order('numero', { ascending: false });
      if (!mounted) return;
      if (error) {
        if (estRelationAbsente(error)) { setLignes([]); setStatus('absent'); return; }
        echec(error);
        return;
      }
      let avant = false;
      if (!data?.length) {
        const r = await supabase
          .from(TABLE)
          .select('id')
          .eq('etablissement_id', etablissementId)
          .lt('semaine', depuis)
          .limit(1);
        if (!mounted) return;
        if (r.error) { echec(r.error); return; }
        avant = (r.data || []).length > 0;
      }
      loadedOnce = true;
      retryDelay = RETRY_MIN_MS;
      setLignes(data || []);
      setPublieAvant(avant);
      setStatus('ready');
    };

    reloadRef.current = reload;
    setLignes([]);
    setPublieAvant(false);
    setStatus('loading');
    reload();

    // Une publication faite ailleurs (autre appareil, autre responsable)
    // arrive par le temps réel ; subscribeReload relit aussi au réveil.
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload
      ? realtime.subscribeReload([TABLE], () => { if (mounted) reload(); })
      : null;

    return () => {
      mounted = false;
      reloadRef.current = null;
      if (retryTimer) clearTimeout(retryTimer);
      if (unsub) unsub();
    };
  }, [etablissementId]);

  const publications = useMemo(() => publicationsParSemaine(lignes), [lignes]);

  const publier = useCallback(async (semaines) => {
    const ajoutees = [];
    for (const semaine of semaines || []) {
      const { data, error } = await supabase
        .from(TABLE)
        .insert({ etablissement_id: etablissementId, semaine })
        .select(COLONNES)
        .single();
      if (error) {
        console.error('[usePublicationsPlanning] publication', error);
        if (ajoutees.length) reloadRef.current?.();
        return { ajoutees, error };
      }
      ajoutees.push(data);
    }
    if (ajoutees.length) {
      const ids = new Set(ajoutees.map((l) => l.id));
      setLignes((prev) => [...prev.filter((l) => !ids.has(l.id)), ...ajoutees]);
    }
    return { ajoutees, error: null };
  }, [etablissementId]);

  return {
    status,
    publications,
    aPublie: publieAvant || lignes.length > 0,
    publier,
  };
}
