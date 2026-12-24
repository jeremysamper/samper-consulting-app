import React from 'react';
import { BedDouble, LogIn, LogOut, MessageSquare } from 'lucide-react';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import { POLES, STATUTS_ORDRE, dateCourte, libelleDe } from './hotelData.js';
import { GRAVITE } from './cockpit.js';
import { Bloc, PageHotel, h } from './hotelUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Vue du jour du cockpit « Chambres et séjours » : des compteurs qui ouvrent la
// grille filtrée, ce qui demande une action dans le bandeau pétrole, la
// journée, puis les étages, les demandes et la technique. Elle ne lit rien :
// tout vient d'Hebergement.jsx (cockpit.js pour les calculs). Une ligne
// s'ouvre par son toucher.
// ─────────────────────────────────────────────────────────────────────────────

const GRAVITES = {
  [GRAVITE.critique]: { ton: 'danger', label: 'Critique' },
  [GRAVITE.urgent]: { ton: 'warning', label: 'Urgent' },
  [GRAVITE.attention]: { ton: 'info', label: 'À surveiller' },
  [GRAVITE.info]: { ton: 'neutre', label: 'Pour information' },
};

// Les compteurs ; chacun ouvre la grille filtrée.
const COMPTEURS = [
  { id: 'arrivees', un: 'arrivée', plusieurs: 'arrivées', Icone: LogIn },
  { id: 'departs', un: 'départ', plusieurs: 'départs', Icone: LogOut },
  { id: 'recouches', un: 'recouche', plusieurs: 'recouches', Icone: BedDouble },
  { id: 'pretes', un: 'prête', plusieurs: 'prêtes', point: 'var(--success-strong)' },
  { id: 'a_faire', un: 'à faire', plusieurs: 'à faire', point: 'var(--warning-strong)' },
  { id: 'en_cours', un: 'en cours', plusieurs: 'en cours', point: 'var(--info-strong)' },
  { id: 'hors_service', un: 'hors service', plusieurs: 'hors service', point: 'var(--text2)' },
  { id: 'demandes', un: 'demande', plusieurs: 'demandes', Icone: MessageSquare },
];

const MAX_POINTS = 6;
const MAX_JOURNEE = 5;
const MAX_CARTE = 4;

const Nombre = ({ children }) => <span data-no-translate>{children}</span>;
const Espace = () => <span aria-hidden="true"> </span>;

