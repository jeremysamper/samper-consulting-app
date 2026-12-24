import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../services/supabase.js';
import { toutesLesPages } from '../utils/lirePages.js';
import { dbService } from '../services/dbService.js';
import { addDays, isoDate, parseLocalDate } from '../utils/dateHelpers.js';
import { zurichToday } from '../utils/zurichTime.js';
import { enLigneMaintenant, lireDerniereLecture, noterLecture } from '../services/offline/lecturesHorsLigne.js';
import { derouleEcrit, lireMoments, sansLiensPerdus } from '../modules/groupes/deroule.js';

// ─────────────────────────────────────────────────────────────────────────────
// useGroupes - groupes réservés d'un établissement (table groupe_evenements).
//
// `status` dit ce qu'on détient réellement :
//   'loading' aucune lecture n'a encore abouti
//   'ready'   données fiables (la liste peut être légitimement vide)
//   'error'   la première lecture a échoué, rien à afficher
//   'absent'  la table n'existe pas : migration 20260920 pas encore appliquée
// Une lecture en échec ne vide JAMAIS la liste déjà affichée : une tablette qui
// sort de veille avec un JWT expiré ne doit pas annoncer « aucun groupe » à une
// brigade qui a un mariage samedi. Elle garde la dernière version et réessaie.
//
// Fenêtre de lecture : tout ce qui est postérieur à `depuis` (deux mois en
// arrière par défaut). Le volume est minuscule - quelques groupes par semaine -
// donc on ne pagine pas par mois : naviguer vers l'avenir ne relit rien, et
// `assurerDepuis` abaisse le plancher quand on remonte plus loin dans le passé.
//
// Sans réseau, la lecture est servie par le cache du service worker (règle
// sb-groupes, lot 24) et réussit comme une autre : `luHorsLigne` le dit, et
// `derniereLecture` donne l'heure de la dernière lecture faite avec le réseau
// sur cet appareil (null si aucune n'est connue).
// ─────────────────────────────────────────────────────────────────────────────

const TABLE = 'groupe_evenements';
const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const RETRY_MIN_MS = 4000;
const RETRY_MAX_MS = 30000;
const JOURS_PASSES_PAR_DEFAUT = 62;

const MESSAGES_ERREUR = {
  '23503': 'Établissement introuvable.',
  '23514': 'Une des valeurs saisies est refusée (couverts, type ou numéro de menu).',
  '42501': "Vous n'avez pas les droits pour cette action.",
  PGRST204: "La base n'accepte pas encore le déroulé, le nom de l'événement et le menu d'un autre type : rien n'a été enregistré.",
};

function messageErreur(error) {
  if (!error) return null;
  console.error('[useGroupes] erreur Supabase', error);
  if (RELATION_ABSENTE.has(error.code)) {
    return "Le module Groupes n'est pas encore activé sur la base de données.";
  }
  return MESSAGES_ERREUR[String(error.code || '')]
    || 'Erreur technique. Réessayez ou contactez le support.';
}

// Lignes des groupes d'un établissement à partir de `depuis` (et jusqu'à
// `fin` si donnée), toutes les pages : PostgREST rend 1000 lignes au plus par
// réponse, une limite plus haute ne passe pas. Rend { data, error }.
export async function lireLignesGroupes(etablissementId, depuis, fin = null) {
  return toutesLesPages((de, a) => {
    let q = supabase.from(TABLE).select('*').eq('etablissement_id', etablissementId).gte('date_evenement', depuis);
    if (fin) q = q.lte('date_evenement', fin);
    return q
      .order('date_evenement', { ascending: true })
      .order('heure', { ascending: true, nullsFirst: true })
      .order('id')
      .range(de, a);
  });
}

// Groupes d'une période, mappés, pour le module Statistiques : [] tant que la
// table n'existe pas ; une erreur remonte.
export async function lireGroupes(etablissementId, debut, fin) {
  const { data, error } = await lireLignesGroupes(etablissementId, debut, fin);
  if (error) {
    if (RELATION_ABSENTE.has(error.code)) return [];
    throw error;
  }
  return (data || []).map(mapGroupeFromDB);
}

// Un menu pris dans un autre type se range à part (menu_type, menu_type_numero) et
// menu_numero reste vide : un appareil encore sur l'ancienne version lit « menu à
// définir », jamais un autre menu. menu_numero, dès qu'il est rempli, l'emporte.
export function menuDepuisDB(row) {
  if (row.menu_numero || !row.menu_type || !row.menu_type_numero) return { menuNumero: row.menu_numero ?? null, menuType: null };
  return { menuNumero: row.menu_type_numero, menuType: row.menu_type };
}
export function menuVersDB({ menuNumero, menuType, typeGroupe }) {
  const ailleurs = Boolean(menuNumero && menuType && menuType !== typeGroupe);
  return {
    menu_numero: ailleurs ? null : menuNumero || null,
    menu_type: ailleurs ? menuType : null,
    menu_type_numero: ailleurs ? menuNumero : null,
  };
}

