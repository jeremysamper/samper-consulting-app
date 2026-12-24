import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import * as caisse from '../../services/caisseService.js';
import { Btn } from '../../components/ui/index.jsx';
import { fusionnerReglages } from '../caisse/reglages.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';
// Les sections du rapport perdent le filet de leur dernière ligne par la
// feuille de la caisse.
import '../caisse/caisse.css';

// ─────────────────────────────────────────────────────────────────────────────
// Le rapport complet de la caisse, monté dans les Statistiques (14.11.2026 : la
// tuile « Rapports » a quitté la Caisse). Mêmes lectures, mêmes exports et même
// dossier fiduciaire : rien n'est recalculé ni recopié. La garde est celle de la famille Caisse
// (GARDES_ECRANS.caisse : habillage, hors mode test), puis la base décide du
// niveau, comme avant.
//
// Les réglages de la maison (fin de journée, bascule de service) se lisent
// comme dans la Caisse. Une lecture en échec ne retombe pas sur les réglages
// d'origine : le jour d'exploitation pourrait différer de celui de la caisse.
//
// Une règle changée dans la page des réglages (partage des pourboires, lot 11
// du panel) s'applique au rapport resté monté : au signal 'caisse', les
// réglages sont relus sans démonter le rapport ; une relecture en échec garde
// les réglages déjà lus.
// ─────────────────────────────────────────────────────────────────────────────

const Rapports = lazy(() => import('../caisse/rapports/Rapports.jsx'));

export default function RapportCaisse({ etablissement }) {
  const etabId = etablissement?.id || null;
  const [lecture, setLecture] = useState({ status: 'loading', config: null });
  const [tour, setTour] = useState(0);
  useEffect(() => {
    let vivant = true;
    setLecture({ status: 'loading', config: null });
    if (!etabId) return undefined;
    caisse.getReglages(etabId).then((r) => {
      if (!vivant) return;
      setLecture(r.error ? { status: 'error', config: null } : { status: 'ready', config: r.data || {} });
    });
    return () => { vivant = false; };
  }, [etabId, tour]);
  useReglageModifie('caisse', () => {
    if (!etabId) return;
    caisse.getReglages(etabId).then((r) => {
      if (!r.error) setLecture((l) => (l.status === 'ready' ? { status: 'ready', config: r.data || {} } : l));
    });
  });
  const reglages = useMemo(() => (lecture.status === 'ready' ? fusionnerReglages(lecture.config) : null), [lecture]);

  if (lecture.status === 'error') {
    return (
      <div className="bandeau-alerte" role="alert" data-stat-rapport-caisse="error">
        <span>Nous n’avons pas pu récupérer les réglages de la caisse.</span>
        <Btn onClick={() => setTour((n) => n + 1)}>Réessayer</Btn>
      </div>
    );
  }
  if (!reglages) return <p className="phrase" data-stat-rapport-caisse="loading">Lecture en cours</p>;
  return (
    <div data-stat-rapport-caisse="ready" style={{ minWidth: 0 }}>
      <Suspense fallback={<p className="phrase">Lecture en cours</p>}>
        <Rapports etablissement={etablissement} reglages={reglages} />
      </Suspense>
    </div>
  );
}