function Compteurs({ c, onFiltre }) {
  return (
    <div className="bandeau">
      <div className="hotel-compteurs" data-hotel-compteurs="">
        <button type="button" className="hotel-compteur" onClick={() => onFiltre('occupees')} data-compteur="occupees">
          <span className="hotel-compteur-chiffre"><Nombre>{c.occupees} / {c.total}</Nombre></span>
          <span className="hotel-compteur-libelle"><span>{c.occupees > 1 ? 'occupées' : 'occupée'}</span></span>
        </button>
        {COMPTEURS.map(({ id, un, plusieurs, Icone, point }) => (
          <button key={id} type="button" className="hotel-compteur" onClick={() => onFiltre(id)} data-compteur={id}>
            <span className="hotel-compteur-chiffre"><Nombre>{c[id]}</Nombre></span>
            <span className="hotel-compteur-libelle">
              {Icone && <Icone size={14} strokeWidth={1.8} aria-hidden="true" style={{ alignSelf: 'center', flexShrink: 0 }} />}
              {point && <span className="hotel-point" style={{ background: point }} aria-hidden="true" />}
              <span>{c[id] > 1 ? plusieurs : un}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Chambre({ numero }) {
  return numero
    ? <><span>Chambre</span><Espace /><Nombre>{numero}</Nombre></>
    : <span>Sans chambre</span>;
}

// Une ligne qui s'ouvre : son repère (chambre, heure), son titre, son détail.
function Ligne({ repere, titre, detail, droite, onClick, ...props }) {
  return (
    <button type="button" className="hotel-ligne" onClick={onClick} {...props}>
      <span className="hotel-ligne-repere">{repere ? <Nombre>{repere}</Nombre> : null}</span>
      <span className="hotel-ligne-corps">
        <span className="hotel-ligne-titre">{titre}</span>
        {detail && <span className="hotel-ligne-detail">{detail}</span>}
      </span>
      {droite}
    </button>
  );
}

function PointATraiter({ p, onPoint }) {
  const g = GRAVITES[p.gravite] || GRAVITES[GRAVITE.info];
  return (
    <Ligne
      repere={p.numero} titre={p.titre} onClick={() => onPoint(p)} data-point={p.type}
      detail={(
        <>
          {p.nom && <><span data-no-translate>{p.nom}</span><span>.</span><Espace /></>}
          {p.pole && <><span>{libelleDe(POLES, p.pole)}</span><span>.</span><Espace /></>}
          {p.date && <><span>Prévu le</span><Espace /><Nombre>{dateCourte(p.date)}</Nombre><span>.</span><Espace /></>}
          {p.detail && <span>{p.detail}</span>}
        </>
      )}
      droite={<Etat ton={g.ton}>{g.label}</Etat>}
    />
  );
}

function ATraiter({ points, onPoint }) {
  const [tout, setTout] = React.useState(false);
  const visibles = tout ? points : points.slice(0, MAX_POINTS);
  const reste = points.length - visibles.length;
  return (
    <Bloc titre="À traiter maintenant" compte={points.length || null} ton={points.length ? 'nuit' : null} data-hotel-a-traiter="">
      {points.length === 0
        ? <div style={h.vide}>Vous n’avez rien à traiter pour l’instant.</div>
        : <div className="deux-colonnes">{visibles.map((p) => <PointATraiter key={p.id} p={p} onPoint={onPoint} />)}</div>}
      {(reste > 0 || tout) && points.length > MAX_POINTS && (
        <Btn variant="ghost" onClick={() => setTout((v) => !v)} style={{ minHeight: 44, marginLeft: -8 }}>
          {tout ? <span>Voir moins</span> : <span><span>Voir</span><Espace /><Nombre>{reste}</Nombre><Espace /><span>{reste > 1 ? 'autres points' : 'autre point'}</span></span>}
        </Btn>
      )}
    </Bloc>
  );
}

function SectionJournee({ titre, lignes, onVoirTout, children }) {
  if (!lignes.length) return null;
  return (
    <section style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 32 }}>
        <h3 style={{ margin: 0, fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text2)' }}>
          <span>{titre}</span><span className="hotel-compte"><Nombre>{lignes.length}</Nombre></span>
        </h3>
        {onVoirTout && lignes.length > MAX_JOURNEE && (
          <button type="button" className="hotel-lien" onClick={onVoirTout}>Voir tout</button>
        )}
      </div>
      {children}
    </section>
  );
}

function Journee({ j, dims, onOuvrirSejour, onVoirTout }) {
  const prete = (chambreId) => dims.find((d) => d.chambre.id === chambreId)?.prete;
  const vide = !j.departs.length && !j.arrivees.length && !j.tables.length;
  const ligneSejour = (x, ton, etat) => (
    <Ligne
      key={x.sejour.id} repere={x.numero || '-'} onClick={() => onOuvrirSejour(x.sejour.id)}
      titre={<span data-no-translate>{x.sejour.nomHote}</span>} detail={<Etat ton={ton}>{etat}</Etat>}
    />
  );
  return (
    <Bloc titre="Journée" data-hotel-journee="">
      {vide && <div style={h.vide}>Ni départ, ni arrivée, ni table aujourd’hui.</div>}
      <div className="hotel-colonnes">
        <SectionJournee titre="Départs" lignes={j.departs} onVoirTout={() => onVoirTout('departs')}>
          {j.departs.slice(0, MAX_JOURNEE).map((x) => ligneSejour(x, x.fait ? 'success' : 'warning', x.fait ? 'Check-out fait' : 'Check-out à faire'))}
        </SectionJournee>
        <SectionJournee titre="Arrivées" lignes={j.arrivees} onVoirTout={() => onVoirTout('arrivees')}>
          {j.arrivees.slice(0, MAX_JOURNEE).map((x) => {
            const prets = prete(x.sejour.chambreId);
            return ligneSejour(x, x.fait || prets ? 'success' : 'warning',
              x.fait ? 'Check-in fait' : !x.numero ? 'Chambre à attribuer' : prets ? 'Chambre prête' : 'Chambre pas prête');
          })}
        </SectionJournee>
        <SectionJournee titre="Au restaurant" lignes={j.tables}>
          {j.tables.slice(0, MAX_JOURNEE).map((t) => (
            <Ligne
              key={t.id} repere={t.heure} onClick={() => onOuvrirSejour(t.sejourId)}
              titre={<span data-no-translate>{t.nom}</span>}
              detail={(
                <>
                  <Nombre>{t.nbCouverts}</Nombre><Espace /><span>{t.nbCouverts > 1 ? 'couverts' : 'couvert'}</span><span>,</span><Espace />
                  <Chambre numero={t.numero} />
                </>
              )}
            />
          ))}
        </SectionJournee>
      </div>
    </Bloc>
  );
}

function EtagesEnDirect({ c, onOuvrir }) {
  const base = Math.max(0, c.total - c.hors_service);
  const parts = [
    { id: 'pretes', valeur: c.pretes, mot: c.pretes > 1 ? 'prêtes' : 'prête', couleur: 'var(--success-strong)' },
    { id: 'en_cours', valeur: c.en_cours, mot: 'en cours', couleur: 'var(--info-strong)' },
    { id: 'a_faire', valeur: c.a_faire, mot: 'à faire', couleur: 'var(--warning-strong)' },
  ];
  return (
    <CarteCouleur
      ton="ciel" titre="Étages en direct" data-hotel-etages=""
      valeur={`${c.pretes} / ${base}`} unite={c.pretes > 1 ? 'chambres prêtes' : 'chambre prête'}
      arc={{ parts, total: base }} onOuvrir={onOuvrir} libelleOuvrir="Ouvrir les étages"
    />
  );
}

function CarteDemandes({ demandes, total, numeroDe, maintenantIso, onOuvrir, onDemande }) {
  const t = maintenantIso ? Date.parse(maintenantIso) : null;
  return (
    <CarteCouleur titre="Demandes" onOuvrir={onOuvrir} libelleOuvrir="Ouvrir les demandes" data-hotel-demandes=""
      sous={<><Nombre>{total}</Nombre><Espace /><span>{total > 1 ? 'ouvertes' : 'ouverte'}</span></>}
      vide={demandes.length ? null : 'Vous n’avez aucune demande en cours.'}>
      <div>
        {demandes.slice(0, MAX_CARTE).map((d) => {
          const retard = t != null && d.echeance && Date.parse(d.echeance) < t;
          return (
            <Ligne
              key={d.id} repere={numeroDe(d.chambreId)} titre={d.titre} onClick={() => onDemande(d)}
              detail={<Etat ton={retard ? 'danger' : d.statut === 'en_cours' ? 'info' : 'warning'}><span>{libelleDe(POLES, d.pole)}</span><span>,</span><Espace /><span>{retard ? 'en retard' : d.statut === 'en_cours' ? 'en cours' : 'ouverte'}</span></Etat>}
            />
          );
        })}
      </div>
    </CarteCouleur>
  );
}

function CarteTechnique({ ordres, total, horsService, numeroDe, onOuvrir, onOrdre }) {
  return (
    <CarteCouleur titre="Technique" onOuvrir={onOuvrir} libelleOuvrir="Ouvrir la technique" data-hotel-technique=""
      sous={horsService
        ? <><Nombre>{horsService}</Nombre><Espace /><span>{horsService > 1 ? 'chambres hors service' : 'chambre hors service'}</span></>
        : <><Nombre>{total}</Nombre><Espace /><span>{total > 1 ? 'interventions ouvertes' : 'intervention ouverte'}</span></>}
      vide={ordres.length ? null : 'Vous n’avez aucune intervention ouverte.'}>
      <div>
        {ordres.slice(0, MAX_CARTE).map((o) => (
          <Ligne
            key={o.id} repere={numeroDe(o.chambreId)} titre={o.titre} onClick={() => onOrdre(o)}
            detail={(
              <>
                <span>{libelleDe(STATUTS_ORDRE, o.statut)}</span>
                {o.prevuLe && <><span>,</span><Espace /><span>prévu le</span><Espace /><Nombre>{dateCourte(o.prevuLe)}</Nombre></>}
                {!o.chambreId && o.lieu && <><span>,</span><Espace /><span>{o.lieu}</span></>}
              </>
            )}
          />
        ))}
      </div>
    </CarteCouleur>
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
  return (
    <PageHotel>
      <Compteurs c={c} onFiltre={onFiltre} />
      <ATraiter points={points} onPoint={onPoint} />
      <Journee j={j} dims={dims} onOuvrirSejour={onOuvrirSejour} onVoirTout={onVoirTout} />
      <BandeCouleurs className="couleurs--pile">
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
      </BandeCouleurs>
    </PageHotel>
  );
}
