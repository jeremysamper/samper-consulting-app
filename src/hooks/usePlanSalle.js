import { useMemo } from 'react';
import { supabase } from '../services/supabase.js';

const TABLE_PLAN   = 'salle_tables';
const TABLE_LIENS  = 'reservation_tables';
const TABLE_SALLES = 'salles';
const TABLE_AJUST  = 'salle_tables_service';
const TABLE_DECOR  = 'salle_elements';

// Codes « table ou colonne absente » : la migration n'est pas passée.
const CODES_SCHEMA_ABSENT = new Set(['42P01', 'PGRST205', '42703', 'PGRST204']);

// Canevas virtuel du plan et pas de la grille : planSalleCanevas.js, sans
// dépendance, pour que les fonctions pures qui les lisent (plan du service de
// la caisse) se testent sous Node. Rendus ici pour les lecteurs d'avant.
export { PLAN_W, PLAN_H, PLAN_GRID } from './planSalleCanevas.js';
import { tailleParDefaut } from '../modules/salle/planEchelle.js';

// Le plan de salle repose sur des tables ajoutées par les migrations
// 20260817. Tant qu'elles ne sont pas passées, PostgREST répond « relation
// inconnue », un cas qu'il faut nommer et non noyer dans un « erreur
// technique » générique : c'est une installation incomplète, pas une panne,
// et la personne qui la lit doit savoir quoi faire.
const MESSAGE_SCHEMA_ABSENT =
  'Pour activer le plan de salle, contactez le support. Mises à jour requises · 20260817_plan_salle et 20260817_plan_salle_espaces.';

const MESSAGES = {
  '23505': 'Doublon : cette table est déjà attribuée, ou une salle porte déjà ce nom.',
  '23503': 'Réservation ou table introuvable.',
  '23514': 'Valeur hors limites (nom vide, places ou position invalides).',
  '42501': "Vous n’avez pas les droits pour modifier le plan de salle.",
  // Table absente : 42P01 côté Postgres, PGRST205 côté cache de schéma PostgREST
  '42P01':    MESSAGE_SCHEMA_ABSENT,
  'PGRST205': MESSAGE_SCHEMA_ABSENT,
  // Colonne absente : la première migration est passée, pas la seconde
  '42703':    MESSAGE_SCHEMA_ABSENT,
  'PGRST204': MESSAGE_SCHEMA_ABSENT,
};

function mapError(error) {
  if (!error) return null;
  console.error('[usePlanSalle] erreur Supabase', error);
  const code = String(error.code || '');
  if (MESSAGES[code]) return MESSAGES[code];
  // Repli sur le texte : selon la version, PostgREST renvoie le détail dans
  // `message` sans toujours renseigner un code exploitable.
  const texte = `${error.message || ''} ${error.details || ''}`.toLowerCase();
  if (/schema cache|does not exist|relation .* does not exist/.test(texte)) {
    return MESSAGE_SCHEMA_ABSENT;
  }
  return 'Nous avons rencontré un problème technique. Vous pouvez réessayer ou contacter le support.';
}

// Gabarits par forme, à l'échelle de la salle : planEchelle.js, sans
// dépendance, pour que les calculs se testent sous Node. Rendu ici pour les
// lecteurs d'avant.
export { tailleParDefaut };

/**
 * Plan de salle : les tables (le mobilier) et leur placement (qui est assis
 * où pour un service donné).
 *
 * Comme useReservations, le retour est mémoïsé : les références des fonctions
 * restent stables tant que etablissementId ne change pas.
 *
 * Toutes les lectures renvoient { data, error } et JAMAIS un tableau vide en
 * cas d'échec : un plan vide et un plan qu'on n'a pas réussi à lire ne se
 * ressemblent pas du tout à l'écran, et confondre les deux afficherait
 * « aucune table » à une brigade dont le plan est simplement hors de portée.
 */
