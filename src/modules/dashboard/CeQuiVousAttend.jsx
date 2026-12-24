import React from 'react';
import { metaMotif, periodeAbsence } from '../../utils/absences.js';
import { libelleMenuDuGroupe } from '../groupes/typesGroupe.js';
import {
  absencesAVenir as absencesQuiCommencent, couvertsDu, dateLongue, decaler, heureParlee, jourRelatif, nbAllergies,
} from './tableauLogique.js';
import {
  EtatEquipier, LienModule, Personne, Section, SousSection, StatutGroupe, Vide, b,
} from './tableauBriques.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Récapitulatif : aujourd'hui, demain et les sept prochains jours.
//   Jour     réservations (couverts par service), groupes
//   Semaine  couverts des sept jours en barres, groupes et absences à venir
//            (celles de demain comprises)
// L'équipe de demain n'y est plus (22.12.2026, demandé par Jérémy) : elle se
// lit au planning.
// Les couverts du jour y sont, même quand une carte du haut les porte : un
// récapitulatif sans eux laissait la case d'aujourd'hui vide.
// Téléphone : un onglet par colonne pour tous les rôles ; l'équipe du jour en
// tête de l'onglet Aujourd'hui (enTeteAujourdhui) seulement quand « Qui
// travaille » n'est pas déjà à l'écran. Tablette : Aujourd'hui et Demain côte à côte, la semaine dessous.
// Ordinateur : trois colonnes. Les colonnes se touchent, chacune sur son fond.
// Une lecture en échec qui n'a jamais abouti le dit, au lieu d'un « aucun ».
// ─────────────────────────────────────────────────────────────────────────────

const ONGLETS = [
  { id: 'aujourdhui', label: "Aujourd'hui" },
  { id: 'demain', label: 'Demain' },
  { id: 'semaine', label: 'Cette semaine' },
];

