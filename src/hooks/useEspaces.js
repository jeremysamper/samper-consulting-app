import React from 'react';
import { espaceCourant, poserEspace, subscribeHistory } from '../services/historyNav.js';
import { basculeEspaces, construireEspaces, espaceDeDepart, espaceDeLaPage, espaceDePage, espacesOuvrant, pageDeRepli, resoudreEspaces } from '../utils/espaces.js';
import { PREFERENCES } from '../services/preferencesAppareil.js';
import { readJson, readText, UI_STORAGE_KEYS, writeJson } from '../utils/storage.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les quatre espaces de la personne, dans l'établissement ouvert : le menu
// (utils/espaces.js), l'espace affiché, et la page à ouvrir quand celle qui est
// demandée n'existe pas pour elle.
//
// L'espace affiché vient de la page, puis de son origine (l'entrée
// d'historique, sinon la dernière page de ce poste). Il est recalculé à chaque
// changement de droit, de compte ou d'établissement : une origine perdue ne
// vaut plus rien.
// ─────────────────────────────────────────────────────────────────────────────

const CLE_ORIGINE = (userId, etabId) => `sc_espace:${userId}:${etabId}`;
const VIDE = { espaces: [], globaux: [], horsMenu: [] };

export function useEspaces({ modules, menuConfig, navOrder, user, etabId, page = null, pret = true, ouvrable = () => true }) {
  const { maisonBrut, persoEspaces, perso, lu } = menuConfig;
  const actif = React.useMemo(() => basculeEspaces(maisonBrut), [maisonBrut]);
  const resolu = React.useMemo(() => (actif
    ? resoudreEspaces({ maison: maisonBrut, perso: persoEspaces, persoV2: perso, ordreGlobal: navOrder })
    : null), [actif, maisonBrut, persoEspaces, perso, navOrder]);
  const menu = React.useMemo(() => (resolu ? construireEspaces(modules, resolu.config) : VIDE), [modules, resolu]);
  const departs = React.useMemo(() => ({ ...(resolu?.depart || {}), role: user?.role }), [resolu, user?.role]);

  const origine = React.useSyncExternalStore(subscribeHistory, espaceCourant, () => null);
  const cle = user?.id && etabId ? CLE_ORIGINE(user.id, etabId) : null;
  const garde = React.useMemo(() => (cle ? readJson(cle, null) : null), [cle]);
  const courant = React.useMemo(() => {
    if (!actif) return null;
    const venue = origine || (garde?.page === page ? garde.espace : null);
    // Une page hors des espaces (tableau de bord, réglages) sans origine : celui
    // où la personne travaille.
    if (!espaceDeLaPage(page) && !espacesOuvrant(menu, page).length && !menu.espaces.some((e) => e.id === venue)) return espaceDeDepart(menu, departs);
    return espaceDePage(menu, page, venue);
  }, [actif, menu, page, origine, garde, departs]);

  React.useEffect(() => {
    if (!actif || !courant) return;
    poserEspace(courant);
    if (cle && page) writeJson(cle, { page, espace: courant });
  }, [actif, courant, page, cle]);

  // Première ouverture de l'app sur ce poste : aucune page n'y est gardée, et
  // la personne n'a pas choisi sa page de démarrage. Jugé une fois le menu lu.
  const premiereFois = React.useRef(readText(UI_STORAGE_KEYS.page, '') === '' && readText(PREFERENCES.demarrage.cle, '') === '');
  // Page gardée d'un autre rôle, d'un autre établissement ou d'avant un droit
  // retiré : jugée une fois par contexte, elle ramène à l'espace. Une page
  // demandée ensuite garde le message du module (lien reçu, notification).
  const contexte = pret && lu ? `${user?.id}|${user?.role}|${etabId}|${modules.map((m) => m.id).join()}` : null;
  const heritee = React.useRef({ contexte: null, page: null });
  if (contexte && heritee.current.contexte !== contexte) heritee.current = { contexte, page };
  else if (heritee.current.page !== page) heritee.current.page = null;
  const interdite = Boolean(contexte && heritee.current.page && !ouvrable(page));
  const repli = React.useMemo(() => {
    const espace = espaceDeLaPage(page);
    if (!actif) return espace && lu ? 'ancien' : null;
    // Un espace perdu ne se juge qu'avec les vrais droits (hydratation finie).
    const perdu = pret && espace && !menu.espaces.some((e) => e.id === espace);
    if (page === 'accueil' || perdu || interdite || (premiereFois.current && page === 'dashboard')) return pageDeRepli(menu, departs);
    return null;
  }, [actif, lu, menu, page, departs, pret, interdite]);
  React.useEffect(() => { if (lu) premiereFois.current = false; }, [lu]);

  return { actif, menu, courant, repli, source: resolu?.source || 'defaut', departs, pageLogo: menu.globaux.some((i) => i.id === 'dashboard') ? 'dashboard' : pageDeRepli(menu, departs) };
}
