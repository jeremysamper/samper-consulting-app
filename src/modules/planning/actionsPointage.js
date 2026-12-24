import { confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { estRefusBorne, MESSAGE_BORNE } from './borne/borneLogique.js';
import { punchOnlineOrQueue } from '../../services/offline/punchSync.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { envoyerHorsPlanning, horaireHorsPlanning } from './pointageDuJour.js';
import { confirmationDepart, confirmationHorsPlanning } from './gestePointage.js';
import { zurichNowMinutes, zurichToday } from '../../utils/zurichTime.js';

// Gestes du pointage (lot E : sortis de Planning.jsx) : arrivée, départ,
// arrivée hors planning et remise à zéro, refaits à chaque rendu comme avant.
//
// Confirmation de chaque pointage (ConfirmationPointage.jsx) : la fenêtre
// nomme la personne, pour soi (« Pointer mon arrivée ») ou pour quelqu'un
// d'autre (direction, compte partagé : « Pointer son arrivée »). Sur ce
// qu'on pointe pour soi, elle porte le rappel du lot D (gestePointage.js) :
// un départ moins de 10 minutes après l'arrivée du même horaire, une arrivée
// hors planning moins de 10 minutes après le dernier départ pointé du jour.
// demander (useConfirmationPointage) rend true pour pointer. Rien ne part
// avant la réponse, ni appel ni affichage optimiste, et le verrou du geste
// reste pris pendant la question.
export function actionsPointage({
  demander = null, etabId, horsPlanningEnCoursRef, legacySB, maison, nomDe = null, planningEtab = [], punchEnCoursRef,
  setPlanning, setSelectedShift, user
}) {
  const nomPour = (userId) => (nomDe ? nomDe(userId) : '') || '';
  const nowTime = () => {
    const n = new Date();
    return `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}`;
  };

  // ─── Pointage arrivée/départ : ne JAMAIS bloquer un punch ───
  // Online : RPC serveur inchangée (heure Zurich générée côté base, anti-double).
  // Hors-ligne ou réseau défaillant (timeout 8 s) : le punch part en file
  // IndexedDB, horodaté au moment du geste, puis rejoué au retour du réseau via
  // la RPC idempotente pointer_offline (zéro doublon même si l'appel online
  // avait abouti côté serveur malgré le timeout). Une erreur MÉTIER (déjà
  // pointé...) reste affichée : seule une défaillance réseau bascule sur la file.
  const applyPunchPatch = (shiftId, patch) => {
    setPlanning(prev => prev.map(s => s.id === shiftId ? { ...s, ...patch } : s));
    setSelectedShift(prev => prev && prev.id === shiftId ? { ...prev, ...patch } : prev);
  };

  const pointer = async (shift, type) => {
    const label = type === 'arrivee' ? 'arrivée' : 'départ';
    // Pointage à la borne seulement (Réglages > Planning > Pointage) : le
    // bouton le dit au lieu de pointer. La base refuse aussi (borne_seulement).
    if (maison.pointage.borneSeulement) { notifyLegacy(MESSAGE_BORNE, 'info'); return; }
    const cle = `${shift.id}:${type}`;
    if (punchEnCoursRef.current.has(cle)) return;
    punchEnCoursRef.current.add(cle);
    try {
      if (demander) {
        const pourMoi = shift.userId === user?.id;
        const rappel = type === 'depart' && pourMoi ? confirmationDepart(shift, zurichNowMinutes()) : null;
        if (!(await demander({ type, nom: nomPour(shift.userId), pourMoi, rappel }))) return;
      }
      if (!legacySB) {
        // Mode démo sans bridge : comportement historique conservé.
        const t = nowTime();
        applyPunchPatch(shift.id, type === 'arrivee' ? { pointageDebut: t } : { pointageFin: t, pointageFinAuto: false });
        return;
      }
      const res = await punchOnlineOrQueue({
        call: () => (type === 'arrivee' ? legacySB.db.pointerArrivee(shift.id) : legacySB.db.pointerDepart(shift.id)),
        shiftId: shift.id,
        type,
        userId: user?.id || null,
        etablissementId: shift.etablissementId || etabId || null,
      });
      if (res.mode === 'online') {
        const mapped = legacySB.db.mapShiftFromDB(res.row);
        setPlanning(prev => prev.map(s => s.id === shift.id ? mapped : s));
        setSelectedShift(mapped);
      } else {
        // Hors-ligne : heure optimiste affichée, punch en file (rejeu auto).
        applyPunchPatch(shift.id, type === 'arrivee'
          ? { pointageDebut: res.queued.optimisticTime }
          : { pointageFin: res.queued.optimisticTime, pointageFinAuto: false });
        notifyLegacy('Pointage enregistré : il sera synchronisé au retour du réseau', 'warning');
      }
    } catch (err) {
      notifyLegacy(estRefusBorne(err) ? MESSAGE_BORNE : `Nous n’avons pas pu enregistrer le pointage (${label}). ${messageErreur(err, 'pointage')}`, estRefusBorne(err) ? 'info' : 'error');
    } finally {
      punchEnCoursRef.current.delete(cle);
    }
  };

  const pointerArrivee = (shift) => pointer(shift, 'arrivee');
  const pointerDepart = (shift) => pointer(shift, 'depart');

  // Arrivée sans horaire prévu, même chemin que le tableau de bord
  // (pointageDuJour.js) : horaire provisoire affiché, puis celui du serveur ;
  // hors-ligne, il reste affiché et part en file.
  const pointerHorsPlanning = async () => {
    if (!legacySB || horsPlanningEnCoursRef.current) return;
    if (maison.pointage.borneSeulement) { notifyLegacy(MESSAGE_BORNE, 'info'); return; }
    horsPlanningEnCoursRef.current = true;
    try {
      if (demander) {
        const jour = zurichToday();
        const miens = planningEtab.filter(s => s.userId === user.id && s.date === jour);
        const rappel = confirmationHorsPlanning(miens, zurichNowMinutes());
        if (!(await demander({ type: 'horsPlanning', nom: nomPour(user.id), rappel }))) return;
      }
      const provisoire = horaireHorsPlanning({ etablissementId: etabId, userId: user.id, date: zurichToday() });
      setPlanning(prev => [...prev, provisoire]);
      try {
        const res = await envoyerHorsPlanning(legacySB, provisoire);
        if (res.mode === 'online') {
          const mapped = legacySB.db.mapShiftFromDB(res.row);
          setPlanning(prev => prev.map(s => s.id === provisoire.id ? mapped : s));
        } else {
          notifyLegacy('Pointage enregistré : il sera synchronisé au retour du réseau', 'warning');
        }
      } catch (err) {
        setPlanning(prev => prev.filter(s => s.id !== provisoire.id));
        notifyLegacy(estRefusBorne(err) ? MESSAGE_BORNE : `Nous n’avons pas pu enregistrer le pointage (arrivée). ${messageErreur(err, 'pointage')}`, estRefusBorne(err) ? 'info' : 'error');
      }
    } finally {
      horsPlanningEnCoursRef.current = false;
    }
  };

  const resetPointage = async (shift) => {
    if (!confirmLegacy("Voulez-vous effacer ce pointage ? Les heures d’arrivée et de départ sont retirées.")) return;
    if (legacySB) {
      try {
        const row = await legacySB.db.updateShift(shift.id, { pointageDebut: null, pointageFin: null });
        const mapped = legacySB.db.mapShiftFromDB(row);
        setPlanning(prev => prev.map(s => s.id === shift.id ? mapped : s));
        setSelectedShift(mapped);
      } catch (err) {
        notifyLegacy(messageErreur(err, 'planning'), 'error');
      }
    } else {
      setPlanning(prev => prev.map(s => s.id === shift.id ? { ...s, pointageDebut: null, pointageFin: null } : s));
      setSelectedShift(prev => prev ? { ...prev, pointageDebut: null, pointageFin: null } : prev);
    }
  };
  return {
    pointerArrivee, pointerDepart, pointerHorsPlanning, resetPointage
  };
}
