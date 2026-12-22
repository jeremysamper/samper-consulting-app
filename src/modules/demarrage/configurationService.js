import React from 'react';
import { invalidateBootRead, supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { listerTaux } from '../../services/tva.js';
import { useMenuConfig } from '../../hooks/useMenuConfig.js';
import { readJson, writeJson } from '../../utils/storage.js';
import { isModuleActiveForEtab, navItems } from '../moduleConfig.js';
import { construireEspaces, configEspacesDepuisEdition, espacesParDefaut, groupesEspaces, lireEspaces } from '../../utils/espaces.js';
import { marquerEtapes } from './demarrageService.js';
import {
  accorderGroupes, activation, brouillonNeuf, changements, configurationAEcrire, empreinte, lireBrouillon, modulesRetenus, MODULES_A_RANGER, plusRecent, prioritesDe, recommander,
} from './configuration.js';

// ─────────────────────────────────────────────────────────────────────────────
// Première configuration : lectures, brouillon, confirmation.
//
//   brouillon   user_settings premiere_config:<etablissement>, pour la personne,
//               avec une copie sur le poste : le parcours reprend où il en
//               était après une coupure, même sans réseau.
//   résultat    reglages_maison.menu (clés `configuration` et `espaces`), pour
//               l'établissement : une seule écriture, qui garde l'ancien menu.
//   modules     etablissements (nom, type, modules_actifs) : la base réserve
//               cette écriture au consultant. Un patron laisse une proposition
//               dans `configuration.activationEnAttente`, que son consultant
//               retrouve ici. Aucun droit n'est contourné.
//
// Confirmer deux fois écrit la même chose : chaque pas peut être rejoué.
// ─────────────────────────────────────────────────────────────────────────────

export const CLE_BROUILLON = (etabId) => `premiere_config:${etabId}`;
const LOCAL_BROUILLON = (userId, etabId) => `sc_premiere_config:${userId}:${etabId}`;
const DELAI_MS = 700;

let ouvertureDemandee = false;
export const demanderParcours = () => { ouvertureDemandee = true; };
export function prendreDemandeParcours() { const d = ouvertureDemandee; ouvertureDemandee = false; return d; }

export async function lireMenuFrais(etabId) {
  const { data, error } = await supabase.from('reglages_maison').select('menu').eq('etablissement_id', etabId).maybeSingle();
  if (error) throw error;
  return data?.menu || null;
}
async function lireEtablissement(etabId) {
  const { data, error } = await supabase.from('etablissements').select('nom, type, modules_actifs').eq('id', etabId).maybeSingle();
  if (error) throw error;
  return data ? { nom: data.nom, type: data.type, modulesActifs: Array.isArray(data.modules_actifs) ? data.modules_actifs : null } : null;
}
async function ecrireEtablissement(etabId, partiel) {
  const { data, error } = await supabase.from('etablissements').update(partiel).eq('id', etabId).select('id');
  if (error) throw error;
  // La RLS refuse sans erreur : aucune ligne rendue, rien n'a été écrit.
  if (!data?.length) throw Object.assign(new Error("L'établissement n'a pas été modifié. Cette partie est réservée au consultant."), { lisible: true });
  invalidateBootRead('etablissements:all');
}

export function usePremiereConfiguration({ user, etablissement, neuf }) {
  const etabId = etablissement?.id || null;
  const userId = user?.id || null;
  const consultant = user?.role === 'consultant';
  const { maisonBrut, lu, enregistrerEspacesMaison } = useMenuConfig({ etabId, userId });
  const [brouillon, setBrouillon] = React.useState(null);
  const [taux, setTaux] = React.useState({ status: 'loading', liste: [] });
  const [etat, setEtat] = React.useState({ enCours: false, erreur: '', conflit: false });
  const verrou = React.useRef(false);
  const attente = React.useRef(null);

  const configuration = maisonBrut?.configuration || null;
  // Une maison déjà rangée ou déjà en service garde ce qu'elle a.
  const enPlace = React.useMemo(() => {
    const lue = lireEspaces(maisonBrut);
    const poses = new Set(lue?.liste.flatMap((e) => e.modules) || []);
    const actifs = MODULES_A_RANGER.filter((i) => isModuleActiveForEtab(etablissement, i.permKey));
    if (poses.size) {
      const sortis = new Set(lue.horsMenu);
      return actifs.filter((i) => poses.has(i.id) || (!configuration && !sortis.has(i.id))).map((i) => i.id);
    }
    return neuf ? [] : actifs.map((i) => i.id);
  }, [maisonBrut, etablissement, neuf, configuration]);

  // Reprise : le brouillon du poste ou celui du compte, le plus récent.
  React.useEffect(() => {
    if (!etabId || !userId || !lu) return undefined;
    let vivant = true;
    (async () => {
      const local = lireBrouillon(readJson(LOCAL_BROUILLON(userId, etabId), null));
      const compte = lireBrouillon(await Promise.resolve(dbService.getDb()?.getUserSetting?.(CLE_BROUILLON(etabId))).catch(() => null));
      if (!vivant) return;
      const repris = plusRecent(local, compte);
      const base = empreinte({ menu: maisonBrut, etablissement });
      setBrouillon((prec) => prec || (repris ? { ...repris, repris: true } : { ...brouillonNeuf({ etablissement, configuration, neuf }), base }));
    })();
    return () => { vivant = false; };
  // Le brouillon se lit une fois, à l'arrivée du menu : une relecture en temps
  // réel ne doit pas remplacer ce que la personne est en train de choisir.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etabId, userId, lu]);

  React.useEffect(() => {
    let vivant = true;
    listerTaux().then((liste) => { if (vivant) setTaux({ status: 'ready', liste }); })
      .catch(() => { if (vivant) setTaux({ status: 'error', liste: [] }); });
    return () => { vivant = false; };
  }, []);

  const garder = React.useCallback((valeur, { tout_de_suite = false } = {}) => {
    writeJson(LOCAL_BROUILLON(userId, etabId), valeur);
    clearTimeout(attente.current);
    const envoyer = () => dbService.getDb()?.setUserSetting?.(CLE_BROUILLON(etabId), valeur)
      ?.catch((e) => console.warn('[première configuration] brouillon gardé sur ce poste seulement', e));
    if (tout_de_suite) return envoyer();
    attente.current = setTimeout(envoyer, DELAI_MS);
    return null;
  }, [userId, etabId]);
  React.useEffect(() => () => clearTimeout(attente.current), []);

  const changer = React.useCallback((suite) => {
    setBrouillon((prec) => {
      const valeur = { ...(typeof suite === 'function' ? suite(prec) : { ...prec, ...suite }), maj: Date.now(), repris: undefined };
      garder(valeur);
      return valeur;
    });
    setEtat((e) => (e.erreur || e.conflit ? { ...e, erreur: '', conflit: false } : e));
  }, [garder]);

  // Tout ce que le parcours montre se déduit du brouillon et de la base.
  const vue = React.useMemo(() => {
    if (!brouillon) return null;
    const priorites = prioritesDe(brouillon);
    const recommandes = recommander({ type: brouillon.maison.type, priorites, pensions: brouillon.pensions, caisse: brouillon.caisse });
    const retenus = modulesRetenus({ recommandes, enPlace, choix: brouillon.choix });
    const avantMenu = construireEspaces(MODULES_A_RANGER.filter((i) => isModuleActiveForEtab(etablissement, i.permKey)), lireEspaces(maisonBrut), { tous: true });
    // Un rangement déjà fait dans la maison sert de départ ; sinon, celui de l'app.
    const config = enPlace.length && lireEspaces(maisonBrut)?.liste.length ? lireEspaces(maisonBrut) : espacesParDefaut();
    const groupes = accorderGroupes(brouillon.groupes, retenus, config);
    const proposee = activation(etablissement, retenus);
    const actifAvant = lireEspaces(maisonBrut)?.actif === true;
    const actif = brouillon.presentation ? brouillon.presentation === 'espaces' : actifAvant;
    const avant = { groupes: groupesEspaces(avantMenu), actif: actifAvant };
    return {
      priorites, recommandes, retenus, groupes, activation: proposee, actif,
      config: configEspacesDepuisEdition(groupes, { menuAvant: construireEspaces(navItems, lireEspaces(maisonBrut), { tous: true }), montres: new Set(MODULES_A_RANGER.map((i) => i.id)), configAvant: lireEspaces(maisonBrut) }),
      changements: changements({ avant, apres: { groupes, actif }, activationProposee: proposee, peutActiver: consultant }),
    };
  }, [brouillon, enPlace, etablissement, maisonBrut, consultant]);

  const confirmer = React.useCallback(async ({ forcer = false } = {}) => {
    if (verrou.current || !vue) return false;
    verrou.current = true;
    setEtat({ enCours: true, erreur: '', conflit: false });
    try {
      const [menu, etab] = await Promise.all([lireMenuFrais(etabId), lireEtablissement(etabId)]);
      if (!etab) throw new Error("L'établissement n'a pas pu être relu. Réessayez.");
      if (!forcer && brouillon.base && empreinte({ menu, etablissement: etab }) !== brouillon.base) {
        setEtat({ enCours: false, erreur: '', conflit: true });
        return false;
      }
      const maison = brouillon.maison;
      // Recalculée sur la ligne relue : un module allumé entre-temps le reste.
      const proposee = activation(etab, vue.retenus);
      const partiel = {};
      if (maison.nom.trim() !== etab.nom) partiel.nom = maison.nom.trim();
      if (maison.type !== etab.type) partiel.type = maison.type;
      if (proposee.ajouts.length) partiel.modules_actifs = proposee.valeur;
      if (consultant && Object.keys(partiel).length) await ecrireEtablissement(etabId, partiel);
      const enAttente = consultant ? [] : proposee.ajouts;
      const r = await enregistrerEspacesMaison(
        { liste: vue.config.liste, horsMenu: vue.config.horsMenu, depart: brouillon.depart || null, actif: vue.actif },
        { configuration: configurationAEcrire(brouillon, { le: new Date().toISOString(), activationEnAttente: enAttente }) },
      );
      if (r.error) throw Object.assign(new Error(r.error), { lisible: true });
      // La mise en route retient l'étape ; un refus ici n'annule rien.
      await marquerEtapes(etabId, ['etablissement']).catch((e) => console.warn('[première configuration] étape', e));
      await garder({ v: brouillon.v, fini: true, maj: Date.now() }, { tout_de_suite: true });
      setEtat({ enCours: false, erreur: '', conflit: false });
      return { enAttente };
    } catch (e) {
      console.error('[première configuration] confirmation', e);
      setEtat({ enCours: false, conflit: false, erreur: e?.lisible ? e.message : "L'enregistrement n'est pas allé au bout. Vos choix sont gardés : réessayez." });
      return false;
    } finally {
      verrou.current = false;
    }
  }, [vue, brouillon, etabId, consultant, enregistrerEspacesMaison, garder]);

  // Après un conflit : repartir de ce qui est en base, en gardant ses choix.
  const relire = React.useCallback(async () => {
    try {
      const [menu, etab] = await Promise.all([lireMenuFrais(etabId), lireEtablissement(etabId)]);
      changer({ base: empreinte({ menu, etablissement: etab }) });
    } catch (e) {
      console.error('[première configuration] relecture', e);
      setEtat({ enCours: false, conflit: true, erreur: "La relecture a échoué. Réessayez." });
    }
  }, [etabId, changer]);

  const recommencer = React.useCallback(() => {
    changer(() => ({ ...brouillonNeuf({ etablissement, configuration, neuf }), base: empreinte({ menu: maisonBrut, etablissement }) }));
  }, [changer, etablissement, configuration, neuf, maisonBrut]);

  return { pret: Boolean(brouillon && vue), brouillon, vue, changer, taux, etat, confirmer, relire, recommencer, consultant, configuration };
}
