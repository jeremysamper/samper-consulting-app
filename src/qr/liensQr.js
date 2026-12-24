// ─────────────────────────────────────────────────────────────────────────────
// QR permanents (lot 1b) : règles pures de l'écran des QR, testées dans
// liensQr.test.mjs. Les lectures et écritures sont dans liensQrService.js.
//
// Droits, miroir de la base (migration 20261216_qr_permanents.sql) :
//   lire : l'équipe de la maison (RLS) ;
//   changer la destination, le nom, désactiver, réactiver : consultant et
//   patron de la maison ;
//   créer l'espace de la maison ou un lien : consultant ;
//   supprimer : personne.
// ─────────────────────────────────────────────────────────────────────────────

export const peutModifierQr = (role) => role === 'consultant' || role === 'patron';
export const peutCreerQr = (role) => role === 'consultant';

const MOT = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const motValide = (mot) => typeof mot === 'string' && MOT.test(mot);

// Un mot proposé depuis un nom (« Woodland Village » → « woodland-village »).
export function versMot(texte) {
  return String(texte || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

// Une destination saisie, mise à la forme que la base accepte (Q-6) :
// https:// seulement, 500 caractères au plus, aucun espace, aucun
// identifiant avant l'hôte, hôte non vide. Le domaine est rendu pour être
// affiché en clair avant l'enregistrement.
// Rend { href, domaine } ou { erreur }.
export function lireDestination(saisie) {
  const brut = String(saisie || '').trim();
  if (!brut) return { erreur: "Saisissez l’adresse de destination." };
  if (/\s/.test(brut)) return { erreur: "Retirez les espaces de l’adresse." };
  if (!/^https:\/\//i.test(brut)) {
    return { erreur: /^http:\/\//i.test(brut)
      ? "Commencez votre adresse par https://. Une adresse en http:// n’est pas sécurisée."
      : "Indiquez une adresse qui commence par https://." };
  }
  let u;
  try {
    u = new URL(brut);
  } catch {
    return { erreur: "Cette adresse n’est pas valable." };
  }
  if (u.username || u.password || /^https:\/\/[^/?#]*@/i.test(brut)) {
    return { erreur: "Retirez l’identifiant placé avant le nom de domaine dans l’adresse." };
  }
  if (!u.hostname || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(u.hostname)) {
    return { erreur: "Le domaine de l’adresse n’est pas valable." };
  }
  const href = u.href;
  if (href.length > 500) return { erreur: "Raccourcissez votre adresse à 500 caractères maximum." };
  if (!/^[!-~]+$/.test(href) || href.includes('\\')) return { erreur: "Cette adresse n’est pas valable." };
  return { href, domaine: u.hostname };
}

export const domaineDe = (adresse) => {
  try { return new URL(adresse).hostname; } catch { return String(adresse || ''); }
};

// État d'un lien tel qu'un scan le voit : « Désactivé » l'emporte sur la
// maintenance, comme dans qr_resoudre.
export function etatLien(lien) {
  if (lien?.actif === false) return 'desactive';
  if (lien?.maintenance === true) return 'maintenance';
  return 'actif';
}

// Message d'une écriture refusée, d'après le code de la base.
export function messageRefus(erreur) {
  const code = erreur?.code;
  if (code === '23514') return "Valeur non enregistrée. Vérifiez le nom et l’adresse. L’adresse doit commencer par https:// et ne contenir aucun espace.";
  if (code === '23505') return 'Ce mot est déjà pris. Choisissez-en un autre.';
  if (code === '42501') return "Votre profil ne vous permet pas de faire ce changement.";
  return "L’enregistrement n’a pas abouti. Vérifiez votre connexion puis réessayez.";
}

// Résumé lisible d'une ligne d'historique.
// Destination d'un lien (lot 3, D-6) : une adresse web, ou la carte digitale
// de la maison (version en ligne), sans adresse en base.
export const TYPES_CIBLE = ['url', 'carte_digitale'];
export const typeCible = (lien) => (lien?.type_cible === 'carte_digitale' ? 'carte_digitale' : 'url');
export const LIBELLE_CARTE_DIGITALE = 'la carte digitale';

// Carte interactive (19.12.2026) : un QR peut mener à une carte interactive
// de la maison. En base, c'est une adresse web (type « url ») vers
// jouanet.com/carte/<adresse> : qr_resoudre et la route /q/ la servent sans
// rien apprendre. L'écran la reconnaît et la montre par son nom. Seules les
// adresses de l'app comptent (jouanet.com et l'ancien domaine, qui y mène).
const DOMAINES_APP = /^(www\.)?(jouanet\.com|samperconsulting-app\.com)$/i;
export const urlCarteInteractive = (adresse) => `https://jouanet.com/carte/${adresse}`;

export function adresseCarteDeCible(cible) {
  try {
    const u = new URL(String(cible || ''));
    if (u.protocol !== 'https:' || !DOMAINES_APP.test(u.hostname)) return null;
    const m = u.pathname.match(/^\/carte\/([a-z0-9-]+)\/?$/i);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

// Les cartes interactives de la maison (lignes de cartes_graphiques), une par
// carte et non une par langue : la version française, sinon la première. Le
// téléphone du client choisit ensuite sa langue.
export function cartesInteractives(lignes) {
  const groupes = new Map();
  for (const l of lignes || []) {
    if (!l?.adresse) continue;
    const cle = l.groupe || l.id;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(l);
  }
  return [...groupes.values()]
    .map((g) => {
      const ref = g.find((v) => (v.langue || 'fr') === 'fr') || g[0];
      return {
        adresse: String(ref.adresse).toLowerCase(),
        nom: ref.nom || ref.adresse,
        enLigne: ref.statut === 'publiee',
        langues: g.length,
        adresses: g.map((v) => String(v.adresse).toLowerCase()),
      };
    })
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

// La carte interactive où mène un lien, ou null.
export function carteDuLien(lien, cartes) {
  if (typeCible(lien) !== 'url') return null;
  const a = adresseCarteDeCible(lien?.cible_url);
  return a ? (cartes || []).find((c) => c.adresses.includes(a)) || null : null;
}

const morceauDestination = (lien) => {
  if (typeCible(lien) === 'carte_digitale') return [{ t: LIBELLE_CARTE_DIGITALE }];
  const carte = adresseCarteDeCible(lien?.cible_url);
  return carte ? [{ t: 'la carte interactive' }, { d: carte }] : [{ d: domaineDe(lien?.cible_url) }];
};

// Adresse de la carte digitale d'un espace (jamais imprimée : le QR passe par /q/).
export const adresseMenuMaison = (espace) => `https://jouanet.com/menu/${espace}`;

// Une ligne de l'historique en morceaux : t = texte de l'interface (traduit),
// d = donnée (domaine, nom) rendue hors traduction. Une entrée par changement.
export function morceauxHistorique(ligne) {
  const avant = ligne?.avant || {};
  const apres = ligne?.apres || {};
  if (ligne?.action === 'creation') return [[{ t: 'Lien créé vers' }, ...morceauDestination(apres)]];
  const changes = [];
  if (avant.cible_url !== apres.cible_url || typeCible(avant) !== typeCible(apres)) {
    changes.push([{ t: 'Destination :' }, ...morceauDestination(avant), { t: 'vers' }, ...morceauDestination(apres)]);
  }
  if (avant.nom !== apres.nom) changes.push([{ t: 'Nom :' }, { d: avant.nom }, { t: 'vers' }, { d: apres.nom }]);
  if (avant.actif !== apres.actif) changes.push([{ t: apres.actif ? 'Le lien a été réactivé.' : 'Le lien a été désactivé.' }]);
  // Les lignes écrites avant la maintenance n'ont pas la clé : absente vaut faux.
  if (Boolean(avant.maintenance) !== Boolean(apres.maintenance)) changes.push([{ t: apres.maintenance ? 'Mise en maintenance' : 'Fin de la maintenance' }]);
  return changes.length ? changes : [[{ t: 'Modification' }]];
}

// La même ligne en texte suivi (tests, lecteur hors écran).
export function resumeHistorique(ligne) {
  return morceauxHistorique(ligne).map((c) => c.map((m) => m.t ?? m.d).join(' ')).join(' ; ');
}

// Passages par tranche et part de chaque lien, sur une période.
// lignes : [{ lien_id, jour, source, nombre }] ; tranches : tranchesCarte().
export function resumePassages(lignes, liens, { debut, fin, pas }, tranches) {
  const cleDe = (jour) => {
    if (pas === 'mois') return jour.slice(0, 7);
    if (pas === 'semaine') {
      const [a, m, j] = jour.split('-').map(Number);
      const d = new Date(Date.UTC(a, m - 1, j));
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    }
    return jour;
  };
  const parTranche = new Map(tranches.map((t) => [t.cle, { ...t, passages: 0 }]));
  const parLien = new Map((liens || []).map((l) => [l.id, 0]));
  let total = 0;
  (Array.isArray(lignes) ? lignes : []).forEach((l) => {
    const jour = String(l?.jour || '').slice(0, 10);
    const n = Math.max(0, Math.floor(Number(l?.nombre) || 0));
    if (!n || jour < debut || jour > fin) return;
    total += n;
    parLien.set(l.lien_id, (parLien.get(l.lien_id) || 0) + n);
    const t = parTranche.get(cleDe(jour));
    if (t) t.passages += n;
  });
  const nomDe = new Map((liens || []).map((l) => [l.id, l.nom]));
  return {
    total,
    tranches: [...parTranche.values()],
    liens: [...parLien.entries()]
      .map(([id, passages]) => ({ id, nom: nomDe.get(id) || 'Lien', passages, part: total ? passages / total : null }))
      .sort((a, b) => b.passages - a.passages || String(a.nom).localeCompare(String(b.nom), 'fr')),
  };
}

export const PHRASE_PASSAGES = "Un passage vers la réservation n’est pas une réservation.";
