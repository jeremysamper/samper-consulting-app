import React from 'react';
import { supabase } from '../../services/supabase.js';
import { etatPush } from '../../services/pushNotifications.js';
import { getDemoData } from '../../data/demoData.js';
import { useShell } from '../../layouts/ShellContext.js';
import { useMenuConfig } from '../../hooks/useMenuConfig.js';
import { usePlanningGroupes } from '../../hooks/usePlanningGroupes.js';
import { usePostePartage } from '../../hooks/usePostePartage.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { readJson, UI_STORAGE_KEYS, writeJson } from '../../utils/storage.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { isPageActiveForEtab, navItems } from '../moduleConfig.js';
import { equipeDuPlanning } from '../planning/gardesPlanning.js';
import { joursASynchroniser, lireFermeturesEnLigne } from '../previsions/fermeturesEnLigne.js';
import { ajouterRecent, conseilsDe, etatsDe } from './etatsReglages.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les lectures de la page des réglages : où en est chaque réglage et ce qui
// manque à la maison (etatsReglages.js conclut). Sept petites lectures au plus,
// ensemble, et seulement pour les lignes que la personne peut ouvrir : un
// serveur, qui ne règle que son appareil, n'en déclenche qu'une, l'état de ses
// notifications.
//
// Un cache d'une minute par personne et par maison. `section` : la section
// ouverte ; en la quittant, la page relit, l'état suit ce qui vient de changer.
// Une lecture en échec ne dit rien (null) : jamais un « aucun » inventé.
// ─────────────────────────────────────────────────────────────────────────────

const TTL_MS = 60000;
const cache = new Map();

const essayer = (oui, lecture) => (oui
  ? lecture().catch((erreur) => { console.warn('[réglages] état', erreur); return null; })
  : Promise.resolve(null));

async function lignes(requete) {
  const { data, error } = await requete;
  if (error) throw error;
  return data || [];
}

async function lire(etabId, veut) {
  const lireTable = (table, colonnes) => supabase.from(table).select(colonnes).eq('etablissement_id', etabId);
  const [modules, appareils, tables, contrats, enLigne, etapes, notifications] = await Promise.all([
    essayer(veut.modules, async () => Object.fromEntries((await lignes(lireTable('reglages_modules', 'module, config'))).map((r) => [r.module, r.config]))),
    essayer(veut.appareils, async () => (await lignes(lireTable('haccp_zones', 'id, actif'))).filter((z) => z.actif !== false).length),
    essayer(veut.tables, async () => (await lignes(lireTable('salle_tables', 'id, actif'))).filter((t) => t.actif !== false).length),
    essayer(veut.contrats, async () => (await lignes(lireTable('contrats_travail', 'profile_id, fin'))).map((c) => ({ profileId: c.profile_id, fin: c.fin }))),
    essayer(veut.enLigne, async () => {
      const { ligne, error } = await lireFermeturesEnLigne(etabId);
      if (error) throw error;
      return { ligne };
    }),
    essayer(veut.etapes, async () => (await lignes(lireTable('demarrage_etapes', 'etape'))).map((e) => e.etape)),
    essayer(veut.notifications, () => etatPush(etabId)),
  ]);
  return { modules, appareils, tables, contrats, enLigne, etapes, notifications };
}

const MODULES_LUS = ['pertes', 'groupes', 'mep', 'kds', 'catalogue', 'previsions_couverts'];

