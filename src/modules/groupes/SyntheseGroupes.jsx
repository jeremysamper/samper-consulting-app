import { useId, useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronUp, ListChecks, Utensils } from 'lucide-react';
import { CarteRepere, Encadre, Panneau, SegmentedTabs } from '../../components/ui/index.jsx';
import { libelleDerniereLecture } from '../../services/offline/lecturesHorsLigne.js';
import { formatJourSemaine } from '../../utils/dateHelpers.js';
import { libellePeriodeCaisse, periodeDe, periodeLibre, periodeVoisine } from '../caisse/rapports/periodesCaisse.js';
import { dateCh } from '../previsions/rapport/periodesRapport.js';
import {
  TYPES_PERIODE, calculerSynthese, datePlausible, formatNombre, motMesure, periodeAvecDate, periodeDuType,
} from './calculSynthese.js';
import './groupes.css';

// ─────────────────────────────────────────────────────────────────────────────
// Onglet « Synthèse » du module Groupes : sur la période choisie,
// chaque plat des groupes réservés et son total, rubrique par rubrique.
//
// Rien n'est lu en plus : les groupes et les menus déjà chargés par
// Groupes.jsx, additionnés par calculerSynthese (calculSynthese.js), qui
// passe par la même production que la fiche de chaque groupe. Lecture seule,
// aucun prix : tout rôle qui ouvre le module voit l'onglet.
//
// La barre de période reprend celle des rapports de la caisse : le type
// (semaine, mois, dates choisies), puis les flèches autour de la période, puis
// le retour à aujourd'hui. Sa place est gardée même quand il ne sert pas : rien
// ne bouge sous le doigt quand on avance d'une période à l'autre.
// `etat` vient de Groupes.jsx : 'pret', 'chargement' ou 'indisponible' (le
// bandeau du module dit alors pourquoi). Tant que la lecture ne couvre pas
// toute la période, aucun total n'est montré.
//
// Une ligne de plat se déplie par son toucher (le détail par groupe) ; une
// ligne de groupe ouvre sa fiche. Nombres, dates et noms de groupe dans leurs
// propres nœuds (data-no-translate) : les mots autour restent des entrées du
// glossaire. Crochets du banc : data-groupes-synthese, data-synthese-*.
// ─────────────────────────────────────────────────────────────────────────────

const N = ({ children }) => <span data-no-translate="">{children}</span>;
const majuscule = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const pluriel = (n, un, plusieurs) => (n > 1 ? plusieurs : un);

// « Décembre 2026 », « Du 14 au 20 décembre 2026 » : le mot « semaine » est
// déjà dit par la pilule choisie, le libellé tient entre les deux flèches.
const libelleDe = (p) => majuscule(libellePeriodeCaisse(p.type === 'semaine' ? periodeLibre(p.debut, p.fin) : p));

const Jour = ({ date }) => (
  <><span>{formatJourSemaine(date)}</span> <N>{dateCh(date)}</N></>
);

// Champ date : il garde ce qui est tapé tant que la date n'est pas plausible
// (l'année se tape chiffre après chiffre), et ne rend qu'une date plausible.
function ChampDate({ label, valeur, onValeur }) {
  const [brouillon, setBrouillon] = useState(null);
  return (
    <input
      type="date" data-saisie-libre="" aria-label={label} style={st.date}
      value={brouillon ?? valeur}
      onChange={(e) => {
        const v = e.target.value;
        if (datePlausible(v)) { setBrouillon(null); onValeur(v); } else setBrouillon(v);
      }}
      onBlur={() => setBrouillon(null)}
    />
  );
}

