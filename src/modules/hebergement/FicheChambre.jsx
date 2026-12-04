import React from 'react';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { Btn } from '../../components/ui/index.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Puce } from '../dashboard/tableauUi.jsx';
import { zurichAjouterJours } from '../../utils/zurichTime.js';
import {
  PENSIONS, POLES, PRIORITES, STATUTS_DEMANDE, STATUTS_MENAGE, STATUTS_ORDRE, STATUTS_SEJOUR,
  dateCourte, dateHeureZurich, libelleDe, nomPersonne, personnes, tonDe,
} from './hotelData.js';
import { prochainSejour, sejoursPassesDeLaChambre } from './cockpit.js';
import { STATUTS_CONTROLE } from '../etages/controles.js';
import { h } from './hotelUi.jsx';
import { BlocVigilances } from '../../components/vigilance/Vigilance.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Fiche d'une chambre (lot 2 de la refonte Hôtel, planche 3) : six onglets,
// tout en lecture. Les gestes restent où ils sont : le séjour s'ouvre dans sa
// fiche, la demande dans Demandes, l'intervention dans Technique, le ménage
// dans Étages (circuit des interventions au lot 3). Seul « Nouveau séjour »
// s'ouvre d'ici, sur une chambre libre et pour qui gère l'hébergement.
// ─────────────────────────────────────────────────────────────────────────────

export const ONGLETS_FICHE = [
  { id: 'synthese', label: 'Synthèse' },
  { id: 'sejour', label: 'Séjour' },
  { id: 'demandes', label: 'Demandes' },
  { id: 'menage', label: 'Ménage' },
  { id: 'technique', label: 'Technique' },
  { id: 'historique', label: 'Historique' },
];

const OCCUPATION = {
  libre: 'Libre ce soir',
  occupee: 'Occupée',
  recouche: 'Recouche : le client reste',
  depart: 'Départ aujourd\'hui',
  arrivee: 'Arrivée aujourd\'hui',
  depart_arrivee: 'Départ puis arrivée aujourd\'hui',
  hors_service: 'Hors service',
};
const TECHNIQUE = { ok: 'Rien à signaler', signale: 'Intervention ouverte', hors_service: 'Hors service' };

const Nombre = ({ children }) => <span data-no-translate>{children}</span>;
const Espace = () => <span aria-hidden="true"> </span>;
const vide = { fontSize: 'var(--t2)', color: 'var(--text3)', padding: '8px 0' };
const ligneFixe = { ...h.ligne, cursor: 'default', alignItems: 'flex-start' };

function Paire({ label, children }) {
  return (
    <div style={{ ...ligneFixe, flexWrap: 'nowrap' }}>
      <span style={{ ...h.detail, flex: '0 0 132px', fontSize: 'var(--t2)' }}>{label}</span>
      <span style={{ flex: '1 1 auto', minWidth: 0, fontSize: 'var(--t2)', color: 'var(--text)' }}>{children}</span>
    </div>
  );
}

function Dates({ s }) {
  return <Nombre>{dateCourte(s.arrivee)} - {dateCourte(s.depart)}</Nombre>;
}

function ResumeSejour({ s, onOuvrir }) {
  return (
    <button type="button" className="tdb-lien" style={h.ligne} onClick={() => onOuvrir(s.id)}>
      <span style={h.ligneGauche}>
        <span style={h.nomHote} data-no-translate>{s.nomHote}</span>
        <span style={h.detail}>
          <Dates s={s} /><span>,</span><Espace />
          <Nombre>{personnes(s)}</Nombre><Espace /><span>{personnes(s) > 1 ? 'personnes' : 'personne'}</span><span>,</span><Espace />
          <span>{libelleDe(PENSIONS, s.pension)}</span>
        </span>
      </span>
      <Puce ton={tonDe(STATUTS_SEJOUR, s.statut)}>{libelleDe(STATUTS_SEJOUR, s.statut)}</Puce>
    </button>
  );
}

