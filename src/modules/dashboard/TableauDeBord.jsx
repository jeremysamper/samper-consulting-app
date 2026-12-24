// ═══════════════════════════════════════════════════════════════════════════
// TABLEAU DE BORD (restaurants et hôtels) : ce que l'équipe doit savoir en
// arrivant, lisible en trois secondes, composé par chacun comme l'écran
// d'accueil d'un téléphone.
//
//   En-tête du jour   la date, bonjour, l'état du service, « Personnaliser »
//   Grille de widgets la disposition de la personne (widgets/), ou à défaut
//                     la disposition d'origine : les cartes d'aujourd'hui,
//                     dans le même ordre de lecture, selon les gardes
//
// Ce fichier lit les données (useDonneesTableau, absences, messages,
// téléphones), pose les gardes (inchangées : module activé pour
// l'établissement, droit du rôle, direction, donnée lue), pointe et publie le
// mot du consultant. Il ne nomme aucune carte : chaque widget passe par le
// registre (widgets/registre.js). Les lectures restent décidées par les
// gardes, pas par la disposition.
//
// Les établissements spa gardent leur tableau de bord d'origine
// (LegacyModuleHost). Une lecture en échec jamais aboutie le dit (nonLu), au
// lieu d'afficher une liste vide.
// ═══════════════════════════════════════════════════════════════════════════

import React from 'react';
import './tableau.css';
import { canManageModule, getDemoData, getPermissionsForRole } from '../../data/demoData.js';
import { estEtablissementHotel, isModuleActiveForEtab, isPageActiveForEtab, navItems, ordonnerParCategorie, peutOuvrirPage } from '../moduleConfig.js';
import { applyNavOrder, parseNavOrder } from '../../hooks/useNavOrder.js';
import { readJson } from '../../utils/storage.js';
import { dbService } from '../../services/dbService.js';
import { notify } from '../../components/toast/index.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useShellMode } from '../../hooks/useShellMode.js';
import { useShell } from '../../layouts/ShellContext.js';
import { useAbsences } from '../../hooks/useAbsences.js';
import { useUnreadPrivateMessages } from '../../hooks/useUnreadPrivateMessages.js';
import { useTeamPhones } from '../../hooks/useTeamPhones.js';
import { punchOnlineOrQueue } from '../../services/offline/punchSync.js';
import { zurichClock, zurichNowMinutes } from '../../utils/zurichTime.js';
import { useMaintenantZurich } from '../../hooks/useMaintenantZurich.js';
import { envoyerHorsPlanning, horaireHorsPlanning } from '../planning/pointageDuJour.js';
import { confirmationDepart, confirmationHorsPlanning } from '../planning/gestePointage.js';
import { useConfirmationPointage } from '../planning/ConfirmationPointage.jsx';
import { MESSAGE_BORNE, estRefusBorne } from '../planning/borne/borneLogique.js';
import { useRegulariteEquipe } from '../planning/contratsService.js';
import { userDisplay, userDisplayName } from '../../utils/userDisplay.js';
import { derniersParPerimetre, valeurStockConsolidee } from '../../utils/inventairePerimetres.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import { useDonneesTableau } from './useDonneesTableau.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { maisonFermee } from '../../utils/reglagesMaison.js';
import {
  aFaire, absencesDuJour, chiffresGestion, couvertsDu, dateLongue, decaler, equipeDu, etatDuService, groupesDu, mesHoraires,
  prochainShift, relevesDuJour, reperesDuJour, shiftsDu,
} from './tableauLogique.js';
import { EnTete } from './EnTeteJour.jsx';
import { blocsDeGestion } from './ChiffresGestion.jsx';
import GrilleWidgets from './widgets/GrilleWidgets.jsx';
import { useDisposition } from './widgets/useDisposition.js';
import { modulesDuMenu as filtrerMenu, raccourcisAffiches, widgetsAffiches } from './widgets/dispositionLogique.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { usePointsEtat } from '../points/pointsEtat.js';
import { useResumePoints } from '../points/useResumePoints.js';
import { useCadeauxATraiter } from '../points/useCadeauxATraiter.js';
import { useSopDuJour } from '../sop/useSopDuJour.js';
import { rappelsDuJour } from '../sop/rappelsSop.js';
import { ouvrirSop } from '../../services/navigationService.js';
import { useHaussesTableau } from '../factures-achats/haussesTableau.js';
import { demanderEcran } from '../../services/demandeEcran.js';
import { useTempsGagne } from '../../hooks/useTempsGagne.js';
import { useMiseEnRoute } from '../demarrage/CarteDemarrage.jsx';
import { peutOuvrirDemarrage } from '../moduleConfig.js';

