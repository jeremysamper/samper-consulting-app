import React from 'react';
import { Btn, encadreStyle, Precisions } from '../../../components/ui/index.jsx';
import { Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import { normalizeSearch } from '../../../utils/searchText.js';

// ─────────────────────────────────────────────────────────────────────────────
// EtablissementTransferModal - envoi groupé de recettes vers un autre
// établissement, depuis le mode sélection du Chiffrage.
//
// Deux modes :
//   copie       - les recettes sont dupliquées ; l'établissement de départ ne
//                 bouge pas (plats et cartes qui les utilisent restent intacts).
//                 C'est le cas courant : déployer une recette d'un restaurant
//                 à l'autre.
//   deplacement - les recettes changent d'établissement. Elles quittent la
//                 bibliothèque de départ ET les plats qui les référencent
//                 là-bas (sinon un plat garderait un composant invisible).
//
// Doublons : dès qu'un établissement cible est choisi, on lit ses recettes pour
// signaler celles qui portent déjà le même nom. Par défaut on ne les transfère
// pas - transférer deux fois la même sélection ne doit pas créer de doublons
// silencieux dans la bibliothèque de la brigade.
//
// La fenêtre ne fait AUCUNE écriture : elle renvoie le choix final au parent.
// Elle se ferme à tout moment, le transfert commencé continue.
//
// Props :
//   recettes         : recettes sélectionnées (objets)
//   etablissements   : cibles possibles (déjà filtrées : accessibles, hors source)
//   sourceNom        : nom de l'établissement de départ (affichage)
//   loadRecettesCible: (etabId) => Promise<recettes[]> - détection des doublons
//   busy             : verrouille les choix pendant l'écriture
//   onConfirm        : ({ etablissementId, mode, ignorerDoublons, doublonsIds }) => void
//   onClose          : () => void
// ─────────────────────────────────────────────────────────────────────────────

const N = ({ children }) => <span data-no-translate="">{children}</span>;

export default function EtablissementTransferModal({
  recettes = [],
  etablissements = [],
  sourceNom = '',
  loadRecettesCible,
  busy = false,
  onConfirm,
  onClose,
}) {
  // Sélection figée à l'ouverture : un rafraîchissement realtime pendant qu'on
  // choisit la destination ne doit pas changer sous les doigts ce qui part.
  const [aTransferer] = React.useState(() => recettes);
  const [cibleId, setCibleId] = React.useState('');
  const [mode, setMode] = React.useState('copie');
  const [ignorerDoublons, setIgnorerDoublons] = React.useState(true);
  // 'idle' | 'loading' | 'ready' | 'error' : une lecture en échec ne doit pas
  // passer pour « aucun doublon » - on le dit, et on laisse valider quand même.
  const [statutDoublons, setStatutDoublons] = React.useState('idle');
  const [doublonsIds, setDoublonsIds] = React.useState(() => []);

  // Ref plutôt que dépendance d'effet : l'appelant passe naturellement une
  // lambda recréée à chaque rendu, la mettre en dépendance relancerait la
  // lecture en boucle.
  const loadRef = React.useRef(loadRecettesCible);
  loadRef.current = loadRecettesCible;

  React.useEffect(() => {
    const charger = loadRef.current;
    if (!cibleId || !charger) { setStatutDoublons('idle'); setDoublonsIds([]); return undefined; }
    let mounted = true;
    setStatutDoublons('loading');
    setDoublonsIds([]);
    (async () => {
      try {
        const cibles = await charger(cibleId);
        if (!mounted) return;
        const noms = new Set((cibles || []).map(r => normalizeSearch(r.nom)).filter(Boolean));
        setDoublonsIds(aTransferer.filter(r => noms.has(normalizeSearch(r.nom))).map(r => r.id));
        setStatutDoublons('ready');
      } catch (e) {
        if (mounted) setStatutDoublons('error');
      }
    })();
    return () => { mounted = false; };
  }, [cibleId, aTransferer]);

  const cible = etablissements.find(e => e.id === cibleId) || null;
  const nbDoublons = doublonsIds.length;
  const nbTransferes = ignorerDoublons ? aTransferer.length - nbDoublons : aTransferer.length;
  const peutValider = !!cibleId && nbTransferes > 0 && !busy;
  const mots = (n) => (n > 1 ? 'recettes' : 'recette');

  return (
    <Fenetre
      id="transfert-recettes"
      titre="Transférer vers un autre établissement"
      sousTitre={<><N>{aTransferer.length}</N> <span>{mots(aTransferer.length)}</span>{sourceNom && <>, <span>de</span> <N>{sourceNom}</N></>}</>}
      onClose={onClose}
      largeur={540}
      pied={(
        <>
          <Btn onClick={onClose}>{busy ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" disabled={!peutValider} onClick={() => onConfirm?.({ etablissementId: cibleId, mode, ignorerDoublons, doublonsIds })}>
            {busy ? 'Transfert…' : <span><span>{mode === 'copie' ? 'Copier' : 'Déplacer'}</span> <N>{nbTransferes}</N> <span>{mots(nbTransferes)}</span></span>}
          </Btn>
        </>
      )}
    >
      {etablissements.length === 0 ? (
        <p className="phrase">Aucun autre établissement n’est associé à votre compte. Vous pouvez en ajouter un dans Rôles et accès.</p>
      ) : (
        <>
          <div role="radiogroup" aria-label="Établissement de destination">
            <p style={st.label}>Établissement de destination</p>
            <div className="cases cases--une">
              {etablissements.map(e => (
                <label key={e.id}>
                  <input type="radio" name="transfert-etab" checked={cibleId === e.id} disabled={busy} onChange={() => setCibleId(e.id)} />
                  <span>
                    <strong style={{ fontWeight: 'var(--g3)' }} data-no-translate="">{e.nom}</strong>
                    {(e.type || e.adresse) && <span className="cases-aide" data-no-translate="">{[e.type, e.adresse].filter(Boolean).join(', ')}</span>}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div role="radiogroup" aria-label="Recettes de cet établissement">
            <p style={st.label}>Recettes de cet établissement</p>
            <div className="cases cases--une">
              <label>
                <input type="radio" name="transfert-mode" checked={mode === 'copie'} disabled={busy} onChange={() => setMode('copie')} />
                <span>
                  <strong style={{ fontWeight: 'var(--g3)' }}>Elles restent</strong>
                  <span className="cases-aide">Envoie une copie. Vos plats et vos cartes ne changent pas.</span>
                </span>
              </label>
              <label>
                <input type="radio" name="transfert-mode" checked={mode === 'deplacement'} disabled={busy} onChange={() => setMode('deplacement')} />
                <span>
                  <strong style={{ fontWeight: 'var(--g3)' }}>Elles partent</strong>
                  <span className="cases-aide">Elles quittent cet établissement et les plats qui les utilisent.</span>
                </span>
              </label>
            </div>
          </div>

          {cible && statutDoublons === 'loading' && <p className="phrase" role="status">Recherche des recettes déjà présentes là-bas…</p>}
          {cible && statutDoublons === 'error' && (
            <p style={encadreStyle('alerte')} role="alert">Nous n’avons pas pu récupérer les recettes de cet établissement. Les doublons ne peuvent pas être repérés.</p>
          )}
          {cible && statutDoublons === 'ready' && nbDoublons > 0 && (
            <div className="cases cases--une">
              <label>
                <input type="checkbox" checked={ignorerDoublons} disabled={busy} onChange={() => setIgnorerDoublons(v => !v)} />
                <span>
                  <strong style={{ fontWeight: 'var(--g3)' }}>
                    <span>Laisser de côté celles qui existent déjà là-bas :</span> <N>{nbDoublons}</N>
                  </strong>
                  <span className="cases-aide">Une recette porte déjà ce nom. Décochez pour en créer une deuxième.</span>
                </span>
              </label>
            </div>
          )}

          <Precisions titre="Contenu transféré">
            <p>Photo, étapes, allergènes et durées de conservation compris.</p>
            <p>Les ingrédients présents au catalogue de destination prennent son prix. Les autres arrivent sans prix.</p>
          </Precisions>
        </>
      )}
    </Fenetre>
  );
}
