import React from 'react';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { creerFile, fusionner } from './fileEcritures.js';
import { appliquer } from './gestes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les lignes de la commande d'un établissement (commande_items, partagée par
// toute l'équipe) : lecture, temps réel, écriture optimiste.
//   statut  : 'loading', 'ready', 'error' (rien n'a encore pu être lu)
//   changer : applique des changements (gestes.js) à l'écran, les met en file,
//             et rend ceux qui les annulent
//   lire    : les lignes à l'instant, avant même le prochain rendu ; deux
//             touchers très rapprochés comptent pour deux
// ─────────────────────────────────────────────────────────────────────────────

const files = new Map();

// Une file par établissement, gardée hors de l'écran : ce qui reste à écrire
// part même si l'on quitte le module.
function fileDe(etabId) {
  if (!files.has(etabId)) {
    const db = () => dbService.getBridge().db;
    files.set(etabId, creerFile({
      ecrire: async (ligne) => {
        try { return await db().upsertCommandeItem(ligne); }
        catch (erreur) {
          // Le même produit vient d'être ajouté sur un autre appareil : on écrit
          // sur sa ligne.
          if (String(erreur?.code) !== '23505') throw erreur;
          const autre = (await db().listCommandeItems(etabId, { strict: true })).find(l => l.cle === ligne.cle);
          if (!autre || autre.id === ligne.id) throw erreur;
          return db().upsertCommandeItem({ ...ligne, id: autre.id });
        }
      },
      effacer: (id) => db().deleteCommandeItem(id),
    }));
  }
  return files.get(etabId);
}

// Sans réseau, dix touchers refusés disent une fois la même chose.
let dernierRefus = 0;
function direRefus(erreur) {
  const message = messageErreur(erreur, 'commande');
  if (Date.now() - dernierRefus < 4000) return;
  dernierRefus = Date.now();
  notifyLegacy(message, 'error');
}

export function useCommande(etabId) {
  const pont = dbService.getBridge();
  const [lignes, setLignes] = React.useState([]);
  const [statut, setStatut] = React.useState('loading');
  const [essai, setEssai] = React.useState(0);
  const ref = React.useRef(lignes);
  const poser = React.useCallback((suite) => { ref.current = suite; setLignes(suite); }, []);

  React.useEffect(() => {
    if (!pont) { setStatut('ready'); return undefined; }
    const file = fileDe(etabId);
    let monte = true;
    let reprise = null;
    poser([]);
    setStatut('loading');
    const lire = async () => {
      clearTimeout(reprise);
      const tour = file.tour();
      try {
        const lues = await pont.db.listCommandeItems(etabId, { strict: true });
        if (!monte) return;
        poser(fusionner(lues, file.enAttente()));
        setStatut('ready');
        // Une écriture a commencé ou fini pendant la lecture : relire au calme.
        if (file.tour() !== tour) reprise = setTimeout(lire, 700);
      } catch {
        // La dernière liste connue reste à l'écran ; le temps réel relancera.
        if (monte) setStatut(s => (s === 'ready' ? s : 'error'));
      }
    };
    const finEcoute = file.ecouter({
      onEcrit: ({ id, ligne, aJour }) => {
        if (id === ligne.id && !aJour) return;
        poser(ref.current
          .filter(l => l.id === id || l.id !== ligne.id)
          .map(l => (l.id !== id ? l : aJour ? ligne : { ...l, id: ligne.id })));
      },
      onEchec: ({ id, avant, erreur }) => {
        poser(appliquer(ref.current, [{ id, apres: avant }]));
        direRefus(erreur);
      },
    });
    lire();
    const finTempsReel = pont.realtime.subscribeReload('commande_items', lire);
    const partir = () => { if (document.visibilityState === 'hidden') file.vider(); };
    document.addEventListener('visibilitychange', partir);
    window.addEventListener('pagehide', file.vider);
    return () => {
      monte = false;
      clearTimeout(reprise);
      document.removeEventListener('visibilitychange', partir);
      window.removeEventListener('pagehide', file.vider);
      finTempsReel?.();
      finEcoute();
      file.ecouter({ onEchec: ({ erreur }) => direRefus(erreur) });
      file.vider();
    };
  }, [etabId, essai]);

  const changer = React.useCallback((changements) => {
    const avant = ref.current;
    const retour = changements.map(c => ({ id: c.id, apres: avant.find(l => l.id === c.id) || null }));
    poser(appliquer(avant, changements));
    if (pont) changements.forEach((c, i) => fileDe(etabId).poser(c.id, c.apres, retour[i].apres));
    return retour;
  }, [etabId]);

  return {
    lignes, statut, changer,
    lire: React.useCallback(() => ref.current, []),
    relancer: React.useCallback(() => setEssai(n => n + 1), []),
  };
}