export function mapGroupeFromDB(row) {
  if (!row) return null;
  return {
    id: row.id,
    etablissementId: row.etablissement_id,
    dateEvenement: row.date_evenement,
    heure: row.heure ? String(row.heure).slice(0, 5) : '',
    typeGroupe: row.type_groupe,
    ...menuDepuisDB(row),
    nom: row.nom || '',
    contact: row.contact || '',
    nbPax: Number(row.nb_pax) || 0,
    allergenesIds: Array.isArray(row.allergenes_ids) ? row.allergenes_ids : [],
    allergiesNote: row.allergies_note || '',
    modifications: row.modifications || '',
    commentaires: row.commentaires || '',
    statut: row.statut || 'a_lire',
    luPar: row.lu_par || null,
    luAt: row.lu_at || null,
    pretPar: row.pret_par || null,
    pretAt: row.pret_at || null,
    modifieAt: row.modifie_at || null,
    annule: row.annule === true,
    choix: row.choix && typeof row.choix === 'object' && !Array.isArray(row.choix) ? row.choix : {},
    nbVegetariens: row.nb_vegetariens ?? null,
    nbEnfants: row.nb_enfants ?? null,
    // Menu vendu au devis (lot 3 des devis) : nul = le menu modèle. Lu ici,
    // écrit seulement par appliquerDevis et revenirAuModele (contrat commun).
    menuPersonnalise: row.menu_personnalise && typeof row.menu_personnalise === 'object' && !Array.isArray(row.menu_personnalise)
      ? row.menu_personnalise : null,
    // Le nom que le client donne à sa fête, et le déroulé moment par moment
    // (deroule.js).
    occasion: row.occasion || '',
    deroule: lireMoments(row.deroule),
    createdBy: row.created_by || null,
    createdAt: row.created_at || null,
  };
}

// Seuls les champs de contenu partent en base : l'état et ses horodatages sont
// posés par le trigger, jamais par le formulaire. Le menu ajusté au devis
// (menu_personnalise) n'en fait jamais partie.
function contenuVersDB(g) {
  const texte = (v) => { const t = String(v ?? '').trim(); return t || null; };
  return {
    date_evenement: g.dateEvenement,
    heure: g.heure ? g.heure : null,
    type_groupe: g.typeGroupe,
    ...menuVersDB(g),
    nom: String(g.nom || '').trim(),
    contact: texte(g.contact),
    nb_pax: Math.round(Number(g.nbPax) || 0),
    allergenes_ids: Array.isArray(g.allergenesIds) ? g.allergenesIds : [],
    allergies_note: texte(g.allergiesNote),
    modifications: texte(g.modifications),
    commentaires: texte(g.commentaires),
    // Les choix ne partent que s'ils sont fournis : le formulaire du groupe ne
    // les connaît pas et ne doit pas les effacer. Il les fournit vides quand
    // le menu change, parce qu'ils désignaient les plats de l'ancien menu.
    ...('choix' in g ? { choix: g.choix && typeof g.choix === 'object' ? g.choix : {} } : {}),
    // De même pour le déroulé et le nom : un écran qui ne les connaît pas ne les
    // efface pas.
    ...('deroule' in g ? { deroule: derouleVersDB(g.deroule) } : {}),
    ...('occasion' in g ? { occasion: texte(g.occasion) } : {}),
  };
}

function derouleVersDB(deroule) {
  const moments = sansLiensPerdus(derouleEcrit(deroule));
  return moments.length ? moments : null;
}

// Les colonnes de la migration 20261224 : si la base ne les a pas encore, une
// écriture qui n'y met rien repart sans elles. Ce qui s'y trouverait ne se perd
// jamais en silence : l'écriture est refusée, avec sa phrase.
const COLONNES_NEUVES = ['deroule', 'occasion', 'menu_type', 'menu_type_numero'];
async function ecrire(requete, contenu) {
  const reponse = await requete(contenu);
  if (String(reponse.error?.code) !== 'PGRST204') return reponse;
  const neuves = COLONNES_NEUVES.filter((c) => c in contenu);
  if (!neuves.length || neuves.some((c) => contenu[c] !== null)) return reponse;
  return requete(Object.fromEntries(Object.entries(contenu).filter(([c]) => !COLONNES_NEUVES.includes(c))));
}

