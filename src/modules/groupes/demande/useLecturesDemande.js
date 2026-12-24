import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../../services/supabase.js';
import { menuDepuisDB } from '../../../hooks/useGroupes.js';
import { toutesLesPages } from '../../../utils/lirePages.js';
import { lireMoments } from '../deroule.js';
import { couvertsParJour, joursDuMois, lireCapacite } from './disponibilite.js';

// ─────────────────────────────────────────────────────────────────────────────
// Ce que l'écran d'une demande lit en plus des groupes : les couverts déjà
// réservés mois par mois, la capacité de la maison, et les groupes d'avant pour
// reconnaître un client. Une lecture en échec ne bloque rien : l'écran dit
// seulement ce qu'il sait.
// ─────────────────────────────────────────────────────────────────────────────

// Couverts réservés des mois demandés. Rend { couverts, lu(mois) } : une date
// d'un mois pas encore lu n'a pas de chiffre, elle n'est pas « à zéro ».
export function useCouverts(etabId, moisVoulus) {
  const [lus, setLus] = useState({});
  const enRoute = useRef(null);
  const cle = [...new Set(moisVoulus)].sort().join(' ');

  // Les mois déjà demandés pour cet établissement : un autre repart de rien, et
  // une réponse en retard ne se mélange pas à la sienne.
  useEffect(() => { setLus({}); enRoute.current = new Set(); return () => { enRoute.current = null; }; }, [etabId]);

  useEffect(() => {
    const demandes = enRoute.current;
    if (!etabId || !cle || !demandes) return;
    cle.split(' ').filter((m) => !demandes.has(m)).forEach(async (mois) => {
      demandes.add(mois);
      const { dates } = joursDuMois(mois);
      const { data, error } = await toutesLesPages((de, a) => supabase.from('reservations')
        .select('id, date_service, service, nb_couverts, statut')
        .eq('etablissement_id', etabId).gte('date_service', dates[0]).lte('date_service', dates[dates.length - 1])
        .neq('statut', 'annule').order('id').range(de, a));
      if (error) { console.error('[demande] réservations du mois', error); demandes.delete(mois); return; }
      if (enRoute.current === demandes) setLus((p) => ({ ...p, [mois]: couvertsParJour(data) }));
    });
  }, [etabId, cle]);

  return useMemo(() => ({
    couverts: Object.assign({}, ...Object.values(lus)),
    lu: (mois) => mois in lus,
  }), [lus]);
}

// La capacité d'un service : (date, 'midi' | 'soir') => nombre ou null.
export function useCapacite(etabId) {
  const [capacite, setCapacite] = useState(null);
  useEffect(() => {
    if (!etabId) { setCapacite(null); return undefined; }
    let vivant = true;
    Promise.all([
      supabase.from('reservation_en_ligne_parametres').select('capacite_service, capacite_jours').eq('etablissement_id', etabId).maybeSingle(),
      supabase.from('salle_tables').select('nb_places, actif').eq('etablissement_id', etabId),
    ]).then(([parametres, tables]) => {
      if (vivant) setCapacite(() => lireCapacite(parametres.data, tables.data));
    }).catch((err) => console.error('[demande] capacité', err));
    return () => { vivant = false; };
  }, [etabId]);
  return capacite;
}

// Les tables que la salle a posées pour un groupe, ou pour chaque jour d'un
// séjour : elles suivent sa réservation quand il change de jour, et un autre peut
// déjà les avoir.
export function useTablesDuGroupe(ids) {
  const [tables, setTables] = useState([]);
  const cle = ids.join(' ');
  useEffect(() => {
    if (!cle) { setTables([]); return undefined; }
    let vivant = true;
    supabase.from('reservations').select('id, reservation_tables(table_id, salle_tables(nom))').in('groupe_evenement_id', cle.split(' '))
      .then(({ data, error }) => {
        if (error) { console.error('[demande] tables du groupe', error); return; }
        if (vivant) setTables([...new Set((data || []).flatMap((r) => r.reservation_tables || []).map((l) => l.salle_tables?.nom).filter(Boolean))]);
      });
    return () => { vivant = false; };
  }, [cle]);
  return tables;
}

// Les groupes déjà venus, du plus récent au plus ancien : pour reconnaître un
// client, jamais pour les compter.
const MAX_ANCIENS = 1000;
const COLONNES_ANCIENS = 'id, date_evenement, type_groupe, menu_numero, nom, contact, nb_pax, allergenes_ids, allergies_note';
export function useAnciensGroupes(etabId, aujourdhui) {
  const [anciens, setAnciens] = useState([]);
  useEffect(() => {
    if (!etabId) { setAnciens([]); return undefined; }
    let vivant = true;
    const lire = (colonnes) => supabase.from('groupe_evenements').select(colonnes)
      .eq('etablissement_id', etabId).eq('annule', false).lt('date_evenement', aujourdhui)
      .order('date_evenement', { ascending: false }).limit(MAX_ANCIENS);
    // Une base sans la migration du déroulé rend les anciens groupes sans lui.
    lire(`${COLONNES_ANCIENS}, occasion, menu_type, menu_type_numero, deroule`).then((r) => (r.error ? lire(COLONNES_ANCIENS) : r))
      .then(({ data, error }) => {
        if (error) { console.error('[demande] groupes passés', error); return; }
        if (!vivant) return;
        setAnciens((data || []).map((g) => ({
          id: g.id, dateEvenement: g.date_evenement, typeGroupe: g.type_groupe, ...menuDepuisDB(g), nom: g.nom || '', contact: g.contact || '',
          occasion: g.occasion || '', deroule: lireMoments(g.deroule),
          nbPax: g.nb_pax, allergenesIds: g.allergenes_ids || [], allergiesNote: g.allergies_note || '',
        })));
      });
    return () => { vivant = false; };
  }, [etabId, aujourdhui]);
  return anciens;
}