function BarrePeriode({ periode, onPeriode, aujourdhui }) {
  const libre = periode.type === 'libre';
  const contientAujourdhui = periode.debut <= aujourdhui && periode.fin >= aujourdhui;
  return (
    <div className="grp-periode" data-synthese-periode={periode.type} data-debut={periode.debut} data-fin={periode.fin}>
      <SegmentedTabs
        className="grp-periode-types" tabs={TYPES_PERIODE} active={periode.type} titre="Période"
        onChange={(type) => onPeriode(periodeDuType(type, periode, aujourdhui))}
      />
      <div className="grp-periode-nav">
        <button type="button" style={st.fleche} onClick={() => onPeriode(periodeVoisine(periode, -1))} aria-label="Période précédente">‹</button>
        {libre ? (
          <span className="grp-periode-dates">
            <ChampDate label="Premier jour" valeur={periode.debut} onValeur={(v) => onPeriode(periodeAvecDate(periode, 'debut', v))} />
            <ChampDate label="Dernier jour" valeur={periode.fin} onValeur={(v) => onPeriode(periodeAvecDate(periode, 'fin', v))} />
          </span>
        ) : (
          <span className="grp-periode-libelle" style={st.libelle} data-no-translate="" aria-live="polite" data-synthese-libelle="">
            {libelleDe(periode)}
          </span>
        )}
        <button type="button" style={st.fleche} onClick={() => onPeriode(periodeVoisine(periode, 1))} aria-label="Période suivante">›</button>
      </div>
      {!libre && (
        <button
          type="button" className="grp-periode-retour"
          style={{ ...st.aujourdhui, visibility: contientAujourdhui ? 'hidden' : 'visible' }}
          onClick={() => onPeriode(periodeDe(periode.type, aujourdhui))}
        >
          Aujourd'hui
        </button>
      )}
    </div>
  );
}

// « environ 34 couverts », « 156 pièces », « 5,5 douzaines », « 3 couverts,
// végétariens » : le nombre en chiffres de l'app, les mots autour en petit.
function Mesure({ sorte, nombre, unite, estimation = false, vege = false, grand = false }) {
  const mot = motMesure(sorte, nombre, unite);
  return (
    <span className="grp-synthese-mesure" data-synthese-mesure={sorte}>
      <span style={st.mesureTete}>
        {estimation && <span style={st.mot}>environ</span>}
        <span style={grand ? st.chiffre : st.chiffrePetit} data-no-translate="" data-synthese-nombre="">{formatNombre(nombre)}</span>
      </span>
      {(mot || vege) && (
        <span style={st.mesureMots}>
          {mot && <span style={st.mot}>{mot}{vege ? ',' : ''}</span>}
          {vege && <span style={st.mot}>végétariens</span>}
        </span>
      )}
    </span>
  );
}

