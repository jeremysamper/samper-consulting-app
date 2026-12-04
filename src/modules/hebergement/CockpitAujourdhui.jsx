import React from 'react';
import { BedDouble, CircleAlert, Clock, Info, LogIn, LogOut, MessageSquare, TriangleAlert } from 'lucide-react';
import { Anneau, BoutonFleche, Btn, CarteAvant, carteAvantStyles } from '../../components/ui/index.jsx';
import { POLES, STATUTS_ORDRE, dateCourte, libelleDe } from './hotelData.js';
import { GRAVITE } from './cockpit.js';
import { h } from './hotelUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Vue du jour du cockpit « Chambres et séjours » (lot 2 de la refonte Hôtel,
// planche 1 du dossier du 04.12.2026) : des compteurs qui ouvrent la grille
// filtrée, ce qui demande une action d'abord, la journée, puis les étages, les
// demandes et la technique. Elle ne lit rien : tout vient d'Hebergement.jsx
// (cockpit.js pour les calculs). Une ligne s'ouvre par son toucher (S3).
// ─────────────────────────────────────────────────────────────────────────────

const GRAVITES = {
  [GRAVITE.critique]: { Icone: TriangleAlert, couleur: 'var(--danger-text)', label: 'Critique' },
  [GRAVITE.urgent]: { Icone: CircleAlert, couleur: 'var(--warning-text)', label: 'Urgent' },
  [GRAVITE.attention]: { Icone: Clock, couleur: 'var(--info-text)', label: 'À surveiller' },
  [GRAVITE.info]: { Icone: Info, couleur: 'var(--text3)', label: 'Pour information' },
};

// Les compteurs, dans l'ordre de la planche ; chacun ouvre la grille filtrée.
const COMPTEURS = [
  { id: 'arrivees', un: 'arrivée', plusieurs: 'arrivées', Icone: LogIn },
  { id: 'departs', un: 'départ', plusieurs: 'départs', Icone: LogOut },
  { id: 'recouches', un: 'recouche', plusieurs: 'recouches', Icone: BedDouble },
  { id: 'pretes', un: 'prête', plusieurs: 'prêtes', point: 'var(--success-strong)' },
  { id: 'a_faire', un: 'à faire', plusieurs: 'à faire', point: 'var(--warning-strong)' },
  { id: 'en_cours', un: 'en cours', plusieurs: 'en cours', point: 'var(--info-strong)' },
  { id: 'hors_service', un: 'hors service', plusieurs: 'hors service', point: 'var(--danger-strong)' },
  { id: 'demandes', un: 'demande', plusieurs: 'demandes', Icone: MessageSquare },
];

const MAX_POINTS = 6;
const MAX_JOURNEE = 5;
const MAX_CARTE = 4;

const Nombre = ({ children }) => <span data-no-translate>{children}</span>;
const Espace = () => <span aria-hidden="true"> </span>;