export function usePlanSalle(etablissementId) {
  return useMemo(() => {
    // ── Les salles ────────────────────────────────────────────────────
    async function listSalles() {
      const { data, error } = await supabase
        .from(TABLE_SALLES)
        .select('*')
        .eq('etablissement_id', etablissementId);
      if (error) return { data: null, error: mapError(error) };
      // Tri client : `ordre` d'abord, nom en départage. Trier dans .order()
      // rendrait l'ordre dépendant du serveur alors que la maison le choisit.
      const rows = [...(data || [])].sort((a, b) =>
        (a.ordre ?? 0) - (b.ordre ?? 0)
        || String(a.nom).localeCompare(String(b.nom), undefined, { numeric: true }));
      return { data: rows, error: null };
    }

    async function createSalle(nom, ordre = 0) {
      const { data, error } = await supabase
        .from(TABLE_SALLES)
        .insert({ etablissement_id: etablissementId, nom: String(nom).trim(), ordre })
        .select()
        .single();
      if (error) return { data: null, error: mapError(error) };
      return { data, error: null };
    }

    async function updateSalle(id, partial) {
      const { data, error } = await supabase
        .from(TABLE_SALLES)
        .update({ ...partial, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();
      if (error) return { data: null, error: mapError(error) };
      return { data, error: null };
    }

    // Supprimer une salle emporte ses tables (ON DELETE CASCADE), donc leur
    // placement. C'est pour ça que l'appelant confirme en annonçant le nombre
    // de tables perdues.
    async function deleteSalle(id) {
      const { error } = await supabase.from(TABLE_SALLES).delete().eq('id', id);
      if (error) return { error: mapError(error) };
      return { error: null };
    }

    // ── Le plan (mobilier) ────────────────────────────────────────────
    async function listTables() {
      const { data, error } = await supabase
        .from(TABLE_PLAN)
        .select('*')
        .eq('etablissement_id', etablissementId)
        .order('nom');
      if (error) return { data: null, error: mapError(error) };
      return { data: data || [], error: null };
    }

    async function createTable(partial) {
      const forme  = partial.forme || 'ronde';
      const places = partial.nb_places ?? 2;
      // `echelle` : celle de la salle, pour une table posée sans taille.
      // Elle n'est pas une colonne de la table.
      const taille = tailleParDefaut(forme, places, partial.echelle);
      const { data, error } = await supabase
        .from(TABLE_PLAN)
        .insert({
          etablissement_id: etablissementId,
          salle_id:  partial.salle_id ?? null,
          nom:       String(partial.nom ?? '').trim(),
          nb_places: places,
          forme,
          pos_x:     partial.pos_x ?? 40,
          pos_y:     partial.pos_y ?? 40,
          largeur:   partial.largeur ?? taille.largeur,
          hauteur:   partial.hauteur ?? taille.hauteur,
          actif:     partial.actif ?? true,
        })
        .select()
        .single();
      if (error) return { data: null, error: mapError(error) };
      return { data, error: null };
    }

    async function updateTable(id, partial) {
      const { data, error } = await supabase
        .from(TABLE_PLAN)
        .update({ ...partial, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();
      if (error) return { data: null, error: mapError(error) };
      return { data, error: null };
    }

    // Suppression franche : une table retirée du plan emporte ses liaisons
    // (ON DELETE CASCADE). Pour retirer une table d'un service sans perdre
    // le meuble, passer par actif = false.
    async function deleteTable(id) {
      const { error } = await supabase.from(TABLE_PLAN).delete().eq('id', id);
      if (error) return { error: mapError(error) };
      return { error: null };
    }

    // Taille des tables d'une salle : l'échelle d'abord (elle porte le droit
    // et prouve que la colonne existe : un refus n'a rien écrit), puis la
    // géométrie de chaque table, en parallèle.
    // `lignes` : [{ id, pos_x, pos_y, largeur, hauteur }] (planEchelle.js).
    async function redimensionnerSalle(salleId, echelle, lignes) {
      const now = new Date().toISOString();
      const { error: eS } = await supabase
        .from(TABLE_SALLES)
        .update({ echelle_tables: echelle, updated_at: now })
        .eq('id', salleId);
      if (eS) return { error: mapError(eS) };
      const retours = await Promise.all((lignes || []).map((l) => supabase
        .from(TABLE_PLAN)
        .update({ pos_x: l.pos_x, pos_y: l.pos_y, largeur: l.largeur, hauteur: l.hauteur, updated_at: now })
        .eq('id', l.id)));
      const echec = retours.find((r) => r.error);
      if (echec) return { error: mapError(echec.error) };
      return { error: null };
    }

    // ── Le placement (liaisons résa ↔ table) ──────────────────────────
    // Chargé par lot pour toute une journée : une requête par service serait
    // trois allers-retours pour la même information.
    async function listLiensPourResas(reservationIds) {
      const ids = (reservationIds || []).filter(Boolean);
      if (ids.length === 0) return { data: [], error: null };
      const { data, error } = await supabase
        .from(TABLE_LIENS)
        .select('*')
        .in('reservation_id', ids);
      if (error) return { data: null, error: mapError(error) };
      return { data: data || [], error: null };
    }

    async function assigner(reservationId, tableId) {
      const { data, error } = await supabase
        .from(TABLE_LIENS)
        .insert({ reservation_id: reservationId, table_id: tableId })
        .select()
        .single();
      // 23505 = la liaison existe déjà. Reposer une résa sur la table qu'elle
      // occupe déjà n'est pas une erreur pour l'utilisateur : c'est un
      // glisser-déposer qui n'a rien changé.
      if (error && String(error.code) === '23505') {
        return { data: null, error: null, dejaPlace: true };
      }
      if (error) return { data: null, error: mapError(error) };
      return { data, error: null };
    }

    async function retirer(lienId) {
      const { error } = await supabase.from(TABLE_LIENS).delete().eq('id', lienId);
      if (error) return { error: mapError(error) };
      return { error: null };
    }

    // Vider le placement d'une réservation (bouton « retirer du plan »).
    async function retirerToutesPourResa(reservationId) {
      const { error } = await supabase
        .from(TABLE_LIENS)
        .delete()
        .eq('reservation_id', reservationId);
      if (error) return { error: mapError(error) };
      return { error: null };
    }

    // ── Ajustements d'un service (tables déplacées ou rapprochées) ─────
    // Le plan de base ne bouge pas : un service n'écrit que son écart, daté
    // (date + midi/soir). Aucune ligne = plan de base, d'où un plan qui
    // repart propre à chaque nouveau service.
    //
    // Tant que la migration 20261003_plan_salle_service n'est pas passée, la
    // lecture rend une liste vide avec `indispo` : le plan s'affiche comme
    // avant, seul l'ajustement est masqué.
    async function listAjustements(dateService) {
      const { data, error } = await supabase
        .from(TABLE_AJUST)
        .select('*')
        .eq('etablissement_id', etablissementId)
        .eq('date_service', dateService);
      if (error && CODES_SCHEMA_ABSENT.has(String(error.code || ''))) {
        return { data: [], error: null, indispo: true };
      }
      if (error) return { data: null, error: mapError(error) };
      // Quart de tour d'un service (migration 20261005_plan_salle_pivot) :
      // une ligne lue dit si la colonne existe ; sans ligne ce jour-là, une
      // sonde d'une ligne tranche. Sans elle, la rotation en service est
      // masquée plutôt que d'écrire un déplacement sans son quart de tour.
      let pivotIndispo;
      if ((data || []).length) {
        pivotIndispo = !('pivotee' in data[0]);
      } else {
        const { error: eP } = await supabase
          .from(TABLE_AJUST).select('pivotee').eq('etablissement_id', etablissementId).limit(1);
        pivotIndispo = !!eP && CODES_SCHEMA_ABSENT.has(String(eP.code || ''));
      }
      return { data: data || [], error: null, indispo: false, pivotIndispo };
    }

    // Écrit l'écart de plusieurs tables d'un coup (déplacement d'une tablée
    // entière, fusion, quart de tour).
    // `lignes` : [{ table_id, pos_x, pos_y, fusion, pivotee }].
    //
    // Tant que la migration 20261005_plan_salle_pivot n'est pas passée, la
    // colonne `pivotee` est inconnue : on réécrit sans elle (déplacer et
    // rapprocher continuent de marcher) et `pivotIndispo` le signale.
    async function enregistrerAjustements(dateService, service, lignes) {
      if (!lignes.length) return { data: [], error: null };
      const now = new Date().toISOString();
      const ecrire = (avecPivot) => supabase
        .from(TABLE_AJUST)
        .upsert(lignes.map((l) => ({
          etablissement_id: etablissementId,
          date_service: dateService,
          service,
          table_id: l.table_id,
          pos_x: l.pos_x ?? null,
          pos_y: l.pos_y ?? null,
          fusion: l.fusion ?? null,
          ...(avecPivot ? { pivotee: !!l.pivotee } : {}),
          updated_at: now,
        })), { onConflict: 'table_id,date_service,service' })
        .select();
      let { data, error } = await ecrire(true);
      let pivotIndispo = false;
      if (error && CODES_SCHEMA_ABSENT.has(String(error.code || ''))
          && /pivotee/.test(`${error.message || ''} ${error.details || ''}`)) {
        pivotIndispo = true;
        ({ data, error } = await ecrire(false));
      }
      if (error) return { data: null, error: mapError(error), pivotIndispo };
      return { data: data || [], error: null, pivotIndispo };
    }

    // Remet des tables à leur place et seules (supprime leur écart). Sans
    // liste : tout le service repart du plan de base.
    async function effacerAjustements(dateService, service, tableIds = null) {
      let q = supabase
        .from(TABLE_AJUST)
        .delete()
        .eq('etablissement_id', etablissementId)
        .eq('date_service', dateService)
        .eq('service', service);
      if (tableIds) {
        if (!tableIds.length) return { error: null };
        q = q.in('table_id', tableIds);
      }
      const { error } = await q;
      if (error) return { error: mapError(error) };
      return { error: null };
    }

    // ── Le décor (murs, baies, bar, accueil...) ───────────────────────
    // Tant que la migration 20261007_plan_salle_elements n'est pas passée,
    // la lecture rend une liste vide avec `indispo` : le plan s'affiche comme
    // avant, le décor et la place de bar sont masqués.
    async function listElements() {
      const { data, error } = await supabase
        .from(TABLE_DECOR)
        .select('*')
        .eq('etablissement_id', etablissementId);
      if (error && CODES_SCHEMA_ABSENT.has(String(error.code || ''))) {
        return { data: [], error: null, indispo: true };
      }
      if (error) return { data: null, error: mapError(error) };
      return { data: data || [], error: null, indispo: false };
    }

    async function createElement(partial) {
      const { data, error } = await supabase
        .from(TABLE_DECOR)
        .insert({
          etablissement_id: etablissementId,
          salle_id: partial.salle_id,
          type:     partial.type,
          libelle:  partial.libelle ?? null,
          pos_x:    partial.pos_x,
          pos_y:    partial.pos_y,
          largeur:  partial.largeur,
          hauteur:  partial.hauteur,
          rotation: partial.rotation ?? 0,
        })
        .select()
        .single();
      if (error) return { data: null, error: mapError(error) };
      return { data, error: null };
    }

    async function updateElement(id, partial) {
      const { data, error } = await supabase
        .from(TABLE_DECOR)
        .update({ ...partial, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();
      if (error) return { data: null, error: mapError(error) };
      return { data, error: null };
    }

    async function deleteElement(id) {
      const { error } = await supabase.from(TABLE_DECOR).delete().eq('id', id);
      if (error) return { error: mapError(error) };
      return { error: null };
    }

    return {
      listSalles, createSalle, updateSalle, deleteSalle,
      listTables, createTable, updateTable, deleteTable, redimensionnerSalle,
      listLiensPourResas, assigner, retirer, retirerToutesPourResa,
      listAjustements, enregistrerAjustements, effacerAjustements,
      listElements, createElement, updateElement, deleteElement,
    };
  }, [etablissementId]);
}