function LignePlat({ plat, onOuvrir }) {
  const [ouvert, setOuvert] = useState(false);
  const idDetail = useId();
  const Chevron = ouvert ? ChevronUp : ChevronDown;
  return (
    <div data-synthese-plat={plat.cle}>
      <button
        type="button" className="grp-synthese-ligne" style={st.ligne}
        aria-expanded={ouvert} aria-controls={ouvert ? idDetail : undefined} onClick={() => setOuvert((v) => !v)}
      >
        <span style={st.ligneTexte}>
          <span style={st.nom}>{plat.libelle}</span>
          <span style={st.sous}>
            {plat.precision.map((saison) => <span key={saison}>{saison},{' '}</span>)}
            <N>{formatNombre(plat.nbGroupes)}</N> <span>{pluriel(plat.nbGroupes, 'groupe', 'groupes')}</span>
          </span>
        </span>
        <Mesure sorte={plat.mesure} nombre={plat.nombre} unite={plat.unite} estimation={plat.estimation} grand />
        <Chevron size={18} strokeWidth={1.75} aria-hidden="true" style={st.chevron} />
      </button>
      {ouvert && (
        <div id={idDetail} className="grp-synthese-detail mvt-naissance">
          {plat.details.map((d) => (
            <button
              key={d.cle} type="button" className="grp-synthese-ligne" style={st.ligneDetail}
              onClick={() => onOuvrir(d.groupeId)} data-synthese-detail={d.groupeId}
            >
              <span style={st.ligneTexte}>
                <span style={st.detailQui}>
                  <span style={st.detailDate}><Jour date={d.date} /></span>
                  <span style={st.detailNom} data-no-translate="">{d.nom}</span>
                </span>
                {(d.menuServi || d.libelle !== plat.libelle) && (
                  <span style={st.sous}>
                    {d.menuServi && <span data-no-translate="">{d.menuServi}</span>}
                    {d.menuServi && d.libelle !== plat.libelle && ', '}
                    {d.libelle !== plat.libelle && <span>{d.libelle}</span>}
                  </span>
                )}
              </span>
              <Mesure sorte={d.sorte} nombre={d.nombre} unite={d.unite} estimation={d.estimation} vege={d.vege} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Ce qui manque à un groupe, dans les mots de sa fiche.
function Raison({ groupe }) {
  switch (groupe.raison) {
    case 'menu_a_definir': return 'Menu à définir';
    case 'menu_a_composer': return 'Menu à composer';
    case 'choix_a_cocher': return 'Choix du client à cocher';
    case 'aucun_plat': return 'Aucun plat servi à cette date';
    default:
      return (
        <>
          <span>Pas encore choisi :</span>{' '}
          {groupe.manque.map((m, i) => (
            <span key={`${i}:${m.rubrique}`}>
              {i ? ', ' : ''}<span>{m.rubrique}</span>{m.vege && <>, <span>version végétarienne</span></>}
            </span>
          ))}
        </>
      );
  }
}

const AVEC_CHOIX = new Set(['choix_a_cocher', 'choix_a_finir']);

function ACompleter({ groupes, onOuvrir }) {
  return (
    <Panneau style={st.carte}>
      <h3 style={st.titreCarte}>À compléter</h3>
      <p style={st.intro}>Ces groupes n'ont pas encore tous leurs plats. Ce qui manque n'est pas compté dans les totaux.</p>
      <div className="grp-synthese-liste" data-synthese-a-completer="">
        {groupes.map((g) => (
          <button
            key={g.id} type="button" className="grp-synthese-ligne grp-synthese-ligne-groupe" style={st.ligne}
            onClick={() => onOuvrir(g.id, AVEC_CHOIX.has(g.raison) ? 'choix' : 'fiche')} data-synthese-groupe={g.raison}
          >
            <span style={st.ligneTexte}>
              <span style={st.nom} data-no-translate="">{g.nom}</span>
              <span style={st.sous}>
                <Jour date={g.date} />, <N>{formatNombre(g.nbPax)}</N> <span>{pluriel(g.nbPax, 'couvert', 'couverts')}</span>
              </span>
            </span>
            <span className="grp-synthese-raison" style={st.raison}><Raison groupe={g} /></span>
          </button>
        ))}
      </div>
    </Panneau>
  );
}

function Annules({ n }) {
  if (!n) return null;
  return (
    <p style={st.note} data-synthese-annules="">
      <N>{formatNombre(n)}</N> <span>{pluriel(n, "groupe annulé n'est pas compté.", 'groupes annulés ne sont pas comptés.')}</span>
    </p>
  );
}

function Contenu({ synthese, onOuvrir }) {
  const { compte, rubriques, aCompleter } = synthese;
  if (!compte.groupes) {
    return (
      <>
        <div style={st.vide} data-synthese-vide="">Aucun groupe réservé sur cette période.</div>
        <Annules n={compte.annules} />
      </>
    );
  }
  return (
    <>
      <div className="grp-reperes grp-synthese-reperes" data-synthese-reperes="">
        <CarteRepere
          data-repere="groupes" Icone={CalendarRange} valeur={formatNombre(compte.groupes)}
          libelle={pluriel(compte.groupes, 'groupe réservé', 'groupes réservés')}
          detail={<><N>{formatNombre(compte.couverts)}</N> <span>{pluriel(compte.couverts, 'couvert', 'couverts')}</span></>}
        />
        {compte.plats ? (
          <CarteRepere
            data-repere="plats" Icone={Utensils} valeur={formatNombre(compte.plats)}
            libelle={pluriel(compte.plats, 'plat', 'plats différents')}
          />
        ) : (
          <CarteRepere data-repere="plats" Icone={Utensils} texte="Aucun plat compté" />
        )}
        {compte.aCompleter ? (
          <CarteRepere
            data-repere="a-completer" Icone={ListChecks} valeur={formatNombre(compte.aCompleter)}
            libelle={pluriel(compte.aCompleter, 'groupe à compléter', 'groupes à compléter')}
            detail="Ce qui manque n'est pas compté"
          />
        ) : (
          <CarteRepere data-repere="a-completer" Icone={ListChecks} texte="Tous les plats sont choisis" />
        )}
      </div>

      {compte.estimes > 0 && (
        <Encadre ton="info" style={st.encadre}>
          Les totaux marqués « environ » sont estimés : des groupes n'ont pas encore leurs quantités par plat.
        </Encadre>
      )}

      {/* Les cartes se rangent en colonnes quand la largeur le permet (groupes.css). */}
      <div className="grp-synthese-cartes">
        {aCompleter.length > 0 && <ACompleter groupes={aCompleter} onOuvrir={onOuvrir} />}
        {rubriques.map((r) => (
          <Panneau key={r.id} style={st.carte}>
            <h3 style={st.titreCarte}>{r.label}</h3>
            <div className="grp-synthese-liste" data-synthese-rubrique={r.id}>
              {r.plats.map((p) => <LignePlat key={p.cle} plat={p} onOuvrir={onOuvrir} />)}
            </div>
          </Panneau>
        ))}
      </div>

      {compte.enfants > 0 && (
        <p style={st.note} data-synthese-enfants="">
          <N>{formatNombre(compte.enfants)}</N>{' '}
          <span>
            {pluriel(
              compte.enfants,
              "enfant n'est pas compté dans les plats du menu : il a son propre menu.",
              'enfants ne sont pas comptés dans les plats du menu : ils ont leur propre menu.',
            )}
          </span>
        </p>
      )}
      <Annules n={compte.annules} />
    </>
  );
}

export default function SyntheseGroupes({
  groupes, menus, menuDe, periode, onPeriode, aujourdhui, etat, horsLigne = false, derniereLecture = null, onOuvrir,
}) {
  const synthese = useMemo(
    () => (etat === 'pret' ? calculerSynthese({ groupes, menus, menuDe, debut: periode.debut, fin: periode.fin }) : null),
    [etat, groupes, menus, menuDe, periode.debut, periode.fin],
  );
  const lu = horsLigne ? libelleDerniereLecture(derniereLecture) : null;

  return (
    <div className="grp-page" data-groupes-synthese={etat}>
      <BarrePeriode periode={periode} onPeriode={onPeriode} aujourdhui={aujourdhui} />
      {lu && (
        <p style={st.note} data-synthese-hors-ligne="">
          {lu.texte}{lu.valeur && <> <N>{lu.valeur}</N>.</>}
        </p>
      )}
      {etat === 'chargement' && <div style={st.vide}>Chargement…</div>}
      {etat === 'indisponible' && <div style={st.vide} data-synthese-indisponible="">Cette période n'a pas pu être lue.</div>}
      {synthese && <Contenu synthese={synthese} onOuvrir={onOuvrir} />}
    </div>
  );
}

const st = {
  // Mêmes flèches et même pilule « Aujourd'hui » que le calendrier du module.
  fleche: {
    width: 44, minHeight: 44, flexShrink: 0, borderRadius: '50%', cursor: 'pointer',
    border: '1px solid var(--btn-bord)', background: 'var(--btn-fond)', color: 'var(--btn-texte)',
    fontSize: 'var(--t5)', lineHeight: 1, fontFamily: 'var(--font)',
  },
  aujourdhui: {
    minHeight: 44, flexShrink: 0, padding: '0 16px', borderRadius: 'var(--r-full)', cursor: 'pointer',
    border: '1px solid var(--btn-bord)', background: 'var(--btn-fond)', color: 'var(--btn-texte)',
    fontSize: 'var(--t2)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)',
  },
  // Sa taille est dans groupes.css : plus petite quand la barre est étroite.
  libelle: {
    flex: '1 1 auto', minWidth: 0, textAlign: 'center', padding: '0 4px',
    fontWeight: 'var(--g2)', lineHeight: 1.25, fontFamily: 'var(--font)', color: 'var(--text)',
  },
  date: {
    minHeight: 44, minWidth: 0, width: '100%', boxSizing: 'border-box', padding: '0 8px',
    fontFamily: 'var(--font)', fontSize: 'var(--t2)', color: 'var(--text)', background: 'var(--surface)',
    borderRadius: 'var(--r)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',
  },
  vide: { padding: '20px 2px', fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text2)' },
  note: { margin: '0 2px 8px', fontSize: 'var(--t1)', lineHeight: 1.5, color: 'var(--text2)' },
  encadre: { margin: '0 0 16px', fontSize: 'var(--t2)', lineHeight: 1.5 },
  carte: { minWidth: 0 },
  titreCarte: {
    margin: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g3)', lineHeight: 1.3,
    fontFamily: 'var(--font)', color: 'var(--text)',
  },
  intro: { margin: '4px 0 2px', fontSize: 'var(--t1)', lineHeight: 1.5, color: 'var(--text2)' },
  // Une ligne en bouton : transparente, sans rayon, pleine largeur ; son filet
  // et sa remise à zéro de bouton sont dans groupes.css.
  ligne: {
    display: 'flex', alignItems: 'center', columnGap: 12, width: '100%', minWidth: 0, boxSizing: 'border-box',
    minHeight: 'var(--ligne-aeree)', padding: '10px 0', cursor: 'pointer', textAlign: 'left',
    fontFamily: 'var(--font)', fontSize: 'var(--t2)', color: 'var(--text)',
  },
  ligneDetail: {
    display: 'flex', alignItems: 'center', columnGap: 12, width: '100%', minWidth: 0, boxSizing: 'border-box',
    minHeight: 'var(--ligne)', padding: '8px 0', cursor: 'pointer', textAlign: 'left',
    fontFamily: 'var(--font)', fontSize: 'var(--t2)', color: 'var(--text)',
  },
  ligneTexte: { display: 'flex', flexDirection: 'column', gap: 2, flex: '1 1 auto', minWidth: 0 },
  nom: { fontWeight: 'var(--g2)', lineHeight: 1.35, overflowWrap: 'anywhere' },
  sous: { fontSize: 'var(--t1)', lineHeight: 1.4, color: 'var(--text2)', overflowWrap: 'anywhere' },
  // La date ne se coupe pas ; un nom trop long pour tenir à sa suite passe
  // entier à la ligne.
  detailQui: { display: 'flex', flexWrap: 'wrap', columnGap: 6, minWidth: 0, lineHeight: 1.35, color: 'var(--text2)' },
  detailDate: { whiteSpace: 'nowrap' },
  detailNom: { minWidth: 0, overflowWrap: 'anywhere', color: 'var(--text)', fontWeight: 'var(--g2)' },
  // Sa place dans la ligne (à droite, puis dessous au téléphone) : groupes.css.
  raison: { fontSize: 'var(--t1)', lineHeight: 1.4, color: 'var(--warning-text)', overflowWrap: 'anywhere' },
  mesureTete: { display: 'inline-flex', alignItems: 'baseline', gap: 5 },
  mesureMots: { display: 'inline-flex', alignItems: 'baseline', gap: 4 },
  chiffre: {
    fontFamily: 'var(--font-num)', fontSize: 'var(--t4)', fontWeight: 'var(--g-chiffre)', lineHeight: 1.1,
    fontVariantNumeric: 'tabular-nums', color: 'var(--text)',
  },
  chiffrePetit: {
    fontFamily: 'var(--font-num)', fontSize: 'var(--t2)', fontWeight: 'var(--g-chiffre)', lineHeight: 1.2,
    fontVariantNumeric: 'tabular-nums', color: 'var(--text)',
  },
  mot: { fontSize: 'var(--t1)', lineHeight: 1.3, color: 'var(--text2)' },
  chevron: { flexShrink: 0, color: 'var(--text3)' },
};
