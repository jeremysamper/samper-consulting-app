// Démo de l'app : la carte digitale (lot 2). Les tables, la vue et les
// fonctions du lot 2a dans le faux Supabase, et ce que posent la base :
//   - cartes_digitales : une version par ligne, contenu jsonb validé
//     (carte_digitale_contenu_valide, 23514), gel d'une version en ligne ou
//     archivée, suppression d'un brouillon seulement, une seule version par
//     heure de mise en ligne (23505), auteur et dates posés par la base ;
//   - cartes_digitales_versions : la vue, statut lu sur la date
//     (statutsDesVersions, la même règle que l'écran) ;
//   - carte_digitale_etats : écrite par carte_digitale_poser_etat seulement ;
//   - carte_digitale_suggestions : gérées comme les versions ;
//   - droits : lire pour l'équipe de la maison, gérer pour consultant, patron
//     et resp_cuisine, épuisé et masqué pour les rôles qui ont la page
//     Cartes & Recettes par défaut.
// Données de la maison de démo : une version en ligne, une archivée, une
// programmée, un brouillon, deux états, une suggestion. Testé dans
// gardesCarteDigitale.test.mjs.
import { contenuDepuisCartes } from '../carteDigitale/fiches.js';
import { validerContenu, copieContenu } from '../carteDigitale/contenu.js';
import { statutsDesVersions } from '../carteDigitale/statuts.js';

export const TABLES_CARTE_DIGITALE = ['cartes_digitales', 'cartes_digitales_versions', 'carte_digitale_etats', 'carte_digitale_suggestions'];
export const VUE_VERSIONS = 'cartes_digitales_versions';
export const ROLES_GERER = ['consultant', 'patron', 'resp_cuisine'];
export const ROLES_ETAT = ['consultant', 'patron', 'resp_cuisine', 'cuisinier'];

const refus = (message, code = 'P0001') => Object.assign(new Error(message), { code });
const profilDe = (db, uid) => (db.profiles || []).find((p) => p.id === uid) || null;
const accede = (profil, etab) => Boolean(profil && profil.actif !== false && (profil.etablissement_ids || []).includes(etab));
const gere = (db, uid, etab) => {
  const p = profilDe(db, uid);
  return accede(p, etab) && ROLES_GERER.includes(p.role);
};
const posePasse = (v, maintenant) => Boolean(v?.mise_en_ligne_le) && Date.parse(v.mise_en_ligne_le) <= Date.parse(maintenant);
const jourZurichDe = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date(iso));

