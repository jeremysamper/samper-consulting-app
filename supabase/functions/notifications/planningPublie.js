// Publication du planning (lot C) : instantané d'une semaine, écarts contre la
// publication précédente, destinataires et texte de la notification.
//
// Une seule règle, trois lecteurs : la fonction notifications (action
// planning_publie) importe ce fichier, l'écran et la démo aussi. La base fait
// le même calcul dans le déclencheur planning_publication_preparer (migration
// 20261216_planning_publications) : les changer ensemble.
//
// Sans dépendance à Deno ni au navigateur : il s'essaie sous Node
// (src/modules/planning/planningPublie.test.mjs).

const MOIS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

// Champs d'un horaire qui font un changement. Note, poste, statut, type et
// pointage n'en font pas partie.
const CHAMPS = ['user_id', 'date', 'debut', 'fin', 'pause'];

const heure = (v) => String(v ?? '').slice(0, 5);

/**
 * Une ligne d'instantané, depuis un horaire de la base (user_id, debut en
 * HH:MM:SS) ou du front (userId, debut en HH:MM, mapShiftFromDB).
 */
export function ligneInstantane(h) {
  return {
    id: String(h.id),
    user_id: String(h.user_id ?? h.userId ?? ''),
    date: String(h.date ?? '').slice(0, 10),
    debut: heure(h.debut),
    fin: heure(h.fin),
    pause: Number(h.pause) || 0,
  };
}

// Ordre de la base : date, debut, user_id, id (collation "C").
function comparer(a, b) {
  for (const c of ['date', 'debut', 'user_id', 'id']) {
    if (a[c] < b[c]) return -1;
    if (a[c] > b[c]) return 1;
  }
  return 0;
}

