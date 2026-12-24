import React from 'react';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { creerFile, fusionner } from '../commande/fileEcritures.js';
import { nouvelUuid } from '../messages/vocal.js';
import { appliquer, cleDe, dansLaListe, defaire, listeDuJour, listesDuJour } from './choixParCarte.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les lignes d'une liste de mise en place que l'on remplit : lecture, temps réel,
// écriture au geste (file d'écriture de la Commande).
//   statut  : 'loading', 'ready', 'error' (rien n'a encore pu être lu)
//   changer : applique des changements (choixParCarte.js) à l'écran, les met en
//             file, et rend ceux qui les annulent
//   lire    : les lignes à l'instant, avant même le prochain rendu ; deux
//             touchers très rapprochés comptent pour deux
//
// La liste du jour naît au premier ajout, pas à l'ouverture : regarder une carte
// ne crée rien. Jusque-là elle est provisoire, avec l'identifiant qu'elle aura.
// Elle vit hors de l'écran, une par maison et par jour : l'écran quitté puis
// rouvert la retrouve, même si la base n'a pas encore répondu.
// ─────────────────────────────────────────────────────────────────────────────

const base = () => dbService.getBridge().db;
const files = new Map();        // id de liste -> sa file d'écriture, hors de l'écran
const provisoires = new Map();  // 'maison|jour' -> { liste, uuid, creation, enBase, depuis }

// Le nom d'une liste créée toute seule, le jour où on la remplit.
export const NOM_DU_JOUR = 'Mise en place';

export function listeProvisoire({ etabId, jour, auteur }) {
  const id = `${etabId}|${jour}`;
  const p = provisoires.get(id) || { uuid: nouvelUuid(), creation: null, enBase: null, depuis: 0 };
  p.liste = { id, etablissementId: etabId, nom: NOM_DU_JOUR, dateService: jour, createdBy: auteur || null };
  provisoires.set(id, p);
  return p.liste;
}

// L'identifiant en base : null tant que rien n'est entré dans la liste.
export const idEnBase = (id) => (provisoires.has(id) ? provisoires.get(id).enBase : id);

// Supprimée ou passée à un autre jour, ici ou sur une autre tablette, une liste
// n'est plus celle du jour : le prochain ajout en crée une autre.
//   listes : celles de la maison, telles qu'on les savait à `depuis`
export function oublierDisparues(etabId, listes, depuis = Date.now()) {
  provisoires.forEach((p) => {
    if (p.liste.etablissementId !== etabId || !p.enBase || p.depuis >= depuis) return;
    if (listesDuJour(listes, p.liste.dateService).some((l) => l.id === p.enBase)) return;
    Object.assign(p, { uuid: nouvelUuid(), creation: null, enBase: null });
  });
}

// Crée la liste provisoire, une seule fois même si dix lignes l'attendent. Une
// autre tablette a pu ouvrir la liste du même jour entre-temps : on la reprend.
async function assurerListe(id) {
  const p = provisoires.get(id);
  if (!p) return id;
  if (!p.creation) {
    p.creation = (async () => {
      const deja = listeDuJour(await base().listMepListes(p.liste.etablissementId, { strict: true }), p.liste.dateService);
      p.enBase = (deja || await base().upsertMepListe({ ...p.liste, id: p.uuid }, { creation: true })).id;
      p.depuis = Date.now();
      return p.enBase;
    })();
    p.creation.catch(() => { p.creation = null; });
  }
  return p.creation;
}

function fileDe(id) {
  if (!files.has(id)) {
    files.set(id, creerFile({
      ecrire: async (ligne) => base().upsertMepItem({ ...ligne, listeId: await assurerListe(id) }, { creation: !ligne.createdAt }),
      effacer: (ligneId) => base().deleteMepItem(ligneId),
    }));
  }
  return files.get(id);
}

// Touchée avant la fin de la première lecture, une recette déjà dans la liste n'y
// entre pas une seconde fois.
function sansDoublon(file, enBase) {
  const deja = dansLaListe(enBase);
  file.enAttente().forEach((ligne, id) => {
    if (ligne && !ligne.createdAt && deja.has(cleDe(ligne)) && !enBase.some((l) => l.id === id)) file.poser(id, null, null);
  });
}

// Tout ce qui restait à écrire est parti ; au plus une seconde et demie quand le
// réseau tarde, l'écran suivant n'attend pas davantage.
export async function listesEcrites() {
  files.forEach((f) => f.vider());
  for (let i = 0; i < 30 && [...files.values()].some((f) => f.enAttente().size); i += 1) {
    await new Promise((suite) => { setTimeout(suite, 50); });
  }
}

// Sans réseau, dix touchers refusés disent une fois la même chose.
let dernierRefus = 0;
function direRefus(erreur) {
  const message = messageErreur(erreur, 'mise en place');
  if (Date.now() - dernierRefus < 4000) return;
  dernierRefus = Date.now();
  notifyLegacy(message, 'error');
}

export function useListeMep(listeId) {
  const pont = dbService.getBridge();
  const [lignes, setLignes] = React.useState([]);
  const [statut, setStatut] = React.useState('loading');
  const ref = React.useRef(lignes);
  const poser = React.useCallback((suite) => { ref.current = suite; setLignes(suite); }, []);
  const relecture = React.useRef(null);

  React.useEffect(() => {
    if (!pont) { setStatut('ready'); return undefined; }
    const file = fileDe(listeId);
    let monte = true;
    let lue = false;
    let reprise = null;
    poser(fusionner([], file.enAttente()));
    setStatut('loading');
    const relire = async () => {
      clearTimeout(reprise);
      const tour = file.tour();
      const id = idEnBase(listeId);
      try {
        const enBase = id ? await pont.db.listMepItems(id, { strict: true }) : [];
        if (!monte || id !== idEnBase(listeId)) return;
        // Une écriture a commencé ou fini pendant la lecture : elle peut être
        // périmée, on relit au calme.
        if (file.tour() !== tour) {
          reprise = setTimeout(relire, 400);
          if (lue) return;
        }
        if (!lue) sansDoublon(file, enBase);
        lue = true;
        poser(fusionner(enBase, file.enAttente()));
        setStatut('ready');
      } catch {
        // Les dernières lignes connues restent ; le temps réel relancera.
        if (monte && !lue) setStatut('error');
      }
    };
    relecture.current = relire;
    const finEcoute = file.ecouter({
      onEcrit: ({ id, ligne, aJour }) => { if (aJour) poser(ref.current.map((l) => (l.id === id ? ligne : l))); },
      onEchec: ({ id, avant, erreur }) => { poser(appliquer(ref.current, [{ id, apres: avant }])); direRefus(erreur); },
    });
    const finTempsReel = pont.realtime.subscribeReload('mep_items', relire);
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
  }, [listeId, pont, poser]);
  // À l'ouverture, et quand la liste du jour naît, est supprimée ou change de
  // jour ailleurs : ses lignes partent avec elle.
  const enBase = idEnBase(listeId);
  React.useEffect(() => { relecture.current?.(); }, [listeId, pont, enBase]);
  useResumeRefresh(() => relecture.current?.());

  const changer = React.useCallback((changements) => {
    const avant = ref.current;
    poser(appliquer(avant, changements));
    if (pont) changements.forEach((c) => fileDe(listeId).poser(c.id, c.apres, avant.find((l) => l.id === c.id) || null));
    return defaire(avant, changements);
  }, [listeId, pont, poser]);

  return {
    lignes, statut, changer,
    lire: React.useCallback(() => ref.current, []),
    relancer: React.useCallback(() => { setStatut('loading'); relecture.current?.(); }, []),
  };
}
