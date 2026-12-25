import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';
import { getDemoData } from '../../data/demoData.js';
import { toutesLesPages } from '../../utils/lirePages.js';
import { phraseBase, phraseHotel } from '../../utils/messagesBase.js';
import { userDisplay } from '../../utils/userDisplay.js';
import { zurichAjouterJours, zurichDateHeure, zurichMinuitIso } from '../../utils/zurichTime.js';
import { ageAu, classeTaxe, statsPeriode } from './serieHotel.js';
import { pensionComprend, sejourMange } from './pension.js';
import { mapVigilance, mapVigilanceLecture } from '../../components/vigilance/vigilances.js';
import { cheminPhotoControle, mapControle, mapControleJournal } from '../etages/controles.js';
import { HEIC_EXTENSIONS, convertHeicToJpeg, getExtension, maybeCompress } from '../consultant-tools/photoProcessing.js';

// ─────────────────────────────────────────────────────────────────────────────
// Données de la branche Hôtel (migration 20261028_hotel_h0) : chambres, séjours
// et journal des statuts de ménage. Partagées par Hébergement, Étages et la
// carte « Aujourd'hui à l'hôtel » du tableau de bord.
//
// Un seul hook générique, useTableHotel, même contrat que useSpaTable :
//   'loading' aucune lecture n'a encore abouti
//   'ready'   données fiables (la liste peut être vide pour de vrai)
//   'error'   la première lecture a échoué
//   'absent'  la table n'existe pas (migration non appliquée)
// Une lecture en échec ne vide jamais la liste affichée.
//
// Nuitées en dates civiles (YYYY-MM-DD, comparables en texte) ; « aujourd'hui »
// est la date de Zurich (zurichToday), jamais celle du navigateur. Le jour du
// départ est un jour d'arrivée possible : deux séjours se gênent quand
// a.arrivee < b.depart et b.arrivee < a.depart, règle identique au déclencheur
// sejours_sans_chevauchement.
// ─────────────────────────────────────────────────────────────────────────────

export const STATUTS_MENAGE = [
  { id: 'a_faire', label: 'À faire', ton: 'warning' },
  { id: 'en_cours', label: 'En cours', ton: 'info' },
  { id: 'propre', label: 'Propre', ton: 'success' },
  { id: 'inspectee', label: 'Inspectée', ton: 'success' },
  { id: 'hors_service', label: 'Hors service', ton: 'danger' },
];

export const STATUTS_SEJOUR = [
  { id: 'prevu', label: 'Prévu', ton: 'info' },
  { id: 'en_maison', label: 'En maison', ton: 'success' },
  { id: 'parti', label: 'Parti', ton: 'neutre' },
  { id: 'annule', label: 'Annulé', ton: 'neutre' },
  { id: 'no_show', label: 'No-show', ton: 'danger' },
];

export const PENSIONS = [
  { id: 'aucune', label: 'Sans pension' },
  { id: 'petit_dejeuner', label: 'Petit-déjeuner' },
  { id: 'demi', label: 'Demi-pension' },
  { id: 'complete', label: 'Pension complète' },
  { id: 'all_inclusive', label: 'All inclusive' },
];

export const libelleDe = (liste, id) => liste.find((x) => x.id === id)?.label || id || '';
export const tonDe = (liste, id) => liste.find((x) => x.id === id)?.ton || 'neutre';

// Un séjour qui occupe (ou occupera) sa chambre.
export const sejourOccupe = (s) => s.statut === 'prevu' || s.statut === 'en_maison';
export const nuiteesCommunes = (a, b) => a.arrivee < b.depart && b.arrivee < a.depart;
export const personnes = (s) => (s.nbAdultes || 0) + (s.nbEnfants || 0);

// Le séjour qui empêche `candidat` de prendre sa chambre, ou null. Même règle
// que le déclencheur : la base refuse ce que l'écran laisse passer, et l'écran
// prévient avant d'envoyer.
export function sejourEnConflit(sejours, candidat) {
  if (!candidat.chambreId || !sejourOccupe(candidat)) return null;
  return sejours.find((s) => s.id !== candidat.id && s.chambreId === candidat.chambreId
    && sejourOccupe(s) && nuiteesCommunes(s, candidat)) || null;
}

// Ordre des chambres : `ordre` puis numéro (101 avant 12 n'arrive pas : tri numérique).
export function trierChambres(chambres) {
  return [...chambres].sort((a, b) => (a.ordre - b.ordre)
    || String(a.numero).localeCompare(String(b.numero), 'fr', { numeric: true }));
}

export const arriveesDu = (sejours, jour) => sejours.filter((s) => s.arrivee === jour && sejourOccupe(s));
export const departsDu = (sejours, jour) => sejours.filter((s) => s.depart === jour && (s.statut === 'en_maison' || s.statut === 'parti'));
export const enMaison = (sejours) => sejours.filter((s) => s.statut === 'en_maison');
// Séjours prévus qui arrivent après `jour`, les plus proches d'abord.
export const aVenir = (sejours, jour) => sejours.filter((s) => s.statut === 'prevu' && s.arrivee > jour)
  .sort((a, b) => a.arrivee.localeCompare(b.arrivee) || a.nomHote.localeCompare(b.nomHote, 'fr'));

// Couverts du petit-déjeuner de demain : les séjours en maison qui ont une
// pension et dorment encore cette nuit (départ demain ou plus tard).
export function couvertsPetitDejeuner(sejours, jour) {
  const demain = zurichAjouterJours(jour, 1);
  return enMaison(sejours)
    .filter((s) => s.pension !== 'aucune' && s.depart >= demain)
    .reduce((n, s) => n + personnes(s), 0);
}

// Séjour occupant une chambre un jour donné (en maison ce jour, ou prévu
// aujourd'hui) : ce que l'écran Étages affiche sous le numéro.
export function sejourDeLaChambre(sejours, chambreId, jour) {
  const duJour = { arrivee: jour, depart: zurichAjouterJours(jour, 1), chambreId };
  return sejours.find((s) => s.chambreId === chambreId && sejourOccupe(s) && nuiteesCommunes(s, duJour)) || null;
}

