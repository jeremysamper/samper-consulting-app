// ─────────────────────────────────────────────────────────────────────────────
// Lecture du menu par catégories d'avant (02.12.2026), remplacé partout par les
// quatre espaces le 24.12.2026 (utils/espaces.js). Plus rien ne l'écrit.
//
//   { v: 2, categories: [{ id, label, icone, modules: [ids] }] }
//
// Celui de l'établissement vit dans reglages_maison.menu, celui de la personne
// dans user_settings (clé menu_perso:<etablissement_id>). Un établissement ou
// une personne qui avait rangé son menu retrouve cet ordre au départ de ses
// espaces (appliquerMenuV2).
//
// Fonction pure : testée par menuConfig.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

export const MAX_CATEGORIES = 12;
const MAX_NOM_CATEGORIE = 40;
const MAX_ID = 40;

function nettoyerNom(valeur) {
  return String(valeur || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NOM_CATEGORIE);
}

// Lecture prudente d'une configuration venue de la base ou du poste : rien
// d'illisible ne passe. Rend null quand il n'y a rien à reprendre (valeur
// absente, objet vide, aucune catégorie lisible).
export function lireConfig(valeur) {
  let brut = valeur;
  if (typeof brut === 'string') {
    try { brut = JSON.parse(brut); } catch { return null; }
  }
  if (!brut || typeof brut !== 'object' || !Array.isArray(brut.categories)) return null;
  const ids = new Set();
  const modulesVus = new Set();
  const categories = [];
  for (const c of brut.categories) {
    if (categories.length >= MAX_CATEGORIES) break;
    if (!c || typeof c !== 'object') continue;
    const id = typeof c.id === 'string' ? c.id.trim().slice(0, MAX_ID) : '';
    const label = nettoyerNom(c.label);
    if (!id || !label || ids.has(id)) continue;
    ids.add(id);
    const modules = [];
    (Array.isArray(c.modules) ? c.modules : []).forEach((m) => {
      if (typeof m !== 'string' || !m || modulesVus.has(m)) return;
      modulesVus.add(m);
      modules.push(m);
    });
    categories.push({ id, label, icone: typeof c.icone === 'string' && c.icone ? c.icone : null, modules });
  }
  return categories.length ? { v: 2, categories } : null;
}
