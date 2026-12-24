import React from 'react';
import { supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { DEMANDES_OUVERTES } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Remplacer un absent (lot RH-R1) : lecture et gestes, tous par la base.
//
// Lecture : les demandes ouvertes ou acceptées que la RLS laisse voir (le chef
// voit celles de la maison, un employé celles où il est sollicité, absent ou
// remplaçant), puis leurs propositions. Écritures : les cinq fonctions
// remplacement_* (security definer, gardes en base). Fonction éteinte pour la
// maison (modules_actifs sans « remplacements ») : rien n'est lu.
// ─────────────────────────────────────────────────────────────────────────────

const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const CODES_LISIBLES = new Set(['42501', '22023', 'P0002', '23505']);
const TABLES = ['remplacement_demandes', 'remplacement_propositions'];

// Les gardes en base écrivent leur raison en français, en phrases courtes :
// on la montre telle quelle. Le reste devient une phrase générique.
export function messageRemplacement(error) {
  if (!error) return null;
  const code = String(error.code || '');
  const m = String(error.message || '');
  if (code === '23505') return 'Une demande est déjà ouverte pour cet horaire.';
  if (CODES_LISIBLES.has(code) && /[A-Za-zÀ-ÿ]/.test(m)) return m;
  if (RELATION_ABSENTE.has(code)) return 'Le remplacement des absents n’est pas encore installé dans votre établissement.';
  return 'Nous n’avons pas pu enregistrer la demande. Réessayez dans un instant.';
}

const VIDE = { statut: 'absent', demandes: [], propositions: [] };

export function useRemplacements({ etabId, actif }) {
  const [etat, setEtat] = React.useState(VIDE);
  const [version, setVersion] = React.useState(0);
  const relire = React.useCallback(() => setVersion((v) => v + 1), []);

  React.useEffect(() => {
    if (!etabId || !actif) { setEtat(VIDE); return undefined; }
    let vivant = true;
    (async () => {
      const d = await supabase.from('remplacement_demandes')
        .select('id, shift_id, absent_id, jour, debut, fin, poste, statut, remplacant_id, message, created_at')
        .eq('etablissement_id', etabId).in('statut', DEMANDES_OUVERTES).order('created_at').limit(200);
      if (!vivant) return;
      if (d.error) {
        setEtat((p) => ({ ...p, statut: RELATION_ABSENTE.has(d.error.code) ? 'absent' : (p.statut === 'pret' ? 'pret' : 'erreur') }));
        return;
      }
      const demandes = d.data || [];
      let propositions = [];
      if (demandes.length) {
        const p = await supabase.from('remplacement_propositions')
          .select('id, demande_id, candidat_id, statut, repondu_le, created_at')
          .in('demande_id', demandes.map((x) => x.id)).order('created_at').limit(500);
        if (!vivant) return;
        if (p.error) { setEtat((q) => ({ ...q, statut: q.statut === 'pret' ? 'pret' : 'erreur' })); return; }
        propositions = p.data || [];
      }
      setEtat({ statut: 'pret', demandes, propositions });
    })();
    return () => { vivant = false; };
  }, [etabId, actif, version]);

  // Temps réel et réveil de l'appareil : une réponse arrive sans recharger.
  React.useEffect(() => {
    if (!etabId || !actif) return undefined;
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload ? realtime.subscribeReload(TABLES, relire) : null;
    return () => { if (unsub) unsub(); };
  }, [etabId, actif, relire]);

  const appeler = React.useCallback(async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (fn !== 'remplacement_candidats') relire();
    return { data: error ? null : data, erreur: messageRemplacement(error) };
  }, [relire]);

  // Gestes stables d'un rendu à l'autre : la fenêtre relit les candidats à
  // son ouverture seulement.
  const gestes = React.useMemo(() => ({
    candidats: (shiftId) => appeler('remplacement_candidats', { p_shift_id: shiftId }),
    proposer: (shiftId, ids, message) => appeler('remplacement_proposer', { p_shift_id: shiftId, p_candidats: ids, p_message: message || null }),
    repondre: (propositionId, accepter) => appeler('remplacement_repondre', { p_proposition_id: propositionId, p_accepter: accepter }),
    valider: (demandeId) => appeler('remplacement_valider', { p_demande_id: demandeId }),
    annuler: (demandeId) => appeler('remplacement_annuler', { p_demande_id: demandeId }),
  }), [appeler]);

  return { ...etat, relire, ...gestes };
}