export default function CeQuiVousAttend(props) {
  const { mobile, enTeteAujourdhui } = props;
  const [onglet, setOnglet] = React.useState('aujourdhui');
  const refs = React.useRef({});

  // Flèches gauche et droite d'un onglet à l'autre (motif ARIA des onglets).
  const auClavier = (e) => {
    const i = ONGLETS.findIndex((o) => o.id === onglet);
    const pas = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!pas) return;
    e.preventDefault();
    const suivant = ONGLETS[(i + pas + ONGLETS.length) % ONGLETS.length].id;
    setOnglet(suivant);
    refs.current[suivant]?.focus();
  };

  // En colonnes, les trois blocs se voient ensemble : « Voir les
  // réservations » et « Voir les groupes » ne se disent qu'une fois, dans la
  // colonne du jour, et les barres de la semaine ne refont pas le premier lien.
  // En onglets, chaque bloc garde les siens.
  const panneau = (id, colonnes = false) => {
    if (id === 'aujourdhui') return <Jour {...props} date={props.aujourdhui} titre="Aujourd'hui" />;
    if (id === 'demain') return <Jour {...props} date={decaler(props.aujourdhui, 1)} titre="Demain" estDemain sansLiens={colonnes} />;
    return <Semaine {...props} sansLienCouverts={colonnes} />;
  };

  if (mobile) {
    return (
      <Section id="tdb-attend" titre="Récapitulatif">
        <div role="tablist" aria-label="Récapitulatif" className="tdb-onglets" onKeyDown={auClavier}>
          {ONGLETS.map((o) => {
            const actif = onglet === o.id;
            return (
              <button
                key={o.id}
                ref={(el) => { refs.current[o.id] = el; }}
                type="button"
                role="tab"
                id={`tdb-onglet-${o.id}`}
                aria-selected={actif}
                aria-controls="tdb-onglet-panneau"
                tabIndex={actif ? 0 : -1}
                className={`tdb-onglet${actif ? ' is-actif' : ''}`}
                onClick={() => setOnglet(o.id)}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        <div role="tabpanel" id="tdb-onglet-panneau" aria-labelledby={`tdb-onglet-${onglet}`} style={s.panneau}>
          {onglet === 'aujourdhui' && enTeteAujourdhui}
          {panneau(onglet)}
        </div>
      </Section>
    );
  }

  // Sans panneau autour : chaque colonne est une case, pour qu'Aujourd'hui,
  // Demain et Cette semaine se lisent comme trois blocs distincts.
  return (
    <Section id="tdb-attend" titre="Récapitulatif" panneau={false}>
      <div className="tdb-jours">
        <Colonne titre="Aujourd'hui" date={props.aujourdhui} actuel>{panneau('aujourdhui')}</Colonne>
        <Colonne titre="Demain" date={decaler(props.aujourdhui, 1)} demain>{panneau('demain', true)}</Colonne>
        <Colonne titre="Cette semaine" sousTitre="Sept prochains jours" semaine>{panneau('semaine', true)}</Colonne>
      </div>
    </Section>
  );
}

// Colonne titrée (tablette et ordinateur) : « Demain », samedi 31 octobre. Le
// fond sépare les cases, un blanc puis un ton doux (tableau.css).
function Colonne({ titre, date, sousTitre, semaine = false, actuel = false, demain = false, children }) {
  const classes = ['tdb-jour', semaine && 'tdb-jour-semaine', actuel && 'tdb-jour--actuel', demain && 'tdb-jour--demain'].filter(Boolean).join(' ');
  return (
    <div className={classes} style={{ minWidth: 0 }}>
      <div className="tdb-tete">
        <h3 style={{ ...s.colTitre, color: actuel ? 'var(--onglet)' : s.colTitre.color }}>{titre}</h3>
        <p style={s.colDate}>{date ? dateLongue(date) : sousTitre}</p>
      </div>
      {children}
    </div>
  );
}

// ── Un jour ───────────────────────────────────────────────────────────────
function Jour({
  date, estDemain = false, sansLiens = false, couverts, groupes, avecCouverts, avecGroupes,
  nonLu, peutOuvrir, ouvrir,
}) {
  const vers = (page) => (peutOuvrir(page) ? () => ouvrir(page) : null);
  const c = couvertsDu(couverts, date);
  const gJour = (groupes || []).filter((g) => g.dateEvenement === date);
  return (
    <div style={s.pile}>
      {avecCouverts && (
        <SousSection titre="Réservations" niveau={4} teteHaute={sansLiens && peutOuvrir('previsions')} action={sansLiens ? null : <LienModule onClick={vers('previsions')}>Voir les réservations</LienModule>}>
          {nonLu('couverts') ? <Vide>Les réservations ne sont pas disponibles pour l’instant.</Vide>
            : !c.total ? <Vide>Vous n’avez aucune réservation pour l’instant.</Vide>
              : <CouvertsParService c={c} />}
        </SousSection>
      )}
      {avecGroupes && (
        <SousSection titre="Groupes" niveau={4} teteHaute={sansLiens && peutOuvrir('groupes')} action={sansLiens ? null : <LienModule onClick={vers('groupes')}>Voir les groupes</LienModule>}>
          {nonLu('groupes') ? <Vide>Les groupes ne sont pas disponibles pour l’instant.</Vide>
            : !gJour.length ? <Vide>{estDemain ? 'Vous n’avez aucun groupe demain.' : "Vous n’avez aucun groupe aujourd’hui."}</Vide>
              : gJour.map((g) => <LigneGroupe key={g.id} g={g} onClick={vers('groupes')} />)}
        </SousSection>
      )}
    </div>
  );
}

// « 42 à midi   68 le soir », puis « 110 couverts au total ».
function CouvertsParService({ c }) {
  const services = [
    ...(c.brunch ? [['brunch', c.brunch, 'au brunch']] : []),
    ['midi', c.midi, 'à midi'],
    ['soir', c.soir, 'le soir'],
  ];
  return (
    <div style={{ padding: '4px 0 2px' }}>
      <div style={s.services}>
        {services.map(([id, n, mot]) => (
          <div key={id} style={s.service}>
            <span className="tdb-couverts-valeur" style={{ ...s.serviceValeur, color: n ? 'var(--text)' : 'var(--text2)' }} data-no-translate>{n}</span>
            <span style={s.serviceMot}>{mot}</span>
          </div>
        ))}
      </div>
      <p style={s.total}><span data-no-translate>{c.total}</span>{' '}<span>couverts au total</span></p>
    </div>
  );
}

// « Anniversaire, menu 2, 14 couverts à 19 h 30 » : même texte que
// phraseGroupe(), en nœuds (menu au glossaire, nombre et heure sans
// traduction). Le client est nommé par la ligne au-dessus.
function PhraseGroupe({ g }) {
  const pax = Number(g.nbPax) || 0;
  const menu = libelleMenuDuGroupe(g);
  return (
    <>
      {menu ? <><span>{menu}</span>,{' '}</> : null}
      <span data-no-translate>{pax}</span>{' '}
      {g.heure
        ? <><span>{pax > 1 ? 'couverts à' : 'couvert à'}</span>{' '}<span data-no-translate>{heureParlee(g.heure)}</span></>
        : <span>{pax > 1 ? 'couverts' : 'couvert'}</span>}
    </>
  );
}

// Un groupe : son nom et son statut sur la première ligne, la phrase sur
// toute la largeur de la seconde.
function LigneGroupe({ g, onClick, quand }) {
  const allergies = nbAllergies(g);
  const contenu = (
    <span style={{ flex: '1 1 auto', minWidth: 0 }}>
      <span style={s.groupeTete}>
        <span style={{ ...b.ligneTitre, minWidth: 0 }}>
          {quand ? <><span style={{ color: 'var(--text2)', fontWeight: 'var(--g2)' }}>{quand.charAt(0).toUpperCase() + quand.slice(1)}</span>{' : '}</> : null}
          <span data-no-translate>{g.nom}</span>
        </span>
        <StatutGroupe statut={g.statut} />
      </span>
      <span style={b.ligneDetail}>
        <PhraseGroupe g={g} />
        {allergies ? <>, <span style={{ color: 'var(--warning-text)', fontWeight: 'var(--g3)' }}><span data-no-translate>{allergies}</span>{' '}<span>{allergies > 1 ? 'allergies' : 'allergie'}</span></span></> : null}
      </span>
    </span>
  );
  if (!onClick) return <div className="tdb-filet" style={b.ligne}>{contenu}</div>;
  return (
    <button type="button" className="tdb-filet tdb-ligne tdb-lien" onClick={onClick} style={{ ...b.ligne, ...b.bouton }}>
      {contenu}
    </button>
  );
}

// ── La semaine ────────────────────────────────────────────────────────────
// Cinq groupes à venir au plus ; la suite est annoncée, avec le lien vers les
// groupes quand le rôle peut l'ouvrir. Sept jours quand « Groupes à venir »
// est affiché (il porte la suite, sur quatre semaines), quatorze sinon.
const GROUPES_MAX = 5;

function AutresGroupes({ n, onClick }) {
  const un = n === 1;
  if (onClick) {
    return (
      <LienModule onClick={onClick}>
        <span>Voir</span>{' '}<span data-no-translate>{n}</span>{' '}<span>{un ? 'autre groupe' : 'autres groupes'}</span>
      </LienModule>
    );
  }
  return (
    <Vide>
      <span data-no-translate>{n}</span>{' '}<span>{un ? 'autre groupe à venir' : 'autres groupes à venir'}</span>
    </Vide>
  );
}

function Semaine({
  aujourdhui, couverts, groupes, absences, avecCouverts: avecCouvertsLus, avecGroupes, avecAbsences, nonLu, peutOuvrir, ouvrir, sansLienCouverts = false,
  couvertsSemaineAilleurs = false, groupesAilleurs = false,
}) {
  // Les couverts de la semaine déjà portés par un autre widget affiché (carte
  // de la semaine, chiffre de gestion) ne sont pas redits ici.
  const avecCouverts = avecCouvertsLus && !couvertsSemaineAilleurs;
  const vers = (page) => (peutOuvrir(page) ? () => ouvrir(page) : null);
  const jours = Array.from({ length: 7 }, (_, i) => decaler(aujourdhui, i));
  const totaux = jours.map((d) => couvertsDu(couverts, d).total);
  const max = Math.max(1, ...totaux);
  const total = totaux.reduce((a, n) => a + n, 0);
  const apresDemain = decaler(aujourdhui, 2);
  const finSemaine = decaler(aujourdhui, 7);
  const groupesAVenir = (groupes || []).filter((g) => g.dateEvenement >= apresDemain && (!groupesAilleurs || g.dateEvenement <= finSemaine));
  const absencesAVenir = absencesQuiCommencent(absences, aujourdhui);
  const echecCouverts = avecCouverts && nonLu('couverts');
  const rien = !groupesAVenir.length && !absencesAVenir.length && (!avecCouverts || (!echecCouverts && !total));

  const abreges = jours.map((d) => {
    const rel = jourRelatif(d, aujourdhui);
    return rel === "aujourd'hui" ? 'Auj.' : rel === 'demain' ? 'Dem.' : `${rel.charAt(0).toUpperCase()}${rel.slice(1, 3)}.`;
  });
  // Les barres sont muettes pour un lecteur d'écran (aria-hidden) : les totaux
  // jour par jour sont dits par un texte masqué à l'œil, en nœuds traduisibles.
  const graphique = (
    <>
      <span style={s.cache}>
        {jours.map((d, i) => (
          <React.Fragment key={d}>
            {i ? ', ' : ''}<span>{abreges[i]}</span>{' '}<span data-no-translate>{totaux[i]}</span>
          </React.Fragment>
        ))}
      </span>
      <div style={s.barres} aria-hidden="true">
        {jours.map((d, i) => (
          <div key={d} style={s.barreCol}>
            <span style={{ ...s.barreValeur, color: totaux[i] ? 'var(--text)' : 'var(--text2)' }} data-no-translate>{totaux[i] || ''}</span>
            <span style={{ ...s.barre, height: `${Math.max(4, (totaux[i] / max) * 64)}px`, background: i === 0 ? 'var(--accent)' : 'var(--accent-bd)', opacity: totaux[i] ? 1 : 0.35 }} />
            <span style={{ ...s.barreJour, color: i === 0 ? 'var(--onglet)' : 'var(--text2)', fontWeight: i === 0 ? 'var(--g3)' : 'var(--g2)' }}>{abreges[i]}</span>
          </div>
        ))}
      </div>
    </>
  );

  // Disposition (pile, ou deux colonnes sur toute la largeur) : tableau.css.
  return (
    <div className="tdb-semaine">
      {avecCouverts && (echecCouverts || total > 0) && (
        <SousSection
          className="tdb-semaine-couverts"
          titre="Couverts réservés"
          niveau={4}
          action={!echecCouverts && total > 0 ? <span style={s.auTotal}><span data-no-translate>{total}</span>{' '}<span>au total</span></span> : null}
        >
          {echecCouverts ? <Vide>Les réservations ne sont pas disponibles pour l’instant.</Vide>
            : vers('previsions') && !sansLienCouverts
              ? <button type="button" className="tdb-lien" onClick={vers('previsions')} style={s.graphiqueBouton}>{graphique}</button>
              : <div style={{ position: 'relative' }}>{graphique}</div>}
        </SousSection>
      )}
      {avecGroupes && groupesAVenir.length > 0 && (
        <SousSection className="tdb-semaine-groupes" titre="Groupes à venir" niveau={4}>
          {groupesAVenir.slice(0, GROUPES_MAX).map((g) => (
            <LigneGroupe key={g.id} g={g} onClick={vers('groupes')} quand={jourRelatif(g.dateEvenement, aujourdhui)} />
          ))}
          {groupesAVenir.length > GROUPES_MAX && (
            <AutresGroupes n={groupesAVenir.length - GROUPES_MAX} onClick={vers('groupes')} />
          )}
        </SousSection>
      )}
      {avecAbsences && absencesAVenir.length > 0 && (
        <SousSection className="tdb-semaine-absences" titre="Absences à venir" niveau={4}>
          {absencesAVenir.map((a) => {
            const m = metaMotif(a.motif);
            return (
              <Personne
                key={a.id}
                userId={a.userId}
                detail={<><span>{m.etat}</span>{' '}<span>{periodeAbsence(a)}</span></>}
                droite={<EtatEquipier motif={a.motif} />}
              />
            );
          })}
        </SousSection>
      )}
      {rien && <Vide>Rien de particulier à prévoir cette semaine.</Vide>}
    </div>
  );
}

const s = {
  panneau: { display: 'flex', flexDirection: 'column', gap: 18, marginTop: 12, minWidth: 0 },
  pile: { display: 'flex', flexDirection: 'column', gap: 18, minWidth: 0 },
  groupeTete: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, minWidth: 0 },
  colTitre: { margin: 0, fontFamily: 'var(--font)', fontWeight: 'var(--g3)', fontSize: 'var(--t3)', lineHeight: 1.25, color: 'var(--text)' },
  colDate: { margin: '2px 0 0', fontSize: 'var(--t2)', lineHeight: 1.4, color: 'var(--text2)' },
  services: { display: 'flex', flexWrap: 'wrap', gap: '8px 28px' },
  service: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 },
  serviceValeur: { fontFamily: 'var(--font-num)', fontSize: 'var(--t6)', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' },
  serviceMot: { fontSize: 'var(--t2)', color: 'var(--text2)' },
  total: { margin: '6px 0 0', fontSize: 'var(--t2)', lineHeight: 1.4, color: 'var(--text2)' },
  auTotal: { fontSize: 'var(--t2)', color: 'var(--text2)', whiteSpace: 'nowrap' },
  // Fond et bordure du bouton : tableau.css (.tdb button.tdb-lien), pour que
  // son survol s'applique.
  graphiqueBouton: {
    position: 'relative', display: 'block', width: '100%', padding: 0, margin: 0, borderRadius: 'var(--r-sm)',
    cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font)', color: 'var(--text)',
  },
  // Texte pour les lecteurs d'écran seulement (masqué à l'œil, pas à eux).
  cache: {
    position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden',
    clip: 'rect(0 0 0 0)', clipPath: 'inset(50%)', whiteSpace: 'nowrap', borderWidth: 0,
  },
  barres: { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, alignItems: 'end', padding: '6px 2px 2px' },
  barreCol: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 0 },
  barreValeur: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', lineHeight: 1.2, fontVariantNumeric: 'tabular-nums', minHeight: 16 },
  // Bout arrondi côté valeur, pied carré posé sur la ligne de base.
  barre: { width: '100%', maxWidth: 28, borderRadius: '4px 4px 0 0' },
  barreJour: { fontSize: 'var(--t2)', lineHeight: 1.2, whiteSpace: 'nowrap' },
};