// Identifiants stables : la même base de démo donne les mêmes identifiants.
function compteur(prefixe) {
  let n = 0;
  return () => `${prefixe}-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

// jour(n) : le jour de Zurich décalé de n jours ; instant(jour, 'HH:MM').
export function donneesCarteDigitaleDemo({ etab, jour, instant, cartes, plats, cartePlats, formats = [] }) {
  const base = contenuDepuisCartes({ cartes, carteIds: ['carte-automne', 'carte-midi'], plats, cartePlats, formats, role: 'patron', nouvelId: compteur('d16c0001') });
  // Régimes cochés à la main sur deux plats.
  const cocher = (nom, regimes) => base.volets.forEach((v) => v.rubriques.forEach((r) => r.articles.forEach((a) => {
    if (a.nom.startsWith(nom)) a.regimes = regimes;
  })));
  cocher('Velouté de courge', ['vegetarien']);
  cocher('Salade d\'automne', ['vegetarien']);
  const premier = base.volets[0]?.rubriques[0]?.articles[0] || null;
  if (premier) premier.en_avant = true;

  // Archivée : la carte d'été, un seul volet.
  const archive = copieContenu(base);
  archive.volets = archive.volets.slice(0, 1).map((v) => ({ ...v, titre: 'Carte d\'été' }));
  // Programmée : la même carte, plus un volet des fêtes daté.
  const programmee = copieContenu(base);
  const idFetes = compteur('d16c0002');
  programmee.volets.push({ id: idFetes(), titre: 'Menu des fêtes', du: jour(14), au: jour(17), rubriques: [{ id: idFetes(), titre: 'Menu', articles: [
    { id: idFetes(), plat_id: null, nom: 'Menu de Saint-Sylvestre en cinq services', description: 'Servi le soir, sur réservation.', prix: [{ libelle: 'Par personne', chf: 145 }], photo: null, regimes: [], en_avant: true },
  ] }] });
  // Brouillon : la carte d'hiver qu'on prépare.
  const brouillon = copieContenu(base);
  brouillon.volets = brouillon.volets.slice(0, 1).map((v) => ({ ...v, titre: 'Carte d\'hiver' }));

  const ligne = (id, titre, contenu, le, cree, par = 'demo-patron', restaureeDe = null) => ({
    id, etablissement_id: etab, titre, contenu, mise_en_ligne_le: le, restauree_de: restaureeDe,
    cree_le: cree, cree_par: par, modifie_le: cree, modifie_par: par,
  });
  const versions = [
    ligne('d16c0000-0000-4000-8000-000000000001', 'Carte d\'été', archive, instant(jour(-110), '08:00'), instant(jour(-112), '17:30')),
    ligne('d16c0000-0000-4000-8000-000000000002', 'Carte d\'automne', base, instant(jour(-50), '08:00'), instant(jour(-52), '16:10'), 'demo-chef'),
    ligne('d16c0000-0000-4000-8000-000000000003', 'Carte d\'automne et fêtes', programmee, instant(jour(10), '06:00'), instant(jour(-2), '15:45')),
    ligne('d16c0000-0000-4000-8000-000000000004', 'Carte d\'hiver', brouillon, null, instant(jour(-1), '10:05'), 'demo-chef'),
  ];
  const articles = base.volets.flatMap((v) => v.rubriques.flatMap((r) => r.articles));
  const etats = [];
  if (articles[1]) etats.push({ etablissement_id: etab, article_id: articles[1].id, plat_id: articles[1].plat_id, epuise_le: jour(0), masque: false, modifie_le: instant(jour(0), '11:20'), modifie_par: 'demo-chef' });
  if (articles[3]) etats.push({ etablissement_id: etab, article_id: articles[3].id, plat_id: articles[3].plat_id, epuise_le: null, masque: true, modifie_le: instant(jour(-3), '18:02'), modifie_par: 'demo-patron' });
  const suggestions = [{
    id: 'd16c0000-0000-4000-8000-000000000101', etablissement_id: etab, titre: 'Truffe blanche d\'Alba', description: 'Râpée à table sur les tagliatelles ou le risotto.', prix_chf: 24, plat_id: null,
    du: jour(-2), au: jour(5), ordre: 0, cree_le: instant(jour(-2), '09:00'), cree_par: 'demo-chef', modifie_le: instant(jour(-2), '09:00'), modifie_par: 'demo-chef',
  }];
  return { cartes_digitales: versions, [VUE_VERSIONS]: [], carte_digitale_etats: etats, carte_digitale_suggestions: suggestions };
}

// La vue, recalculée à chaque lecture.
export function lireVueVersions(db, maintenant) {
  return statutsDesVersions(db.cartes_digitales || [], maintenant);
}

function verifierVersion(ligne) {
  const titre = String(ligne.titre ?? '');
  if (!titre.trim() || titre.length > 120) return refus('new row for relation "cartes_digitales" violates check constraint "cartes_digitales_titre_forme"', '23514');
  if (!validerContenu(ligne.contenu).ok) return refus('new row for relation "cartes_digitales" violates check constraint "cartes_digitales_contenu_forme"', '23514');
  return null;
}

function heureLibre(db, etab, le, saufId) {
  if (!le) return true;
  const t = Date.parse(le);
  return !(db.cartes_digitales || []).some((v) => v.id !== saufId && v.etablissement_id === etab && v.mise_en_ligne_le && Date.parse(v.mise_en_ligne_le) === t);
}
const DOUBLON = () => refus('duplicate key value violates unique constraint "cartes_digitales_heure_unique"', '23505');

function verifierSuggestion(s) {
  const titre = String(s.titre ?? '');
  const jours = (Date.parse(`${s.au}T12:00:00Z`) - Date.parse(`${s.du}T12:00:00Z`)) / 86400000;
  if (!titre.trim() || titre.length > 120
    || (s.description != null && String(s.description).length > 400)
    || (s.prix_chf != null && !(Number(s.prix_chf) > 0))
    || !s.du || !s.au || !(jours >= 0) || jours > 30) {
    return refus('new row for relation "carte_digitale_suggestions" violates check constraint "carte_digitale_suggestions_check"', '23514');
  }
  return null;
}

// Politiques, gardes et contraintes, avant toute écriture par l'API. Rend une
// erreur ou null.
export function refusCarteDigitale(type, table, nouvelle, ancienne, { db, uid, maintenant }) {
  if (!TABLES_CARTE_DIGITALE.includes(table)) return null;
  if (table === VUE_VERSIONS || table === 'carte_digitale_etats') return refus(`permission denied for table ${table}`, '42501');
  const etab = (ancienne || nouvelle)?.etablissement_id;
  if (!gere(db, uid, etab)) return refus(`new row violates row-level security policy for table "${table}"`, '42501');
  if (type === 'UPDATE' && nouvelle.etablissement_id !== ancienne.etablissement_id) return refus(`new row violates row-level security policy for table "${table}"`, '42501');
  if (table === 'carte_digitale_suggestions') return type === 'DELETE' ? null : verifierSuggestion(nouvelle);

  if (type === 'DELETE') {
    if (ancienne.mise_en_ligne_le) return refus('carte_digitale_supprimer_brouillon: seul un brouillon se supprime', '55000');
    return null;
  }
  if (type === 'UPDATE' && posePasse(ancienne, maintenant)) {
    const change = ['titre', 'contenu', 'etablissement_id', 'mise_en_ligne_le', 'restauree_de']
      .some((k) => JSON.stringify(nouvelle[k] ?? null) !== JSON.stringify(ancienne[k] ?? null));
    if (change) return refus('carte_digitale_gelee: une version en ligne ou archivee ne change plus', '55000');
  }
  const r = verifierVersion(nouvelle);
  if (r) return r;
  if (!heureLibre(db, nouvelle.etablissement_id, nouvelle.mise_en_ligne_le, nouvelle.id)) return DOUBLON();
  return null;
}

// Ce que posent les déclencheurs : auteur et dates.
export function poserCarteDigitale(type, table, ligne, avant, { uid, maintenant }) {
  if (table !== 'cartes_digitales' && table !== 'carte_digitale_suggestions') return;
  ligne.cree_le = type === 'INSERT' ? maintenant : avant.cree_le;
  ligne.cree_par = type === 'INSERT' ? uid || null : avant.cree_par;
  ligne.modifie_le = maintenant;
  ligne.modifie_par = uid || null;
  if (table === 'cartes_digitales' && type === 'INSERT') {
    ligne.restauree_de = ligne.restauree_de ?? null;
    ligne.mise_en_ligne_le = ligne.mise_en_ligne_le ?? null;
  }
}

// Les fonctions du lot 2a. ctx : { db, uid, inserer, maj } (fauxSupabase).
export function creerRpcCarteDigitale({ ErreurRpc, uuid, maintenant = () => new Date().toISOString() }) {
  const version = (ctx, id) => {
    if (!ctx.uid) throw new ErreurRpc('carte_digitale_refus: connexion requise', '42501');
    const v = (ctx.db.cartes_digitales || []).find((x) => x.id === id);
    if (!v || !accede(profilDe(ctx.db, ctx.uid), v.etablissement_id)) throw new ErreurRpc('carte_digitale_introuvable: version introuvable', 'P0002');
    if (!gere(ctx.db, ctx.uid, v.etablissement_id)) throw new ErreurRpc('carte_digitale_refus: droit de gerer la carte requis', '42501');
    return v;
  };
  const instantDe = (p, now) => {
    if (p == null) return now;
    const t = Date.parse(p);
    if (Number.isNaN(t)) throw new ErreurRpc('carte_digitale_date_passee: date invalide', '22023');
    if (t < Date.parse(now)) throw new ErreurRpc('carte_digitale_date_passee: date de mise en ligne passee', '22023');
    return new Date(t).toISOString();
  };
  const statutDe = (ctx, v) => lireVueVersions(ctx.db, maintenant()).find((x) => x.id === v.id)?.statut;
  return {
    carte_digitale_publier(ctx, a) {
      const v = version(ctx, a.p_version);
      const now = maintenant();
      if (posePasse(v, now)) throw new ErreurRpc('carte_digitale_deja_en_ligne: version deja en ligne ou archivee', '55000');
      const le = instantDe(a.p_le, now);
      if (!heureLibre(ctx.db, v.etablissement_id, le, v.id)) throw new ErreurRpc('duplicate key value violates unique constraint "cartes_digitales_heure_unique"', '23505');
      ctx.maj('cartes_digitales', v, { mise_en_ligne_le: le, modifie_le: now, modifie_par: ctx.uid });
      return { id: v.id, mise_en_ligne_le: le, statut: statutDe(ctx, v) };
    },
    carte_digitale_deprogrammer(ctx, a) {
      const v = version(ctx, a.p_version);
      const now = maintenant();
      if (!v.mise_en_ligne_le || posePasse(v, now)) throw new ErreurRpc('carte_digitale_pas_programmee: seule une version programmee se deprogramme', '55000');
      ctx.maj('cartes_digitales', v, { mise_en_ligne_le: null, modifie_le: now, modifie_par: ctx.uid });
      return { id: v.id, mise_en_ligne_le: null, statut: 'brouillon' };
    },
    carte_digitale_dupliquer(ctx, a) {
      const v = version(ctx, a.p_version);
      const now = maintenant();
      const titre = a.p_titre == null ? v.titre : String(a.p_titre);
      if (!titre.trim() || [...titre].length > 120) throw new ErreurRpc('new row for relation "cartes_digitales" violates check constraint "cartes_digitales_titre_forme"', '23514');
      const id = uuid();
      ctx.db.cartes_digitales.push({ id, etablissement_id: v.etablissement_id, titre: titre.slice(0, 120), contenu: copieContenu(v.contenu), mise_en_ligne_le: null, restauree_de: null, cree_le: now, cree_par: ctx.uid, modifie_le: now, modifie_par: ctx.uid });
      return id;
    },
    carte_digitale_restaurer(ctx, a) {
      const v = version(ctx, a.p_version);
      const now = maintenant();
      if (statutDe(ctx, v) !== 'archivee') throw new ErreurRpc('carte_digitale_pas_archivee: seule une version archivee se restaure', '55000');
      const le = instantDe(a.p_le, now);
      if (!heureLibre(ctx.db, v.etablissement_id, le, null)) throw new ErreurRpc('duplicate key value violates unique constraint "cartes_digitales_heure_unique"', '23505');
      const id = uuid();
      ctx.db.cartes_digitales.push({ id, etablissement_id: v.etablissement_id, titre: v.titre, contenu: copieContenu(v.contenu), mise_en_ligne_le: le, restauree_de: v.id, cree_le: now, cree_par: ctx.uid, modifie_le: now, modifie_par: ctx.uid });
      return id;
    },
    carte_digitale_poser_etat(ctx, a) {
      if (!a.p_etablissement || !a.p_article) throw new ErreurRpc('carte_digitale_parametre: maison et article requis', '22023');
      if (!ctx.uid) throw new ErreurRpc('carte_digitale_refus: connexion requise', '42501');
      const p = profilDe(ctx.db, ctx.uid);
      if (!accede(p, a.p_etablissement) || !ROLES_ETAT.includes(p.role)) throw new ErreurRpc('carte_digitale_refus: droit de poser l\'etat refuse', '42501');
      if (a.p_plat != null && !(ctx.db.plats || []).some((x) => x.id === a.p_plat && x.etablissement_id === a.p_etablissement)) {
        throw new ErreurRpc('carte_digitale_plat_inconnu: plat inconnu dans cette maison', '22023');
      }
      const now = maintenant();
      const jour = jourZurichDe(now);
      ctx.db.carte_digitale_etats ||= [];
      const e = ctx.db.carte_digitale_etats.find((x) => x.etablissement_id === a.p_etablissement && x.article_id === a.p_article);
      // Nul = sans changement, pour l'épuisé comme pour le masque ; le plat
      // lié écrase la valeur stockée.
      const valeurs = {
        plat_id: a.p_plat ?? null,
        epuise_le: a.p_epuise == null ? (e?.epuise_le ?? null) : (a.p_epuise ? jour : null),
        masque: a.p_masque == null ? (e?.masque ?? false) : a.p_masque === true,
        modifie_le: now,
        modifie_par: ctx.uid,
      };
      if (e) ctx.maj('carte_digitale_etats', e, valeurs);
      else ctx.db.carte_digitale_etats.push({ etablissement_id: a.p_etablissement, article_id: a.p_article, ...valeurs });
      return { etablissement_id: a.p_etablissement, article_id: a.p_article, plat_id: valeurs.plat_id, epuise_le: valeurs.epuise_le, epuise: valeurs.epuise_le === jour, masque: valeurs.masque, jour };
    },
  };
}