// Équipe de l'établissement (DEMO_DATA.utilisateurs, hydraté à la connexion),
// pour attribuer une chambre : comptes actifs rattachés à l'établissement.
export function equipeDe(etabId) {
  const tous = getDemoData()?.utilisateurs || [];
  return tous
    .filter((u) => u && u.actif !== false && (!etabId || (u.etablissementIds || []).includes(etabId)))
    .map((u) => ({ id: u.id, nom: userDisplay(u.id).name }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

export const nomPersonne = (id) => (id ? userDisplay(id).name : '');

// « 2026-11-03 » devient « 03.11.2026 » (format suisse, sans fuseau).
export function dateCourte(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}.${m}.${y}` : iso;
}

// Horodatage UTC affiché à l'heure de Zurich : « 03.11.2026 14:05 ».
export function dateHeureZurich(iso) {
  if (!iso) return '';
  const { date, heure } = zurichDateHeure(iso);
  return `${date} ${heure}`;
}

// ── Mappers (snake_case en base, camelCase dans l'app) ───────────────────────
export function mapChambre(r) {
  return {
    id: r.id,
    numero: r.numero || '',
    etage: r.etage || '',
    categorie: r.categorie || '',
    capacite: Number(r.capacite) || 1,
    statutMenage: r.statut_menage || 'a_faire',
    horsServiceMotif: r.hors_service_motif || '',
    attribueeA: r.attribuee_a || null,
    notes: r.notes || '',
    ordre: Number(r.ordre) || 0,
    actif: r.actif !== false,
    updatedAt: r.updated_at || null,
    // Refonte Hôtel, migration H11a : lues quand la colonne existe. Avant
    // elle, hors service se lit dans l'ancien statut de ménage.
    batiment: r.batiment || '',
    secteur: r.secteur || '',
    surfaceM2: r.surface_m2 == null ? null : Number(r.surface_m2),
    lits: r.lits == null ? null : Number(r.lits),
    accessible: r.accessible === true,
    horsService: r.hors_service == null ? r.statut_menage === 'hors_service' : r.hors_service === true,
    horsServiceJusquAu: r.hors_service_jusqu_au || null,
    horsServiceOrdreId: r.hors_service_ordre_id || null,
    nePasDerangerDepuis: r.ne_pas_deranger_depuis || null,
    nePasDerangerJusquA: r.ne_pas_deranger_jusqu_a || null,
  };
}

export function mapSejour(r) {
  return {
    id: r.id,
    chambreId: r.chambre_id || null,
    clientId: r.client_id || null,
    hoteId: r.hote_id || null,
    tarifId: r.tarif_id || null,
    forfaitId: r.forfait_id || null,
    identifiant: r.identifiant || '',
    prixNuit: r.prix_nuit == null ? null : Number(r.prix_nuit),
    nomHote: r.nom_hote || '',
    nbAdultes: Number(r.nb_adultes) || 0,
    nbEnfants: Number(r.nb_enfants) || 0,
    arrivee: r.arrivee || '',
    depart: r.depart || '',
    statut: r.statut || 'prevu',
    pension: r.pension || 'aucune',
    origine: r.origine || '',
    demandesSpeciales: r.demandes_speciales || '',
    notes: r.notes || '',
    // Lot 4 de la refonte : NULL = pas encore demandé ; aucune, declarees, refus.
    // undefined : colonne absente (base d'avant le lot 1), rien n'est bloqué.
    allergiesEtat: r.allergies_etat === undefined ? undefined : (r.allergies_etat || null),
    createdBy: r.created_by || null,
    createdAt: r.created_at || null,
  };
}

export function mapJournal(r) {
  return {
    id: r.id,
    chambreId: r.chambre_id,
    ancien: r.ancien || null,
    nouveau: r.nouveau,
    par: r.par || null,
    at: r.at,
  };
}

// ── Erreurs ──────────────────────────────────────────────────────────────────
const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const RETRY_MIN_MS = 4000;
const RETRY_MAX_MS = 30000;

const MESSAGES_ERREUR = {
  '23505': 'Ce numéro de chambre existe déjà dans cet établissement.',
  '23514': 'Vérifiez les dates, la capacité de la chambre et le nombre de personnes.',
  '23503': 'Élément introuvable. Vérifiez si la chambre ou la fiche client appartient à un autre établissement.',
  '42501': 'Vous n’avez pas les droits pour cette action.',
};

export function messageErreur(error) {
  if (!error) return null;
  console.error('[hotel] erreur Supabase', error);
  if (RELATION_ABSENTE.has(error.code)) return 'Le socle hôtel n’est pas encore activé sur la base de données.';
  // Déclencheur anti-chevauchement : le message de la base dit quel séjour gêne.
  if (error.code === '23P01') return phraseBase(error.message) || String(error.message || '').replace(/^SEJOUR_CHEVAUCHEMENT:\s*/, 'Chambre déjà prise : ');
  // Fichier des hôtes : un e-mail actif par fiche (uq_hotes_email).
  if (error.code === '23505' && /uq_hotes_email/.test(error.message || '')) {
    return 'Une fiche hôte utilise déjà cet e-mail. Ouvrez-la ou laissez ce champ vide pour l’autre personne.';
  }
  // Lot H5 : bracelets, inscriptions, capacité, droits des forfaits.
  const msg = String(error.message || '');
  if (error.code === '23505' && /uq_sejours_identifiant_actif/.test(msg)) return 'Ce numéro de bracelet ou de carte est déjà porté par un autre séjour en cours.';
  if (error.code === '23505' && /uq_activite_inscriptions/.test(msg)) return 'Ce séjour est déjà inscrit à cette activité.';
  if (/^ACTIVITE_COMPLETE:/.test(msg)) return phraseBase(msg) || msg.replace(/^ACTIVITE_COMPLETE:\s*/, 'Activité complète : ') + '.';
  if (/^DROIT_EPUISE:/.test(msg)) return phraseBase(msg) || msg.replace(/^DROIT_EPUISE:\s*/, 'Droit épuisé : ') + '.';
  if (/^ACTIVITE_ANNULEE:/.test(msg)) return 'Cette activité est annulée.';
  if (/^SEJOUR_INACTIF:/.test(msg)) return 'Ce séjour est annulé ou terminé.';
  if (/^SEJOUR_AVEC_HISTORIQUE:/.test(msg)) return 'Ce séjour contient une note, un registre, des inscriptions ou des consommations. Vous pouvez l’annuler, mais sa suppression est bloquée.';
  if (/^INSCRIPTION_RESERVEE:/.test(msg)) return 'Pour déplacer une inscription, demandez ce droit à votre responsable.';
  if (/^DROIT_INCONNU:/.test(msg)) return 'Ce droit n’est pas dans le forfait du séjour.';
  // Lot H8 : ordres de travail, préventif ; verrou H7 des commandes portées sur la note.
  if (/^ORDRE_RESERVE:/.test(msg)) return phraseBase(msg) || msg.replace(/^ORDRE_RESERVE:\s*/, '').replace(/^./, (c) => c.toUpperCase()) + '.';
  if (/^COMMANDE_PORTEE:/.test(msg)) return 'Cette commande est déjà sur la note. Pour la corriger, demandez ce droit à votre responsable.';
  if (/^DATE_FUTURE:/.test(msg)) return 'La dernière fois ne peut pas être dans le futur.';
  if (/^(EQUIPEMENT|PLAN|ASSIGNE)_INCONNU:|^DEMANDE_INCONNUE:/.test(msg)) return 'Cet élément n’appartient pas à l’établissement.';
  // Lot 5 de la refonte (H13 et H14) : contrôles stricts, demandes vérifiées.
  const lot5 = messageLot5(msg);
  if (lot5) return lot5;
  // Lot 3 de la refonte : circuit des interventions de ménage (intervention_geste).
  if (/^INSPECTION_RESERVEE:/.test(msg)) return 'Pour valider ou faire reprendre une chambre, demandez ce droit à votre responsable.';
  if (/^ANNULATION_RESERVEE:/.test(msg)) return 'Annuler une intervention demande la gouvernance des étages.';
  if (/^ETAGES_RESERVE:/.test(msg)) return "Pour faire avancer le ménage, demandez ce droit à votre responsable.";
  if (/^MOTIF_REQUIS:/.test(msg)) return 'Un motif est demandé pour faire reprendre ou annuler.';
  if (/^INTERVENTION_INCONNUE:/.test(msg)) return "Cette intervention n’existe plus.";
  if (/^GESTE_HEURE_REFUSEE:/.test(msg)) return "L’heure de cette action n’a pas été acceptée. Vérifiez l’heure de votre appareil.";
  // Lot 4 de la refonte : vigilances, lectures confirmées, récapitulatif cuisine.
  if (/^VIGILANCE_ETABLISSEMENT:/.test(msg)) return "La personne, le séjour ou la chambre n’appartient pas à cet établissement.";
  if (/^VIGILANCE_FIXE:/.test(msg)) return "La personne et l’auteur d’une vigilance ne changent pas : levez-la et créez-en une autre.";
  if (/^VIGILANCE_CLOSE:/.test(msg)) return 'Cette vigilance est déjà levée ou expirée.';
  if (/^VIGILANCE_EXPIRATION:/.test(msg)) return 'Pour lever ce point de vigilance, indiquez le motif.';
  if (error.code === '23514' && /vigilances_levee/.test(msg)) return 'Pour lever ce point de vigilance, indiquez le motif.';
  if (error.code === '23505' && /uq_vigilance_lectures/.test(msg)) return 'Vous avez déjà confirmé la lecture de cette vigilance.';
  if (/^CUISINE_RECAP_RESERVE:/.test(msg)) return 'La cuisine, la salle, la réception et la direction peuvent consulter ce récapitulatif.';
  if (/^CUISINE_RECAP_JOUR:/.test(msg)) return "Retrouvez le récapitulatif depuis hier et jusqu’à deux semaines à l’avance.";
  if (error.code === '42501' && /CHAMBRE_FICHE_RESERVEE/.test(error.message || '')) {
    return 'Vous pouvez modifier la fiche de la chambre si vous avez le droit Hébergement.';
  }
  return phraseHotel(msg) || MESSAGES_ERREUR[String(error.code || '')] || 'Nous avons rencontré un problème technique. Vous pouvez réessayer ou contacter le support.';
}

// Codes levés par les contrôles (H13) et la vérification des demandes (H14).
// Un texte par code ; quand un code couvre deux cas, la fonction lit la suite
// du message de la base. MOTIF_REQUIS n'est pris ici que pour un contrôle :
// celui des interventions garde son texte.
const MESSAGES_LOT5 = {
  ASSIGNEE_INCONNU: "La personne choisie n’appartient pas à cet établissement.",
  CHECKLIST_FIGEE: 'Les points de ce contrôle ne changent plus.',
  CHECKLIST_INVALIDE: 'Chaque point de la checklist demande un libellé.',
  CONTROLE_BLOQUANT: 'Un contrôle bloque encore cette chambre. Faites-le valider avant de la dire prête.',
  CONTROLE_CIRCUIT: 'Un contrôle avance par ses boutons : Envoyer, Conforme ou Non conforme.',
  CONTROLE_CLOS: 'Ce contrôle est terminé. Il ne change plus.',
  CONTROLE_ETABLISSEMENT: "La chambre ou la procédure n’appartient pas à cet établissement.",
  CONTROLE_FIXE: "La chambre et la procédure d’un contrôle ne changent pas.",
  CONTROLE_INCONNU: "Ce contrôle n’existe plus.",
  CONTROLE_REGLAGE_RESERVE: 'Pour régler un contrôle, demandez ce droit à votre responsable.',
  CONTROLE_RELACHE: 'Blocage, double validation et photo obligatoire restent en place. Seule la direction peut accorder une dérogation.',
  CONTROLE_REPRISE: 'Refaites ce contrôle une fois la reprise du ménage terminée.',
  CONTROLE_RESERVE: "Pour remplir ce contrôle, demandez à votre responsable de vous le confier.",
  DECISION_INCONNUE: 'Ce geste est inconnu. Rechargez la page.',
  GESTE_INCONNU: 'Ce geste est inconnu. Rechargez la page.',
  DIRECTION_RESERVEE: 'Seule la direction peut effectuer cette action.',
  DOUBLE_VALIDATION: (m) => (/envoyez/i.test(m) ? "Envoyez d’abord le contrôle à la validation."
    : 'Une autre personne que celle qui a fait le contrôle doit le valider.'),
  MOTIF_REQUIS: (m) => (/contr[ôo]le|d[ée]rogation/i.test(m) ? 'Indiquez le motif de cette action.' : null),
  MOTIF_TROP_LONG: 'Le motif tient en 500 caractères au plus.',
  NOTE_REQUISE: (m) => (/dites/i.test(m) ? "Dites ce qui n’est pas conforme dans la note." : 'Une note est demandée quand un point est non conforme.'),
  NOTE_TROP_LONGUE: 'La note tient en 1000 caractères au plus.',
  PHOTO_CHEMIN: "Nous n’avons pas pu ranger la photo. Reprenez-la.",
  PHOTO_REQUISE: 'Ce contrôle demande une photo.',
  POINTS_SANS_REPONSE: 'Répondez à chaque point de la checklist.',
  POINT_CRITIQUE: 'Un point critique est non conforme : le contrôle ne peut pas être validé.',
  SANS_DOUBLE_VALIDATION: 'Vous pouvez valider ce contrôle directement.',
  VALIDATION_RESERVEE: "Pour valider ce contrôle, demandez ce droit à votre responsable.",
  VALIDEUR_INCONNU: "La personne qui valide n’appartient pas à cet établissement.",
  VALIDEUR_RESERVE: 'Pour désigner qui valide, demandez ce droit à votre responsable.',
  MENAGE_REGLAGE_RESERVE: 'Pour régler le contrôle après ménage, demandez ce droit à votre responsable.',
  VERIFICATION_FIGEE: 'Cette demande est finie : sa vérification ne change plus.',
  VERIFICATION_PAR_EXECUTANT: 'La vérification revient à une autre personne que celle qui a fait le travail.',
  VERIFICATION_RESERVEE: (m) => (/retirer/i.test(m) ? 'Pour retirer la vérification, demandez ce droit à votre responsable.'
    : "Vérifier cette demande revient à qui l’a créée ou à qui gère les Demandes."),
};
function messageLot5(msg) {
  const m = /^([A-Z_]+):\s*(.*)$/s.exec(msg);
  if (!m || !Object.prototype.hasOwnProperty.call(MESSAGES_LOT5, m[1])) return null;
  const v = MESSAGES_LOT5[m[1]];
  return typeof v === 'function' ? v(m[2]) : v;
}

// ── Lecture d'une table, en direct (realtime) ───────────────────────────────
export function useTableHotel(table, etabId, { map, filtres = [], cle = '', order = [], limit = 5000, actif = true, colonneId = 'id' } = {}) {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState(etabId && actif ? 'loading' : 'ready');
  const reloadRef = useRef(null);
  const mapRef = useRef(map);
  mapRef.current = map;
  const filtresRef = useRef(filtres);
  filtresRef.current = filtres;
  const orderRef = useRef(order);
  orderRef.current = order;

  useEffect(() => {
    if (!etabId || !actif) { setRows([]); setStatus('ready'); return undefined; }
    let mounted = true;
    let retryTimer = null;
    let retryDelay = RETRY_MIN_MS;
    let loadedOnce = false;

    const reload = async () => {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      // Par pages jusqu'à `limit` : le serveur ne rend jamais plus de 1000
      // lignes par réponse, une limite plus haute était tronquée en silence.
      // La clé de la ligne en dernier garde l'ordre stable d'une page à l'autre.
      const { data, error } = await toutesLesPages((de, a) => {
        let q = supabase.from(table).select('*').eq('etablissement_id', etabId);
        for (const [col, op, val] of filtresRef.current) q = q[op](col, val);
        for (const [col, asc] of orderRef.current) q = q.order(col, { ascending: asc !== false });
        if (!orderRef.current.some(([col]) => col === colonneId)) q = q.order(colonneId);
        return q.range(de, a);
      }, { max: limit });
      if (!mounted) return;
      if (error) {
        if (RELATION_ABSENTE.has(error.code)) { setRows([]); setStatus('absent'); return; }
        console.error(`[hotel] lecture ${table}`, error);
        if (!loadedOnce) setStatus('error');
        retryTimer = setTimeout(reload, retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
        return;
      }
      loadedOnce = true;
      retryDelay = RETRY_MIN_MS;
      setRows((data || []).map((r) => mapRef.current(r)));
      setStatus('ready');
    };

    reloadRef.current = reload;
    setStatus('loading');
    reload();
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload
      ? realtime.subscribeReload([table], () => { if (mounted) reload(); })
      : null;
    return () => {
      mounted = false;
      reloadRef.current = null;
      if (retryTimer) clearTimeout(retryTimer);
      if (unsub) unsub();
    };
  }, [table, etabId, cle, limit, actif, colonneId]);

  const reload = useCallback(() => reloadRef.current?.(), []);
  // Table réglée dans la page des réglages : un module resté monté la relit au
  // signal de changement, même sans temps réel (registreReglages, signaux).
  useReglageModifie(`table:${table}`, reload);

  const actions = useMemo(() => {
    const remplacer = (row) => {
      const m = mapRef.current(row);
      setRows((liste) => [...liste.filter((x) => x.id !== m.id), m]);
      return m;
    };
    return {
      async inserer(valeurs) {
        const { data, error } = await supabase.from(table)
          .insert({ ...valeurs, etablissement_id: etabId }).select().single();
        if (error) return { data: null, error: messageErreur(error) };
        return { data: remplacer(data), error: null };
      },
      // Lot 14 du panel : plusieurs lignes en une seule requête. En base, c'est
      // une seule instruction : tout est créé, ou rien.
      async insererPlusieurs(listeDeValeurs) {
        const liste = Array.isArray(listeDeValeurs) ? listeDeValeurs : [];
        if (!liste.length) return { data: [], error: null };
        const { data, error } = await supabase.from(table)
          .insert(liste.map((v) => ({ ...v, etablissement_id: etabId }))).select();
        if (error) return { data: null, error: messageErreur(error) };
        return { data: (data || []).map((row) => remplacer(row)), error: null };
      },
      async modifier(id, valeurs) {
        const { data, error } = await supabase.from(table).update(valeurs).eq(colonneId, id).select().single();
        if (error) return { data: null, error: messageErreur(error) };
        return { data: remplacer(data), error: null };
      },
      // Une suppression refusée par la RLS ne lève pas d'erreur : elle touche
      // zéro ligne. On relit ce qui a été supprimé avant de l'annoncer.
      async supprimer(id) {
        const { data, error } = await supabase.from(table).delete().eq(colonneId, id).select(colonneId);
        if (error) return { error: messageErreur(error) };
        if (!data || !data.length) return { error: 'Cet élément a disparu ou votre rôle ne permet pas de le supprimer.' };
        setRows((liste) => liste.filter((x) => x.id !== id));
        return { error: null };
      },
    };
  }, [table, etabId, colonneId]);

  return { rows, status, reload, ...actions };
}

export const useChambres = (etabId, options = {}) => useTableHotel('chambres', etabId, { map: mapChambre, order: [['ordre', true], ['numero', true]], ...options });
export const useSejours = (etabId, options = {}) => useTableHotel('sejours', etabId, { map: mapSejour, order: [['arrivee', true]], limit: 10000, ...options });
export const useJournalChambres = (etabId, options = {}) => useTableHotel('chambres_statut_journal', etabId, { map: mapJournal, order: [['at', false]], limit: 2000, ...options });

// ── Lot H1 : housekeeping complet ───────────────────────────────────────────
export const TYPES_LINGE = [
  { id: 'draps', label: 'Draps' },
  { id: 'serviettes', label: 'Serviettes' },
  { id: 'peignoirs', label: 'Peignoirs' },
  { id: 'tapis', label: 'Tapis de bain' },
  { id: 'autre', label: 'Autre' },
];
export const STATUTS_OBJET = [
  { id: 'trouve', label: 'Trouvé', ton: 'warning' },
  { id: 'rendu', label: 'Rendu', ton: 'success' },
  { id: 'jete', label: 'Jeté', ton: 'neutre' },
];

export function mapMinibar(r) {
  return { id: r.id, chambreId: r.chambre_id, sejourId: r.sejour_id || null, article: r.article || '', quantite: Number(r.quantite) || 1, note: r.note || '', par: r.par || null, createdAt: r.created_at || null };
}
export function mapObjet(r) {
  return {
    id: r.id, chambreId: r.chambre_id || null, sejourId: r.sejour_id || null, description: r.description || '', lieu: r.lieu || '',
    trouveLe: r.trouve_le || '', statut: r.statut || 'trouve', renduLe: r.rendu_le || null, renduA: r.rendu_a || '', note: r.note || '',
    par: r.par || null, createdAt: r.created_at || null,
  };
}
export function mapLinge(r) {
  return { id: r.id, chambreId: r.chambre_id || null, jour: r.jour || '', sens: r.sens || 'sale', type: r.type || 'autre', quantite: Number(r.quantite) || 1, note: r.note || '', par: r.par || null, createdAt: r.created_at || null };
}
export function mapTurndown(r) {
  return { id: r.id, chambreId: r.chambre_id, jour: r.jour || '', faitPar: r.fait_par || null, at: r.at || null };
}

export const useMinibar = (etabId, options = {}) => useTableHotel('chambres_minibar', etabId, { map: mapMinibar, order: [['created_at', false]], limit: 3000, ...options });
export const useObjetsTrouves = (etabId, options = {}) => useTableHotel('objets_trouves', etabId, { map: mapObjet, order: [['trouve_le', false]], limit: 2000, ...options });
export const useLinge = (etabId, options = {}) => useTableHotel('linge_mouvements', etabId, { map: mapLinge, order: [['created_at', false]], limit: 3000, ...options });
export const useTurndown = (etabId, options = {}) => useTableHotel('chambres_turndown', etabId, { map: mapTurndown, order: [['at', false]], limit: 2000, ...options });

// Totaux de linge d'un jour, par type et par sens.
export function totauxLinge(mouvements, jour) {
  const t = {};
  for (const m of mouvements) {
    if (m.jour !== jour) continue;
    const e = t[m.type] || (t[m.type] = { sale: 0, propre: 0 });
    e[m.sens] += m.quantite;
  }
  return t;
}

// ── Lot H2 : demandes interpôles ────────────────────────────────────────────
export const POLES = [
  { id: 'reception', label: 'Réception' },
  { id: 'etages', label: 'Étages' },
  { id: 'technique', label: 'Technique' },
  { id: 'cuisine', label: 'Cuisine' },
  { id: 'restaurant', label: 'Restaurant' },
  { id: 'spa', label: 'Spa' },
  { id: 'direction', label: 'Direction' },
];
export const PRIORITES = [
  { id: 'basse', label: 'Basse', ton: 'neutre' },
  { id: 'normale', label: 'Normale', ton: 'info' },
  { id: 'haute', label: 'Haute', ton: 'warning' },
  { id: 'urgente', label: 'Urgente', ton: 'danger' },
];
export const STATUTS_DEMANDE = [
  { id: 'ouverte', label: 'Ouverte', ton: 'warning' },
  { id: 'en_cours', label: 'En cours', ton: 'info' },
  { id: 'a_verifier', label: 'À vérifier', ton: 'info' },
  { id: 'faite', label: 'Faite', ton: 'success' },
  { id: 'annulee', label: 'Annulée', ton: 'neutre' },
];
export const ACTIONS_DEMANDE = { creee: 'Créée', statut: 'Statut', assignation: 'Attribuée à', escalade: 'Escalade', echeance: 'Échéance', pole: 'Pôle', acceptee: 'Acceptée par' };
// Lot 5 de la refonte (H14) : catégorie d'une demande (contrainte demandes_categorie_check).
export const CATEGORIES_DEMANDE = [
  { id: 'menage', label: 'Ménage' },
  { id: 'linge', label: 'Linge' },
  { id: 'minibar', label: 'Minibar' },
  { id: 'technique', label: 'Technique' },
  { id: 'room_service', label: 'Room service' },
  { id: 'information', label: 'Information' },
  { id: 'autre', label: 'Autre' },
];

// Pôle par défaut d'une personne, d'après son rôle : l'écran s'ouvre dessus.
export function poleDuRole(role) {
  if (role === 'receptionniste' || role === 'hote') return 'reception';
  if (role === 'gouvernante' || role === 'femme_de_chambre') return 'etages';
  if (role === 'technicien') return 'technique';
  if (role === 'cuisinier' || role === 'resp_cuisine') return 'cuisine';
  if (role === 'serveur') return 'restaurant';
  if (role === 'praticien_spa') return 'spa';
  return null;
}

// Pôle d'une personne pour les vigilances, miroir de pole_du_role() en base :
// le consultant et le patron lisent comme la direction.
export function poleVigilance(role) {
  if (role === 'consultant' || role === 'patron') return 'direction';
  return poleDuRole(role);
}

export const demandeOuverte = (d) => d.statut === 'ouverte' || d.statut === 'en_cours';
// H14 : une demande à vérifier n'est plus ouverte (le travail est fait),
// mais elle reste à traiter tant que personne ne l'a vérifiée.
export const demandeATraiter = (d) => demandeOuverte(d) || d.statut === 'a_verifier';
export const demandeEnRetard = (d, maintenantIso) => demandeOuverte(d) && !!d.echeance && d.echeance < maintenantIso;

export function mapDemande(r) {
  return {
    id: r.id, chambreId: r.chambre_id || null, sejourId: r.sejour_id || null, origine: r.origine || 'hote', pole: r.pole || 'reception',
    titre: r.titre || '', detail: r.detail || '', photoUrl: r.photo_url || null, priorite: r.priorite || 'normale',
    echeance: r.echeance || null, statut: r.statut || 'ouverte', escaladee: r.escaladee === true, escaladeeAt: r.escaladee_at || null,
    assigneeA: r.assignee_a || null, creePar: r.cree_par || null, faitePar: r.faite_par || null, faiteAt: r.faite_at || null,
    createdAt: r.created_at || null, updatedAt: r.updated_at || null,
    // Lot 17 : demande née du QR de la chambre (lue, jamais écrite par l'app).
    parQr: r.par_qr === true,
    // Lot 5 de la refonte (H14) : acceptation, catégorie, vérification.
    accepteePar: r.acceptee_par || null, accepteeAt: r.acceptee_at || null, categorie: r.categorie || null,
    verificationRequise: r.verification_requise === true, verifieePar: r.verifiee_par || null, verifieeAt: r.verifiee_at || null,
  };
}
export function mapDemandeJournal(r) {
  return { id: r.id, demandeId: r.demande_id, action: r.action, detail: r.detail || null, par: r.par || null, at: r.at };
}
export const useDemandes = (etabId, options = {}) => useTableHotel('demandes', etabId, { map: mapDemande, order: [['created_at', false]], limit: 5000, ...options });
export const useDemandesJournal = (etabId, options = {}) => useTableHotel('demandes_journal', etabId, { map: mapDemandeJournal, order: [['at', false]], limit: 5000, ...options });

// ── Lot H3 : fiche hôte unique ──────────────────────────────────────────────
export const LANGUES = [
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Allemand' },
  { id: 'it', label: 'Italien' },
  { id: 'en', label: 'Anglais' },
  { id: 'es', label: 'Espagnol' },
  { id: 'autre', label: 'Autre langue' },
];
export const nomHote = (h) => (h ? `${h.prenom || ''} ${h.nom || ''}`.trim() : '');
export function mapHote(r) {
  return {
    id: r.id, prenom: r.prenom || '', nom: r.nom || '', email: r.email || '', telephone: r.telephone || '', langue: r.langue || 'fr',
    dateNaissance: r.date_naissance || '', nationalite: r.nationalite || '', allergies: r.allergies || '', preferences: r.preferences || '',
    occasions: r.occasions || '', vip: r.vip === true, notes: r.notes || '', consentementMarketing: r.consentement_marketing === true,
    consentementAt: r.consentement_at || null, consentementSource: r.consentement_source || null, desinscritAt: r.desinscrit_at || null,
    resaClientId: r.resa_client_id || null, spaClientId: r.spa_client_id || null, archive: r.archive === true,
    createdBy: r.created_by || null, createdAt: r.created_at || null, updatedAt: r.updated_at || null,
  };
}
// Fiches des fichiers voisins (restaurant, spa), pour relier la même personne.
export const mapClientVoisin = (r) => ({ id: r.id, prenom: r.prenom || '', nom: r.nom || '', email: r.email || '', telephone: r.telephone || '', archive: r.archive === true });
export const useHotes = (etabId, options = {}) => useTableHotel('hotes', etabId, { map: mapHote, order: [['nom', true], ['prenom', true]], limit: 10000, ...options });
export const useResaClients = (etabId, options = {}) => useTableHotel('resa_clients', etabId, { map: mapClientVoisin, order: [['nom', true]], limit: 10000, ...options });
export const useSpaClients = (etabId, options = {}) => useTableHotel('spa_clients', etabId, { map: mapClientVoisin, order: [['nom', true]], limit: 10000, ...options });

// ── Lot H4 : tarifs, note de séjour, occupants et registre ─────────────────
export const TYPES_LIGNE = [
  { id: 'nuitee', label: 'Nuitée' },
  { id: 'pension', label: 'Pension' },
  { id: 'taxe_sejour', label: 'Taxe de séjour' },
  { id: 'taxe_hebergement', label: 'Taxe d\'hébergement' },
  { id: 'extra', label: 'Extra' },
  { id: 'remise', label: 'Remise' },
  { id: 'paiement', label: 'Encaissement' },
];
// Lignes que « Nuitées et taxes » recalcule ; les autres sont saisies à la main.
export const TYPES_AUTOMATIQUES = ['nuitee', 'pension', 'taxe_sejour', 'taxe_hebergement'];
export const PIECES_IDENTITE = [
  { id: '', label: 'Aucune' },
  { id: 'passeport', label: 'Passeport' },
  { id: 'carte_identite', label: 'Carte d\'identité' },
  { id: 'permis', label: 'Permis de séjour' },
  { id: 'autre', label: 'Autre pièce' },
];

export function mapReglages(r) {
  return {
    id: r.etablissement_id, etablissementId: r.etablissement_id, commune: r.commune || '',
    taxeSejourAdulte: Number(r.taxe_sejour_adulte) || 0, taxeSejourEnfant: Number(r.taxe_sejour_enfant) || 0,
    ageEnfantExonere: Number(r.age_enfant_exonere) || 0, ageEnfantReduit: Number(r.age_enfant_reduit) || 0,
    taxeHebergement: Number(r.taxe_hebergement) || 0, tvaTaux: r.tva_taux == null ? 3.8 : Number(r.tva_taux),
    numeroHesta: r.numero_hesta || '', mentionNote: r.mention_note || '', updatedAt: r.updated_at || null,
  };
}
export const REGLAGES_DEFAUT = { commune: '', taxeSejourAdulte: 0, taxeSejourEnfant: 0, ageEnfantExonere: 6, ageEnfantReduit: 16, taxeHebergement: 0, tvaTaux: 3.8, numeroHesta: '', mentionNote: '' };
export function mapTarif(r) {
  return {
    id: r.id, nom: r.nom || '', categorie: r.categorie || '', pension: r.pension || 'petit_dejeuner', prixNuit: Number(r.prix_nuit) || 0,
    personnesIncluses: Number(r.personnes_incluses) || 1, prixPersonneSup: Number(r.prix_personne_sup) || 0, prixEnfant: Number(r.prix_enfant) || 0,
    valableDu: r.valable_du || '', valableAu: r.valable_au || '', actif: r.actif !== false, ordre: Number(r.ordre) || 0,
  };
}
export function mapOccupant(r) {
  return {
    id: r.id, sejourId: r.sejour_id, hoteId: r.hote_id || null, prenom: r.prenom || '', nom: r.nom || '', dateNaissance: r.date_naissance || '',
    nationalite: r.nationalite || '', domicileAdresse: r.domicile_adresse || '', domicileLocalite: r.domicile_localite || '', domicilePays: r.domicile_pays || '',
    pieceType: r.piece_type || '', pieceNumero: r.piece_numero || '', arrivee: r.arrivee || '', depart: r.depart || '',
    exonereTaxe: r.exonere_taxe === true, exonereMotif: r.exonere_motif || '', createdBy: r.created_by || null, createdAt: r.created_at || null,
  };
}
export function mapLigne(r) {
  return {
    id: r.id, sejourId: r.sejour_id, jour: r.jour || '', type: r.type || 'extra', libelle: r.libelle || '', quantite: Number(r.quantite) || 0,
    prixUnitaire: Number(r.prix_unitaire) || 0, montant: Number(r.montant) || 0, tvaTaux: r.tva_taux == null ? null : Number(r.tva_taux),
    note: r.note || '', createdBy: r.created_by || null, createdAt: r.created_at || null,
    // Lot 05 du panel : la source d'une ligne écrite hors de la note (caisse_ticket, caisse_annulation).
    origine: r.origine || null, origineId: r.origine_id || null,
  };
}
export const useTarifs = (etabId, options = {}) => useTableHotel('tarifs', etabId, { map: mapTarif, order: [['ordre', true], ['nom', true]], limit: 500, ...options });
// Une ligne par établissement, sans colonne id : la clé est etablissement_id.
export const useReglagesHotel = (etabId, options = {}) => useTableHotel('hotel_reglages', etabId, { map: mapReglages, limit: 1, colonneId: 'etablissement_id', ...options });
export const useOccupants = (etabId, options = {}) => useTableHotel('sejour_occupants', etabId, { map: mapOccupant, order: [['arrivee', true], ['nom', true]], limit: 20000, ...options });
export const useLignesSejour = (etabId, options = {}) => useTableHotel('sejour_lignes', etabId, { map: mapLigne, order: [['jour', true], ['created_at', true]], limit: 50000, ...options });

export const nuitsDe = (s) => Math.max(0, Math.round((Date.parse(`${s.depart}T12:00:00`) - Date.parse(`${s.arrivee}T12:00:00`)) / 86400000));
// Montant en francs : « 1'234.50 ».
export function chf(n) {
  const v = Number(n) || 0;
  const [ent, dec] = Math.abs(v).toFixed(2).split('.');
  return `${v < 0 ? '-' : ''}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, '\'')}.${dec}`;
}
// Âge révolu : rangé dans serieHotel.js (lot 13 du panel), réexporté ici.
export { ageAu };
// Tarifs utilisables pour un séjour : actifs, de la catégorie de la chambre
// (ou sans catégorie), valables le jour d'arrivée.
export function tarifsApplicables(tarifs, sejour, chambre) {
  return tarifs.filter((t) => (t.actif || t.id === sejour?.tarifId)
    && (!t.categorie || !chambre?.categorie || t.categorie === chambre.categorie)
    && (!t.valableDu || !sejour?.arrivee || t.valableDu <= sejour.arrivee)
    && (!t.valableAu || !sejour?.arrivee || t.valableAu >= sejour.arrivee));
}
export const prixNuitDe = (sejour, tarif) => (sejour?.prixNuit != null ? sejour.prixNuit : tarif ? tarif.prixNuit : null);

// Lignes automatiques d'un séjour : une nuitée par nuit au prix convenu (ou du
// tarif), le supplément des personnes au-delà des personnes incluses, les
// enfants, puis les taxes par personne et par nuit. Les occupants enregistrés
// font foi pour les taxes (âge, exonération) ; sans occupants, les nombres du
// séjour (enfants au tarif enfant). Sans tarif ni prix convenu, aucune nuitée.
export function lignesAutomatiques(sejour, tarif, reglages, occupants = []) {
  const nuits = nuitsDe(sejour);
  const lignes = [];
  if (!nuits) return lignes;
  const prix = prixNuitDe(sejour, tarif);
  const r = reglages || REGLAGES_DEFAUT;
  const tva = r.tvaTaux;
  if (prix != null) {
    lignes.push({ jour: sejour.arrivee, type: 'nuitee', libelle: `Nuitée${tarif ? `, ${tarif.nom}` : ''}`, quantite: nuits, prix_unitaire: prix, tva_taux: tva });
    const incluses = tarif ? tarif.personnesIncluses : 2;
    const adultesSup = Math.max(0, (sejour.nbAdultes || 0) - incluses);
    if (tarif && adultesSup > 0 && tarif.prixPersonneSup > 0) {
      lignes.push({ jour: sejour.arrivee, type: 'nuitee', libelle: 'Personne supplémentaire', quantite: nuits * adultesSup, prix_unitaire: tarif.prixPersonneSup, tva_taux: tva });
    }
    if (tarif && (sejour.nbEnfants || 0) > 0 && tarif.prixEnfant > 0) {
      lignes.push({ jour: sejour.arrivee, type: 'nuitee', libelle: 'Enfant', quantite: nuits * sejour.nbEnfants, prix_unitaire: tarif.prixEnfant, tva_taux: tva });
    }
  }
  const mesOccupants = occupants.filter((o) => o.sejourId === sejour.id);
  let adultes = 0;
  let enfants = 0;
  if (mesOccupants.length) {
    for (const o of mesOccupants) {
      const classe = classeTaxe(o, sejour.arrivee, r);
      if (classe === 'enfant') enfants += 1;
      else if (classe === 'adulte') adultes += 1;
    }
  } else {
    adultes = sejour.nbAdultes || 0;
    enfants = sejour.nbEnfants || 0;
  }
  if (r.taxeSejourAdulte > 0 && adultes > 0) lignes.push({ jour: sejour.arrivee, type: 'taxe_sejour', libelle: 'Taxe de séjour, adulte', quantite: nuits * adultes, prix_unitaire: r.taxeSejourAdulte, tva_taux: null });
  if (r.taxeSejourEnfant > 0 && enfants > 0) lignes.push({ jour: sejour.arrivee, type: 'taxe_sejour', libelle: 'Taxe de séjour, enfant', quantite: nuits * enfants, prix_unitaire: r.taxeSejourEnfant, tva_taux: null });
  const assujettis = adultes + enfants;
  if (r.taxeHebergement > 0 && assujettis > 0) lignes.push({ jour: sejour.arrivee, type: 'taxe_hebergement', libelle: 'Taxe d\'hébergement', quantite: nuits * assujettis, prix_unitaire: r.taxeHebergement, tva_taux: null });
  return lignes;
}

// Totaux d'une note : total dû (hors encaissements), encaissé, solde, TVA incluse.
export function totauxNote(lignes) {
  let total = 0;
  let encaisse = 0;
  let tva = 0;
  for (const l of lignes) {
    if (l.type === 'paiement') encaisse += -l.montant;
    else {
      total += l.montant;
      if (l.tvaTaux) tva += l.montant - l.montant / (1 + l.tvaTaux / 100);
    }
  }
  const arrondi = (x) => Math.round(x * 100) / 100;
  return { total: arrondi(total), encaisse: arrondi(encaisse), solde: arrondi(total - encaisse), tva: arrondi(tva) };
}

// ── Registre et statistiques d'un mois (YYYY-MM) ────────────────────────────
export const premierDuMois = (mois) => `${mois}-01`;
export function finDuMois(mois) {
  const [y, m] = mois.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
export const joursDuMois = (mois) => Number(finDuMois(mois).slice(8, 10));
// Nuits d'un intervalle [arrivee, depart) qui tombent dans le mois.
export function nuitsDansLeMois(arrivee, depart, mois) {
  const debut = premierDuMois(mois);
  const fin = zurichAjouterJours(finDuMois(mois), 1);
  const a = arrivee > debut ? arrivee : debut;
  const d = depart < fin ? depart : fin;
  return d > a ? nuitsDe({ arrivee: a, depart: d }) : 0;
}
const sejourCompte = (s) => s.statut === 'en_maison' || s.statut === 'parti';

// Chiffres du mois : nuitées chambres (séjours en maison ou partis), nuitées
// personnes (occupants, sinon personnes du séjour), arrivées, taux d'occupation
// (nuitées chambres sur chambres actives fois jours), durée moyenne, prix
// moyen par nuitée vendue (lignes nuitée du mois), taxes du mois, et la
// répartition HESTA par pays de domicile. Le calcul vit dans serieHotel.js
// (statsPeriode, testé sous Node, partagé avec le module Statistiques) ; le
// registre affiche 0 là où un quotient n'a pas de dénominateur.
export function statsMois({ sejours, chambres, occupants, lignes, mois }) {
  const s = statsPeriode({ sejours, chambres, occupants, lignes, debut: premierDuMois(mois), fin: finDuMois(mois) });
  return {
    nuiteesChambres: s.nuiteesChambres, nuiteesPersonnes: s.nuiteesPersonnes, arrivees: s.arrivees, arriveesPersonnes: s.arriveesPersonnes,
    tauxOccupation: s.tauxOccupation ?? 0, chambresActives: s.chambresActives,
    dureeMoyenne: s.dureeMoyenne ?? 0, prixMoyen: s.prixMoyen ?? 0, caNuitees: s.caNuitees,
    taxes: s.taxes, parPays: s.parPays,
  };
}

// Registre des nuitées du mois : une ligne par personne hébergée dont le
// séjour touche le mois (LHR, RS 935.1 : le registre se tient par personne).
export function registreDuMois({ sejours, occupants, chambres, mois }) {
  const debut = premierDuMois(mois);
  const fin = finDuMois(mois);
  const parId = new Map(sejours.map((s) => [s.id, s]));
  const numero = (id) => chambres.find((c) => c.id === id)?.numero || '';
  return occupants
    .filter((o) => { const s = parId.get(o.sejourId); return s && sejourCompte(s) && o.arrivee <= fin && o.depart > debut; })
    .map((o) => ({ ...o, chambre: numero(parId.get(o.sejourId)?.chambreId), nomSejour: parId.get(o.sejourId)?.nomHote || '' }))
    .sort((a, b) => a.arrivee.localeCompare(b.arrivee) || a.nom.localeCompare(b.nom, 'fr'));
}

// CSV à points-virgules (Excel suisse), guillemets doublés, BOM pour les accents.
// Une cellule qui commence par =, +, -, @, tabulation ou retour chariot est
// précédée d'une apostrophe : un tableur ne l'exécute pas comme une formule.
export function versCsv(entetes, lignes) {
  const cellule = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\n']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${[entetes, ...lignes].map((l) => l.map(cellule).join(';')).join('\r\n')}`;
}
export function telechargerTexte(nomFichier, contenu, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([contenu], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomFichier;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Lot H5 : forfaits, activités, inscriptions, consommations ──────────────
export const CATEGORIES_DROIT = [
  { id: 'restauration', label: 'Restauration' },
  { id: 'boissons', label: 'Boissons' },
  { id: 'spa', label: 'Spa' },
  { id: 'activites', label: 'Activités' },
  { id: 'autre', label: 'Autre' },
];
export const STATUTS_INSCRIPTION = [
  { id: 'inscrit', label: 'Inscrit', ton: 'info' },
  { id: 'present', label: 'Présent', ton: 'success' },
  { id: 'annule', label: 'Annulé', ton: 'neutre' },
];

export function mapForfait(r) {
  return { id: r.id, nom: r.nom || '', description: r.description || '', prixParNuit: Number(r.prix_par_nuit) || 0, actif: r.actif !== false, ordre: Number(r.ordre) || 0 };
}
export function mapDroit(r) {
  return {
    id: r.id, forfaitId: r.forfait_id, libelle: r.libelle || '', categorie: r.categorie || 'autre',
    quantiteParSejour: r.quantite_par_sejour == null ? null : Number(r.quantite_par_sejour),
    quantiteParJour: r.quantite_par_jour == null ? null : Number(r.quantite_par_jour), ordre: Number(r.ordre) || 0,
  };
}
export function mapActivite(r) {
  return {
    id: r.id, titre: r.titre || '', description: r.description || '', lieu: r.lieu || '', debut: r.debut, fin: r.fin,
    places: r.places == null ? null : Number(r.places), prix: Number(r.prix) || 0, inclusForfait: r.inclus_forfait !== false,
    responsable: r.responsable || null, annulee: r.annulee === true, createdBy: r.created_by || null, createdAt: r.created_at || null,
  };
}
export function mapInscription(r) {
  return { id: r.id, activiteId: r.activite_id, sejourId: r.sejour_id, nbPersonnes: Number(r.nb_personnes) || 1, statut: r.statut || 'inscrit', note: r.note || '', createdBy: r.created_by || null, createdAt: r.created_at || null };
}
export function mapConsommation(r) {
  return { id: r.id, sejourId: r.sejour_id, droitId: r.droit_id || null, libelle: r.libelle || '', quantite: Number(r.quantite) || 1, jour: r.jour || '', lieu: r.lieu || '', at: r.at || null, par: r.par || null };
}
export const useForfaits = (etabId, options = {}) => useTableHotel('forfaits', etabId, { map: mapForfait, order: [['ordre', true], ['nom', true]], limit: 200, ...options });
export const useForfaitDroits = (etabId, options = {}) => useTableHotel('forfait_droits', etabId, { map: mapDroit, order: [['ordre', true], ['libelle', true]], limit: 2000, ...options });
export const useActivites = (etabId, options = {}) => useTableHotel('activites', etabId, { map: mapActivite, order: [['debut', true]], limit: 5000, ...options });
export const useInscriptions = (etabId, options = {}) => useTableHotel('activite_inscriptions', etabId, { map: mapInscription, order: [['created_at', true]], limit: 20000, ...options });
export const useConsommations = (etabId, options = {}) => useTableHotel('consommations', etabId, { map: mapConsommation, order: [['at', false]], limit: 20000, ...options });

// Jour de Zurich (YYYY-MM-DD) d'un horodatage, et heure « 07:00 ».
export function jourZurich(iso) {
  if (!iso) return '';
  const { date } = zurichDateHeure(iso);
  const [d, m, y] = date.split('.');
  return `${y}-${m}-${d}`;
}
export const heureZurich = (iso) => (iso ? zurichDateHeure(iso).heure : '');
// Lot 6b : une échéance proche se lit en mots, sans l'année : « aujourd'hui »,
// « demain » ou « hier », puis l'heure ; sinon « 24.11 15:00 ».
// Rend { jour: texte à traduire ou null, date: texte brut ou null, heure }.
export function quandLisible(iso, aujourdhui) {
  if (!iso) return null;
  const { jour, date, heure } = zurichDateHeure(iso);
  if (jour === aujourdhui) return { jour: 'aujourd\'hui', date: null, heure };
  if (jour === zurichAjouterJours(aujourdhui, 1)) return { jour: 'demain', date: null, heure };
  if (jour === zurichAjouterJours(aujourdhui, -1)) return { jour: 'hier', date: null, heure };
  return { jour: null, date: date.slice(0, 5), heure };
}
// Horodatage ISO d'un jour de Zurich à une heure donnée (« 07:00 »).
export function isoZurich(jour, heure) {
  const [hh, mm] = String(heure || '00:00').split(':').map(Number);
  return new Date(Date.parse(zurichMinuitIso(jour)) + ((hh || 0) * 60 + (mm || 0)) * 60000).toISOString();
}
export const activitesDuJour = (activites, jour) => activites.filter((a) => jourZurich(a.debut) === jour);
export const inscriptionsActives = (inscriptions, activiteId) => inscriptions.filter((i) => i.activiteId === activiteId && i.statut !== 'annule');
export function placesPrises(activite, inscriptions) {
  return inscriptionsActives(inscriptions, activite.id).reduce((n, i) => n + i.nbPersonnes, 0);
}
export function placesRestantes(activite, inscriptions) {
  if (activite.places == null) return null;
  return Math.max(0, activite.places - placesPrises(activite, inscriptions));
}
export const sejoursActifs = (sejours) => sejours.filter((s) => s.statut === 'prevu' || s.statut === 'en_maison');
// Séjour trouvé par son bracelet (exact, sans casse) ou par un bout de nom.
export function trouverSejour(sejours, texte) {
  const t = String(texte || '').trim().toLowerCase();
  if (!t) return [];
  const actifs = sejoursActifs(sejours);
  const parBracelet = actifs.filter((s) => (s.identifiant || '').trim().toLowerCase() === t);
  if (parBracelet.length) return parBracelet;
  return actifs.filter((s) => s.nomHote.toLowerCase().includes(t) || (s.identifiant || '').toLowerCase().includes(t));
}
// État des droits d'un séjour : consommé sur le séjour, consommé le jour, et
// ce qui reste (null = sans limite). Un droit est épuisé quand l'une des
// deux limites est atteinte.
export function droitsRestants(droits, consommations, sejour, jour) {
  const miennes = consommations.filter((c) => c.sejourId === sejour.id);
  return droits.filter((d) => d.forfaitId === sejour.forfaitId).map((d) => {
    const surSejour = miennes.filter((c) => c.droitId === d.id).reduce((n, c) => n + c.quantite, 0);
    const surJour = miennes.filter((c) => c.droitId === d.id && c.jour === jour).reduce((n, c) => n + c.quantite, 0);
    const resteSejour = d.quantiteParSejour == null ? null : Math.max(0, d.quantiteParSejour - surSejour);
    const resteJour = d.quantiteParJour == null ? null : Math.max(0, d.quantiteParJour - surJour);
    return { droit: d, surSejour, surJour, resteSejour, resteJour, epuise: resteSejour === 0 || resteJour === 0 };
  });
}

// ── Lot H6 : passations, canaux, tâches récurrentes ────────────────────────
export const SERVICES_PASSATION = [
  { id: 'matin', label: 'Matin' },
  { id: 'apres_midi', label: 'Après-midi' },
  { id: 'soir', label: 'Soir' },
  { id: 'nuit', label: 'Nuit' },
];
export const RECURRENCES = [
  { id: 'quotidien', label: 'Chaque jour' },
  { id: 'hebdomadaire', label: 'Chaque semaine' },
  { id: 'mensuel', label: 'Chaque mois' },
];
export const JOURS_SEMAINE = [
  { id: 1, label: 'Lundi' }, { id: 2, label: 'Mardi' }, { id: 3, label: 'Mercredi' }, { id: 4, label: 'Jeudi' },
  { id: 5, label: 'Vendredi' }, { id: 6, label: 'Samedi' }, { id: 7, label: 'Dimanche' },
];
export const CANAL_TOUS = { id: 'tous', label: 'Toute l\'équipe' };

export function mapPassation(r) {
  return { id: r.id, pole: r.pole || 'reception', jour: r.jour || '', service: r.service || 'matin', contenu: r.contenu || '', important: r.important === true, createdBy: r.created_by || null, createdAt: r.created_at || null, updatedAt: r.updated_at || null };
}
export const mapLecture = (r) => ({ id: r.id, passationId: r.passation_id, userId: r.user_id, at: r.at || null });
export function mapMessageCanal(r) {
  return { id: r.id, canal: r.canal || 'tous', contenu: r.contenu || '', mentions: Array.isArray(r.mentions) ? r.mentions : [], createdBy: r.created_by || null, createdAt: r.created_at || null };
}
export function mapTacheRecurrente(r) {
  return {
    id: r.id, pole: r.pole || 'reception', titre: r.titre || '', detail: r.detail || '', recurrence: r.recurrence || 'quotidien',
    jourSemaine: r.jour_semaine == null ? null : Number(r.jour_semaine), jourMois: r.jour_mois == null ? null : Number(r.jour_mois),
    heure: r.heure ? String(r.heure).slice(0, 5) : '', actif: r.actif !== false, ordre: Number(r.ordre) || 0,
  };
}
export const mapTacheFaite = (r) => ({ id: r.id, tacheId: r.tache_id, jour: r.jour || '', faitPar: r.fait_par || null, at: r.at || null });
export const usePassations = (etabId, options = {}) => useTableHotel('passations', etabId, { map: mapPassation, order: [['jour', false], ['created_at', false]], limit: 3000, ...options });
export const usePassationLectures = (etabId, options = {}) => useTableHotel('passation_lectures', etabId, { map: mapLecture, limit: 20000, ...options });
export const useMessagesCanaux = (etabId, options = {}) => useTableHotel('canaux_messages', etabId, { map: mapMessageCanal, order: [['created_at', false]], limit: 3000, ...options });
export const useTachesRecurrentes = (etabId, options = {}) => useTableHotel('taches_recurrentes', etabId, { map: mapTacheRecurrente, order: [['ordre', true], ['titre', true]], limit: 1000, ...options });
export const useTachesFaites = (etabId, options = {}) => useTableHotel('taches_faites', etabId, { map: mapTacheFaite, order: [['jour', false]], limit: 20000, ...options });

// Une tâche récurrente tombe-t-elle ce jour (YYYY-MM-DD) ? Semaine ISO : lundi = 1.
export function tacheDueLe(t, jour) {
  if (!t.actif) return false;
  if (t.recurrence === 'quotidien') return true;
  const [y, m, d] = jour.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (t.recurrence === 'hebdomadaire') return ((date.getUTCDay() + 6) % 7) + 1 === t.jourSemaine;
  if (t.recurrence === 'mensuel') {
    const dernier = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return d === Math.min(t.jourMois, dernier);
  }
  return false;
}
export const libelleRecurrence = (t) => (t.recurrence === 'hebdomadaire' ? `${libelleDe(RECURRENCES, t.recurrence)}, ${libelleDe(JOURS_SEMAINE, t.jourSemaine).toLowerCase()}`
  : t.recurrence === 'mensuel' ? `${libelleDe(RECURRENCES, t.recurrence)}, le ${t.jourMois}` : libelleDe(RECURRENCES, t.recurrence));
// Passations non lues par une personne : celles des sept derniers jours qu'elle n'a pas marquées lues.
export function passationsNonLues(passations, lectures, userId, aujourdhui) {
  const depuis = zurichAjouterJours(aujourdhui, -7);
  const lues = new Set(lectures.filter((l) => l.userId === userId).map((l) => l.passationId));
  return passations.filter((p) => p.jour >= depuis && !lues.has(p.id) && p.createdBy !== userId);
}

// ── Lot H7 : repas, room service, liens restaurant ─────────────────────────
export const STATUTS_ROOM_SERVICE = [
  { id: 'recue', label: 'Reçue', ton: 'warning' },
  { id: 'en_cuisine', label: 'En cuisine', ton: 'info' },
  { id: 'livree', label: 'Livrée', ton: 'success' },
  { id: 'annulee', label: 'Annulée', ton: 'neutre' },
];
export const REPAS = [
  { id: 'petit_dejeuner', label: 'Petit-déjeuner' },
  { id: 'dejeuner', label: 'Déjeuner' },
  { id: 'diner', label: 'Dîner' },
];
// Ce qu'une pension comprend, et qui prend quel repas : pension.js (pur).
export { pensionComprend };
export function mapRoomService(r) {
  return {
    id: r.id, sejourId: r.sejour_id, chambreId: r.chambre_id || null,
    articles: Array.isArray(r.articles) ? r.articles.map((a) => ({ libelle: a.libelle || '', quantite: Number(a.quantite) || 1, prix: Number(a.prix) || 0 })) : [],
    total: Number(r.total) || 0, statut: r.statut || 'recue', souhaiteA: r.souhaite_a || null, note: r.note || '', porteeSurNote: r.portee_sur_note === true,
    createdBy: r.created_by || null, livreePar: r.livree_par || null, livreeAt: r.livree_at || null, createdAt: r.created_at || null,
  };
}
export const mapLien = (r) => ({ id: r.id, sejourId: r.sejour_id, type: r.type, cibleId: r.cible_id, createdBy: r.created_by || null });
export const mapReservationLegere = (r) => ({ id: r.id, dateService: r.date_service || '', service: r.service || '', heure: r.heure_arrivee ? String(r.heure_arrivee).slice(0, 5) : '', nbCouverts: Number(r.nb_couverts) || 0, nom: r.nom || '', statut: r.statut || '' });
export const mapGroupeLeger = (r) => ({ id: r.id, dateEvenement: r.date_evenement || '', heure: r.heure ? String(r.heure).slice(0, 5) : '', nom: r.nom || '', nbPax: Number(r.nb_pax) || 0, typeGroupe: r.type_groupe || '', annule: r.annule === true });
export const useRoomService = (etabId, options = {}) => useTableHotel('room_service_commandes', etabId, { map: mapRoomService, order: [['created_at', false]], limit: 3000, ...options });
export const useSejourLiens = (etabId, options = {}) => useTableHotel('sejour_liens', etabId, { map: mapLien, limit: 10000, ...options });
export const useReservationsLegeres = (etabId, options = {}) => useTableHotel('reservations', etabId, { map: mapReservationLegere, order: [['date_service', false]], limit: 3000, ...options });
export const useGroupesLegers = (etabId, options = {}) => useTableHotel('groupe_evenements', etabId, { map: mapGroupeLeger, order: [['date_evenement', false]], limit: 2000, ...options });

export const totalArticles = (articles) => Math.round(articles.reduce((n, a) => n + (Number(a.quantite) || 0) * (Number(a.prix) || 0), 0) * 100) / 100;
export const commandeOuverte = (c) => c.statut === 'recue' || c.statut === 'en_cuisine';

// Couverts d'un repas un jour donné : les séjours qui le prennent
// (sejourMange, pension.js), par nom d'hôte.
export function couvertsRepas(sejours, jour, repas) {
  return sejours
    .filter((s) => sejourMange(s, jour, repas))
    .sort((a, b) => a.nomHote.localeCompare(b.nomHote, 'fr'));
}
export const libelleReservation = (r) => `${dateCourte(r.dateService)}${r.heure ? ` ${r.heure}` : ''}, ${r.nbCouverts} couv., ${r.nom}`;
export const libelleGroupe = (g) => `${dateCourte(g.dateEvenement)}${g.heure ? ` ${g.heure}` : ''}, ${g.nom}, ${g.nbPax} pax`;

// ── Lot H8 : technique ──────────────────────────────────────────────────────
export const CATEGORIES_TECHNIQUE = [
  { id: 'chauffage', label: 'Chauffage' },
  { id: 'plomberie', label: 'Plomberie' },
  { id: 'electricite', label: 'Électricité' },
  { id: 'ascenseur', label: 'Ascenseur' },
  { id: 'cuisine', label: 'Cuisine' },
  { id: 'spa', label: 'Spa' },
  { id: 'securite', label: 'Sécurité' },
  { id: 'batiment', label: 'Bâtiment' },
  { id: 'autre', label: 'Autre' },
];
export const STATUTS_ORDRE = [
  { id: 'ouvert', label: 'Ouvert', ton: 'warning' },
  { id: 'planifie', label: 'Planifié', ton: 'info' },
  { id: 'en_cours', label: 'En cours', ton: 'info' },
  { id: 'termine', label: 'Terminé', ton: 'success' },
  { id: 'annule', label: 'Annulé', ton: 'neutre' },
];
export const ORDRE_PRIORITE = { urgente: 0, haute: 1, normale: 2, basse: 3 };
export function mapEquipement(r) {
  return { id: r.id, nom: r.nom || '', categorie: r.categorie || 'autre', lieu: r.lieu || '', chambreId: r.chambre_id || null, numeroSerie: r.numero_serie || '', fournisseur: r.fournisseur || '', actif: r.actif !== false, notes: r.notes || '' };
}
export function mapPlan(r) {
  return {
    id: r.id, titre: r.titre || '', detail: r.detail || '', categorie: r.categorie || 'autre', equipementId: r.equipement_id || null, chambreId: r.chambre_id || null, lieu: r.lieu || '',
    periodiciteJours: Number(r.periodicite_jours) || 30, derniereFois: r.derniere_fois || '', prochaineFois: r.prochaine_fois || '', actif: r.actif !== false,
  };
}
export function mapOrdre(r) {
  return {
    id: r.id, titre: r.titre || '', detail: r.detail || '', categorie: r.categorie || 'autre', priorite: r.priorite || 'normale', statut: r.statut || 'ouvert',
    chambreId: r.chambre_id || null, equipementId: r.equipement_id || null, lieu: r.lieu || '', demandeId: r.demande_id || null, planId: r.plan_id || null,
    prevuLe: r.prevu_le || '', assigneA: r.assigne_a || null, tempsMinutes: r.temps_minutes == null ? null : Number(r.temps_minutes), cout: r.cout == null ? null : Number(r.cout),
    pieces: r.pieces || '', photoUrl: r.photo_url || null, compteRendu: r.compte_rendu || '', terminePar: r.termine_par || null, termineAt: r.termine_at || null,
    createdBy: r.created_by || null, createdAt: r.created_at || null, updatedAt: r.updated_at || null,
  };
}
export const useEquipements = (etabId, options = {}) => useTableHotel('equipements', etabId, { map: mapEquipement, order: [['categorie', true], ['nom', true]], limit: 2000, ...options });
export const useMaintenancePlans = (etabId, options = {}) => useTableHotel('maintenance_plans', etabId, { map: mapPlan, order: [['prochaine_fois', true]], limit: 2000, ...options });
export const useOrdresTravail = (etabId, options = {}) => useTableHotel('ordres_travail', etabId, { map: mapOrdre, order: [['created_at', false]], limit: 5000, ...options });
// Lot 3 de la refonte (migration H11b) : interventions de ménage du jour.
// Statut 'absent' tant que la table n'est pas posée : Étages garde alors son
// écran d'avant, sur le statut de ménage des chambres.
export function mapIntervention(r) {
  return {
    id: r.id, chambreId: r.chambre_id, sejourId: r.sejour_id || null, jour: r.jour || '', type: r.type || 'supplementaire', statut: r.statut || 'a_faire',
    priorite: r.priorite || 'normale', assignee: r.assignee || null, controleRequis: r.controle_requis === true,
    dureePrevueMin: r.duree_prevue_min == null ? null : Number(r.duree_prevue_min), debutAt: r.debut_at || null, finAt: r.fin_at || null,
    pauseDepuis: r.pause_depuis || null, pauseCumuleeS: Number(r.pause_cumulee_s) || 0, reprises: Number(r.reprises) || 0,
    origine: r.origine || 'manuel', consignes: r.consignes || '', motif: r.motif || '', statutPar: r.statut_par || null, statutAt: r.statut_at || null,
  };
}
export const useInterventions = (etabId, jour, options = {}) => useTableHotel('interventions', etabId, {
  map: mapIntervention, filtres: [['jour', 'eq', jour]], cle: jour, order: [['created_at', true]], limit: 2000, ...options,
});

// Un geste du circuit (commencer, pause, reprendre, terminer, valider,
// refuser, annuler) par la RPC intervention_geste : compare-and-set sur
// l'état lu à l'écran, clé posée sur l'appareil (un geste rejoué ne compte
// qu'une fois). Rend { resultat: 'applique' | 'deja_recu' | 'conflit', statut, par } ou { error }.
export async function gesteIntervention({ intervention, action, motif = null }) {
  const cle = (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') ? globalThis.crypto.randomUUID() : null;
  if (!cle) return { error: { message: 'GESTE_INCOMPLET: clé absente', code: 'local' } };
  const { data, error } = await supabase.rpc('intervention_geste', {
    p_cle: cle, p_intervention_id: intervention.id, p_action: action, p_etat_attendu: intervention.statut, p_motif: motif, p_geste_at: new Date().toISOString(),
  });
  if (error) return { error };
  return data || { resultat: 'applique' };
}

// ── Contrôles stricts (lot 5 de la refonte, H13) ────────────────────────────
// Lus en direct. Le statut avance par les RPC (controle_valider,
// controle_geste, controle_deroger) ; les réponses, la note, l'action
// corrective et la photo s'écrivent sur la ligne (garde controles_garde).
// Statut 'absent' tant que la migration n'est pas posée : Étages garde alors
// son circuit d'avant (valider, faire reprendre).
export { mapControle, mapControleJournal };
export const useControles = (etabId, options = {}) => useTableHotel('controles', etabId, {
  map: mapControle, order: [['created_at', false]], limit: 3000, ...options,
});
// Journal d'un contrôle, lu à l'ouverture de sa fiche (la table n'est pas
// diffusée en direct : la fiche le relit après chaque geste).
export const useJournalControle = (etabId, controleId, options = {}) => useTableHotel('controles_journal', etabId, {
  map: mapControleJournal, filtres: [['controle_id', 'eq', controleId]], cle: controleId || '', order: [['at', true]], limit: 200,
  actif: Boolean(controleId), ...options,
});

async function rpcControle(nom, args) {
  const { data, error } = await supabase.rpc(nom, args);
  if (error) return { error: messageErreur(error) };
  return data || { resultat: 'applique' };
}
// Rendent { resultat: 'applique' | 'conflit', statut, par } ou { error } (texte prêt).
export const validerControle = ({ controle, decision, commentaire = null }) => rpcControle('controle_valider', {
  p_controle_id: controle.id, p_decision: decision, p_commentaire: commentaire || null, p_etat_attendu: controle.statut,
});
export const gesteControle = ({ controle, action, motif = null }) => rpcControle('controle_geste', {
  p_controle_id: controle.id, p_action: action, p_motif: motif || null, p_etat_attendu: controle.statut,
});
export const derogerControle = ({ controle, motif }) => rpcControle('controle_deroger', { p_controle_id: controle.id, p_motif: motif || null });

// Photo d'un contrôle : bucket privé controles-photos, chemin imposé par la
// base (<établissement>/<contrôle>/<uuid>.<ext>), lue par URL signée d'une heure.
const BUCKET_PHOTOS_CONTROLE = 'controles-photos';
const TYPES_PHOTO_CONTROLE = ['image/jpeg', 'image/png', 'image/webp'];
const PHOTO_CONTROLE_MAX = 5 * 1024 * 1024;
export async function deposerPhotoControle({ etabId, controle, fichier }) {
  if (!fichier || !etabId || !controle?.id) return { error: 'Choisissez une photo.' };
  let f = fichier;
  try {
    if (HEIC_EXTENSIONS.has(getExtension(f.name)) || /hei[cf]/i.test(f.type || '')) f = await convertHeicToJpeg(f);
    if (!TYPES_PHOTO_CONTROLE.includes(f.type)) return { error: 'Choisissez une photo en JPEG, PNG ou WebP.' };
    f = await maybeCompress(f);
  } catch (err) {
    console.error('[hotel] photo de contrôle', err);
    return { error: "Nous n’avons pas pu préparer la photo. Reprenez-la." };
  }
  if (f.size > PHOTO_CONTROLE_MAX) return { error: 'La photo dépasse 5 Mo.' };
  const uuid = (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') ? globalThis.crypto.randomUUID() : null;
  if (!uuid) return { error: "Nous n’avons pas pu envoyer la photo. Réessayez dans un instant." };
  const chemin = cheminPhotoControle(etabId, controle.id, uuid, f.type);
  const stockage = supabase.storage.from(BUCKET_PHOTOS_CONTROLE);
  const { error: errEnvoi } = await stockage.upload(chemin, f, { contentType: f.type || 'image/jpeg', upsert: false });
  if (errEnvoi) {
    console.error('[hotel] envoi photo de contrôle', errEnvoi);
    return { error: /row-level|security|403|unauthor/i.test(`${errEnvoi.message || ''} ${errEnvoi.statusCode || ''}`)
      ? "Vous n’avez pas les droits pour ajouter une photo à ce contrôle." : "Nous n’avons pas pu envoyer la photo. Réessayez dans un instant." };
  }
  const { data, error } = await supabase.from('controles').update({ photo_chemin: chemin }).eq('id', controle.id).select().single();
  if (error) {
    stockage.remove([chemin]).catch(() => {});
    return { error: messageErreur(error) };
  }
  if (controle.photoChemin && controle.photoChemin !== chemin) stockage.remove([controle.photoChemin]).catch(() => {});
  return { data: mapControle(data), error: null };
}
export async function retirerPhotoControle(controle) {
  if (!controle?.photoChemin) return { error: null };
  const { data, error } = await supabase.from('controles').update({ photo_chemin: null }).eq('id', controle.id).select().single();
  if (error) return { error: messageErreur(error) };
  supabase.storage.from(BUCKET_PHOTOS_CONTROLE).remove([controle.photoChemin]).catch(() => {});
  return { data: mapControle(data), error: null };
}
export async function lienPhotoControle(chemin) {
  if (!chemin) return null;
  const { data, error } = await supabase.storage.from(BUCKET_PHOTOS_CONTROLE).createSignedUrl(chemin, 3600);
  if (error) { console.error('[hotel] lien photo de contrôle', error); return null; }
  return data?.signedUrl || null;
}

export const ordreOuvert = (o) => o.statut === 'ouvert' || o.statut === 'planifie' || o.statut === 'en_cours';
export const planEnRetard = (p, jour) => p.actif && p.prochaineFois && p.prochaineFois < jour;
export const planDu = (p, jour) => p.actif && p.prochaineFois && p.prochaineFois <= jour;
// Ordres ouverts, les plus pressants d'abord : urgence, puis date prévue, puis ancienneté.
export function trierOrdres(ordres) {
  return [...ordres].sort((a, b) => (ORDRE_PRIORITE[a.priorite] - ORDRE_PRIORITE[b.priorite])
    || String(a.prevuLe || '9999').localeCompare(String(b.prevuLe || '9999')) || String(a.createdAt).localeCompare(String(b.createdAt)));
}

// ── Vigilances (lot 4 de la refonte, H12 et H17) ────────────────────────────
// La base filtre par service (vigilances_select) : la réception et la
// direction lisent tout, un service ce qui lui est destiné. Seules les
// vigilances actives sont lues ici ; l'expiration vient de la tâche du matin.
export { mapVigilance, mapVigilanceLecture };
export const useVigilances = (etabId, options = {}) => useTableHotel('vigilances', etabId, {
  map: mapVigilance, filtres: [['statut', 'eq', 'active']], order: [['created_at', true]], limit: 5000, ...options,
});
export const useVigilanceLectures = (etabId, options = {}) => useTableHotel('vigilance_lectures', etabId, {
  map: mapVigilanceLecture, order: [['lu_at', true]], limit: 10000, ...options,
});

// Lecture confirmée (27.4) : une ligne par vigilance, pour soi et pour son
// service ; la base vérifie l'un et l'autre (vigilance_lectures_insert). Une
// confirmation de lecture, jamais une validation de sécurité alimentaire.
export async function confirmerLectures(etabId, vigilanceIds, pole, userId) {
  const ids = [...new Set(vigilanceIds || [])];
  if (!etabId || !ids.length || !pole || !userId) return { error: null, n: 0 };
  const { data, error } = await supabase.from('vigilance_lectures')
    .insert(ids.map((id) => ({ vigilance_id: id, etablissement_id: etabId, pole, lu_par: userId })))
    .select('id');
  if (error) return { error: messageErreur(error), n: 0 };
  return { error: null, n: (data || []).length };
}

// Récapitulatif cuisine d'un jour, lu par la fonction cuisine_recap (H17) :
// donnée minimale, âges des enfants sans les dates de naissance, vigilances
// destinées à la cuisine ou à la salle, lectures confirmées. Statuts de
// useTableHotel, plus 'refus' (rôle ou jour refusé par la base) ; 'absent'
// quand la fonction n'est pas encore en base : l'écran retombe alors sur la
// lecture par les tables.
const TABLES_RECAP = ['sejours', 'vigilances', 'vigilance_lectures', 'hotes', 'sejour_occupants', 'sejour_liens', 'reservations'];
const FONCTION_ABSENTE = new Set(['PGRST202', '42883', '42P01']);
export function useCuisineRecap(etabId, jour, { actif = true } = {}) {
  const [donnees, setDonnees] = useState(null);
  const [status, setStatus] = useState(etabId && jour && actif ? 'loading' : 'ready');
  const [erreur, setErreur] = useState(null);
  const reloadRef = useRef(null);

  useEffect(() => {
    if (!etabId || !jour || !actif) { setDonnees(null); setStatus('ready'); return undefined; }
    let mounted = true;
    let retryTimer = null;
    let retryDelay = RETRY_MIN_MS;
    let loadedOnce = false;
    const reload = async () => {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      const { data, error } = await supabase.rpc('cuisine_recap', { p_etab: etabId, p_jour: jour });
      if (!mounted) return;
      if (error) {
        if (FONCTION_ABSENTE.has(error.code)) { setDonnees(null); setStatus('absent'); return; }
        // Un refus (rôle, fenêtre de dates) ne se rejoue pas.
        if (error.code === '42501' || error.code === '22023') { setErreur(messageErreur(error)); setStatus('refus'); return; }
        console.error('[hotel] lecture cuisine_recap', error);
        if (!loadedOnce) setStatus('error');
        retryTimer = setTimeout(reload, retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
        return;
      }
      loadedOnce = true;
      retryDelay = RETRY_MIN_MS;
      setErreur(null);
      setDonnees(data || null);
      setStatus('ready');
    };
    reloadRef.current = reload;
    setStatus('loading');
    reload();
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload ? realtime.subscribeReload(TABLES_RECAP, () => { if (mounted) reload(); }) : null;
    return () => {
      mounted = false;
      reloadRef.current = null;
      if (retryTimer) clearTimeout(retryTimer);
      if (unsub) unsub();
    };
  }, [etabId, jour, actif]);

  const reload = useCallback(() => reloadRef.current?.(), []);
  return { donnees, status, erreur, reload };
}
