import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dbService } from '../../services/dbService.js';
import { useResaClients, nomClient } from '../../hooks/useResaClients.js';
import { useOrdreLectures } from '../../hooks/useOrdreLectures.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import BandeauNonActualise from './BandeauNonActualise.jsx';
import ClientFiche from './ClientFiche.jsx';
import { HABITUE } from './ficheClient.js';
import { Btn, ChoixFiltre, Rangee } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';

// ═══════════════════════════════════════════════════════════════════════════
// Onglet Clients du module Réservations : le fichier clients de
// l'établissement.
//
// Il se remplit seul (chaque réservation avec un e-mail ou un téléphone est
// rattachée à sa fiche, en base) ; on y corrige une fiche, on note une
// préférence, on recueille l'accord pour les actualités. Les clients venus
// par la caisse (Lightspeed) s'y ajouteront plus tard.
// ═══════════════════════════════════════════════════════════════════════════

const dateCh = (iso) => {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
};

const N = ({ children }) => <span data-no-translate="">{children}</span>;

const FILTRES = [
  { id: 'tous', label: 'Tous les clients' },
  { id: 'habitues', label: 'Habitués' },
  { id: 'emails', label: 'Acceptent les e-mails' },
  { id: 'archives', label: 'Archivés' },
];

export default function ClientsResa({ etablissementId, canEdit, peutEffacer = false, refreshKey }) {
  const clients = useResaClients(etablissementId);
  const [liste, setListe] = useState(null);
  const [erreur, setErreur] = useState(null);
  const [nonActualise, setNonActualise] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState('tous');
  const [ouverte, setOuverte] = useState(null); // id, 'nouveau' ou null
  const lectures = useOrdreLectures();
  const afficheRef = useRef(false);

  const charger = useCallback(async () => {
    if (!etablissementId) return;
    const lecture = lectures.lancer(etablissementId);
    const res = await clients.list().catch(() => ({ data: null, error: 'Nous avons rencontré un problème technique. Réessayez dans un instant.' }));
    if (res.error) {
      if (!lecture.signalerEchec()) return;
      if (afficheRef.current) setNonActualise(true); else setErreur(res.error);
      return;
    }
    if (!lecture.appliquer()) return;
    afficheRef.current = true;
    setListe(res.data);
    setErreur(null);
    setNonActualise(false);
  }, [etablissementId, clients, lectures]);

  useEffect(() => { charger(); }, [charger, refreshKey]);

  // Temps réel : une réservation en ligne crée ou complète une fiche pendant
  // qu'on regarde la liste. subscribeReload rejoue aussi la lecture au réveil.
  useEffect(() => {
    const realtime = dbService.getBridge()?.realtime;
    if (!realtime?.subscribeReload) return undefined;
    const unsub = realtime.subscribeReload(['resa_clients', 'reservations'], charger);
    return () => { unsub && unsub(); };
  }, [charger]);

  const compte = useMemo(() => {
    const l = liste || [];
    return {
      tous: l.filter((c) => !c.archive).length,
      habitues: l.filter((c) => !c.archive && c.nbVenues >= HABITUE).length,
      emails: l.filter((c) => !c.archive && c.consentementMarketing && c.email).length,
      archives: l.filter((c) => c.archive).length,
    };
  }, [liste]);

  const visibles = useMemo(() => {
    const correspond = makeSearchMatcher(recherche);
    let l = (liste || []).filter((c) => correspond(`${c.prenom} ${c.nom} ${c.email} ${c.telephone}`));
    l = filtre === 'archives' ? l.filter((c) => c.archive) : l.filter((c) => !c.archive);
    if (filtre === 'habitues') l = l.filter((c) => c.nbVenues >= HABITUE);
    if (filtre === 'emails') l = l.filter((c) => c.consentementMarketing && c.email);
    // Les plus fidèles d'abord pour « Habitués », sinon par nom.
    return filtre === 'habitues'
      ? l.sort((a, b) => b.nbVenues - a.nbVenues)
      : l.sort((a, b) => nomClient(a).localeCompare(nomClient(b), 'fr'));
  }, [liste, recherche, filtre]);

  return (
    <div className="pile" style={{ marginTop: 16 }}>
      {/* Une seule barre : chercher, filtrer, ajouter. */}
      <div className="pile-tete">
        <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Nom, e-mail ou téléphone" libelle="Chercher un client" style={{ flex: '1 1 260px', maxWidth: 460 }} />
        <ChoixFiltre
          libelle="Clients affichés" valeur={filtre} onChange={setFiltre}
          options={FILTRES.map((f) => ({ id: f.id, label: `${f.label} (${compte[f.id]})` }))}
        />
        {canEdit && <Btn variant="primary" onClick={() => setOuverte('nouveau')}>Nouveau client</Btn>}
      </div>

      {nonActualise && <BandeauNonActualise onRetry={charger} />}
      {erreur && <p className="phrase" data-ton="danger" role="alert">{erreur}</p>}
      {liste === null && !erreur && <p className="phrase">Nous récupérons votre liste de clients…</p>}

      {liste !== null && (
        <div className="bandes">
          {visibles.length === 0 && (
            <p>
              {(liste || []).length === 0
                ? 'Ajoutez un e-mail ou un téléphone à la réservation. Jouanet créera la fiche client.'
                : 'Nous n’avons trouvé aucun client. Essayez un autre mot ou un autre filtre.'}
            </p>
          )}
          {visibles.map((c) => (
            <Rangee
              key={c.id} className="resa-client" brut titre={nomClient(c)} onClick={() => setOuverte(c.id)}
              detail={(
                <>
                  {/* Au téléphone, le numéro suffit : l'adresse se lit dans la fiche. */}
                  <N>{c.telephone || c.email || ''}</N>
                  {c.telephone && c.email && <span className="resa-client-mail">, <N>{c.email}</N></span>}
                  {!c.telephone && !c.email && 'Pas de contact'}
                  {(c.allergies || c.preferences) && (
                    <span style={{ display: 'block' }}>
                      {c.allergies && <span className="resa-allergie"><N>{c.allergies}</N></span>}
                      {c.allergies && c.preferences ? ', ' : null}
                      {c.preferences && <N>{c.preferences}</N>}
                    </span>
                  )}
                </>
              )}
              droite={(
                <>
                  <N>{c.nbVenues}</N> <span>{c.nbVenues > 1 ? 'venues' : 'venue'}</span>
                  <span className="rangee-detail">
                    {c.prochaine && <><span>prochaine le</span> <N>{dateCh(c.prochaine)}</N></>}
                    {!c.prochaine && c.derniereVenue && <><span>dernière le</span> <N>{dateCh(c.derniereVenue)}</N></>}
                    {c.nbNoShow > 0 && <>, <span style={{ whiteSpace: 'nowrap' }}><N>{c.nbNoShow}</N> <span>{c.nbNoShow > 1 ? 'no-shows' : 'no-show'}</span></span></>}
                  </span>
                </>
              )}
            />
          ))}
        </div>
      )}

      {ouverte && (
        <ClientFiche
          key={ouverte}
          etablissementId={etablissementId}
          clientId={ouverte === 'nouveau' ? null : ouverte}
          canEdit={canEdit}
          peutEffacer={peutEffacer}
          onClose={() => setOuverte(null)}
          onSaved={() => charger()}
        />
      )}
    </div>
  );
}