//   d : dimensionsChambre() de la chambre ; journal : { status, rows } (lu à l'ouverture)
export default function FicheChambre({
  d, sejours, demandes, ordres, journal, jour, peutGerer, onglet, onOnglet,
  onOuvrirSejour, onNouveauSejour, vers, onClose,
  vigilances = [], lectures = null, onAjouterVigilance = null, onLeverVigilance = null,
  controles = [],
}) {
  const c = d.chambre;
  const hs = d.occupation === 'hors_service';
  const sejoursDuJour = [d.depart, d.sejourNuit, d.arrivee].filter(Boolean).filter((s, i, l) => l.findIndex((x) => x.id === s.id) === i);
  const prochain = prochainSejour(sejours, c.id, jour);
  const passes = sejoursPassesDeLaChambre(sejours, c.id, jour);
  const demandesChambre = demandes.filter((x) => x.chambreId === c.id);
  const ordresChambre = ordres.filter((x) => x.chambreId === c.id);
  const journalChambre = journal.rows.filter((x) => x.chambreId === c.id).slice(0, 20);
  // Lot 5 : contrôles de la chambre (Étages), en lecture comme le reste.
  const bloquants = d.controlesBloquants || [];
  const controlesChambre = controles.filter((x) => x.chambreId === c.id).slice(0, 10);
  const libre = !hs && !d.sejourNuit && !d.arrivee;

  const caracteristiques = [
    c.categorie && <span key="cat">{c.categorie}</span>,
    c.etage && (/^\d+$/.test(c.etage)
      ? <span key="etage"><span>Étage</span><Espace /><Nombre>{c.etage}</Nombre></span>
      : <span key="etage" data-no-translate>{c.etage}</span>),
    <span key="cap"><Nombre>{c.capacite}</Nombre><Espace /><span>{c.capacite > 1 ? 'personnes' : 'personne'}</span></span>,
    c.lits != null && <span key="lits"><Nombre>{c.lits}</Nombre><Espace /><span>{c.lits > 1 ? 'lits' : 'lit'}</span></span>,
    c.surfaceM2 != null && <span key="m2"><Nombre>{c.surfaceM2}</Nombre><Espace /><span>m²</span></span>,
    c.accessible && <span key="acc">Accessible en fauteuil</span>,
  ].filter(Boolean);

  return (
    <Fenetre id="chambre-fiche" titre="Fiche de la chambre" titreMasque onClose={onClose} largeur={640}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingRight: 40 }}>
        <h2 style={{ ...st.titre, margin: 0 }}><span>Chambre</span><Espace /><Nombre>{c.numero}</Nombre></h2>
        <div style={{ ...h.detail, display: 'flex', flexWrap: 'wrap', columnGap: 12, rowGap: 2 }}>{caracteristiques}</div>
      </div>
      <div style={{ margin: '12px 0 4px' }}>
        <SegmentedTabs tabs={ONGLETS_FICHE} active={onglet} onChange={onOnglet} size="sm" titre="Rubriques de la fiche" />
      </div>

      {onglet === 'synthese' && (vigilances.length > 0 || (peutGerer && onAjouterVigilance)) && (
        <BlocVigilances
          vigilances={vigilances} lectures={lectures}
          onAjouter={peutGerer && onAjouterVigilance ? () => onAjouterVigilance(d) : null}
          onLever={peutGerer ? onLeverVigilance : null}
          vide="Aucun point de vigilance pour cette chambre aujourd'hui."
        />
      )}
      {onglet === 'synthese' && (
        <div className="hotel-liste">
          <Paire label="Occupation">{OCCUPATION[d.occupation]}</Paire>
          <Paire label="Ménage">{hs ? <span>Hors service</span> : <Puce ton={tonDe(STATUTS_MENAGE, d.menage)}>{libelleDe(STATUTS_MENAGE, d.menage)}</Puce>}</Paire>
          <Paire label="Technique">
            <span>{TECHNIQUE[d.technique]}</span>
            {hs && c.horsServiceMotif && <><span>.</span><Espace /><span>{c.horsServiceMotif}</span></>}
            {hs && c.horsServiceJusquAu && <><span>.</span><Espace /><span>Retour prévu le</span><Espace /><Nombre>{dateCourte(c.horsServiceJusquAu)}</Nombre></>}
          </Paire>
          <Paire label="Ne pas déranger">{d.npd ? 'Oui, en ce moment' : 'Non'}</Paire>
          {bloquants.length > 0 && (
            <Paire label="Contrôle">
              <span>La chambre attend un contrôle.</span><Espace /><span data-no-translate>{bloquants[0].titre}</span>
            </Paire>
          )}
          {c.attribueeA && <Paire label="Attribuée à"><span data-no-translate>{nomPersonne(c.attribueeA)}</span></Paire>}
          <Paire label="Demandes ouvertes"><Nombre>{d.demandesOuvertes.length}</Nombre></Paire>
          <Paire label="Prochain séjour">
            {prochain
              ? <><span data-no-translate>{prochain.nomHote}</span><span>,</span><Espace /><span>arrivée le</span><Espace /><Nombre>{dateCourte(prochain.arrivee)}</Nombre></>
              : <span>Aucun de prévu</span>}
          </Paire>
          {c.notes && <Paire label="Notes">{c.notes}</Paire>}
        </div>
      )}

      {onglet === 'sejour' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {sejoursDuJour.length
            ? <div className="hotel-liste">{sejoursDuJour.map((s) => <ResumeSejour key={s.id} s={s} onOuvrir={onOuvrirSejour} />)}</div>
            : <div style={vide}>Aucun séjour dans cette chambre aujourd'hui.</div>}
          {libre && peutGerer && (
            <div>
              <Btn variant="primary" onClick={() => onNouveauSejour({ chambreId: c.id, arrivee: jour, depart: zurichAjouterJours(jour, 1) })}>
                Nouveau séjour dans cette chambre
              </Btn>
            </div>
          )}
        </div>
      )}

      {onglet === 'demandes' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {demandesChambre.length ? (
            <div className="hotel-liste">
              {demandesChambre.slice(0, 15).map((x) => (
                <div key={x.id} style={ligneFixe}>
                  <span style={h.ligneGauche}>
                    <span style={{ ...h.nomHote, whiteSpace: 'normal' }}>{x.titre}</span>
                    <span style={h.detail}>
                      <span>{libelleDe(POLES, x.pole)}</span><span>,</span><Espace /><span>{libelleDe(PRIORITES, x.priorite)}</span>
                      {x.createdAt && <><span>,</span><Espace /><Nombre>{dateHeureZurich(x.createdAt)}</Nombre></>}
                    </span>
                  </span>
                  <Puce ton={tonDe(STATUTS_DEMANDE, x.statut)}>{libelleDe(STATUTS_DEMANDE, x.statut)}</Puce>
                </div>
              ))}
            </div>
          ) : <div style={vide}>Aucune demande pour cette chambre.</div>}
          {vers.demandes && <div><Btn variant="ghost" onClick={vers.demandes}>Ouvrir les demandes</Btn></div>}
        </div>
      )}

      {onglet === 'menage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="hotel-liste">
            <Paire label="État">{hs ? <span>Hors service</span> : <Puce ton={tonDe(STATUTS_MENAGE, d.menage)}>{libelleDe(STATUTS_MENAGE, d.menage)}</Puce>}</Paire>
            {c.attribueeA && <Paire label="Attribuée à"><span data-no-translate>{nomPersonne(c.attribueeA)}</span></Paire>}
          </div>
          {controlesChambre.length > 0 && (
            <>
              <div style={h.sousTitre}>Contrôles</div>
              <div className="hotel-liste">
                {controlesChambre.map((k) => (
                  <div key={k.id} style={ligneFixe}>
                    <span style={h.ligneGauche}>
                      <span style={{ ...h.nomHote, whiteSpace: 'normal' }} data-no-translate>{k.titre}</span>
                      <span style={h.detail}>
                        {k.createdAt && <Nombre>{dateHeureZurich(k.createdAt)}</Nombre>}
                        {k.validePar && <><span>,</span><Espace /><span>validé par</span><Espace /><span data-no-translate>{nomPersonne(k.validePar)}</span></>}
                        {k.derogationAt && <><span>,</span><Espace /><span>dérogation accordée</span></>}
                      </span>
                    </span>
                    <Puce ton={tonDe(STATUTS_CONTROLE, k.statut)}>{libelleDe(STATUTS_CONTROLE, k.statut)}</Puce>
                  </div>
                ))}
              </div>
              {vers.etages && <div><Btn variant="ghost" onClick={vers.etages}>Ouvrir les étages</Btn></div>}
            </>
          )}
          <div style={h.sousTitre}>Derniers changements</div>
          {journal.status === 'loading' && <div style={vide}>Chargement…</div>}
          {journal.status === 'error' && <div style={vide}>Le journal n'a pas pu être lu. Nouvel essai en cours…</div>}
          {journal.status === 'ready' && (journalChambre.length ? (
            <div className="hotel-liste">
              {journalChambre.map((x) => (
                <div key={x.id} style={ligneFixe}>
                  <span style={h.ligneGauche}>
                    <span style={{ fontSize: 'var(--t2)', color: 'var(--text)' }}>{libelleDe(STATUTS_MENAGE, x.nouveau)}</span>
                    <span style={h.detail}>
                      <Nombre>{dateHeureZurich(x.at)}</Nombre>
                      {x.par && <><span>,</span><Espace /><span>par</span><Espace /><span data-no-translate>{nomPersonne(x.par)}</span></>}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          ) : <div style={vide}>Aucun changement noté.</div>)}
        </div>
      )}

      {onglet === 'technique' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {hs && (
            <div className="hotel-liste">
              <Paire label="Hors service">{c.horsServiceMotif || <span>Sans motif noté</span>}</Paire>
              {c.horsServiceJusquAu && <Paire label="Retour prévu"><Nombre>{dateCourte(c.horsServiceJusquAu)}</Nombre></Paire>}
            </div>
          )}
          {ordresChambre.length ? (
            <div className="hotel-liste">
              {ordresChambre.slice(0, 15).map((o) => (
                <div key={o.id} style={ligneFixe}>
                  <span style={h.ligneGauche}>
                    <span style={{ ...h.nomHote, whiteSpace: 'normal' }}>{o.titre}</span>
                    <span style={h.detail}>
                      <span>{libelleDe(PRIORITES, o.priorite)}</span>
                      {o.prevuLe && <><span>,</span><Espace /><span>prévu le</span><Espace /><Nombre>{dateCourte(o.prevuLe)}</Nombre></>}
                    </span>
                  </span>
                  <Puce ton={tonDe(STATUTS_ORDRE, o.statut)}>{libelleDe(STATUTS_ORDRE, o.statut)}</Puce>
                </div>
              ))}
            </div>
          ) : <div style={vide}>Aucune intervention technique pour cette chambre.</div>}
          {vers.technique && <div><Btn variant="ghost" onClick={vers.technique}>Ouvrir la technique</Btn></div>}
        </div>
      )}

      {onglet === 'historique' && (passes.length ? (
        <div className="hotel-liste">{passes.map((s) => <ResumeSejour key={s.id} s={s} onOuvrir={onOuvrirSejour} />)}</div>
      ) : <div style={vide}>Aucun séjour passé dans cette chambre.</div>)}
    </Fenetre>
  );
}
