// ─────────────────────────────────────────────────────────────────────────────
// Points & boutique : lectures et écritures (migration 20261114_points_boutique).
// Le registre, les commandes et les réglages ne s'écrivent que par les RPC ;
// seul le catalogue s'écrit en direct (policies réservées à qui gère).
// Une lecture en échec lève : l'écran dit « non actualisé » au lieu d'un vide.
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { photoCadeauValide, sourcePhotoValide } from './bareme.js';

function verifier({ data, error }) {
  if (error) throw error;
  return data;
}

// Message lisible d'une erreur de RPC (les messages de la base sont en français).
export function messageErreurPoints(err, repli = "L’opération n’a pas abouti.") {
  if (err?.code === '23505') return 'Un cadeau porte déjà ce nom dans cette boutique.';
  if (err?.code === '23514') return 'Le coût va de 100 à 10 000 points.';
  const m = String(err?.message || '').trim();
  if (!m) return repli;
  if (/fetch|network|Failed to/i.test(m)) return 'Vous êtes hors ligne. Réessayez dans un instant.';
  return m;
}

const mapMouvement = (r) => ({
  id: r.id,
  etablissementId: r.etablissement_id,
  userId: r.user_id,
  points: r.points,
  action: r.action,
  sourceTable: r.source_table,
  sourceId: r.source_id,
  sens: r.sens,
  libelle: r.libelle,
  createdAt: r.created_at,
  createdBy: r.created_by,
});

const mapCadeau = (r) => ({
  id: r.id,
  etablissementId: r.etablissement_id,
  nom: r.nom,
  description: r.description || '',
  cout: r.cout,
  stock: r.stock,
  actif: r.actif,
  ordre: r.ordre,
  categorie: r.categorie || 'commun',
  photoUrl: photoCadeauValide(r.photo_url) ? r.photo_url : null,
  photoCredit: r.photo_credit || null,
  photoSource: sourcePhotoValide(r.photo_source) ? r.photo_source : null,
});

const mapCommande = (r) => ({
  id: r.id,
  etablissementId: r.etablissement_id,
  userId: r.user_id,
  cadeauId: r.cadeau_id,
  cout: r.cout,
  statut: r.statut,
  note: r.note || '',
  createdAt: r.created_at,
  traiteePar: r.traitee_par,
  traiteeLe: r.traitee_le,
});

