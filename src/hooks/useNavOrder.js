import React from 'react';
import { dbService } from '../services/dbService.js';
import { readJson, writeJson } from '../utils/storage.js';

// ─────────────────────────────────────────────────────────────────────────────
// Ordre des modules dans le menu, choisi par le consultant et partagé par TOUS
// les comptes (app_settings.nav_order : lecture pour tous, écriture consultant
// seulement par RLS). Valeur : JSON [{ id, group }] dans l'ordre d'affichage.
// Depuis la refonte en catégories (01.12.2026), seul l'ordre est lu : la
// catégorie d'un module est celle de moduleConfig (CATEGORIES_MENU), le champ
// `group` reste écrit pour les sessions ouvertes sur un paquet plus ancien.
//
// Un module ajouté au code après l'enregistrement de l'ordre n'y figure pas :
// il se place à la fin de sa catégorie, jamais masqué.
// Copie locale (sc_nav_order) : le menu s'affiche tout de suite dans le bon
// ordre au démarrage, avant la réponse de Supabase.
// ─────────────────────────────────────────────────────────────────────────────

const SETTING_KEY = 'nav_order';
const CACHE_KEY = 'sc_nav_order';

export function parseNavOrder(value) {
  if (!value) return null;
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(parsed)) return null;
    const clean = parsed.filter((e) => e && typeof e.id === 'string');
    return clean.length ? clean : null;
  } catch {
    return null;
  }
}

export function applyNavOrder(items, order) {
  if (!order?.length) return items;
  const pos = new Map(order.map((e, i) => [e.id, i]));
  const result = items
    .filter((item) => pos.has(item.id))
    .sort((a, b) => pos.get(a.id) - pos.get(b.id));
  items.filter((item) => !pos.has(item.id)).forEach((item) => {
    // Entrée rattachée à un module (moduleConfig, rattacheA) : juste après lui,
    // s'il est de la même catégorie.
    let at = item.rattacheA ? result.findIndex((r) => r.id === item.rattacheA && r.categorie === item.categorie) : -1;
    if (at !== -1) {
      result.splice(at + 1, 0, item);
      return;
    }
    for (let k = result.length - 1; k >= 0; k -= 1) {
      if (result[k].categorie === item.categorie) { at = k; break; }
    }
    if (at === -1) result.push(item);
    else result.splice(at + 1, 0, item);
  });
  return result;
}

export function useNavOrder() {
  const [order, setOrder] = React.useState(() => parseNavOrder(readJson(CACHE_KEY, null)));

  React.useEffect(() => {
    let mounted = true;
    const db = dbService.getDb();
    if (!db?.getSetting) return undefined;
    db.getSetting(SETTING_KEY).then((value) => {
      if (!mounted) return;
      const parsed = parseNavOrder(value);
      setOrder(parsed);
      writeJson(CACHE_KEY, parsed);
    }).catch(() => { /* lecture en échec : on garde la copie locale */ });
    return () => { mounted = false; };
  }, []);

  const save = React.useCallback(async (nextOrder) => {
    const db = dbService.getDb();
    if (!db?.setSetting) throw new Error('La connexion n’est pas disponible pour le moment.');
    const clean = parseNavOrder(nextOrder);
    await db.setSetting(SETTING_KEY, clean ? JSON.stringify(clean) : '');
    setOrder(clean);
    writeJson(CACHE_KEY, clean);
  }, []);

  return { order, save };
}
