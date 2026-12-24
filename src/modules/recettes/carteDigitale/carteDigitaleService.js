// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 2 : lectures et écritures de l'éditeur.
//
// Tables et fonctions du lot 2a : cartes_digitales (vue
// cartes_digitales_versions pour le statut), carte_digitale_etats,
// carte_digitale_suggestions, et les fonctions carte_digitale_publier,
// _deprogrammer, _dupliquer, _restaurer, _poser_etat. La RLS laisse lire
// l'équipe de la maison ; gérer est réservé au droit « Modifier » de Cartes &
// Recettes ; l'épuisé et le masqué du jour, à qui ouvre la page.
//
// Lecture vide et lecture en échec ne se confondent pas : chaque lecture rend
// { erreur } en échec, jamais une liste vide.
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from '../../../services/supabase.js';

const VUE = 'cartes_digitales_versions';
const COLONNES_LISTE = 'id, etablissement_id, titre, mise_en_ligne_le, restauree_de, cree_le, cree_par, modifie_le, modifie_par, statut';

// Un geste refusé par la base, en phrase simple. Chaque erreur levée par une
// fonction du lot 2a commence par une clé stable suivie de « : » (rapport du
// lot 2a, « Erreurs ») : la clé décide, le code ne sert qu'en repli.
const PHRASES = {
  carte_digitale_introuvable: 'Cette version n’existe plus. Rechargez la page.',
  carte_digitale_refus: 'Votre profil ne vous permet pas de faire ce changement.',
  carte_digitale_figee: 'Ce changement n’est pas permis.',
  carte_digitale_gelee: 'Version en ligne ou archivée. Dupliquez-la pour la modifier.',
  carte_digitale_deja_en_ligne: 'Cette version est déjà en ligne.',
  carte_digitale_pas_programmee: 'Cette version n’est pas programmée.',
  carte_digitale_pas_archivee: 'Vous pouvez restaurer une version si elle est archivée.',
  carte_digitale_supprimer_brouillon: 'Vous pouvez supprimer uniquement un brouillon. Retirez d’abord la programmation de cette version.',
  carte_digitale_date_passee: 'Choisissez une date à venir.',
  carte_digitale_jour: 'Ce changement n’est pas permis.',
  carte_digitale_plat_inconnu: 'Nous n’avons pas retrouvé ce plat dans votre établissement.',
  carte_digitale_parametre: 'Ce changement n’est pas permis.',
};

export function cleErreur(error) {
  const m = /^(carte_digitale_[a-z_]+)\s*:/.exec(String(error?.message || ''));
  return m && PHRASES[m[1]] ? m[1] : null;
}

export function messageErreur(error, repli = 'Vos modifications n’ont pas été enregistrées. Réessayez dans un instant.') {
  const cle = cleErreur(error);
  if (cle) return PHRASES[cle];
  const code = error?.code;
  if (code === '23505') return 'Une autre version est déjà programmée à cette heure.';
  if (code === '23514') return 'Un champ n’est pas valide.';
  if (code === '42501') return PHRASES.carte_digitale_refus;
  if (code === 'P0002') return PHRASES.carte_digitale_introuvable;
  return repli;
}

async function lire(requete) {
  try {
    const { data, error } = await requete;
    if (error) return { erreur: error };
    return { data };
  } catch (erreur) {
    return { erreur };
  }
}

// Versions de la maison, sans leur contenu (la liste reste légère).
export async function lireVersions(etabId) {
  const r = await lire(supabase.from(VUE).select(COLONNES_LISTE).eq('etablissement_id', etabId));
  return r.erreur ? r : { versions: r.data || [] };
}

// Une version entière, contenu compris.
export async function lireVersion(id) {
  const r = await lire(supabase.from(VUE).select('*').eq('id', id).maybeSingle());
  if (r.erreur) return r;
  return r.data ? { version: r.data } : { erreur: { code: 'P0002' } };
}

export async function creerVersion({ etabId, titre, contenu }) {
  const r = await lire(supabase.from('cartes_digitales').insert({ etablissement_id: etabId, titre, contenu }).select('id').single());
  return r.erreur ? r : { id: r.data.id };
}

// Une écriture que la RLS laisse sans effet (cuisinier, serveur, autre maison)
// rend une liste vide sans erreur : elle se dit comme un refus.
export async function enregistrerVersion(id, { titre, contenu }) {
  const r = await lire(supabase.from('cartes_digitales').update({ titre, contenu }).eq('id', id).select('id'));
  if (r.erreur) return r;
  return (r.data || []).length ? { ok: true } : { erreur: { code: '42501' } };
}

export async function supprimerVersion(id) {
  const r = await lire(supabase.from('cartes_digitales').delete().eq('id', id).select('id'));
  if (r.erreur) return r;
  return (r.data || []).length ? { ok: true } : { erreur: { code: '42501' } };
}

// Chaque appel nomme sa fonction en clair : lint:demo les relève.
const viaRpc = async (requete) => {
  const r = await lire(requete);
  return r.erreur ? r : { data: r.data };
};

