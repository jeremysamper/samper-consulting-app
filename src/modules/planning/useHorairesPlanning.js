import React from 'react';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';

// Horaires du planning, lus par fenêtre (lot E de l'audit du 09.12.2026).
// La lecture part de la date la plus ancienne demandée (`besoin` à chaque
// rendu, `assurerDepuis` pour une fenêtre ouverte) et court sans borne vers
// l'avenir. Une demande plus ancienne ne lit que ce qui manque, puis l'ajoute
// devant. Lecture stricte : une erreur remonte au lieu de rendre [], le
// planning déjà affiché n'est jamais remplacé par un écran vide, et l'échec
// reste distinct d'une semaine vide (lectureEchec). Les lectures passent une
// à une : une relecture et une extension ne se croisent jamais.
//
// Planning est le seul module qui écoute le realtime payload par payload : il
// ne bénéficie pas du rejeu automatique de subscribeReload, la relecture est
// donc rebranchée sur le réveil (useResumeRefresh). Un horaire créé avant la
// fenêtre demandée n'entre pas : la lecture qui l'étendra le rendra.
export function useHorairesPlanning({ bridge, etabId, besoin, repli }) {
  const [planning, setPlanning] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [lectureEchec, setLectureEchec] = React.useState(false);
  // Première date lue (null : rien de lu encore) et première date demandée.
  const [debutCharge, setDebutCharge] = React.useState(null);
  const [voulu, setVoulu] = React.useState(besoin);
  const vouluRef = React.useRef(besoin);
  const chargeRef = React.useRef(null);
  const operationsRef = React.useRef(null);
  const attentesRef = React.useRef([]);

  // Recule la fenêtre jusqu'à `date` (jamais l'inverse). La promesse rend
  // true une fois les horaires lus et affichés, false si la lecture échoue.
  const assurerDepuis = React.useCallback((date) => {
    if (!date) return Promise.resolve(true);
    if (date < vouluRef.current) {
      vouluRef.current = date;
      setVoulu(date);
    }
    if (chargeRef.current && chargeRef.current <= date) return Promise.resolve(true);
    return new Promise((resolve) => { attentesRef.current.push({ date, resolve }); });
  }, []);
  React.useEffect(() => { assurerDepuis(besoin); }, [besoin, assurerDepuis]);

  React.useEffect(() => {
    if (!bridge) {
      // Repli localStorage si Supabase n'est pas configuré.
      setPlanning(repli());
      setDebutCharge('');
      chargeRef.current = '';
      setLoading(false);
      return undefined;
    }
    let actif = true;
    let file = Promise.resolve();
    chargeRef.current = null;
    const enchainer = (operation) => {
      file = file.then(operation, operation);
      return file;
    };
    const lire = (depuis, avant) => bridge.db.listShifts(etabId, { strict: true, depuis, avant })
      .then(rows => rows.map(r => bridge.db.mapShiftFromDB(r)));
    const poserCharge = (date) => {
      chargeRef.current = date;
      setDebutCharge(date);
    };
    // Lecture en échec : qui attend reçoit false tout de suite.
    const echouer = (err) => {
      console.error('[Planning] load', err);
      if (!actif) return;
      setLectureEchec(true);
      const enAttente = attentesRef.current;
      attentesRef.current = [];
      enAttente.forEach((a) => a.resolve(false));
    };
    // Relit toute la fenêtre déjà lue (et ce qui a été demandé depuis).
    const relire = () => enchainer(async () => {
      const depuis = chargeRef.current && chargeRef.current < vouluRef.current ? chargeRef.current : vouluRef.current;
      try {
        const lus = await lire(depuis);
        if (!actif) return;
        setPlanning(lus);
        poserCharge(depuis);
        setLectureEchec(false);
      } catch (err) {
        echouer(err);
      } finally {
        if (actif) setLoading(false);
      }
    });
    // Lit ce qui manque devant la fenêtre et l'ajoute en tête.
    const etendre = () => enchainer(async () => {
      const charge = chargeRef.current;
      const depuis = vouluRef.current;
      if (!charge || !(depuis < charge)) return;
      try {
        const lus = await lire(depuis, charge);
        if (!actif) return;
        const ids = new Set(lus.map(s => s.id));
        setPlanning(prev => [...lus, ...prev.filter(s => !ids.has(s.id))]);
        poserCharge(depuis);
      } catch (err) {
        echouer(err);
      }
    });
    operationsRef.current = { relire, etendre };
    relire();

    // Realtime en dehors du chargement : le nettoyage reste garanti même si
    // la première lecture échoue.
    const unsubscribe = bridge.realtime.subscribe('shifts', (payload) => {
      const row = payload.new || payload.old;
      if (!row || row.etablissement_id !== etabId) return; // pas notre établissement
      setPlanning(prev => {
        if (payload.eventType === 'INSERT') {
          const mapped = bridge.db.mapShiftFromDB(payload.new);
          if (mapped.date && mapped.date < vouluRef.current) return prev; // avant la fenêtre
          if (prev.find(s => s.id === mapped.id)) return prev; // déjà présent (créé par nous)
          return [...prev, mapped];
        }
        if (payload.eventType === 'UPDATE') {
          const mapped = bridge.db.mapShiftFromDB(payload.new);
          return prev.map(s => s.id === mapped.id ? mapped : s);
        }
        if (payload.eventType === 'DELETE') {
          return prev.filter(s => s.id !== payload.old.id);
        }
        return prev;
      });
    });

    return () => {
      actif = false;
      if (operationsRef.current?.relire === relire) operationsRef.current = null;
      if (unsubscribe) unsubscribe();
    };
    // bridge et repli : lus une fois par établissement, comme avant le lot E.
  }, [etabId]);

  // Une demande plus ancienne que la fenêtre lue : lire ce qui manque.
  React.useEffect(() => {
    if (debutCharge && voulu < debutCharge) operationsRef.current?.etendre();
  }, [voulu, debutCharge]);

  // Les attentes servies une fois les horaires posés à l'écran (après le
  // rendu : qui attend relit des valeurs à jour).
  React.useEffect(() => {
    if (debutCharge === null) return;
    attentesRef.current = attentesRef.current.filter((a) => {
      if (debutCharge > a.date) return true;
      a.resolve(true);
      return false;
    });
  }, [debutCharge, planning]);

  const relire = React.useCallback(() => operationsRef.current?.relire(), []);
  useResumeRefresh(relire);

  const couvre = React.useCallback((date) => debutCharge !== null && (!date || debutCharge <= date), [debutCharge]);

  return { planning, setPlanning, loading, lectureEchec, debutCharge, couvre, assurerDepuis, relire };
}
