import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, Options, st as fs } from '../../components/ui/Fenetres.jsx';
import { facturesProches } from './rapprochement.js';
import { Chf, dateCH } from './comptaUi.jsx';
import { DescFacture, DescLigne } from './LigneBanque.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// « Choisir la facture » d'une ligne de relevé : les factures non encore
// rapprochées, de la plus proche par le montant à la plus éloignée (les 15
// premières, puis toutes sur demande). Un toucher choisit, « Rapprocher »
// enregistre ; une facture encore à régler sera marquée réglée à la date de
// la ligne, et la fenêtre le dit avant.
// ─────────────────────────────────────────────────────────────────────────────

const PREMIERES = 15;

export default function FenetreChoixFacture({ ligne, docs, lignes, enCours, onChoisir, onClose }) {
  const proches = React.useMemo(() => facturesProches(ligne, docs, lignes), [ligne, docs, lignes]);
  const [tout, setTout] = React.useState(false);
  const [choix, setChoix] = React.useState(null);
  const visibles = tout ? proches : proches.slice(0, PREMIERES);
  const facture = proches.find(p => p.facture.id === choix)?.facture || null;

  return (
    <Fenetre
      id="compta-choix-facture"
      titre="Choisir la facture"
      sousTitre={<DescLigne ligne={ligne} />}
      onClose={onClose}
      largeur={540}
      pied={(
        <>
          <button type="button" style={fs.secondaire} onClick={onClose}>Annuler</button>
          <button
            type="button"
            style={{ ...fs.primaire, opacity: facture && !enCours ? 1 : 0.5 }}
            disabled={!facture || enCours}
            onClick={() => facture && onChoisir(facture)}
            data-rapprocher=""
          >
            Rapprocher
          </button>
        </>
      )}
    >
      {!proches.length ? <p style={fs.apercu}>Vous n’avez aucune facture à rapprocher.</p> : (
        <>
          <Options
            nom="Factures" valeur={choix} onChange={setChoix}
            options={visibles.map(({ facture: f, ecart }) => ({
              v: f.id,
              label: <span style={st.haut} data-facture={f.id}><span style={{ minWidth: 0 }}><DescFacture facture={f} /></span><Chf v={f.totalTTC} /></span>,
              detail: (
                <>
                  {f.dateDocument && <><span>facture du</span> <span>{dateCH(f.dateDocument)}</span></>}
                  {ecart != null && ecart > 0 && <>, <span>écart</span> <Chf v={ecart} /></>}
                  {ecart === 0 && <>, <span>même montant</span></>}
                  {ecart == null && <>, <span>TTC à saisir</span></>}
                </>
              ),
            }))}
          />
          {!tout && proches.length > PREMIERES && (
            <Btn onClick={() => setTout(true)} style={{ alignSelf: 'flex-start' }}>
              <span>Afficher toutes les factures</span> <span>({proches.length})</span>
            </Btn>
          )}
        </>
      )}
      {facture && !facture.regleLe && (
        <p style={{ ...fs.remarque, color: 'var(--text)' }} data-sera-reglee="">
          <span>Cette facture sera marquée réglée le</span> <span>{dateCH(ligne.dateOperation)}</span><span>, par virement.</span>
        </p>
      )}
    </Fenetre>
  );
}
const st = {
  haut: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minWidth: 0 },
};