export function useEtatsReglages({ nav, user, etablissement, section = null, isActive = true }) {
  const etabId = etablissement?.id || null;
  const visible = (id) => Boolean(nav.destination(id));
  const veut = {
    modules: MODULES_LUS.some(visible), appareils: visible('haccp'), tables: visible('plan_salle'), contrats: visible('planning_contrats'),
    enLigne: visible('reservation_en_ligne') && visible('horaires_fermetures'), etapes: visible('premiere_configuration'), notifications: visible('notifications'),
  };
  const clefs = Object.keys(veut).filter((k) => veut[k]).join(',');
  const cle = etabId && user?.id && clefs ? `${user.id}:${etabId}:${clefs}` : null;
  const veutRef = React.useRef(veut);
  veutRef.current = veut;

  const regleMaison = visible('horaires_fermetures') || visible('objectifs') || visible('planning_pointage');
  const maison = useReglagesMaison(regleMaison ? etabId : null);
  const menu = useMenuConfig({ etabId: visible('taxes_maison') || visible('menu_perso') ? etabId : null, userId: user?.id });
  const groupes = usePlanningGroupes(veut.contrats ? etabId : null);
  const { poste } = usePostePartage();
  const shell = useShell();

  const [lu, setLu] = React.useState(() => (cle ? cache.get(cle)?.lu || null : null));
  const visitee = React.useRef(false);
  React.useEffect(() => {
    if (!isActive || !cle) return undefined;
    if (section) { visitee.current = true; return undefined; }
    const c = cache.get(cle);
    if (c && !visitee.current && Date.now() - c.at < TTL_MS) { setLu(c.lu); return undefined; }
    visitee.current = false;
    let vivant = true;
    lire(etabId, veutRef.current).then((r) => {
      cache.set(cle, { lu: r, at: Date.now() });
      if (vivant) setLu(r);
    });
    return () => { vivant = false; };
  }, [cle, etabId, section, isActive]);

  const jour = zurichToday();
  const utilisateurs = getDemoData().utilisateurs || [];
  const pretes = regleMaison && maison.status === 'ready';
  const de = lu || {};
  const donnees = {
    ...de,
    aujourdhui: jour,
    fermetures: pretes && visible('horaires_fermetures') ? maison.fermetures : null,
    pointage: pretes && visible('planning_pointage') ? maison.pointage : null,
    objectifs: pretes && visible('objectifs') ? maison.objectifs : null,
    fiscalite: visible('taxes_maison') && menu.lu ? { valeur: menu.maisonBrut?.configuration?.fiscalite || null, pays: menu.maisonBrut?.configuration?.pays || 'CH' } : null,
    modulesOuverts: visible('parametres') ? navItems.filter((i) => isPageActiveForEtab(etablissement, i.id)).length : null,
    personnes: visible('roles') ? utilisateurs.filter((u) => u.actif !== false && u.etablissementIds?.includes(etabId)).length : null,
    // Un compte de poste (la tablette de la cuisine) n'a pas de contrat.
    equipe: veut.contrats && groupes.status === 'ready' ? equipeDuPlanning(utilisateurs, etabId, groupes.postesParCompte).equipe.map((p) => p.id) : null,
    enLigne: de.enLigne ? {
      reglee: Boolean(de.enLigne.ligne),
      ouverte: de.enLigne.ligne?.en_ligne_actif === true,
      manquants: pretes && de.enLigne.ligne ? joursASynchroniser(maison.fermetures, de.enLigne.ligne, jour).length : 0,
    } : null,
    logo: visible('logo') && shell?.reglages?.logo ? Boolean(shell.reglages.logo.url) : null,
    menuPerso: visible('menu_perso') ? Boolean(menu.perso || menu.persoEspaces) : null,
    tablettePartagee: Boolean(poste) && visible('tablette_partagee'),
  };
  return {
    etats: etatsDe(donnees),
    conseils: conseilsDe(donnees).filter((c) => visible(c.dest)),
  };
}

// Les derniers réglages ouverts sur cet appareil, et les conseils masqués. Deux
// listes d'identifiants, sans rien de la maison.
export function useMemoireReglages(etabId) {
  const [recents, setRecents] = React.useState(() => readJson(UI_STORAGE_KEYS.reglagesRecents, []));
  const [masques, setMasques] = React.useState(() => readJson(UI_STORAGE_KEYS.reglagesMasques, {}));
  const retenir = React.useCallback((id) => {
    setRecents((avant) => {
      const apres = ajouterRecent(avant, id);
      writeJson(UI_STORAGE_KEYS.reglagesRecents, apres);
      return apres;
    });
  }, []);
  const masquer = React.useCallback((id) => {
    setMasques((avant) => {
      const base = avant && typeof avant === 'object' && !Array.isArray(avant) ? avant : {};
      const apres = { ...base, [etabId]: [...new Set([...(base[etabId] || []), id])] };
      writeJson(UI_STORAGE_KEYS.reglagesMasques, apres);
      return apres;
    });
  }, [etabId]);
  const toutMontrer = React.useCallback(() => {
    setMasques((avant) => {
      const { [etabId]: _retires, ...apres } = avant && typeof avant === 'object' && !Array.isArray(avant) ? avant : {};
      writeJson(UI_STORAGE_KEYS.reglagesMasques, apres);
      return apres;
    });
  }, [etabId]);
  const caches = masques?.[etabId];
  return { recents, retenir, masques: Array.isArray(caches) ? caches : [], masquer, toutMontrer };
}
