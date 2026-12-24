// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : lectures et écritures de l'éditeur.
//
// Tables : cartes_graphiques, cartes_graphiques_pages, cartes_graphiques_zones
// (migration 20261202_cartes_graphiques.sql). La RLS laisse lire l'équipe de
// l'établissement et écrire qui gère les cartes (droit « Modifier » de Cartes
// & Recettes) : l'écran ne s'ouvre qu'à eux, la base le refuse aux autres.
//
// Lecture vide et lecture en échec ne se confondent pas : lireCarteGraphique
// rend { erreur } quand une des trois lectures échoue, jamais une carte vide.
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from '../../../services/supabase.js';
import { traductionPerimee } from './versionsCarte.js';

const MESSAGES = {
  '23505': 'Cette adresse est déjà prise par une autre carte. Changez-la.',
  '23514': 'Utilisez 3 à 40 caractères pour l’adresse. Choisissez des minuscules, des chiffres ou des traits d’union.',
  '42501': 'Seuls ceux qui gèrent les cartes peuvent modifier la carte interactive.',
};

export function messageErreur(error, repli = 'Vos modifications n’ont pas été enregistrées. Réessayez dans un instant.') {
  // Lot 3 : la contrainte des heures de service dit 23514 comme l'adresse.
  if (error?.code === '23514' && /plages/.test(String(error?.message || ''))) {
    return 'Créez jusqu’à 4 plages horaires. Chaque plage doit commencer et finir à des heures différentes.';
  }
  // Lot 4 : une seule version par langue pour une carte.
  if (error?.code === '23505' && /groupe_langue/.test(String(error?.message || ''))) {
    return 'Cette carte a déjà une version dans cette langue.';
  }
  return MESSAGES[error?.code] || repli;
}

// Lot 4 : une carte de l'app peut avoir une version par langue (une ligne de
// cartes_graphiques chacune, même groupe). Rend toutes les versions, la
// version demandée (sinon la française, sinon la première) avec ses pages et
// ses zones.
export async function lireCarteGraphique(etabId, carteId, versionId = null) {
  const { data: cartes, error } = await supabase.from('cartes_graphiques')
    .select('*')
    .eq('etablissement_id', etabId)
    .eq('carte_id', carteId)
    .order('created_at', { ascending: true });
  if (error) return { erreur: error };
  const versions = cartes || [];
  const carte = versions.find((c) => c.id === versionId)
    || versions.find((c) => (c.langue || 'fr') === 'fr')
    || versions[0] || null;
  const r = await lirePagesEtZones(carte);
  return r.erreur ? r : { ...r, versions };
}

// Les pages et les zones d'une version (aussi la copie à mettre à jour).
export async function lirePagesEtZones(carte) {
  if (!carte) return { carte: null, pages: [], zones: [] };

  const { data: pages, error: e2 } = await supabase.from('cartes_graphiques_pages')
    .select('*')
    .eq('carte_graphique_id', carte.id)
    .order('ordre', { ascending: true });
  if (e2) return { erreur: e2 };
  const ids = (pages || []).map((p) => p.id);
  if (!ids.length) return { carte, pages: [], zones: [] };

  const { data: zones, error: e3 } = await supabase.from('cartes_graphiques_zones')
    .select('*')
    .in('page_id', ids);
  if (e3) return { erreur: e3 };
  return { carte, pages: pages || [], zones: zones || [] };
}

export async function creerCarteGraphique({ etabId, carteId, nom }) {
  return supabase.from('cartes_graphiques')
    .insert({ etablissement_id: etabId, carte_id: carteId, nom: String(nom || 'Carte').trim().slice(0, 80) || 'Carte' })
    .select()
    .single();
}

export async function ajouterPage({ carteGraphiqueId, etabId, ordre, image_url, largeur, hauteur }) {
  return supabase.from('cartes_graphiques_pages')
    .insert({ carte_graphique_id: carteGraphiqueId, etablissement_id: etabId, ordre, image_url, largeur, hauteur })
    .select()
    .single();
}

// Nouvelle image d'une page, mêmes zones : une carte réimprimée avec la même
// mise en page garde ses zones (elles sont en fractions de la page).
export async function remplacerImagePage(pageId, { image_url, largeur, hauteur }) {
  return supabase.from('cartes_graphiques_pages')
    .update({ image_url, largeur, hauteur })
    .eq('id', pageId)
    .select()
    .single();
}

