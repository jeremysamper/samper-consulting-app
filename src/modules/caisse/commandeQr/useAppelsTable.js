import React from 'react';
import { notify } from '../../../components/toast/index.js';
import { dbService } from '../../../services/dbService.js';
import { listerAppelsOuverts, traiterAppel } from '../../../services/commandeQrService.js';
import { annonceAppel, appelsNeufs, appelsVisibles } from '../appelsTable.js';

// Appels ouverts des tables de l'établissement (lot 3 de la carte par QR),
// tenus à jour par le temps réel de caisse_appels_table. Un appel neuf
// s'annonce par un toast sur tous les écrans de la caisse ; l'accueil le
// montre dans « À faire maintenant » et sur la table du plan.
// Une lecture en échec garde la dernière liste connue. Un appel de plus de
// 30 minutes sort de la liste (la base le ferme d'office).
// actif = false (poste en mode test) : rien n'est lu, rien ne s'annonce.
export function useAppelsTable(etablissementId, { actif = true } = {}) {
  const [appels, setAppels] = React.useState([]);
  const [horloge, setHorloge] = React.useState(() => Date.now());
  const [enCours, setEnCours] = React.useState(null);
  const connus = React.useRef(null);

  const recharger = React.useCallback(async () => {
    if (!etablissementId || !actif) { setAppels([]); return; }
    const { data, error } = await listerAppelsOuverts(etablissementId);
    if (error) return;
    appelsNeufs(connus.current, data).forEach((a) => notify(annonceAppel(a), 'info'));
    connus.current = new Set(data.map((a) => a.id));
    setAppels(data);
    setHorloge(Date.now());
  }, [etablissementId, actif]);

  React.useEffect(() => {
    connus.current = null;
    recharger();
  }, [recharger]);

  React.useEffect(() => {
    const rt = dbService.getRealtime();
    if (!rt?.subscribeReload || !etablissementId || !actif) return undefined;
    return rt.subscribeReload(['caisse_appels_table'], recharger);
  }, [etablissementId, actif, recharger]);

  // L'âge affiché (« il y a 4 min ») et l'expiration suivent la minute.
  React.useEffect(() => {
    if (!appels.length) return undefined;
    const id = setInterval(() => setHorloge(Date.now()), 30000);
    return () => clearInterval(id);
  }, [appels.length]);

  // « C'est fait » : l'appel quitte la liste tout de suite ; un refus le
  // remet par la relecture.
  const traiter = React.useCallback(async (id) => {
    if (enCours) return;
    setEnCours(id);
    setAppels((l) => l.filter((a) => a.id !== id));
    try {
      const { error } = await traiterAppel(id);
      if (error) notify(error, 'error');
      await recharger();
    } finally {
      setEnCours(null);
    }
  }, [enCours, recharger]);

  const visibles = React.useMemo(() => appelsVisibles(appels, horloge), [appels, horloge]);
  return { appels: visibles, traiter, enCours, maintenant: horloge, recharger };
}
