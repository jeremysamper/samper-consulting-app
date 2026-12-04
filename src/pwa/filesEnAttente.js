// Files hors ligne vues par la condition de mise à jour (P0-B-E3, constat I-8,
// tranché le 04.12.2026).
//
// Sur un appareil partagé, l'élément laissé par un autre compte ne part jamais
// sous la session courante : chaque file ne rejoue que ce que cette session a
// le droit d'envoyer. Compté dans le nombre affiché, il bloquait la proposition
// de mise à jour sans fin. Ici, chaque file est relue (lecture seule) et
// partagée en deux : ce que la session courante enverra, qui fait attendre la
// mise à jour comme avant, et ce qui attend la prochaine connexion d'un autre
// compte, qui s'affiche à part et ne la bloque plus. Les éléments restent en
// file : IndexedDB n'est pas vidée par un changement de version, et le format
// des files (samper-offline, version 7) ne change pas.
//
// Aucune file n'est modifiée. Les règles ci-dessous recopient le filtre
// d'envoi de chaque module (pointages : élément sans personne ou de la
// session ; inventaire : élément de la session, et élément sans personne,
// qui quitte la file sous la session présente pour la liste à régulariser
// sans être envoyé, P0-B-24 étape 4 ; HACCP et Étages : de la session ;
// Caisse : vente en attente de la session) ; filesEnAttente.test.mjs vérifie qu'elles restent écrites à
// l'identique dans chaque module d'envoi.

export const FILES = Object.freeze(['pointages', 'inventaire', 'haccp', 'etages', 'caisse']);

const REGLES = {
  pointages: { compte: () => true, envoyable: (e, s) => !e.userId || e.userId === s },
  inventaire: { compte: () => true, envoyable: (e, s) => !e.userId || e.userId === s },
  haccp: { compte: () => true, envoyable: (e, s) => e.userId === s },
  etages: { compte: () => true, envoyable: (e, s) => e.userId === s },
  caisse: { compte: (e) => e.etat === 'attente', envoyable: (e, s) => e.userId === s },
};

const VIDE_FILE = Object.freeze({ session: 0, autres: 0, comptes: 0 });
export const ETAT_VIDE = Object.freeze(Object.fromEntries(FILES.map((f) => [f, VIDE_FILE])));

/**
 * Partage une file entre la session courante et les autres comptes.
 * Sans session, rien ne part (les modules d'envoi s'arrêtent) : tout attend.
 * `comptes` : nombre de comptes distincts parmi les éléments qui attendent.
 */
export function partagerFile(nom, elements, sessionUserId) {
  const regle = REGLES[nom];
  if (!regle) throw new Error(`file inconnue : ${nom}`);
  let session = 0;
  let autres = 0;
  const comptes = new Set();
  for (const e of Array.isArray(elements) ? elements : []) {
    if (!e || !regle.compte(e)) continue;
    if (sessionUserId && regle.envoyable(e, sessionUserId)) session += 1;
    else {
      autres += 1;
      comptes.add(e.userId || '');
    }
  }
  return session || autres ? { session, autres, comptes: comptes.size } : VIDE_FILE;
}

/**
 * Ce que la condition de mise à jour retient, file par file. `totaux` : les
 * compteurs des modules d'envoi, qui comptent la file entière. Tant que la
 * dernière lecture ne rend pas compte de toute la file (pas encore lue, ou
 * file changée depuis), toute la file bloque, comme avant : la mise à jour
 * n'est jamais proposée plus tôt que ce que la lecture prouve.
 * Rend { bloquants: { file: nombre }, autres: état des seules files à jour }.
 */
export function retenir(etat, totaux) {
  const bloquants = {};
  const autres = {};
  for (const f of FILES) {
    const total = Number(totaux?.[f]) || 0;
    const lu = etat?.[f] || VIDE_FILE;
    const aJour = lu.session + lu.autres === total;
    bloquants[f] = aJour ? lu.session : total;
    autres[f] = aJour ? lu : VIDE_FILE;
  }
  return { bloquants, autres };
}

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

const NOMS = {
  pointages: (n) => pluriel(n, 'pointage', 'pointages'),
  inventaire: (n) => pluriel(n, "quantité d'inventaire", "quantités d'inventaire"),
  haccp: (n) => pluriel(n, 'relevé HACCP', 'relevés HACCP'),
  etages: (n) => pluriel(n, 'statut de chambre', 'statuts de chambre'),
  caisse: (n) => pluriel(n, 'vente en espèces', 'ventes en espèces'),
};

/**
 * Phrase des éléments d'autres comptes, ou '' s'il n'y en a pas.
 * « 2 pointages d'un autre compte attendent sa prochaine connexion sur cet appareil. »
 */
export function libelleAutresComptes(etat) {
  const parties = FILES.filter((f) => etat?.[f]?.autres > 0).map((f) => NOMS[f](etat[f].autres));
  if (!parties.length) return '';
  const total = FILES.reduce((s, f) => s + (etat[f]?.autres || 0), 0);
  const comptes = Math.max(...FILES.map((f) => etat[f]?.comptes || 0));
  const liste = parties.length > 1 ? `${parties.slice(0, -1).join(', ')} et ${parties[parties.length - 1]}` : parties[0];
  const qui = comptes > 1 ? "d'autres comptes" : "d'un autre compte";
  const verbe = total > 1 ? 'attendent' : 'attend';
  const quand = comptes > 1 ? 'leur prochaine connexion' : 'sa prochaine connexion';
  return `${liste} ${qui} ${verbe} ${quand} sur cet appareil.`;
}

// ── Suivi pour useSyncExternalStore ──────────────────────────────────────────
// `sources` : pour chaque file, { lire: () => Promise<éléments>, abonner:
// (rappel) => désabonnement }. `session` : { lire: () => Promise<id|null>,
// abonner: (rappel) => désabonnement }. Les modules d'envoi signalent chaque
// changement de leur compteur ; un changement de session relit tout.
export function creerSuiviFiles({ sources, session }) {
  let etat = ETAT_VIDE;
  let sessionUserId = null;
  const ecouteurs = new Set();
  let seq = 0;

  const emettre = () => ecouteurs.forEach((f) => { try { f(); } catch { /* écouteur défaillant : ignoré */ } });

  async function relire() {
    const numero = ++seq;
    let id = sessionUserId;
    try { id = await session.lire(); } catch { /* session illisible : celle d'avant */ }
    const lus = await Promise.all(FILES.map(async (f) => {
      try { return [f, partagerFile(f, await sources[f].lire(), id)]; } catch { return [f, etat[f]]; }
    }));
    if (numero !== seq) return; // une relecture plus récente l'emporte
    sessionUserId = id;
    const neuf = Object.fromEntries(lus);
    if (FILES.every((f) => neuf[f].session === etat[f].session && neuf[f].autres === etat[f].autres && neuf[f].comptes === etat[f].comptes)) return;
    etat = Object.freeze(neuf);
    emettre();
  }

  let arrets = [];
  return {
    demarrer() {
      if (arrets.length) return () => {};
      arrets = [...FILES.map((f) => sources[f].abonner(() => { relire(); })), session.abonner(() => { relire(); })];
      relire();
      return () => { arrets.forEach((a) => { try { a(); } catch { /* déjà arrêté */ } }); arrets = []; };
    },
    abonner(f) { ecouteurs.add(f); return () => ecouteurs.delete(f); },
    lire() { return etat; },
    relire,
  };
}
