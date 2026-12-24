// ─────────────────────────────────────────────────────────────────────────────
// Catalogue des devis Groupes (lot 4b, migration 20261203_devis_catalogue).
//
//   Trois tables par établissement, lues et écrites avec le droit
//   factures_groupes (RLS) : devis_categories, devis_catalogue, devis_modeles.
//   Format camelCase côté app ; les map*DepuisLigne et *VersLigne font le pont.
//
//   Lecture stricte : une lecture en échec rend { data: null, error }, jamais
//   une liste vide (mémoire « lecture vide contre lecture en échec »). Une
//   liste vide est une vraie réponse : un établissement sans catalogue.
//
//   Écritures : chaque appel rend { data, error } avec la ligne relue ; error
//   est un message en français. Rien ne se supprime ici : une catégorie ou une
//   prestation se désactive (une catégorie qui sert est protégée par la base).
//
//   Listes fermées : le front n'écrit que les unités de UNITES et les liens de
//   LIENS_QUANTITE (referentiel.js) ; la base ne les contrôle pas.
// ─────────────────────────────────────────────────────────────────────────────

import { FAMILLES, LIENS_QUANTITE, UNITES } from '../modules/groupes/devis/referentiel.js';
import { planDepart, prestationsDepart } from '../modules/groupes/devis/catalogueDepart.js';

export const TABLE_CATEGORIES = 'devis_categories';
export const TABLE_CATALOGUE = 'devis_catalogue';
export const TABLE_MODELES = 'devis_modeles';

export const GENRES = ['prestation', 'taxe', 'debours'];
const UNITES_IDS = UNITES.map((u) => u.id);
const LIENS_IDS = LIENS_QUANTITE.map((l) => l.id);
const FAMILLES_IDS = FAMILLES.map((f) => f.id);

const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);

