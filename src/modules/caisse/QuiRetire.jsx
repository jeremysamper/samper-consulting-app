import React from 'react';
import { Btn, Input, SegmentedTabs } from '../../components/ui/index.jsx';
import { Fenetre, fen, st as fst } from '../../components/ui/Fenetres.jsx';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { heurePromiseIso, heureRetrait, nomRetraitValide, NOM_RETRAIT_MAX } from './retrait.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Retrait de la commande » (lot 01 du panel, 25.11.2026) : la feuille qui
// s'ouvre sur « Vente directe », hors mode test. Un nom libre (un prénom
// suffit, jamais une fiche du fichier clients), l'heure promise (« Dès que
// possible » d'origine) et l'interrupteur « À emporter ».
//   - « Ouvrir le ticket » rend { ticketId, nom, heure, aEmporter } à
//     onOuvrir. L'identifiant du ticket est tiré à l'ouverture de la feuille
//     et gardé d'un essai à l'autre (un second toucher rejoint le premier
//     ticket) ; il change seulement quand onOuvrir rend { nouvelId: true }.
//   - « Continuer sans nom » ouvre le ticket nu d'avant (onSansNom).
// En modification (ticket donné), la feuille corrige le nom et l'heure d'un
// ticket ouvert ; l'interrupteur vit alors dans le bandeau du ticket.
// La fermeture n'est jamais désactivée pendant une écriture. Refermable par
// le geste retour et par Échap.
// ─────────────────────────────────────────────────────────────────────────────

const nouvelId = () => (globalThis.crypto?.randomUUID
  ? globalThis.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : ((r % 4) + 8)).toString(16);
  }));

const CHOIX_HEURE = [
  { id: 'vite', label: 'Dès que possible' },
  { id: 'heure', label: 'Heure promise' },
];

export default function QuiRetire({ ticket = null, onOuvrir, onSansNom, onClose }) {
  const modification = Boolean(ticket);
  const heureInitiale = modification ? heureRetrait(ticket.retrait_heure) : null;
  const [nom, setNom] = React.useState(modification ? (ticket.retrait_nom || '') : '');
  const [choix, setChoix] = React.useState(heureInitiale ? 'heure' : 'vite');
  const [hhmm, setHhmm] = React.useState(heureInitiale || '');
  const [aEmporter, setAEmporter] = React.useState(false);
  const [erreur, setErreur] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  const verrou = React.useRef(false);
  const idTicket = React.useRef(nouvelId());

  // L'heure choisie, en instant UTC ; une heure déjà enregistrée et laissée
  // telle quelle se garde même si elle est passée.
  function heureChoisie() {
    if (choix !== 'heure') return { iso: null };
    if (modification && heureInitiale && hhmm === heureInitiale) return { iso: ticket.retrait_heure };
    const iso = heurePromiseIso(hhmm, new Date());
    return iso ? { iso } : { erreur: 'Choisissez une heure à venir.' };
  }

  async function valider() {
    if (verrou.current) return;
    const h = heureChoisie();
    if (h.erreur) { setErreur(h.erreur); return; }
    verrou.current = true;
    setEnCours(true);
    setErreur(null);
    try {
      const r = await onOuvrir({
        ticketId: idTicket.current,
        nom: nomRetraitValide(nom),
        heure: h.iso,
        aEmporter,
      });
      if (r?.error) {
        setErreur(r.error);
        if (r.nouvelId) idTicket.current = nouvelId();
      }
    } finally {
      verrou.current = false;
      setEnCours(false);
    }
  }

  async function sansNom() {
    if (verrou.current) return;
    verrou.current = true;
    setEnCours(true);
    setErreur(null);
    try {
      const r = await onSansNom();
      if (r?.error) setErreur(r.error);
    } finally {
      verrou.current = false;
      setEnCours(false);
    }
  }

  return (
    <Fenetre
      id="caisse-qui-retire"
      titre="Retrait de la commande"
      sousTitre="Vente directe"
      largeur={480}
      onClose={onClose}
      pied={(
        <>
          {!modification && <Btn onClick={sansNom} disabled={enCours}>Continuer sans nom</Btn>}
          <Btn variant="primary" onClick={valider} disabled={enCours}>{modification ? 'Enregistrer' : 'Ouvrir le ticket'}</Btn>
        </>
      )}
    >
      <div data-caisse-qui-retire={modification ? 'modifier' : 'ouvrir'} style={fen.colonne}>
        <label style={fst.section}><span style={fst.label}>Nom</span>
          <Input
            value={nom}
            onChange={(e) => setNom(e.target.value.slice(0, NOM_RETRAIT_MAX))}
            placeholder="Prénom ou nom"
            autoComplete="off"
            style={{ minHeight: 44 }}
          />
        </label>

        <div style={fst.section}>
          <span style={fst.label}>Heure de retrait</span>
          <SegmentedTabs tabs={CHOIX_HEURE} active={choix} onChange={(id) => { setChoix(id); setErreur(null); }} retourLigne />
          {choix === 'heure' && (
            <Input
              type="time"
              value={hhmm}
              onChange={(e) => { setHhmm(e.target.value); setErreur(null); }}
              aria-label="Heure promise"
              style={{ minHeight: 44, maxWidth: 180 }}
            />
          )}
        </div>

        {!modification && (
          <LigneInterrupteur checked={aEmporter} onChange={() => setAEmporter((v) => !v)} label="À emporter">À emporter</LigneInterrupteur>
        )}

        {erreur && <p className="phrase" data-ton="danger" role="alert" style={{ paddingBlock: 0 }}>{erreur}</p>}
      </div>
    </Fenetre>
  );
}

const NUM = { fontFamily: 'var(--font-num)' };

// Les repères d'un ticket de retrait, chacun dans son nœud : le numéro (ou
// « Vente directe » tant qu'il n'est pas posé, si sansNumero est donné), le
// nom saisi (une donnée, jamais traduit), l'heure promise et « À emporter ».
export function ReperesRetrait({ reperes, sansNumero = null, style = null }) {
  if (!reperes || reperes.vide) return null;
  const morceaux = [];
  if (reperes.numero != null) {
    morceaux.push(<span key="n" data-retrait-numero=""><span>Retrait n°</span> <span style={NUM}>{reperes.numero}</span></span>);
  } else if (sansNumero) {
    morceaux.push(<span key="n">{sansNumero}</span>);
  }
  if (reperes.nom) morceaux.push(<span key="nom" data-no-translate="">{reperes.nom}</span>);
  if (reperes.heure) morceaux.push(<span key="h" style={NUM}>{reperes.heure}</span>);
  if (reperes.aEmporter) morceaux.push(<span key="e">À emporter</span>);
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0 6px', minWidth: 0, ...style }} data-caisse-retrait="">
      {morceaux.map((m, i) => (
        <span key={m.key} style={{ display: 'inline-flex', minWidth: 0, overflowWrap: 'anywhere' }}>
          {m}{i < morceaux.length - 1 && <span aria-hidden="true">,</span>}
        </span>
      ))}
    </span>
  );
}