export const pointsService = {
  async etat(etabId) {
    return verifier(await supabase.rpc('points_etat', { p_etab: etabId })) || { actif: false, participant: false, gere: false };
  },

  async solde(etabId) {
    return Number(verifier(await supabase.rpc('points_solde', { p_etab: etabId })) || 0);
  },

  // Ses 50 derniers mouvements (RLS : les siens seulement pour un employé).
  async mesMouvements(etabId, userId) {
    const data = verifier(await supabase.from('points_mouvements')
      .select('*').eq('etablissement_id', etabId).eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(50));
    return (data || []).map(mapMouvement);
  },

  // Mouvements d'une personne de l'équipe, pour qui gère.
  async mouvementsDe(etabId, userId) {
    return this.mesMouvements(etabId, userId);
  },

  async cadeaux(etabId) {
    const data = verifier(await supabase.from('points_cadeaux')
      .select('*').eq('etablissement_id', etabId)
      .order('ordre', { ascending: true }).order('cout', { ascending: true }));
    return (data || []).map(mapCadeau);
  },

  // Commandes : les siennes pour un employé, celles de l'établissement pour
  // qui gère (RLS).
  async commandes(etabId, { userId = null } = {}) {
    let q = supabase.from('points_commandes').select('*').eq('etablissement_id', etabId)
      .order('created_at', { ascending: false }).limit(200);
    if (userId) q = q.eq('user_id', userId);
    return (verifier(await q) || []).map(mapCommande);
  },

  async soldes(etabId) {
    const data = verifier(await supabase.rpc('points_soldes', { p_etab: etabId }));
    return (data || []).map((r) => ({
      userId: r.user_id,
      prenom: r.prenom || '',
      nom: r.nom || '',
      role: r.role,
      actif: r.actif,
      participant: r.participant,
      exclu: r.exclu,
      solde: Number(r.solde) || 0,
      gagneMois: Number(r.gagne_mois) || 0,
    }));
  },

  // Classement de l'équipe (RPC points_classement, 17.11.2026) : prénom,
  // initiale du nom, solde et « moi », masqués et soldes nuls déjà retirés.
  // Aucun identifiant de profil : la clé de ligne est son ordre.
  async classement(etabId) {
    const data = verifier(await supabase.rpc('points_classement', { p_etab: etabId }));
    return (data || []).map((r, i) => ({
      userId: 'classement-' + i,
      prenom: r.prenom || '',
      nom: r.nom_initiale ? r.nom_initiale + '.' : '',
      solde: Number(r.solde) || 0,
      gagneMois: 0,
      moi: Boolean(r.moi),
      participant: true,
      exclu: false,
      actif: true,
    }));
  },

  async commander(cadeauId) {
    return verifier(await supabase.rpc('points_commander', { p_cadeau_id: cadeauId }));
  },

  async annulerCommande(commandeId) {
    return verifier(await supabase.rpc('points_annuler_commande', { p_commande_id: commandeId }));
  },

  async traiterCommande(commandeId, statut, note = null) {
    return verifier(await supabase.rpc('points_traiter_commande', {
      p_commande_id: commandeId, p_statut: statut, p_note: note || null,
    }));
  },

  async regler(etabId, { actif = null, roles = null, exclus = null, bareme = null } = {}) {
    return verifier(await supabase.rpc('points_regler', {
      p_etab: etabId, p_actif: actif, p_roles: roles, p_exclus: exclus, p_bareme: bareme,
    }));
  },

  // Plafonds par personne, tous gestes confondus (P2) : RPC à part,
  // points_regler garde sa signature.
  async reglerPlafonds(etabId, jour, mois) {
    return verifier(await supabase.rpc('points_regler_plafonds', { p_etab: etabId, p_jour: jour, p_mois: mois }));
  },

  async ajuster(etabId, userId, points, motif) {
    return Number(verifier(await supabase.rpc('points_ajuster', {
      p_user: userId, p_etab: etabId, p_points: points, p_motif: motif,
    })) || 0);
  },

  async enregistrerCadeau(etabId, cadeau) {
    const payload = {
      etablissement_id: etabId,
      nom: String(cadeau.nom || '').trim(),
      description: String(cadeau.description || '').trim() || null,
      cout: Number(cadeau.cout),
      stock: cadeau.stock === '' || cadeau.stock == null ? null : Number(cadeau.stock),
      actif: cadeau.actif !== false,
      ordre: Number(cadeau.ordre) || 0,
      categorie: ['cuisine', 'salle', 'commun'].includes(cadeau.categorie) ? cadeau.categorie : 'commun',
      photo_url: photoCadeauValide(cadeau.photoUrl) ? cadeau.photoUrl : null,
      // Crédit d'une photo du catalogue ; une photo envoyée par la direction n'en a pas.
      photo_credit: photoCadeauValide(cadeau.photoUrl) && cadeau.photoCredit ? String(cadeau.photoCredit).slice(0, 300) : null,
      photo_source: photoCadeauValide(cadeau.photoUrl) && sourcePhotoValide(cadeau.photoSource) ? cadeau.photoSource : null,
    };
    const q = cadeau.id
      ? supabase.from('points_cadeaux').update(payload).eq('id', cadeau.id).select().single()
      : supabase.from('points_cadeaux').insert(payload).select().single();
    return mapCadeau(verifier(await q));
  },

  // Photo d'un cadeau : même envoi que les photos des fiches (Edge Function
  // upload-recette-photo, bucket public recette-photos, dossier de
  // l'établissement). Rend l'adresse publique, gardée à l'enregistrement.
  async televerserPhotoCadeau(etabId, cadeauId, file) {
    const { url } = await dbService.getDb().uploadRecettePhoto({ etabId, type: 'cadeau', id: cadeauId || `neuf-${Date.now()}`, file });
    if (!photoCadeauValide(url)) throw new Error('Adresse de photo inattendue');
    return url;
  },

  async supprimerCadeau(cadeauId) {
    verifier(await supabase.from('points_cadeaux').delete().eq('id', cadeauId));
  },
};