// le : horodatage ISO, ou null pour tout de suite (l'heure est prise par la base).
export const publier = (id, le = null) => viaRpc(supabase.rpc('carte_digitale_publier', { p_version: id, p_le: le }));
export const deprogrammer = (id) => viaRpc(supabase.rpc('carte_digitale_deprogrammer', { p_version: id }));
export const dupliquer = (id, titre = null) => viaRpc(supabase.rpc('carte_digitale_dupliquer', { p_version: id, p_titre: titre }));
export const restaurer = (id, le = null) => viaRpc(supabase.rpc('carte_digitale_restaurer', { p_version: id, p_le: le }));
// Nul = sans changement ; le plat lié écrase la valeur stockée : toujours
// renvoyer celui de l'article.
export const poserEtat = ({ etabId, articleId, platId, epuise, masque }) => viaRpc(supabase.rpc('carte_digitale_poser_etat', {
  p_etablissement: etabId, p_article: articleId, p_plat: platId ?? null, p_epuise: epuise ?? null, p_masque: masque ?? null,
}));

export async function lireEtats(etabId) {
  const r = await lire(supabase.from('carte_digitale_etats').select('*').eq('etablissement_id', etabId));
  return r.erreur ? r : { etats: r.data || [] };
}

export async function lireSuggestions(etabId) {
  const r = await lire(supabase.from('carte_digitale_suggestions').select('*').eq('etablissement_id', etabId).order('ordre', { ascending: true }));
  return r.erreur ? r : { suggestions: r.data || [] };
}

const CHAMPS_SUGGESTION = ['titre', 'description', 'prix_chf', 'plat_id', 'du', 'au', 'ordre'];
export async function enregistrerSuggestion(etabId, s) {
  const ligne = Object.fromEntries(CHAMPS_SUGGESTION.map((k) => [k, s[k] ?? null]));
  const requete = s.id
    ? supabase.from('carte_digitale_suggestions').update(ligne).eq('id', s.id).select('id')
    : supabase.from('carte_digitale_suggestions').insert({ ...ligne, etablissement_id: etabId, ordre: ligne.ordre ?? 0 }).select('id');
  const r = await lire(requete);
  if (r.erreur) return r;
  return (r.data || []).length ? { ok: true } : { erreur: { code: '42501' } };
}

export async function supprimerSuggestion(id) {
  const r = await lire(supabase.from('carte_digitale_suggestions').delete().eq('id', id).select('id'));
  if (r.erreur) return r;
  return (r.data || []).length ? { ok: true } : { erreur: { code: '42501' } };
}

// État de la caisse des plats de la maison : rupture du jour, épuisé durable,
// compteur du jour. Rend { boutons: { plat_id: ligne } }.
export async function lireDisponibilites(etabId) {
  const r = await lire(supabase.from('caisse_boutons')
    .select('plat_id, rupture_le, epuise_durable, portions_le, portions_restantes')
    .eq('etablissement_id', etabId));
  if (r.erreur) return r;
  const boutons = {};
  (r.data || []).forEach((b) => { boutons[b.plat_id] = b; });
  return { boutons };
}

// Ce qu'il faut pour bâtir une version depuis des cartes : les cartes de la
// maison, leurs liens aux plats (ordre) et les formats des plats.
export async function lireSourcesCartes(etabId) {
  const c = await lire(supabase.from('cartes').select('id, nom, genre, masquee, archive, ordre').eq('etablissement_id', etabId).order('ordre', { ascending: true }));
  if (c.erreur) return c;
  const cartes = (c.data || []).filter((x) => x.archive !== true);
  const ids = cartes.map((x) => x.id);
  let cartePlats = [];
  if (ids.length) {
    const l = await lire(supabase.from('carte_plats').select('carte_id, plat_id, ordre').in('carte_id', ids));
    if (l.erreur) return l;
    cartePlats = l.data || [];
  }
  const f = await lireFormats(etabId);
  if (f.erreur) return f;
  return { cartes, cartePlats, formats: f.formats };
}

export async function lireFormats(etabId) {
  const r = await lire(supabase.from('plat_formats').select('plat_id, libelle, prix, ordre').eq('etablissement_id', etabId));
  return r.erreur ? r : { formats: r.data || [] };
}

// Noms des auteurs. Un nom illisible laisse « Un membre de l'équipe ».
export async function lireNomsAuteurs(ids) {
  const noms = new Map();
  const liste = [...new Set((ids || []).filter(Boolean))];
  if (!liste.length) return noms;
  try {
    const { data } = await supabase.from('profiles').select('*').in('id', liste);
    (data || []).forEach((p) => {
      const nom = [p.prenom, p.nom].filter(Boolean).join(' ').trim() || p.nom_complet || '';
      if (nom) noms.set(p.id, nom);
    });
  } catch { /* noms manquants : la ligne reste lisible */ }
  return noms;
}