// Message lisible d'une erreur Supabase ; la base dit en clair ce que ses
// déclencheurs refusent (23514, message en français).
export function messageErreur(error) {
  if (!error) return null;
  if (typeof error === 'string') return error;
  const code = String(error.code || '');
  if (RELATION_ABSENTE.has(code)) return "Le catalogue des devis n’est pas encore activé sur la base de données.";
  if (code === '42501') return "Vous n’avez pas les droits pour cette action.";
  if (code === '23503') return 'Cette catégorie sert encore à des prestations : désactivez-la plutôt.';
  if (code === '23514' && /^(Code de TVA inconnu|Cette catégorie|L['’]établissement|Nous ne reconnaissons pas le code de TVA|La catégorie et la prestation|Vous ne pouvez pas attribuer une catégorie)/.test(String(error.message || ''))) return error.message;
  if (code === '23514' || code === '23502') return 'Vérifiez les informations saisies. L’une des valeurs n’a pas été acceptée.';
  return 'Nous avons rencontré un problème technique. Vous pouvez réessayer ou contacter le support.';
}

const texte = (v) => { const t = String(v ?? '').trim(); return t || null; };
const ordre = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const prixOuNul = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[\s']/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const sansIndefinis = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

// ── Correspondances base ↔ app ───────────────────────────────────────────────
export function categorieDepuisLigne(r) {
  return {
    id: r.id,
    etablissementId: r.etablissement_id,
    famille: r.famille || 'autre',
    nom: r.nom || '',
    tvaCodeDefaut: r.tva_code_defaut || null,
    ordre: ordre(r.ordre),
    actif: r.actif !== false,
  };
}

export function categorieVersLigne(c) {
  return sansIndefinis({
    famille: c.famille === undefined ? undefined : (FAMILLES_IDS.includes(c.famille) ? c.famille : 'autre'),
    nom: c.nom === undefined ? undefined : texte(c.nom),
    tva_code_defaut: c.tvaCodeDefaut === undefined ? undefined : (c.tvaCodeDefaut || null),
    ordre: c.ordre === undefined ? undefined : ordre(c.ordre),
    actif: c.actif === undefined ? undefined : c.actif !== false,
  });
}

export function prestationDepuisLigne(r) {
  return {
    id: r.id,
    etablissementId: r.etablissement_id,
    categorieId: r.categorie_id || null,
    nom: r.nom || '',
    description: r.description || '',
    prixIndicatif: r.prix_indicatif === null || r.prix_indicatif === undefined ? null : Number(r.prix_indicatif),
    unite: r.unite || null,
    quantiteLien: r.quantite_lien || null,
    genre: GENRES.includes(r.genre) ? r.genre : 'prestation',
    tvaCode: r.tva_code || null,
    actif: r.actif !== false,
    ordre: ordre(r.ordre),
  };
}

// Une taxe ou un débours ne porte jamais de TVA : son code est effacé.
export function prestationVersLigne(p) {
  const genre = p.genre === undefined ? undefined : (GENRES.includes(p.genre) ? p.genre : 'prestation');
  const ligne = sansIndefinis({
    categorie_id: p.categorieId === undefined ? undefined : (p.categorieId || null),
    nom: p.nom === undefined ? undefined : texte(p.nom),
    description: p.description === undefined ? undefined : texte(p.description),
    prix_indicatif: p.prixIndicatif === undefined ? undefined : prixOuNul(p.prixIndicatif),
    unite: p.unite === undefined ? undefined : p.unite,
    quantite_lien: p.quantiteLien === undefined ? undefined : (p.quantiteLien || null),
    genre,
    tva_code: p.tvaCode === undefined ? undefined : (p.tvaCode || null),
    actif: p.actif === undefined ? undefined : p.actif !== false,
    ordre: p.ordre === undefined ? undefined : ordre(p.ordre),
  });
  if (genre && genre !== 'prestation') ligne.tva_code = null;
  return ligne;
}

// Ce que le front refuse d'écrire : une unité ou un lien hors des listes
// fermées, un nom vide. Rend un message ou null.
export function refusPrestation(ligne, { creation = false } = {}) {
  if ((creation || 'nom' in ligne) && !ligne.nom) return 'Indiquez le nom de la prestation pour continuer.';
  if ((creation || 'unite' in ligne) && !UNITES_IDS.includes(ligne.unite)) return "Choisissez l’unité de la prestation.";
  if (ligne.quantite_lien && !LIENS_IDS.includes(ligne.quantite_lien)) return 'Ce lien de quantité est inconnu.';
  return null;
}

export function modeleDepuisLigne(r) {
  return {
    id: r.id,
    etablissementId: r.etablissement_id,
    nom: r.nom || '',
    typeGroupe: r.type_groupe || null,
    contenu: r.contenu && typeof r.contenu === 'object' && !Array.isArray(r.contenu) ? r.contenu : { v: 2, blocs: [] },
    actif: r.actif !== false,
    createdAt: r.created_at || null,
  };
}

export function modeleVersLigne(m) {
  return sansIndefinis({
    nom: m.nom === undefined ? undefined : texte(m.nom),
    type_groupe: m.typeGroupe === undefined ? undefined : (m.typeGroupe || null),
    contenu: m.contenu === undefined ? undefined : m.contenu,
    actif: m.actif === undefined ? undefined : m.actif !== false,
  });
}

const parOrdre = (a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, 'fr');

// ── Service ──────────────────────────────────────────────────────────────────
/**
 * Fabrique le service sur un client Supabase donné (tests : client simulé).
 * @param {() => Promise<object>|object} obtenirClient  rend le client supabase-js
 */
export function creerServiceCatalogue(obtenirClient) {
  async function lire(table, etablissementId, depuisLigne, tri) {
    if (!etablissementId) return { data: null, error: 'Choisissez l’établissement que vous souhaitez utiliser.' };
    try {
      const client = await obtenirClient();
      const { data, error } = await client.from(table).select('*').eq('etablissement_id', etablissementId);
      if (error) { console.error(`[devisCatalogue] lecture ${table}`, error); return { data: null, error: messageErreur(error) }; }
      if (!Array.isArray(data)) return { data: null, error: 'Nous n’avons pas pu lire la réponse de la base de données.' };
      return { data: data.map(depuisLigne).sort(tri), error: null };
    } catch (e) {
      console.error(`[devisCatalogue] lecture ${table}`, e);
      return { data: null, error: 'Nous n’avons pas pu récupérer le catalogue. Vérifiez votre connexion.' };
    }
  }

  async function ecrire(construire, depuisLigne) {
    try {
      const client = await obtenirClient();
      const { data, error } = await construire(client);
      if (error) { console.error('[devisCatalogue] écriture', error); return { data: null, error: messageErreur(error) }; }
      const ligne = Array.isArray(data) ? data[0] : data;
      if (!ligne) return { data: null, error: "Vous n’avez pas les droits pour cette action." };
      return { data: depuisLigne(ligne), error: null };
    } catch (e) {
      console.error('[devisCatalogue] écriture', e);
      return { data: null, error: 'Vos modifications n’ont pas été enregistrées. Vérifiez votre connexion.' };
    }
  }

  const inserer = (table, valeurs, depuisLigne) => ecrire((c) => c.from(table).insert(valeurs).select('*').single(), depuisLigne);
  const mettreAJour = (table, id, valeurs, depuisLigne) => ecrire((c) => c.from(table).update(valeurs).eq('id', id).select('*'), depuisLigne);

  const listerCategories = (etab) => lire(TABLE_CATEGORIES, etab, categorieDepuisLigne, parOrdre);
  const listerPrestations = (etab) => lire(TABLE_CATALOGUE, etab, prestationDepuisLigne, parOrdre);
  const listerModeles = (etab) => lire(TABLE_MODELES, etab, modeleDepuisLigne, (a, b) => a.nom.localeCompare(b.nom, 'fr'));

  // Les trois listes, ou la première erreur rencontrée.
  async function lireCatalogue(etab) {
    const [categories, prestations, modeles] = await Promise.all([listerCategories(etab), listerPrestations(etab), listerModeles(etab)]);
    const erreur = categories.error || prestations.error || modeles.error;
    if (erreur) return { data: null, error: erreur };
    return { data: { categories: categories.data, prestations: prestations.data, modeles: modeles.data }, error: null };
  }

  // ── Catégories ──
  function creerCategorie(etab, champs) {
    const ligne = categorieVersLigne({ famille: 'autre', ordre: 0, actif: true, tvaCodeDefaut: null, ...champs });
    if (!ligne.nom) return Promise.resolve({ data: null, error: 'Indiquez le nom de la catégorie pour continuer.' });
    return inserer(TABLE_CATEGORIES, { ...ligne, etablissement_id: etab }, categorieDepuisLigne);
  }
  function modifierCategorie(id, champs) {
    const ligne = categorieVersLigne(champs);
    if ('nom' in ligne && !ligne.nom) return Promise.resolve({ data: null, error: 'Indiquez le nom de la catégorie pour continuer.' });
    return mettreAJour(TABLE_CATEGORIES, id, ligne, categorieDepuisLigne);
  }
  const activerCategorie = (id, actif) => mettreAJour(TABLE_CATEGORIES, id, { actif: Boolean(actif) }, categorieDepuisLigne);

  // ── Prestations ──
  function creerPrestation(etab, champs) {
    const ligne = prestationVersLigne({ genre: 'prestation', actif: true, ordre: 0, ...champs });
    const refus = refusPrestation(ligne, { creation: true });
    if (refus) return Promise.resolve({ data: null, error: refus });
    return inserer(TABLE_CATALOGUE, { ...ligne, etablissement_id: etab }, prestationDepuisLigne);
  }
  function modifierPrestation(id, champs) {
    const ligne = prestationVersLigne(champs);
    const refus = refusPrestation(ligne);
    if (refus) return Promise.resolve({ data: null, error: refus });
    return mettreAJour(TABLE_CATALOGUE, id, ligne, prestationDepuisLigne);
  }
  const activerPrestation = (id, actif) => mettreAJour(TABLE_CATALOGUE, id, { actif: Boolean(actif) }, prestationDepuisLigne);
  // Copie au même nom, juste après l'original ; elle naît active.
  function dupliquerPrestation(p) {
    const { id, etablissementId, ...champs } = p;
    return creerPrestation(etablissementId, { ...champs, actif: true, ordre: (Number(p.ordre) || 0) + 1 });
  }

  // ── Modèles ──
  function creerModele(etab, champs) {
    const ligne = modeleVersLigne({ actif: true, typeGroupe: null, ...champs });
    if (!ligne.nom) return Promise.resolve({ data: null, error: 'Indiquez le nom du modèle pour continuer.' });
    if (!ligne.contenu || typeof ligne.contenu !== 'object' || Array.isArray(ligne.contenu)) {
      return Promise.resolve({ data: null, error: 'Nous n’avons pas pu lire ce contenu du modèle.' });
    }
    return inserer(TABLE_MODELES, { ...ligne, etablissement_id: etab }, modeleDepuisLigne);
  }
  function modifierModele(id, champs) {
    const ligne = modeleVersLigne(champs);
    if ('nom' in ligne && !ligne.nom) return Promise.resolve({ data: null, error: 'Indiquez le nom du modèle pour continuer.' });
    return mettreAJour(TABLE_MODELES, id, ligne, modeleDepuisLigne);
  }
  const activerModele = (id, actif) => mettreAJour(TABLE_MODELES, id, { actif: Boolean(actif) }, modeleDepuisLigne);
  function dupliquerModele(m) {
    return creerModele(m.etablissementId, { nom: m.nom, typeGroupe: m.typeGroupe, contenu: m.contenu, actif: true });
  }

  // Réordonner : l'ordre suit la liste d'ids donnée (1, 2, 3…). Rend la
  // première erreur rencontrée.
  async function reordonner(table, ids) {
    const depuisLigne = table === TABLE_CATEGORIES ? categorieDepuisLigne : prestationDepuisLigne;
    const resultats = await Promise.all((ids || []).map((id, i) => mettreAJour(table, id, { ordre: i + 1 }, depuisLigne)));
    const echec = resultats.find((r) => r.error);
    return echec ? { data: null, error: echec.error } : { data: resultats.map((r) => r.data), error: null };
  }

  // Catalogue de départ (catalogueDepart.js) : catégories manquantes, puis
  // les prestations, sans prix ni taux. Une catégorie déjà là (même famille,
  // même nom) est reprise.
  async function creerCatalogueDepart(etab, categoriesExistantes = []) {
    if (!etab) return { data: null, error: 'Choisissez l’établissement que vous souhaitez utiliser.' };
    const { categoriesACreer, idsExistants } = planDepart(categoriesExistantes);
    const ids = { ...idsExistants };
    let categoriesCreees = [];
    try {
      const client = await obtenirClient();
      if (categoriesACreer.length) {
        const { data, error } = await client.from(TABLE_CATEGORIES).insert(categoriesACreer.map((c) => ({
          etablissement_id: etab, famille: c.famille, nom: c.nom, tva_code_defaut: null, ordre: c.ordre, actif: true,
        }))).select('*');
        if (error) { console.error('[devisCatalogue] catalogue de départ', error); return { data: null, error: messageErreur(error) }; }
        categoriesCreees = (Array.isArray(data) ? data : []).map(categorieDepuisLigne);
        categoriesACreer.forEach((c) => {
          const lue = categoriesCreees.find((x) => x.famille === c.famille && x.nom === c.nom);
          if (lue) ids[c.cle] = lue.id;
        });
        if (categoriesCreees.length !== categoriesACreer.length) return { data: null, error: "Vous n’avez pas les droits pour cette action." };
      }
      const lignes = prestationsDepart(ids).map((p) => ({ ...prestationVersLigne(p), etablissement_id: etab }));
      const { data, error } = await client.from(TABLE_CATALOGUE).insert(lignes).select('*');
      if (error) { console.error('[devisCatalogue] catalogue de départ', error); return { data: null, error: messageErreur(error) }; }
      return { data: { categories: categoriesCreees, prestations: (Array.isArray(data) ? data : []).map(prestationDepuisLigne) }, error: null };
    } catch (e) {
      console.error('[devisCatalogue] catalogue de départ', e);
      return { data: null, error: 'Vos modifications n’ont pas été enregistrées. Vérifiez votre connexion.' };
    }
  }

  return {
    listerCategories, listerPrestations, listerModeles, lireCatalogue,
    creerCategorie, modifierCategorie, activerCategorie,
    creerPrestation, modifierPrestation, activerPrestation, dupliquerPrestation,
    creerModele, modifierModele, activerModele, dupliquerModele,
    reordonner, creerCatalogueDepart,
  };
}

// Client de src/services/supabase.js, chargé au premier appel : ce fichier se
// teste sous node sans monter le client du navigateur.
export const catalogueDevis = creerServiceCatalogue(() => import('./supabase.js').then((m) => m.supabase));
