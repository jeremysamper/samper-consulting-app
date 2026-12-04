// Suivi des files hors ligne de l'appareil pour le bandeau d'état (P0-B-E3,
// I-8). Relie creerSuiviFiles (filesEnAttente.js, logique pure) aux files
// IndexedDB et à la session Supabase. Lecture seule : aucune file n'est
// modifiée ici.
//
// Un seul suivi pour les deux bandeaux montés (barre mobile et bureau) :
// démarré au premier abonné, arrêté au dernier.
import { supabase } from '../services/supabase.js';
import { punchQueue } from '../services/offline/punchQueue.js';
import { inventaireQueue } from '../services/offline/inventaireQueue.js';
import { haccpReleveQueue } from '../services/offline/haccpReleveQueue.js';
import { etagesQueue } from '../services/offline/etagesQueue.js';
import { caisseQueue } from '../services/offline/caisseQueue.js';
import { subscribePendingPunches } from '../services/offline/punchSync.js';
import { subscribePendingSaisies } from '../services/offline/inventaireSync.js';
import { subscribePendingReleves } from '../services/offline/haccpReleveSync.js';
import { subscribePendingGestes } from '../services/offline/etagesSync.js';
import { subscribePendingEncaissements } from '../services/offline/caisseSync.js';
import { creerSuiviFiles } from './filesEnAttente.js';

const suivi = creerSuiviFiles({
  sources: {
    pointages: { lire: () => punchQueue.list(), abonner: subscribePendingPunches },
    inventaire: { lire: () => inventaireQueue.list(), abonner: subscribePendingSaisies },
    haccp: { lire: () => haccpReleveQueue.list(), abonner: subscribePendingReleves },
    etages: { lire: () => etagesQueue.list(), abonner: subscribePendingGestes },
    caisse: { lire: () => caisseQueue.list(), abonner: subscribePendingEncaissements },
  },
  session: {
    lire: async () => {
      const { data } = await supabase.auth.getSession();
      return data?.session?.user?.id || null;
    },
    // Aucun appel Supabase dans le rappel d'auth (il bloquerait le client au
    // réveil) : la relecture part au tour suivant.
    abonner: (rappel) => {
      const { data } = supabase.auth.onAuthStateChange(() => { setTimeout(rappel, 0); });
      return () => data?.subscription?.unsubscribe();
    },
  },
});

let abonnes = 0;
let arreter = null;

export function abonnerFilesAppareil(ecouteur) {
  const desabonner = suivi.abonner(ecouteur);
  abonnes += 1;
  if (abonnes === 1) arreter = suivi.demarrer();
  return () => {
    desabonner();
    abonnes -= 1;
    if (abonnes === 0 && arreter) { arreter(); arreter = null; }
  };
}

export const lireFilesAppareil = () => suivi.lire();