export default function TableauDeBord({ user, etablissement, setPage }) {
  // Heure de Zurich, rafraîchie toutes les 30 s (src/hooks/useMaintenantZurich.js).
  const { jour: aujourdhui, minutes: maintenant } = useMaintenantZurich();
  const mobile = useIsMobile();
  const poste = useShellMode();
  const shell = useShell();
  const etabId = etablissement?.id || null;
  const role = user?.role;
  const consultant = role === 'consultant';
  const direction = consultant || role === 'patron';
  const perms = getPermissionsForRole(role);

  const actif = (page) => isPageActiveForEtab(etablissement, page);
  // La page Pointage s'ouvre avec le droit du Planning (même module).
  const permDe = (page) => (page === 'pointage' ? 'planning' : page);
  const peutOuvrir = (page) => typeof setPage === 'function' && actif(page) && perms[permDe(page)] !== false;
  // `ecran` : écran du module à ouvrir (services/demandeEcran.js), pour un
  // widget qui mène plus loin que l'accueil du module.
  const ouvrir = (page, ecran) => {
    if (typeof setPage !== 'function') return;
    if (ecran) demanderEcran(page, ecran);
    setPage(page);
  };

  const avecPlanning = actif('planning');
  const avecCouverts = actif('previsions');
  const avecGroupes = actif('groupes');
  const avecHaccp = actif('haccp') && perms.haccp !== false;
  const avecPertes = direction && actif('pertes');
  const avecStock = direction && actif('inventaire');
  // Branche Hôtel (lot H0) : la carte « Aujourd'hui à l'hôtel » n'existe que
  // pour un établissement de type hôtel dont le module Hébergement est activé
  // et permis au rôle. Rien d'autre ne change pour un restaurant.
  const avecHotel = estEtablissementHotel(etablissement) && actif('hebergement') && perms.hebergement !== false;

  const d = useDonneesTableau({ etablissementId: etabId, aujourdhui, avecHaccp, avecPertes, avecStock, avecCouverts, avecGroupes });
  const abs = useAbsences(avecPlanning ? etabId : null, { depuis: aujourdhui });
  // Maison fermée aujourd'hui (Réglages > Horaires et fermetures) : pas de
  // compte à rebours de service ni de relevé HACCP attendu ; les heures
  // pointées suivent les règles du pointage (retenues par ce hook).
  const maison = useReglagesMaison(etabId);
  const fermeAujourdhui = maisonFermee(maison.fermetures, aujourdhui);
  const avecAbsences = avecPlanning && abs.status !== 'absent';
  const absences = avecAbsences ? abs.absences : [];
  const nbMessages = useUnreadPrivateMessages(actif('messages') ? user?.id : null);
  // Téléphones de l'équipe sous les noms (consultant et patron, même règle que le planning).
  const telephones = useTeamPhones(role);
  // Régularité de l'équipe (direction, planning activé) : une ligne de plus
  // seulement si l'établissement a au moins un contrat.
  const regularite = useRegulariteEquipe(direction && avecPlanning);
  // Hausses de prix fournisseur : la direction qui voit les hausses dans
  // Factures & achats (module activé, page permise, droit « Régler les
  // factures »). Mêmes hausses, même seuil, même état « vu » que l'écran du
  // module (factures-achats/haussesTableau.js), seule à lire ici les prix d'achat.
  const voitHaussesPrix = direction && actif('achats') && peutOuvrirPage('achats', user, perms) && canManageModule(role, 'factures_achat');
  const haussesPrix = useHaussesTableau({ etabId, userId: user?.id || null, enabled: voitHaussesPrix });
  // Temps gagné de la semaine (lot T) : consultant et patron, seuls à lire la
  // table temps_gagne (RLS).
  const tempsGagne = useTempsGagne({ etabId, aujourdhui, enabled: direction });
  // Mise en route d'un établissement neuf (lot LD, repris au lot A1) :
  // consultant et patron, tant que la ligne « termine » n'est pas posée.
  const miseEnRoute = useMiseEnRoute({ etabId, enabled: peutOuvrirDemarrage(user) });
  // Points & boutique : l'état est celui du filtre du menu (même lecture en
  // cache) ; le solde n'est lu que si le système est allumé et que la personne
  // participe.
  const pointsEtat = usePointsEtat(etabId, user?.id, { gereFront: canManageModule(role, 'points'), enabled: perms.points !== false });
  const points = useResumePoints({ etabId, userId: user?.id, enabled: pointsEtat.actif && pointsEtat.participant });
  // Plan 15, lot 5 : « À faire maintenant » porte aussi les cadeaux demandés
  // (qui gère les points : « Remettre » en une touche) et les procédures du
  // moment chez la personne au planning (« Lancer » ou « Reprendre »).
  const cadeaux = useCadeauxATraiter({ etabId, enabled: pointsEtat.actif && pointsEtat.gere && actif('points') });
  const avecSop = actif('sop') && perms.sop !== false && avecPlanning;
  const sopJour = useSopDuJour({ etabId, jour: aujourdhui, enabled: avecSop });
  const { disposition, enregistrer } = useDisposition(user?.id || null);
  const [personnaliser, setPersonnaliser] = React.useState(false);

  // ── Pointage ──
  const [enCours, setEnCours] = React.useState(null);
  const [erreurPointage, setErreurPointage] = React.useState('');
  const mesShifts = shiftsDu(d.shifts, aujourdhui).filter((s) => s.userId === user?.id);
  const monProchain = prochainShift(d.shifts, user?.id, aujourdhui);

  // Un geste à la fois (lot D) : un verrou synchrone, car un état React ne
  // voit pas un second appui avant le rendu suivant ; il reste pris pendant
  // la question. Chaque pointage demande une confirmation qui nomme la
  // personne (planning/ConfirmationPointage.jsx) : rien ne part avant la
  // réponse, ni appel ni affichage optimiste ; Annuler, la croix ou Échap
  // n'envoient rien. Hors ligne, la fenêtre s'ouvre de même.
  const verrou = React.useRef(false);
  const confirmation = useConfirmationPointage();
  const monNom = `${user?.prenom || ''} ${user?.nom || ''}`.trim() || userDisplayName(user?.id, { fallback: '' });
  async function unGeste(geste) {
    if (verrou.current) return;
    verrou.current = true;
    try { await geste(); } finally { verrou.current = false; }
  }
  const pointer = (shift, type) => unGeste(() => envoyerPointage(shift, type));
  const pointerHorsPlanning = () => unGeste(envoyerArriveeHorsPlanning);

  // Optimiste (heure de Zurich) puis confirmé par le serveur, qui pose l'heure
  // réelle. Réseau coupé : le pointage part en file hors-ligne et sera rejoué ;
  // seul un refus métier annule l'affichage. Ne JAMAIS bloquer un pointage.
  async function envoyerPointage(shift, type) {
    setErreurPointage('');
    // Pointage à la borne seulement : le bouton le dit au lieu de pointer.
    if (maison.pointage.borneSeulement) { setErreurPointage(MESSAGE_BORNE); notify(MESSAGE_BORNE, 'info'); return; }
    const bridge = dbService.getBridge();
    if (!bridge?.db) { setErreurPointage('Nous n’arrivons pas à joindre la base de données pour le moment.'); return; }
    const rappel = type === 'depart' ? confirmationDepart(shift, zurichNowMinutes()) : null;
    if (!(await confirmation.demander({ type, nom: monNom, rappel }))) return;
    const champ = type === 'arrivee' ? 'pointageDebut' : 'pointageFin';
    d.remplacerShift({ ...shift, [champ]: zurichClock() });
    setEnCours(shift.id);
    try {
      const res = await punchOnlineOrQueue({
        call: () => (type === 'arrivee' ? bridge.db.pointerArrivee(shift.id) : bridge.db.pointerDepart(shift.id)),
        shiftId: shift.id,
        type,
        userId: user?.id || null,
        etablissementId: shift.etablissementId || null,
      });
      if (res.mode === 'online') {
        const confirme = bridge.db.mapShiftFromDB(res.row);
        d.remplacerShift(confirme);
        notify(type === 'arrivee' ? `Vous avez pointé votre arrivée à ${confirme.pointageDebut}.` : `Vous avez pointé votre départ à ${confirme.pointageFin}. Bonne fin de journée !`, 'success');
      } else {
        notify('Votre pointage est enregistré. Il sera envoyé dès que la connexion reviendra.', 'warning');
      }
    } catch (err) {
      d.remplacerShift(shift);
      const refus = estRefusBorne(err) ? MESSAGE_BORNE : `Nous n’avons pas pu accepter votre pointage. ${messageErreur(err, 'pointage')}`;
      setErreurPointage(refus);
      notify(refus, 'error');
    } finally {
      setEnCours(null);
    }
  }

  // Arrivée sans horaire prévu : l'horaire du jour est créé au nom de
  // l'équipier (pointageDuJour.js, partagé avec le module Planning).
  async function envoyerArriveeHorsPlanning() {
    setErreurPointage('');
    if (maison.pointage.borneSeulement) { setErreurPointage(MESSAGE_BORNE); notify(MESSAGE_BORNE, 'info'); return; }
    const bridge = dbService.getBridge();
    if (!bridge?.db) { setErreurPointage('Nous n’arrivons pas à joindre la base de données pour le moment.'); return; }
    const rappel = confirmationHorsPlanning(mesShifts, zurichNowMinutes());
    if (!(await confirmation.demander({ type: 'horsPlanning', nom: monNom, rappel }))) return;
    const provisoire = horaireHorsPlanning({ etablissementId: etabId, userId: user?.id, date: aujourdhui });
    d.remplacerShift(provisoire);
    setEnCours(provisoire.id);
    try {
      const res = await envoyerHorsPlanning(bridge, provisoire);
      if (res.mode === 'online') {
        const confirme = bridge.db.mapShiftFromDB(res.row);
        d.remplacerShift(confirme);
        notify(`Vous avez pointé votre arrivée à ${confirme.pointageDebut}. Nous l’avons ajoutée au planning.`, 'success');
      } else {
        notify('Votre pointage est enregistré. Il sera envoyé dès que la connexion reviendra.', 'warning');
      }
    } catch (err) {
      d.retirerShift(provisoire.id);
      const refus = estRefusBorne(err) ? MESSAGE_BORNE : `Nous n’avons pas pu accepter votre pointage. ${messageErreur(err, 'pointage')}`;
      setErreurPointage(refus);
      notify(refus, 'error');
    } finally {
      setEnCours(null);
    }
  }

  // ── Message du consultant ──
  async function publierMessage(texte) {
    const bridge = dbService.getBridge();
    try {
      await bridge.db.setConsultantMessage(etabId, texte, user.id);
      d.maj('message', { message: texte, updatedBy: user.id, updatedAt: new Date().toISOString() });
      notify(texte ? 'Toute l’équipe peut maintenant lire votre message.' : 'Votre message a été retiré.', 'success');
      return true;
    } catch (err) {
      notify(`Nous n’avons pas pu publier le message. ${messageErreur(err, 'tableau de bord')}`, 'error');
      return false;
    }
  }

  // ── Dérivés ──
  // Source en échec qui n'a jamais été lue : rien à montrer, l'écran le dit.
  // Les horaires de réservation en ligne ne servent qu'au compte à rebours de
  // l'en-tête : leur échec ne fait pas apparaître le bandeau.
  const nonLu = (source) => d.statuts[source] === 'error' && !d.lus[source];
  const nomDe = (id) => userDisplay(id).prenom || userDisplay(id).name;
  const couvertsJour = couvertsDu(d.couverts, aujourdhui);
  const groupesJour = avecGroupes ? groupesDu(d.groupes, aujourdhui) : [];
  const absentsJour = absencesDuJour(absences, aujourdhui);
  // Absences pas encore lues, ou en échec sans liste : rien n'est dit des
  // absences (jamais « Aucune absence » avant d'avoir lu). Une liste déjà lue
  // reste affichée pendant une relecture, sans clignoter.
  const absencesLues = avecAbsences && (abs.status === 'ready' || (abs.absences || []).length > 0);
  const avecCouvertsLus = avecCouverts && d.statuts.couverts !== 'absent';
  const avecGroupesLus = avecGroupes && d.statuts.groupes !== 'absent';
  const service = avecCouvertsLus && !nonLu('couverts')
    ? etatDuService({
      couverts: couvertsJour, couvertsDemain: couvertsDu(d.couverts, decaler(aujourdhui, 1)), aujourdhui, maintenant,
      parametres: fermeAujourdhui ? { ...(d.parametres || {}), jours_fermes: [...(d.parametres?.jours_fermes || []), aujourdhui] } : d.parametres,
    })
    : null;
  const reperes = reperesDuJour({
    couverts: couvertsJour, groupes: groupesJour, equipe: equipeDu(d.shifts, aujourdhui), absents: absentsJour, absencesLues,
    avecCouverts: avecCouvertsLus, avecGroupes: avecGroupesLus, avecPlanning, nonLu,
  });
  const rappels = avecSop && sopJour.lu && !nonLu('shifts')
    ? rappelsDuJour({ sops: sopJour.sops, executions: sopJour.executions, shifts: d.shifts, userId: user?.id, role, jour: aujourdhui, maintenant })
    : [];
  const itemsLot5 = [
    ...rappels.map((r) => ({
      id: `sop-${r.sop.id}`,
      ton: r.retard ? 'warning' : 'info',
      icone: 'sop',
      titre: r.sop.titre,
      // L'heure dans son nœud : la phrase reste une clé du glossaire.
      detail: !r.enCours && r.sop.rappelMoment === 'heure'
        ? <><span>À faire à</span>{' '}<span data-no-translate>{String(r.sop.rappelHeure || '').slice(0, 5)}</span></>
        : r.detail,
      page: 'sop',
      rang: 2,
      action: { libelle: r.enCours ? 'Reprendre' : 'Lancer', faire: () => ouvrirSop({ sopId: r.sop.id, execId: r.exec?.id || null }) },
    })),
    ...cadeaux.commandes.map((k) => ({
      id: `cadeau-${k.id}`,
      ton: 'info',
      icone: 'points',
      titre: <><span>Cadeau demandé :</span>{' '}<span data-no-translate>{cadeaux.cadeaux.get(k.cadeauId)?.nom || 'cadeau retiré'}</span></>,
      detail: <><span data-no-translate>{nomDe(k.userId)}</span>{', '}<span data-no-translate>{k.cout}</span>{' '}<span>points</span></>,
      page: 'points',
      rang: 4,
      action: { libelle: 'Remettre', faire: () => cadeaux.remettre(k.id) },
    })),
  ];
  const poidsTon = { danger: 0, warning: 1, info: 2 };
  // Les groupes sont lus sur quatre semaines pour « Groupes à venir » ; « À
  // faire maintenant » et le récapitulatif gardent leur horizon de quatorze
  // jours.
  const finProche = decaler(aujourdhui, 14);
  const groupesProches = (d.groupes || []).filter((g) => g.dateEvenement <= finProche);
  const items = [...aFaire({
    aujourdhui, maintenant, haccp: d.haccp, groupes: groupesProches, demandes: d.demandes, shifts: d.shifts, absences,
    nbMessages, pertes: d.pertes, avecHaccp: avecHaccp && !fermeAujourdhui, avecGroupes, avecPlanning, direction, nomDe,
  }), ...itemsLot5].sort((a, b) => (poidsTon[a.ton] - poidsTon[b.ton]) || (a.rang - b.rang));
  const chiffres = chiffresGestion({ pertes: d.pertes, shifts: d.shifts, couverts: d.couverts, aujourdhui });
  const derniers = derniersParPerimetre(d.inventaires || []);
  const plusAncien = derniers.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0];
  // Stock à zéro ou dernier comptage de plus de 30 jours : la valeur ne dit
  // plus rien du stock réel, la tuile l'écrit au lieu d'afficher « CHF 0 ».
  const valeurStock = valeurStockConsolidee(d.inventaires || []);
  const plusRecent = derniers.reduce((max, inv) => (String(inv.date || '') > max ? String(inv.date) : max), '');
  const ageStock = plusRecent ? (Date.parse(`${aujourdhui}T12:00:00`) - Date.parse(`${plusRecent}T12:00:00`)) / 86400000 : Infinity;
  const stock = {
    valeur: valeurStock,
    recent: valeurStock > 0 && ageStock <= 30,
    // Valeur, âge et date parlent des mêmes inventaires validés (lot A, A5) :
    // un comptage en cours n'entre jamais dans le stock. Sans aucun inventaire
    // validé, la tuile le dit.
    aucunValide: !derniers.length,
    detail: !plusAncien ? 'Vous n’avez pas encore d’inventaire validé.'
      : derniers.length > 1 ? `${derniers.length} zones, la plus ancienne au ${new Date(`${plusAncien.date}T12:00:00`).toLocaleDateString('fr-CH')}`
        : `Au ${new Date(`${plusAncien.date}T12:00:00`).toLocaleDateString('fr-CH')}`,
  };
  const blocsGestion = direction
    ? blocsDeGestion({ chiffres, stock, avecPertes, avecStock, avecCouverts: avecCouvertsLus, avecPlanning, nonLu, peutOuvrir })
    : [];
  const enEchec = Object.entries(d.statuts).some(([source, statut]) => statut === 'error' && source !== 'parametres');
  const salutation = maintenant >= 18 * 60 ? 'Bonsoir' : 'Bonjour';

  // Modules du menu de la personne (raccourcis) : le filtre du menu, dans
  // l'ordre du menu affiché par la coque (rangé par la maison ou par la
  // personne) ; hors coque, l'ordre gardé en copie locale, sans lecture de plus.
  const ordreCoque = shell?.visibleNav || null;
  const menu = React.useMemo(() => filtrerMenu({
    items: navItems,
    ordre: ordreCoque || ordonnerParCategorie(applyNavOrder(navItems, parseNavOrder(readJson('sc_nav_order', null)))),
    role,
    perms,
    defautsRole: (getDemoData().permissions || {})[role] || {},
    actif: (permKey) => isModuleActiveForEtab(etablissement, permKey),
  }), [role, perms, etablissement, ordreCoque]);

  // Gardes des widgets : celles d'avant, une par brique, rassemblées.
  const releves = avecHaccp && d.statuts.haccp === 'ready' ? relevesDuJour(d.haccp, aujourdhui, maintenant) : null;
  const ctx = {
    poste,
    direction,
    reperes: reperes.map((r) => r.id),
    // « Mon service du jour » : le pointage de l'équipe, toujours là quand le
    // planning est activé, horaire prévu ou non. Pas pour la direction.
    montrerPointage: avecPlanning && !direction,
    // Cartes de mise en avant : seulement avec leur donnée (module activé,
    // lecture aboutie). Aucune n'est simulée.
    carteEquipe: avecPlanning && !nonLu('shifts'),
    cartesCouverts: avecCouvertsLus && !nonLu('couverts'),
    // L'équipe du jour, nom par nom : une section à part sur les trois postes.
    equipeAPart: avecPlanning,
    avecHotel,
    motVisible: consultant || Boolean(d.message?.message),
    motPublie: Boolean(d.message?.message),
    avecCouvertsLus,
    avecPlanning,
    avecPertes,
    avecStock,
    avecRegularite: direction && avecPlanning && regularite.avecContrats,
    avecReleves: Boolean(releves && releves.attendus > 0),
    avecPertesLues: avecPertes && d.statuts.pertes !== 'absent' && !nonLu('pertes'),
    avecGroupesListe: avecGroupesLus && !nonLu('groupes'),
    avecAbsences: absencesLues,
    avecMessages: actif('messages') && perms.messages !== false,
    avecPoints: pointsEtat.actif && pointsEtat.participant && points.lu,
    avecHaussesPrix: voitHaussesPrix && haussesPrix.statut === 'pret',
    nbHaussesPrix: voitHaussesPrix && haussesPrix.statut === 'pret' ? haussesPrix.hausses.length : 0,
    avecTempsGagne: direction && tempsGagne.statut === 'pret',
    avecMiseEnRoute: miseEnRoute.statut === 'pret' && !miseEnRoute.termine,
    avecBriefing: peutOuvrir('previsions') || peutOuvrir('planning'),
    couvertsDuJour: (peutOuvrir('previsions') || peutOuvrir('planning')) ? (reperes.find((r) => r.id === 'couverts')?.valeur || 0) : 0,
    tempsGagneSecondes: direction && tempsGagne.statut === 'pret' ? tempsGagne.totalSecondes : 0,
    modulesDuMenu: menu,
  };

  // Widgets rendus : l'en-tête et les widgets ne redisent pas un chiffre qu'un
  // autre widget affiché porte déjà (les couverts du jour, ceux de la semaine).
  const affiches = widgetsAffiches(disposition, poste, ctx);
  const couvertsJourAffiches = affiches.has('reservations') || affiches.has('repere-couverts');

  const t = {
    affiches,
    user, aujourdhui, maintenant, mobile, etabId, consultant, direction, d, absences, absencesLues, telephones, nbMessages,
    nonLu, peutOuvrir, ouvrir, reperes, items, blocsGestion, regularite, publierMessage, points, haussesPrix, tempsGagne, miseEnRoute,
    avecPlanning, avecGroupes, avecCouvertsLus, avecGroupesLus, groupesProches,
    mesHoraires: mesHoraires({ shifts: d.shifts, absences, userId: user?.id, aujourdhui }),
    versPlanning: peutOuvrir('planning') ? () => ouvrir('planning') : null,
    versReservations: peutOuvrir('previsions') ? () => ouvrir('previsions') : null,
    pointage: { mesShifts, monProchain, pointer, enCours, erreur: erreurPointage, pointerHorsPlanning },
    raccourcis: raccourcisAffiches(disposition?.raccourcis, menu),
  };

  return (
    <div className="tdb" style={s.page}>
      <EnTete
        date={dateLongue(aujourdhui)}
        salutation={salutation}
        prenom={user?.prenom}
        pret={d.pret}
        service={service && couvertsJourAffiches ? { ...service, couverts: null } : service}
        onAssistant={consultant && peutOuvrir('faq') ? () => ouvrir('faq') : null}
        onPersonnaliser={d.pret && !personnaliser ? () => setPersonnaliser(true) : null}
      />


      {enEchec && <div className="tdb-marge"><BandeauNonActualise onRetry={d.recharger} /></div>}

      {!d.pret ? (
        <p className="tdb-marge" style={s.chargement} aria-live="polite">Nous chargeons le tableau de bord…</p>
      ) : (
        <GrilleWidgets
          t={t}
          poste={poste}
          ctx={ctx}
          disposition={disposition}
          enregistrer={enregistrer}
          mode={personnaliser}
          onQuitterMode={() => setPersonnaliser(false)}
        />
      )}
      {confirmation.fenetre}
    </div>
  );
}

const s = {
  // Des bandeaux de toute la largeur, qui se touchent : la coque ne pose plus
  // de marge de côté sur cette page (PAGES_BORD_A_BORD d'AppLayout.jsx).
  page: { display: 'flex', flexDirection: 'column', width: '100%', minWidth: 0 },
  chargement: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)' },
};