export async function supprimerPage(pageId) {
  return supabase.from('cartes_graphiques_pages').delete().eq('id', pageId);
}

const CHAMPS_ZONE = ['id', 'page_id', 'etablissement_id', 'x', 'y', 'largeur', 'hauteur', 'plat_id', 'fiche_salle_id'];

export async function enregistrerZone(zone) {
  const ligne = Object.fromEntries(CHAMPS_ZONE.map((k) => [k, zone[k] ?? null]));
  return supabase.from('cartes_graphiques_zones').upsert(ligne).select().single();
}

// Fiches salle posées sur des zones (20.12.2026) : une écriture par fiche.
// maj : [{ id, fiche_salle_id }] de planFichesSalle. Rend { error } au premier refus.
export async function poserFichesZones(etabId, maj) {
  const parFiche = new Map();
  (maj || []).forEach((m) => {
    if (!parFiche.has(m.fiche_salle_id)) parFiche.set(m.fiche_salle_id, []);
    parFiche.get(m.fiche_salle_id).push(m.id);
  });
  for (const [ficheId, ids] of parFiche) {
    const { error } = await supabase.from('cartes_graphiques_zones')
      .update({ fiche_salle_id: ficheId })
      .eq('etablissement_id', etabId)
      .in('id', ids);
    if (error) return { error };
  }
  return { error: null };
}

export async function supprimerZone(id) {
  return supabase.from('cartes_graphiques_zones').delete().eq('id', id);
}

export async function publier(carteGraphiqueId, adresse) {
  return supabase.from('cartes_graphiques')
    .update({ adresse, statut: 'publiee', publiee_le: new Date().toISOString() })
    .eq('id', carteGraphiqueId)
    .select()
    .single();
}

// Lot 3 : heures de service de la carte (plages de tous les jours, heure de
// Zurich). L'adresse d'une carte de la maison sert celle dont une plage couvre
// l'heure (carte_publique) ; sans plage, la carte ne se sert que demandée.
export async function enregistrerPlages(carteGraphiqueId, plages) {
  return supabase.from('cartes_graphiques')
    .update({ plages })
    .eq('id', carteGraphiqueId)
    .select()
    .single();
}

export async function retirerPublication(carteGraphiqueId) {
  return supabase.from('cartes_graphiques')
    .update({ statut: 'brouillon' })
    .eq('id', carteGraphiqueId)
    .select()
    .single();
}

// ─── Langues (lot 4) ─────────────────────────────────────────────────────────
// Une version dans une autre langue : une carte graphique du même groupe, en
// brouillon, avec ses propres pages, zones, adresse et heures. Le groupe est
// posé sur la première version quand elle n'en a pas encore.
export async function ajouterVersion({ etabId, carteId, nom, langue, groupe, plages }) {
  return supabase.from('cartes_graphiques')
    .insert({
      etablissement_id: etabId, carte_id: carteId, langue, groupe,
      nom: String(nom || 'Carte').trim().slice(0, 80) || 'Carte',
      plages: Array.isArray(plages) ? plages : [],
    })
    .select()
    .single();
}

export async function poserGroupe(carteGraphiqueId, groupe) {
  return supabase.from('cartes_graphiques')
    .update({ groupe })
    .eq('id', carteGraphiqueId)
    .select()
    .single();
}

export async function renommerVersion(carteGraphiqueId, nom) {
  return supabase.from('cartes_graphiques')
    .update({ nom: String(nom || '').trim().slice(0, 80) })
    .eq('id', carteGraphiqueId)
    .select()
    .single();
}

// Les pages, les zones et les compteurs de la version partent avec elle.
export async function supprimerVersion(carteGraphiqueId) {
  return supabase.from('cartes_graphiques').delete().eq('id', carteGraphiqueId);
}

