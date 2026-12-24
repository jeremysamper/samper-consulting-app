// Contrôles de la base sur le catalogue des devis (migration
// 20261203_devis_catalogue, lot 4a), rejoués par la démo avant toute écriture,
// avec les codes et les messages de la production :
//   - déclencheurs devis_categories_coherence et devis_catalogue_coherence
//     (23514) : établissement d'une catégorie figé, catégorie d'une prestation
//     du même établissement, code de TVA posé connu de tva_taux ;
//   - contraintes NOT NULL (23502) et CHECK (23514) des trois tables ;
//   - clé étrangère on delete restrict : une catégorie qui sert ne se supprime
//     pas (23503).
// Ordre de la base : le déclencheur BEFORE d'abord, puis NOT NULL, puis CHECK.
// Fonction pure : la base en mémoire est passée en argument.

export const TABLES_CATALOGUE = ['devis_categories', 'devis_catalogue', 'devis_modeles'];
export const FAMILLES_BASE = ['restauration', 'boissons', 'privatisation', 'hebergement', 'organisation', 'autre'];
export const GENRES_BASE = ['prestation', 'taxe', 'debours'];

export const REFUS_ETAB_CATEGORIE = 'Vous ne pouvez pas attribuer une catégorie de devis à un autre établissement.';
export const REFUS_CATEGORIE_AUTRE_ETAB = 'La catégorie et la prestation doivent appartenir au même établissement.';
export const refusTvaInconnue = (code) => `Nous ne reconnaissons pas le code de TVA « ${code} ».`;
export const REFUS_CATEGORIE_QUI_SERT = 'update or delete on table "devis_categories" violates foreign key constraint '
  + '"devis_catalogue_categorie_id_fkey" on table "devis_catalogue"';

const OBLIGATOIRES = {
  devis_categories: ['etablissement_id', 'famille', 'nom', 'ordre', 'actif'],
  devis_catalogue: ['etablissement_id', 'nom', 'unite', 'genre', 'actif', 'ordre'],
  devis_modeles: ['etablissement_id', 'nom', 'contenu', 'actif'],
};

const refus = (code, message) => ({ code, message });
const vide = (v) => v === null || v === undefined;
const change = (type, nouvelle, ancienne, col) => type === 'INSERT' || nouvelle[col] !== ancienne?.[col];
const codeConnu = (db, code) => (db.tva_taux || []).some((t) => t.code === code);

function declencheur(type, table, n, a, db) {
  if (table === 'devis_categories') {
    if (type === 'UPDATE' && n.etablissement_id !== a?.etablissement_id) return refus('23514', REFUS_ETAB_CATEGORIE);
    if (!vide(n.tva_code_defaut) && change(type, n, a, 'tva_code_defaut') && !codeConnu(db, n.tva_code_defaut)) {
      return refus('23514', refusTvaInconnue(n.tva_code_defaut));
    }
  }
  if (table === 'devis_catalogue') {
    if (!vide(n.categorie_id)
        && (change(type, n, a, 'categorie_id') || change(type, n, a, 'etablissement_id'))) {
      const cat = (db.devis_categories || []).find((c) => c.id === n.categorie_id);
      if (!cat || cat.etablissement_id !== n.etablissement_id) return refus('23514', REFUS_CATEGORIE_AUTRE_ETAB);
    }
    if (!vide(n.tva_code) && change(type, n, a, 'tva_code') && !codeConnu(db, n.tva_code)) {
      return refus('23514', refusTvaInconnue(n.tva_code));
    }
  }
  return null;
}

function contraintes(table, n) {
  const manque = OBLIGATOIRES[table].find((c) => vide(n[c]));
  if (manque) return refus('23502', `null value in column "${manque}" of relation "${table}" violates not-null constraint`);
  const viole = (nom) => refus('23514', `new row for relation "${table}" violates check constraint "${table}_${nom}_check"`);
  if (table === 'devis_categories' && !FAMILLES_BASE.includes(n.famille)) return viole('famille');
  if (table === 'devis_catalogue' && !GENRES_BASE.includes(n.genre)) return viole('genre');
  const objet = n.contenu !== null && typeof n.contenu === 'object' && !Array.isArray(n.contenu);
  if (table === 'devis_modeles' && !objet) return viole('contenu');
  return null;
}

// { code, message } du refus de la base, ou null si l'écriture passe.
export function refusCatalogue(type, table, nouvelle, ancienne, db) {
  if (!TABLES_CATALOGUE.includes(table)) return null;
  if (type === 'DELETE') {
    const sert = table === 'devis_categories'
      && (db.devis_catalogue || []).some((p) => p.categorie_id === ancienne?.id);
    return sert ? refus('23503', REFUS_CATEGORIE_QUI_SERT) : null;
  }
  return declencheur(type, table, nouvelle, ancienne, db) || contraintes(table, nouvelle);
}