/** Date ISO (AAAA-MM-JJ) décalée de n jours. */
export function ajouterJours(dateIso, n) {
  const [y, m, d] = String(dateIso).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Lundi de la semaine d'une date ISO. */
export function lundiDe(dateIso) {
  const [y, m, d] = String(dateIso).slice(0, 10).split('-').map(Number);
  const jour = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return ajouterJours(dateIso, -((jour + 6) % 7));
}

/**
 * Instantané d'une semaine tel que la base l'écrit : les horaires du lundi au
 * dimanche inclus, triés. horaires : ceux d'un seul établissement.
 */
export function instantaneSemaine(horaires, semaine) {
  const lundi = String(semaine).slice(0, 10);
  const dimanche = ajouterJours(lundi, 6);
  return (horaires || [])
    .map(ligneInstantane)
    .filter((l) => l.date >= lundi && l.date <= dimanche)
    .sort(comparer);
}

/**
 * Écarts entre deux instantanés, horaire par horaire (par id) :
 * ajouté (seulement après), retiré (seulement avant), modifié (des deux côtés,
 * avec un des CHAMPS différent). Listes d'id triées.
 */
export function ecartsInstantanes(avant, apres) {
  const a = new Map((avant || []).map((h) => { const l = ligneInstantane(h); return [l.id, l]; }));
  const b = new Map((apres || []).map((h) => { const l = ligneInstantane(h); return [l.id, l]; }));
  const ajoutes = [];
  const modifies = [];
  const retires = [];
  for (const [id, l] of b) {
    const p = a.get(id);
    if (!p) ajoutes.push(id);
    else if (CHAMPS.some((c) => p[c] !== l[c])) modifies.push(id);
  }
  for (const id of a.keys()) if (!b.has(id)) retires.push(id);
  return { ajoutes: ajoutes.sort(), modifies: modifies.sort(), retires: retires.sort() };
}

/** Nombre de changements entre deux instantanés. */
export function nombreEcarts(avant, apres) {
  const e = ecartsInstantanes(avant, apres);
  return e.ajoutes.length + e.modifies.length + e.retires.length;
}

/**
 * Personnes à prévenir. Première publication (numero 1) : chaque personne de
 * l'instantané. Annonce : les personnes des horaires ajoutés, retirés et
 * modifiés, l'ancienne et la nouvelle quand un horaire change de personne.
 */
export function destinatairesPublication(numero, avant, apres) {
  const b = (apres || []).map(ligneInstantane);
  if (Number(numero) <= 1) return [...new Set(b.map((l) => l.user_id))].filter(Boolean).sort();
  const a = (avant || []).map(ligneInstantane);
  const parId = (liste) => new Map(liste.map((l) => [l.id, l]));
  const A = parId(a);
  const B = parId(b);
  const { ajoutes, modifies, retires } = ecartsInstantanes(a, b);
  const qui = new Set();
  for (const id of ajoutes) qui.add(B.get(id).user_id);
  for (const id of retires) qui.add(A.get(id).user_id);
  for (const id of modifies) { qui.add(A.get(id).user_id); qui.add(B.get(id).user_id); }
  return [...qui].filter(Boolean).sort();
}

/** « 21 décembre », « 1er mars » : le lundi d'une semaine, en lettres. */
export function semaineEnLettres(semaine) {
  const [, m, d] = String(semaine).slice(0, 10).split('-').map(Number);
  return `${d === 1 ? '1er' : d} ${MOIS[m - 1]}`;
}

/**
 * Notification d'une publication. Titre neutre, sans nom de personne ; le corps
 * au vous, suivi du nom de la maison. L'étiquette (une par maison et par
 * semaine) remplace sur l'appareil l'annonce précédente de la même semaine ;
 * elle tient dans les 32 caractères du sujet du service de push.
 */
export function messagePublication(pub, nomEtab) {
  const premiere = Number(pub.numero) === 1;
  const semaine = String(pub.semaine).slice(0, 10);
  const etab = String(pub.etablissement_id || '');
  const nom = String(nomEtab || '').trim();
  return {
    titre: premiere ? 'Planning publié' : 'Horaire modifié',
    corps: `Votre horaire de la semaine du ${semaineEnLettres(semaine)} ${premiere ? 'est en ligne' : 'a changé'}.`
      + (nom ? `\n${nom}` : ''),
    url: `/?page=planning&etab=${encodeURIComponent(etab)}`,
    tag: `planning-${etab.replace(/^etab-/, '')}-${semaine.replace(/-/g, '')}`,
  };
}

/**
 * Déroulé de l'action planning_publie de la fonction notifications.
 * Prise : une seule exécution passe la publication de a_envoyer à en_cours ;
 * un appel doublé ne renvoie jamais. Puis les appareils abonnés à la maison
 * des seuls destinataires, l'envoi, et le solde (envoye ou sans_envoi).
 *
 * deps.sb       : client de service (supabase-js ou base simulée).
 * deps.abonnes  : (etabId, garde(profil)) => appareils abonnés, profil actif
 *                 ayant encore accès à la maison.
 * deps.envoyer  : (appareils, message) => { envoyes, echecs, expires }.
 */
export async function traiterPublication({ sb, abonnes, envoyer }, publicationId) {
  const { data: prises, error } = await sb.from('planning_publications')
    .update({ push_etat: 'en_cours', push_at: new Date().toISOString() })
    .eq('id', publicationId).eq('push_etat', 'a_envoyer')
    .select('id, etablissement_id, semaine, numero, destinataires');
  if (error) throw new Error(error.message);
  const pub = prises && prises[0];
  if (!pub) return { pris: false };

  const qui = new Set((pub.destinataires || []).map(String));
  const { data: etab } = await sb.from('etablissements').select('nom').eq('id', pub.etablissement_id).maybeSingle();
  const appareils = qui.size ? await abonnes(pub.etablissement_id, (p) => qui.has(String(p.id))) : [];
  let res = { envoyes: 0, echecs: 0, expires: 0 };
  if (appareils.length) res = await envoyer(appareils, messagePublication(pub, etab && etab.nom));

  await sb.from('planning_publications')
    .update({ push_etat: res.envoyes > 0 ? 'envoye' : 'sans_envoi' })
    .eq('id', pub.id).eq('push_etat', 'en_cours');
  return {
    pris: true,
    ...res,
    appareils: appareils.length,
    personnes: new Set(appareils.map((a) => a.user_id)).size,
  };
}