const entierOuNull = (v) => {
  if (v === '' || v == null) return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

// Ce qu'un devis accepté écrit dans son groupe (ecritureGroupeDepuisDevis) :
// seuls les champs présents partent. Prestataires et hébergés n'en sont pas.
function champsDevisVersDB(c = {}) {
  const db = {};
  if ('menuPersonnalise' in c) db.menu_personnalise = c.menuPersonnalise && typeof c.menuPersonnalise === 'object' ? c.menuPersonnalise : null;
  // Les trois ensemble : un menu d'un autre type resté derrière reviendrait.
  if ('menuNumero' in c) Object.assign(db, menuVersDB(c));
  if ('typeGroupe' in c && c.typeGroupe) db.type_groupe = c.typeGroupe;
  if ('nbPax' in c) db.nb_pax = Math.round(Number(c.nbPax) || 0);
  if ('nbEnfants' in c) db.nb_enfants = entierOuNull(c.nbEnfants);
  if ('nbVegetariens' in c) db.nb_vegetariens = entierOuNull(c.nbVegetariens);
  return db;
}

// Écriture venue d'un devis : une colonne absente (base pas encore migrée) ou
// une ligne que la RLS ne laisse pas modifier (zéro ligne, PGRST116) ont leur
// phrase ; le devis n'est alors pas accepté.
function messageErreurDevis(error) {
  if (String(error?.code) === 'PGRST204') {
    console.error('[useGroupes] erreur Supabase', error);
    return "La base n'accepte pas encore les menus ajustés : le groupe n'a pas été modifié.";
  }
  if (String(error?.code) === 'PGRST116' || String(error?.code) === '42501') {
    console.error('[useGroupes] erreur Supabase', error);
    return "Vous n'avez pas le droit de modifier les groupes.";
  }
  if (String(error?.code) === '23514') {
    console.error('[useGroupes] erreur Supabase', error);
    return 'Végétariens et enfants ne peuvent pas dépasser le nombre de convives du devis.';
  }
  return messageErreur(error);
}

function messageConvives(error) {
  console.error('[useGroupes] erreur Supabase', error);
  return 'Végétariens et enfants ne peuvent pas dépasser le nombre de convives.';
}

const plancherParDefaut = () =>
  isoDate(addDays(parseLocalDate(zurichToday()), -JOURS_PASSES_PAR_DEFAUT));

export function useGroupes(etablissementId) {
  const [groupes, setGroupes] = useState([]);
  const [status, setStatus] = useState(etablissementId ? 'loading' : 'ready');
  const [depuis, setDepuis] = useState(plancherParDefaut);
  // `depuis` : le plancher avec lequel la liste affichée a été lue (luDepuis).
  const [lecture, setLecture] = useState({ horsLigne: false, a: null, depuis: null });
  const reloadRef = useRef(null);
  // Dernière liste connue, lue de façon synchrone par l'affichage optimiste.
  const groupesRef = useRef(groupes);
  groupesRef.current = groupes;
  // Suppressions en vol, par id : un double tap ne part qu'une fois.
  const suppressionsEnCours = useRef(new Map());

  useEffect(() => {
    if (!etablissementId) {
      setGroupes([]);
      setStatus('ready');
      return undefined;
    }
    let mounted = true;
    let retryTimer = null;
    let retryDelay = RETRY_MIN_MS;
    let loadedOnce = false;

    const reload = async () => {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      const { data, error } = await lireLignesGroupes(etablissementId, depuis);
      if (!mounted) return;

      if (error) {
        if (RELATION_ABSENTE.has(error.code)) {
          // Rien à réessayer : la table n'apparaîtra pas toute seule.
          console.warn('[useGroupes] table absente, migration non appliquée');
          setGroupes([]);
          setStatus('absent');
          return;
        }
        console.error('[useGroupes] lecture', error);
        if (!loadedOnce) setStatus('error');
        retryTimer = setTimeout(reload, retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
        return;
      }

      loadedOnce = true;
      retryDelay = RETRY_MIN_MS;
      const enLigne = enLigneMaintenant();
      if (enLigne) noterLecture(etablissementId, TABLE);
      setLecture({ horsLigne: !enLigne, a: enLigne ? Date.now() : lireDerniereLecture(etablissementId, TABLE), depuis });
      setGroupes((data || []).map(mapGroupeFromDB));
      setStatus('ready');
    };

    reloadRef.current = reload;
    setStatus('loading');
    reload();

    // subscribeReload rejoue aussi la lecture au réveil de l'appareil.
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
  }, [etablissementId, depuis]);

  const reload = useCallback(() => reloadRef.current?.(), []);

  // Abaisse le plancher de lecture quand le calendrier remonte avant lui.
  const assurerDepuis = useCallback((dateISO) => {
    if (!dateISO) return;
    setDepuis((actuel) => (dateISO < actuel ? dateISO : actuel));
  }, []);

  const actions = useMemo(() => {
    const remplacer = (row) => {
      const g = mapGroupeFromDB(row);
      if (!g) return;
      setGroupes((liste) => {
        const sans = liste.filter((x) => x.id !== g.id);
        return [...sans, g].sort((a, b) =>
          a.dateEvenement.localeCompare(b.dateEvenement) || (a.heure || '').localeCompare(b.heure || ''));
      });
    };

    // `devis` : champs écrits par un devis accepté (champsDevisVersDB).
    // `groupe.id` : la clé posée par une demande de groupe. Recommencer une
    // création dont la réponse s'est perdue retrouve le groupe, sans en faire
    // un deuxième.
    async function creer(groupe, devis = null) {
      const { data, error } = await ecrire(
        (contenu) => supabase.from(TABLE).insert(contenu).select().single(),
        { ...(groupe.id ? { id: groupe.id } : {}), ...contenuVersDB(groupe), ...(devis ? champsDevisVersDB(devis) : {}), etablissement_id: etablissementId },
      );
      if (error && groupe.id && error.code === '23505') {
        const deja = await supabase.from(TABLE).select('*').eq('id', groupe.id).maybeSingle();
        if (deja.data) { remplacer(deja.data); return { data: mapGroupeFromDB(deja.data), error: null }; }
      }
      if (error) return { data: null, error: devis ? messageErreurDevis(error) : messageErreur(error) };
      remplacer(data);
      return { data: mapGroupeFromDB(data), error: null };
    }

    // `oublierMenuAjuste` : le menu change, le menu ajusté au devis part. Les
    // enfants et les végétariens partent avec le nombre, quand ils sont fournis :
    // la base les refuse dès qu'ils le dépassent, même le temps d'un envoi.
    async function modifier(id, groupe) {
      const { data, error } = await ecrire(
        (contenu) => supabase.from(TABLE).update(contenu).eq('id', id).select().single(),
        {
          ...contenuVersDB(groupe),
          ...('nbEnfants' in groupe ? { nb_enfants: entierOuNull(groupe.nbEnfants) } : {}),
          ...('nbVegetariens' in groupe ? { nb_vegetariens: entierOuNull(groupe.nbVegetariens) } : {}),
          ...(groupe.oublierMenuAjuste ? { menu_personnalise: null } : {}),
          ...('annule' in groupe ? { annule: Boolean(groupe.annule) } : {}),
        },
      );
      if (error) return { data: null, error: String(error.code) === '23514' && 'nbEnfants' in groupe ? messageConvives(error) : messageErreur(error) };
      remplacer(data);
      return { data: mapGroupeFromDB(data), error: null };
    }

    // Affichage optimiste : la case change de couleur sous le doigt, la base
    // confirme (et pose « lu par » / l'heure) dans la foulée.
    async function changerStatut(id, statut) {
      const avant = groupesRef.current.find((g) => g.id === id) || null;
      setGroupes((liste) => liste.map((g) => (g.id === id ? { ...g, statut } : g)));
      const { data, error } = await supabase
        .from(TABLE)
        .update({ statut })
        .eq('id', id)
        .select()
        .single();
      if (error) {
        if (avant) setGroupes((liste) => liste.map((g) => (g.id === id ? avant : g)));
        return { data: null, error: messageErreur(error) };
      }
      remplacer(data);
      return { data: mapGroupeFromDB(data), error: null };
    }

    // Des groupes que la liste ne porte plus (un report d'il y a six mois), dans
    // l'ordre demandé. Un groupe supprimé depuis manque à la liste.
    async function relire(ids) {
      const { data, error } = await supabase.from(TABLE).select('*').in('id', ids);
      if (error) return { data: null, error: messageErreur(error) };
      return { data: ids.map((id) => (data || []).find((r) => r.id === id)).filter(Boolean).map(mapGroupeFromDB), error: null };
    }

    async function annuler(id, annule = true) {
      const { data, error } = await supabase
        .from(TABLE)
        .update({ annule: !!annule })
        .eq('id', id)
        .select()
        .single();
      if (error) return { data: null, error: messageErreur(error) };
      remplacer(data);
      return { data: mapGroupeFromDB(data), error: null };
    }

    // Suppression DÉFINITIVE, réservée à un groupe déjà annulé : le filtre
    // annule = true fait que même un clic parti d'un écran périmé (groupe
    // rétabli entre-temps sur une autre tablette) ne peut pas effacer un
    // groupe actif. La base limite par ailleurs la suppression au patron et au
    // consultant (politique groupe_evenements_delete).
    //
    // Une suppression refusée par la RLS ne lève AUCUNE erreur : elle touche
    // simplement zéro ligne. On relit donc ce qui a été supprimé pour ne pas
    // annoncer une suppression qui n'a pas eu lieu.
    //
    // Un double tap (vu le 14.10 sur iPhone : deux DELETE à 6 ms d'écart)
    // envoyait deux requêtes : la première effaçait le groupe, la seconde ne
    // touchait plus rien et affichait « Suppression impossible » alors que le
    // groupe était bien supprimé. Une suppression déjà en cours pour cet id
    // est donc partagée, et zéro ligne sur un groupe qui n'existe plus compte
    // comme un succès.
    async function supprimer(id) {
      const enCours = suppressionsEnCours.current.get(id);
      if (enCours) return enCours;
      const promesse = supprimerUneFois(id);
      suppressionsEnCours.current.set(id, promesse);
      try {
        return await promesse;
      } finally {
        suppressionsEnCours.current.delete(id);
      }
    }

    async function supprimerUneFois(id) {
      const { data, error } = await supabase
        .from(TABLE)
        .delete()
        .eq('id', id)
        .eq('annule', true)
        .select('id');
      if (error) return { error: messageErreur(error) };
      if (!data || !data.length) {
        const { data: reste, error: errLecture } = await supabase
          .from(TABLE)
          .select('id')
          .eq('id', id)
          .maybeSingle();
        if (errLecture || reste) {
          return { error: "Suppression impossible : ce groupe n'est plus annulé, a déjà été supprimé, ou votre rôle ne le permet pas." };
        }
      }
      setGroupes((liste) => liste.filter((g) => g.id !== id));
      return { error: null };
    }

    // Choix du client, nombre de végétariens et d'enfants : écriture ciblée,
    // sans toucher au reste du groupe. Le déclencheur repasse le groupe en
    // rouge : ce que la cuisine produit a changé.
    async function enregistrerChoix(id, { choix, nbVegetariens, nbEnfants }) {
      const { data, error } = await supabase
        .from(TABLE)
        .update({
          choix: choix && typeof choix === 'object' ? choix : {},
          nb_vegetariens: entierOuNull(nbVegetariens),
          nb_enfants: entierOuNull(nbEnfants),
        })
        .eq('id', id)
        .select()
        .single();
      if (error) {
        return { data: null, error: String(error.code) === '23514' ? messageConvives(error) : messageErreur(error) };
      }
      remplacer(data);
      return { data: mapGroupeFromDB(data), error: null };
    }

    // Devis accepté relié à un groupe existant : écriture ciblée des champs
    // que le devis change (menu ajusté, menu, convives), sans rien d'autre.
    async function appliquerDevis(id, champs) {
      const db = champsDevisVersDB(champs);
      if (!Object.keys(db).length) return { data: groupesRef.current.find((g) => g.id === id) || null, error: null };
      const { data, error } = await ecrire((contenu) => supabase.from(TABLE).update(contenu).eq('id', id).select().single(), db);
      if (error) return { data: null, error: messageErreurDevis(error) };
      remplacer(data);
      return { data: mapGroupeFromDB(data), error: null };
    }

    // « Revenir au menu modèle » : le menu ajusté au devis part, le groupe
    // repasse au menu modèle de son numéro.
    async function revenirAuModele(id) {
      const { data, error } = await supabase.from(TABLE).update({ menu_personnalise: null }).eq('id', id).select().single();
      if (error) return { data: null, error: messageErreurDevis(error) };
      remplacer(data);
      return { data: mapGroupeFromDB(data), error: null };
    }

    return { creer, modifier, relire, changerStatut, annuler, supprimer, enregistrerChoix, appliquerDevis, revenirAuModele };
  }, [etablissementId]);

  // luDepuis : premier jour que la liste couvre vraiment. Un écran qui
  // additionne sur une période (synthèse des plats) attend qu'il atteigne le
  // début de sa période : entre l'appel d'assurerDepuis et la relecture,
  // `groupes` porte encore l'ancienne fenêtre.
  return {
    groupes, status, reload, assurerDepuis, luDepuis: lecture.depuis,
    luHorsLigne: lecture.horsLigne, derniereLecture: lecture.a, ...actions,
  };
}
