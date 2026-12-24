import React from 'react';
import { supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { toutesLesPages } from '../../utils/lirePages.js';
import { ACCEPTED_MIME, HEIC_EXTENSIONS, MAX_FILE_SIZE_MB, convertHeicToJpeg, getExtension, maybeCompress } from '../consultant-tools/photoProcessing.js';
import { STATUT_A_TRAITER, STATUT_TRAITE } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Notes de frais : lecture, écritures et photos (migration
// 20261218_notes_de_frais). La RLS décide de ce qui est rendu : toutes les
// notes de la maison pour qui gère, ses propres notes pour les autres.
//
// Une lecture en échec ne vide jamais la liste affichée : elle est retentée,
// et l'écran le dit au-dessus des notes gardées.
// Photos : compartiment privé notes-frais, chemin <etablissement>/<uuid>.<ext>,
// liens signés d'une heure.
// ─────────────────────────────────────────────────────────────────────────────

const BUCKET = 'notes-frais';
const RELATION_ABSENTE = new Set(['42P01', 'PGRST205']);
const RETRY_MIN_MS = 4000;
const RETRY_MAX_MS = 30000;

export const TYPES_ACCEPTES = 'image/*,application/pdf';

function mapNote(r) {
  return {
    id: r.id,
    etablissementId: r.etablissement_id,
    montant: Number(r.montant) || 0,
    dateTicket: r.date_ticket || null,
    libelle: r.libelle || '',
    photoPath: r.photo_path || null,
    statut: r.statut === STATUT_TRAITE ? STATUT_TRAITE : STATUT_A_TRAITER,
    creePar: r.cree_par || null,
    creeLe: r.cree_le || null,
    traitePar: r.traite_par || null,
    traiteLe: r.traite_le || null,
    modifieLe: r.modifie_le || null,
  };
}

export function messageNote(error, repli = "L’enregistrement n’a pas abouti. Réessayez dans un instant.") {
  if (!error) return null;
  console.error('[notesFrais]', error);
  const code = String(error.code || '');
  if (RELATION_ABSENTE.has(code)) return "Les notes de frais ne sont pas disponibles pour le moment.";
  if (code === '42501' || error.refus) return "Votre profil ne vous permet pas d’effectuer cette action sur la note.";
  if (code === '23514') return 'Saisissez un montant supérieur à zéro.';
  if (error.photo) return error.photo;
  return repli;
}

// Liste des notes de l'établissement, relue en temps réel et au réveil.
export function useNotesFrais(etabId) {
  const [etat, setEtat] = React.useState({ statut: etabId ? 'chargement' : 'pret', notes: [], echec: false });
  const relireRef = React.useRef(null);

  React.useEffect(() => {
    if (!etabId) { setEtat({ statut: 'pret', notes: [], echec: false }); return undefined; }
    let vivant = true;
    let minuteur = null;
    let delai = RETRY_MIN_MS;
    let luUneFois = false;

    const relire = async () => {
      if (minuteur) { clearTimeout(minuteur); minuteur = null; }
      const { data, error } = await toutesLesPages((de, a) => supabase
        .from('notes_frais')
        .select('*')
        .eq('etablissement_id', etabId)
        .order('date_ticket', { ascending: false })
        .order('id', { ascending: true })
        .range(de, a));
      if (!vivant) return;
      if (error) {
        if (RELATION_ABSENTE.has(String(error.code || ''))) {
          setEtat({ statut: 'absent', notes: [], echec: false });
          return;
        }
        console.error('[notesFrais] lecture', error);
        setEtat((e) => ({ ...e, statut: luUneFois ? 'pret' : 'erreur', echec: true }));
        minuteur = setTimeout(relire, delai);
        delai = Math.min(delai * 2, RETRY_MAX_MS);
        return;
      }
      luUneFois = true;
      delai = RETRY_MIN_MS;
      setEtat({ statut: 'pret', notes: (data || []).map(mapNote), echec: false });
    };

    relireRef.current = relire;
    setEtat({ statut: 'chargement', notes: [], echec: false });
    relire();

    const realtime = dbService.getRealtime();
    const desabonner = realtime?.subscribeReload
      ? realtime.subscribeReload(['notes_frais'], () => { if (vivant) relire(); })
      : null;

    return () => {
      vivant = false;
      relireRef.current = null;
      if (minuteur) clearTimeout(minuteur);
      if (desabonner) desabonner();
    };
  }, [etabId]);

  const relire = React.useCallback(() => relireRef.current?.(), []);
  return { ...etat, relire };
}

// ── Photos ──────────────────────────────────────────────────────────────────

// Fichier choisi : image ou PDF, 10 Mo au plus. Rend un message, ou null.
export function verifierFichier(fichier) {
  if (!fichier) return null;
  const ext = getExtension(fichier.name);
  const image = ACCEPTED_MIME.has(fichier.type) || HEIC_EXTENSIONS.has(ext);
  const pdf = fichier.type === 'application/pdf' || ext === 'pdf';
  if (!image && !pdf) return 'Choisissez une photo ou un PDF du ticket.';
  if (fichier.size > MAX_FILE_SIZE_MB * 1024 * 1024) return `Choisissez un fichier de ${MAX_FILE_SIZE_MB} Mo maximum.`;
  return null;
}

export function estPdf(cheminOuFichier) {
  if (!cheminOuFichier) return false;
  if (typeof cheminOuFichier === 'string') return /\.pdf$/i.test(cheminOuFichier);
  return cheminOuFichier.type === 'application/pdf' || getExtension(cheminOuFichier.name) === 'pdf';
}

async function preparerFichier(fichier) {
  if (estPdf(fichier)) return { corps: fichier, type: 'application/pdf', ext: 'pdf' };
  let f = fichier;
  if (HEIC_EXTENSIONS.has(getExtension(f.name)) || /heic|heif/i.test(f.type)) f = await convertHeicToJpeg(f);
  f = await maybeCompress(f);
  const type = f.type || 'image/jpeg';
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  return { corps: f, type, ext };
}

function nouvelId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function envoyerPhoto(etabId, fichier) {
  let prepare;
  try {
    prepare = await preparerFichier(fichier);
  } catch (e) {
    console.error('[notesFrais] préparation de la photo', e);
    return { chemin: null, error: { photo: "Nous n’avons pas pu lire la photo. Vous pouvez en prendre une nouvelle ou en choisir une autre." } };
  }
  const chemin = `${etabId}/${nouvelId()}.${prepare.ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(chemin, prepare.corps, { contentType: prepare.type, upsert: false });
  if (error) {
    console.error('[notesFrais] envoi de la photo', error);
    return { chemin: null, error: { photo: "Nous n’avons pas pu envoyer la photo. Vérifiez le réseau, puis réessayez." } };
  }
  return { chemin, error: null };
}

// Retrait d'un fichier devenu inutile : sans effet visible s'il échoue.
async function retirerPhoto(chemin) {
  if (!chemin) return;
  const { error } = await supabase.storage.from(BUCKET).remove([chemin]);
  if (error) console.error('[notesFrais] retrait de la photo', error);
}

export async function lienPhoto(chemin) {
  if (!chemin) return null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(chemin, 3600);
  if (error) return null;
  return data?.signedUrl || null;
}

// Liens des vignettes d'une liste, en un seul appel.
export async function liensPhotos(chemins) {
  const liste = [...new Set((chemins || []).filter(Boolean))];
  if (!liste.length) return {};
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(liste, 3600);
  if (error || !Array.isArray(data)) return {};
  return Object.fromEntries(data.filter((d) => d?.signedUrl && d.path).map((d) => [d.path, d.signedUrl]));
}

// ── Écritures ───────────────────────────────────────────────────────────────
// Une écriture que la RLS refuse ne lève pas d'erreur : aucune ligne n'est
// rendue. Chaque geste relit donc sa ligne (select) et le dit.

export async function creerNote({ etabId, montant, dateTicket, libelle, fichier }) {
  let photoPath = null;
  if (fichier) {
    const envoi = await envoyerPhoto(etabId, fichier);
    if (envoi.error) return { error: envoi.error };
    photoPath = envoi.chemin;
  }
  const { data, error } = await supabase
    .from('notes_frais')
    .insert({
      etablissement_id: etabId,
      montant,
      date_ticket: dateTicket,
      libelle: libelle || null,
      photo_path: photoPath,
      statut: STATUT_A_TRAITER,
    })
    .select('*');
  if (error || !data?.length) {
    await retirerPhoto(photoPath);
    return { error: error || { refus: true } };
  }
  return { note: mapNote(data[0]), error: null };
}

export async function modifierNote(note, { montant, dateTicket, libelle, fichier, sansPhoto }) {
  let photoPath = note.photoPath;
  let nouvelle = null;
  if (fichier) {
    const envoi = await envoyerPhoto(note.etablissementId, fichier);
    if (envoi.error) return { error: envoi.error };
    nouvelle = envoi.chemin;
    photoPath = nouvelle;
  } else if (sansPhoto) {
    photoPath = null;
  }
  const { data, error } = await supabase
    .from('notes_frais')
    .update({ montant, date_ticket: dateTicket, libelle: libelle || null, photo_path: photoPath })
    .eq('id', note.id)
    .select('*');
  if (error || !data?.length) {
    await retirerPhoto(nouvelle);
    return { error: error || { refus: true } };
  }
  if (note.photoPath && note.photoPath !== photoPath) await retirerPhoto(note.photoPath);
  return { note: mapNote(data[0]), error: null };
}

export async function changerStatut(note, statut) {
  const { data, error } = await supabase
    .from('notes_frais')
    .update({ statut })
    .eq('id', note.id)
    .select('*');
  if (error || !data?.length) return { error: error || { refus: true } };
  return { note: mapNote(data[0]), error: null };
}

export async function supprimerNote(note) {
  const { data, error } = await supabase
    .from('notes_frais')
    .delete()
    .eq('id', note.id)
    .select('id');
  if (error || !data?.length) return { error: error || { refus: true } };
  await retirerPhoto(note.photoPath);
  return { error: null };
}