function Compteurs({ c, onFiltre }) {
  return (
    <div className="hotel-compteurs" data-cadre="" data-hotel-compteurs="">
      <button type="button" className="hotel-compteur" onClick={() => onFiltre('occupees')} data-compteur="occupees">
        <span className="hotel-compteur-chiffre"><Nombre>{c.occupees}</Nombre></span>
        <span className="hotel-compteur-libelle">
          <span><span>sur</span><Espace /><Nombre>{c.total}</Nombre><Espace /><span>{c.occupees > 1 ? 'occupées' : 'occupée'}</span></span>
        </span>
      </button>
      {COMPTEURS.map(({ id, un, plusieurs, Icone, point }) => (
        <button key={id} type="button" className="hotel-compteur" onClick={() => onFiltre(id)} data-compteur={id}>
          <span className="hotel-compteur-chiffre"><Nombre>{c[id]}</Nombre></span>
          <span className="hotel-compteur-libelle">
            {Icone && <Icone size={14} strokeWidth={1.8} aria-hidden="true" />}
            {point && <span className="hotel-point" style={{ background: point }} aria-hidden="true" />}
            <span>{c[id] > 1 ? plusieurs : un}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

// En-tête d'une carte blanche : titre, sous-titre, flèche vers le module.
function TeteCarte({ titre, sousTitre, fleche }) {
  return (
    <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <h2 style={h.carteTitre}>{titre}</h2>
        {sousTitre && <div style={h.detail}>{sousTitre}</div>}
      </div>
      {fleche}
    </header>
  );
}

function Chambre({ numero }) {
  return numero
    ? <><span>Chambre</span><Espace /><Nombre>{numero}</Nombre></>
    : <span>Sans chambre</span>;
}

const ligne = { ...h.ligne, alignItems: 'flex-start', flexWrap: 'nowrap', gap: 12 };
const colonne = { width: 44, flexShrink: 0, fontSize: 'var(--t2)', fontWeight: 'var(--g2)', fontVariantNumeric: 'tabular-nums', color: 'var(--text)', paddingTop: 1 };
const corps = { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: '1 1 auto' };
const titreLigne = { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', lineHeight: 1.35 };

function PointATraiter({ p, onPoint }) {
  const g = GRAVITES[p.gravite] || GRAVITES[GRAVITE.info];
  const { Icone } = g;
  return (
    <button type="button" className="tdb-lien" style={ligne} onClick={() => onPoint(p)} data-point={p.type}>
      <span style={{ color: g.couleur, flexShrink: 0, paddingTop: 1 }}>
        <Icone size={18} strokeWidth={1.8} aria-hidden="true" />
        <span className="hotel-masque">{g.label}</span>
      </span>
      <span style={colonne}>{p.numero ? <Nombre>{p.numero}</Nombre> : null}</span>
      <span style={corps}>
        <span style={titreLigne}>{p.titre}</span>
        <span style={h.detail}>
          {p.nom && <><span data-no-translate>{p.nom}</span><span>.</span><Espace /></>}
          {p.pole && <><span>{libelleDe(POLES, p.pole)}</span><span>.</span><Espace /></>}
          {p.date && <><span>Prévu le</span><Espace /><Nombre>{dateCourte(p.date)}</Nombre><span>.</span><Espace /></>}
          {p.detail && <span>{p.detail}</span>}
        </span>
      </span>
    </button>
  );
}

function ATraiter({ points, onPoint }) {
  const [tout, setTout] = React.useState(false);
  const visibles = tout ? points : points.slice(0, MAX_POINTS);
  const reste = points.length - visibles.length;
  return (
    <section data-cadre="" style={h.carte} data-hotel-a-traiter="">
      <TeteCarte
        titre="À traiter maintenant"
        sousTitre={points.length
          ? <><Nombre>{points.length}</Nombre><Espace /><span>{points.length > 1 ? 'points, du plus urgent au moins urgent' : 'point à traiter'}</span></>
          : null}
      />
      {points.length === 0
        ? <div style={{ ...h.detail, fontSize: 'var(--t2)', color: 'var(--text3)' }}>Rien à traiter pour l'instant.</div>
        : (
          <div className="hotel-liste">
            {visibles.map((p) => <PointATraiter key={p.id} p={p} onPoint={onPoint} />)}
          </div>
        )}
      {(reste > 0 || tout) && points.length > MAX_POINTS && (
        <div>
          <Btn variant="ghost" onClick={() => setTout((v) => !v)} style={{ minHeight: 40, padding: '8px 14px', fontSize: 'var(--t2)' }}>
            {tout ? <span>Voir moins</span> : <span><span>Voir</span><Espace /><Nombre>{reste}</Nombre><Espace /><span>{reste > 1 ? 'autres points' : 'autre point'}</span></span>}
          </Btn>
        </div>
      )}
    </section>
  );
}

function SectionJournee({ titre, lignes, onVoirTout, children }) {
  if (!lignes.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div style={{ ...h.sousTitre, margin: '4px 0 2px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span><span>{titre}</span><Espace /><span style={{ color: 'var(--text3)', fontWeight: 'var(--g1)' }}><Nombre>{lignes.length}</Nombre></span></span>
        {onVoirTout && lignes.length > MAX_JOURNEE && (
          <button type="button" className="hotel-lien" onClick={onVoirTout}>Voir tout</button>
        )}
      </div>
      <div className="hotel-liste">{children}</div>
    </div>
  );
}

function Journee({ j, dims, onOuvrirSejour, onVoirTout }) {
  const prete = (chambreId) => dims.find((d) => d.chambre.id === chambreId)?.prete;
  const vide = !j.departs.length && !j.arrivees.length && !j.tables.length;
  const ligneSejour = (x, Icone, detail) => (
    <button key={x.sejour.id} type="button" className="tdb-lien" style={ligne} onClick={() => onOuvrirSejour(x.sejour.id)}>
      <span style={{ ...colonne, color: 'var(--text2)' }}><Icone size={18} strokeWidth={1.8} aria-hidden="true" /></span>
      <span style={corps}>
        <span style={titreLigne}><Chambre numero={x.numero} /><span>,</span><Espace /><span data-no-translate>{x.sejour.nomHote}</span></span>
        <span style={h.detail}>{detail}</span>
      </span>
    </button>
  );
  return (
    <section data-cadre="" style={h.carte} data-hotel-journee="">
      <TeteCarte titre="La journée" sousTitre="Départs, arrivées et tables au restaurant" />
      {vide && <div style={{ ...h.detail, fontSize: 'var(--t2)', color: 'var(--text3)' }}>Ni départ, ni arrivée, ni table aujourd'hui.</div>}
      <SectionJournee titre="Départs" lignes={j.departs} onVoirTout={() => onVoirTout('departs')}>
        {j.departs.slice(0, MAX_JOURNEE).map((x) => ligneSejour(x, LogOut, x.fait ? 'Check-out fait' : 'Check-out à faire'))}
      </SectionJournee>
      <SectionJournee titre="Arrivées" lignes={j.arrivees} onVoirTout={() => onVoirTout('arrivees')}>
        {j.arrivees.slice(0, MAX_JOURNEE).map((x) => ligneSejour(x, LogIn,
          x.fait ? 'Check-in fait' : !x.numero ? 'Chambre à attribuer' : prete(x.sejour.chambreId) ? 'Chambre prête' : 'Chambre pas prête'))}
      </SectionJournee>
      <SectionJournee titre="Au restaurant" lignes={j.tables}>
        {j.tables.slice(0, MAX_JOURNEE).map((t) => (
          <button key={t.id} type="button" className="tdb-lien" style={ligne} onClick={() => onOuvrirSejour(t.sejourId)}>
            <span style={colonne}><Nombre>{t.heure}</Nombre></span>
            <span style={corps}>
              <span style={titreLigne}><span data-no-translate>{t.nom}</span></span>
              <span style={h.detail}>
                <Nombre>{t.nbCouverts}</Nombre><Espace /><span>{t.nbCouverts > 1 ? 'couverts' : 'couvert'}</span><span>,</span><Espace />
                <Chambre numero={t.numero} />
              </span>
            </span>
          </button>
        ))}
      </SectionJournee>
    </section>
  );
}

function EtagesEnDirect({ c, onOuvrir }) {
  const st = carteAvantStyles('nuit');
  const base = Math.max(0, c.total - c.hors_service);
  const tuiles = [
    { id: 'en_cours', n: c.en_cours, label: 'en cours' },
    { id: 'a_faire', n: c.a_faire, label: 'à faire' },
    { id: 'hors_service', n: c.hors_service, label: 'hors service' },
  ];
  return (
    <CarteAvant ton="nuit" titre="Étages en direct" action={<BoutonFleche onClick={onOuvrir} libelle="Ouvrir les étages" ton="nuit" />} data-hotel-etages="">
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
        <Anneau part={base ? c.pretes / base : 0} couleur="var(--carte-nuit-succes)" piste="var(--carte-nuit-tuile)" taille={64} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <span style={st.chiffre}><Nombre>{c.pretes}</Nombre><Espace /><span style={{ fontSize: 'var(--t4)' }}>sur</span><Espace /><Nombre>{base}</Nombre></span>
          <span style={st.libelle}>{c.pretes > 1 ? 'chambres prêtes' : 'chambre prête'}</span>
        </div>
      </div>
      <div className="hotel-cockpit-tuiles">
        {tuiles.map((t) => (
          <div key={t.id} style={st.tuile}>
            <span style={{ ...st.chiffre, fontSize: 'var(--t5)', display: 'block' }}><Nombre>{t.n}</Nombre></span>
            <span style={{ ...st.libelle, display: 'block', marginTop: 4 }}>{t.label}</span>
          </div>
        ))}
      </div>
    </CarteAvant>
  );
}

function CarteDemandes({ demandes, total, numeroDe, maintenantIso, onOuvrir, onDemande }) {
  const t = maintenantIso ? Date.parse(maintenantIso) : null;
  return (
    <section data-cadre="" style={h.carte} data-hotel-demandes="">
      <TeteCarte
        titre="Demandes"
        sousTitre={<><Nombre>{total}</Nombre><Espace /><span>{total > 1 ? 'ouvertes' : 'ouverte'}</span></>}
        fleche={<BoutonFleche onClick={onOuvrir} libelle="Ouvrir les demandes" />}
      />
      {demandes.length === 0
        ? <div style={{ ...h.detail, fontSize: 'var(--t2)', color: 'var(--text3)' }}>Aucune demande ouverte.</div>
        : (
          <div className="hotel-liste">
            {demandes.slice(0, MAX_CARTE).map((d) => {
              const retard = t != null && d.echeance && Date.parse(d.echeance) < t;
              return (
                <button key={d.id} type="button" className="tdb-lien" style={ligne} onClick={() => onDemande(d)}>
                  <span style={colonne}>{numeroDe(d.chambreId) ? <Nombre>{numeroDe(d.chambreId)}</Nombre> : null}</span>
                  <span style={corps}>
                    <span style={titreLigne}>{d.titre}</span>
                    <span style={{ ...h.detail, ...(retard ? { color: 'var(--danger-text)' } : null) }}>
                      <span>{libelleDe(POLES, d.pole)}</span><span>,</span><Espace />
                      <span>{retard ? 'en retard' : d.statut === 'en_cours' ? 'en cours' : 'ouverte'}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
    </section>
  );
}

function CarteTechnique({ ordres, total, horsService, numeroDe, onOuvrir, onOrdre }) {
  return (
    <section data-cadre="" style={h.carte} data-hotel-technique="">
      <TeteCarte
        titre="Technique"
        sousTitre={horsService
          ? <><Nombre>{horsService}</Nombre><Espace /><span>{horsService > 1 ? 'chambres hors service' : 'chambre hors service'}</span></>
          : <><Nombre>{total}</Nombre><Espace /><span>{total > 1 ? 'interventions ouvertes' : 'intervention ouverte'}</span></>}
        fleche={<BoutonFleche onClick={onOuvrir} libelle="Ouvrir la technique" />}
      />
      {ordres.length === 0
        ? <div style={{ ...h.detail, fontSize: 'var(--t2)', color: 'var(--text3)' }}>Aucune intervention ouverte.</div>
        : (
          <div className="hotel-liste">
            {ordres.slice(0, MAX_CARTE).map((o) => (
              <button key={o.id} type="button" className="tdb-lien" style={ligne} onClick={() => onOrdre(o)}>
                <span style={colonne}>{numeroDe(o.chambreId) ? <Nombre>{numeroDe(o.chambreId)}</Nombre> : null}</span>
                <span style={corps}>
                  <span style={titreLigne}>{o.titre}</span>
                  <span style={h.detail}>
                    <span>{libelleDe(STATUTS_ORDRE, o.statut)}</span>
                    {o.prevuLe && <><span>,</span><Espace /><span>prévu le</span><Espace /><Nombre>{dateCourte(o.prevuLe)}</Nombre></>}
                    {!o.chambreId && o.lieu && <><span>,</span><Espace /><span>{o.lieu}</span></>}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
    </section>
  );
}

//   c : compteurs(), points : aTraiter(), j : journee(), dims : dimensionsDesChambres()
//   demandes, ordres : listes déjà triées (demandesPressantes, ordresPressants),
//     null quand le module n'est pas ouvert dans la maison (la carte n'est pas rendue)
//   vers : { etages, demandes, technique } : fonctions de navigation, ou null
export default function CockpitAujourdhui({
  c, points, j, dims, chambres, demandes, totalDemandes, ordres, maintenantIso, vers,
  onFiltre, onPoint, onOuvrirSejour, onOuvrirChambre, onVoirTout,
}) {
  const numeroDe = (id) => (id ? chambres.find((x) => x.id === id)?.numero ?? null : null);
  const nbCartes = 1 + (demandes ? 1 : 0) + (ordres ? 1 : 0);
  return (
    <div className="hotel-cockpit">
      <div className="hotel-cockpit-grille">
        <Compteurs c={c} onFiltre={onFiltre} />
        <div className="hotel-cockpit-duo">
          <ATraiter points={points} onPoint={onPoint} />
          <Journee j={j} dims={dims} onOuvrirSejour={onOuvrirSejour} onVoirTout={onVoirTout} />
        </div>
        <div className="hotel-cockpit-trio" style={{ '--trio-n': nbCartes }}>
          <EtagesEnDirect c={c} onOuvrir={vers.etages} />
          {demandes && (
            <CarteDemandes
              demandes={demandes} total={totalDemandes} numeroDe={numeroDe} maintenantIso={maintenantIso}
              onOuvrir={vers.demandes}
              onDemande={(d) => (d.chambreId ? onOuvrirChambre(d.chambreId, 'demandes') : vers.demandes?.())}
            />
          )}
          {ordres && (
            <CarteTechnique
              ordres={ordres} total={ordres.length} horsService={c.hors_service} numeroDe={numeroDe}
              onOuvrir={vers.technique}
              onOrdre={(o) => (o.chambreId ? onOuvrirChambre(o.chambreId, 'technique') : vers.technique?.())}
            />
          )}
        </div>
      </div>
    </div>
  );
}