// Met une copie à jour d'après planCopie : les ajouts d'abord, les retraits
// ensuite, pour qu'une copie en ligne ne passe jamais par une page vide. Les
// identifiants viennent du plan : les zones visent les pages neuves.
const PAQUET_RETRAIT = 50;
export async function appliquerPlanCopie(etabId, versionId, plan) {
  const deLaMaison = (r) => ({ ...r, etablissement_id: etabId });
  if (plan.pagesAjout.length) {
    const { error } = await supabase.from('cartes_graphiques_pages')
      .insert(plan.pagesAjout.map((p) => deLaMaison({ ...p, carte_graphique_id: versionId })));
    if (error) return { error };
  }
  for (const p of plan.pagesMaj) {
    const { error } = await supabase.from('cartes_graphiques_pages')
      .update({ ordre: p.ordre, largeur: p.largeur, hauteur: p.hauteur })
      .eq('id', p.id);
    if (error) return { error };
  }
  if (plan.zonesAjout.length) {
    const { error } = await supabase.from('cartes_graphiques_zones').insert(plan.zonesAjout.map(deLaMaison));
    if (error) return { error };
  }
  for (let i = 0; i < plan.zonesRetrait.length; i += PAQUET_RETRAIT) {
    const { error } = await supabase.from('cartes_graphiques_zones').delete().in('id', plan.zonesRetrait.slice(i, i + PAQUET_RETRAIT));
    if (error) return { error };
  }
  for (let i = 0; i < plan.pagesRetrait.length; i += PAQUET_RETRAIT) {
    const { error } = await supabase.from('cartes_graphiques_pages').delete().in('id', plan.pagesRetrait.slice(i, i + PAQUET_RETRAIT));
    if (error) return { error };
  }
  return { error: null };
}

// Traductions des plats : la table carte_traductions de l'établissement, que
// la page publique lit (carte_publique). Lecture par l'équipe, écriture avec
// le droit de gérer les fiches (RLS) ; jamais la table traductions, cache du
// traducteur de l'interface que toute l'équipe écrit. La clé est le texte
// français sans ses blancs de bord. Lecture par paquets : la liste part dans
// l'adresse.
const PAQUET_LECTURE = 20;
// perimees : les textes dont la traduction, écrite par la machine avec une
// ancienne consigne, est à refaire (traductionPerimee).
export async function lireTraductions(etabId, langue, sources) {
  const liste = [...new Set((sources || []).filter(Boolean))];
  const paires = new Map();
  const perimees = new Set();
  for (let i = 0; i < liste.length; i += PAQUET_LECTURE) {
    const { data, error } = await supabase.from('carte_traductions')
      .select('source, cible, created_at, updated_at')
      .eq('etablissement_id', etabId)
      .eq('langue', langue)
      .in('source', liste.slice(i, i + PAQUET_LECTURE));
    if (error) return { erreur: error };
    (data || []).forEach((r) => {
      paires.set(r.source, r.cible);
      if (traductionPerimee(r)) perimees.add(r.source);
    });
  }
  return { paires, perimees };
}

// Écrit ou corrige des traductions : une correction remplace la cible.
// machine : traductions du traducteur, created_at et updated_at au même
// instant ; une correction à la main ne pose que updated_at.
export async function ecrireTraductions(etabId, langue, paires, { machine = false } = {}) {
  const quand = new Date().toISOString();
  const rows = (paires || []).filter(([source, cible]) => source && cible)
    .map(([source, cible]) => ({
      etablissement_id: etabId, langue, source, cible, updated_at: quand, ...(machine ? { created_at: quand } : {}),
    }));
  if (!rows.length) return { error: null };
  return supabase.from('carte_traductions').upsert(rows, { onConflict: 'etablissement_id,langue,source_hash' });
}

// ─── QR des tables (lot 2) ───────────────────────────────────────────────────
// Salles et tables du plan, colonnes nommées : le jeton de chaque table sert
// aux chevalets. Lecture de l'équipe de l'établissement (policies du plan).
export async function lireTablesQr(etabId) {
  const [salles, tables] = await Promise.all([
    supabase.from('salles').select('id, nom, ordre, actif').eq('etablissement_id', etabId),
    supabase.from('salle_tables').select('id, nom, forme, actif, salle_id, jeton_qr').eq('etablissement_id', etabId),
  ]);
  if (salles.error) return { erreur: salles.error };
  if (tables.error) return { erreur: tables.error };
  return { salles: salles.data || [], tables: tables.data || [] };
}

// « Changer le QR de cette table » : la base tire un jeton neuf et le rend.
// Droits de l'appelant (policy salle_tables_update) : un refus rend 42501.
export async function changerQrTable(tableId) {
  return supabase.rpc('salle_table_changer_qr', { p_table_id: tableId });
}

export function messageErreurQr(error) {
  if (error?.code === '42501') return 'Seuls ceux qui peuvent modifier le plan de salle changent le QR d’une table.';
  return 'Le QR n’a pas été changé. Réessayez dans un instant.';
}
