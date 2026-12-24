import React from 'react';
import { ArrowRight, Check, TrendingDown, TrendingUp, X } from 'lucide-react';
import { hs } from './HACCP.styles.js';
import ActionsCorrectives, { Mesure, PlageTexte } from './ActionsCorrectives.jsx';
import ChampTemperature from './ChampTemperature.jsx';
import { joursEntre, verdictReleve } from './haccpJour.js';
import { parseHaccpNumber } from './HACCP.utils.js';
import PastillePoints from '../points/PastillePoints.jsx';
import { usePastillesPoints } from '../points/IndicateursPoints.jsx';
import { jouer } from '../../utils/mouvement.js';

// ─────────────────────────────────────────────────────────────────────────────
// Une zone (frigo ou appareil) sur l'accueil : son nom, sa plage en clair, son
// dernier chiffre, son état (coche verte ou croix rouge et l'heure, ou « Pas
// encore relevé aujourd'hui »), et « Relever » pour la relever seule. Le mot du
// picto (« Validé à », « Trop chaud, à ») reste lu par les lecteurs d'écran et
// écrit dans l'export, où le picto s'efface (haccp.css).
//
// Plus de règle « relevé il y a plus de 4 h » : elle contredisait les heures
// de relevé (cinq frigos « en retard » à 11:20 avant la tournée de 11:30).
// Le retard se lit sur la carte « Maintenant » et le programme du jour.
//
// Relever : le chiffre tapé est jugé avant d'enregistrer ; hors plage, le
// verdict, la plage et les actions proposées (ActionsCorrectives), au choix.
// « ✓ » enregistre à l'heure réelle, avec les actions choisies ; sur un champ
// vide, il le dit au lieu de ne rien faire. Pendant la saisie, le champ prend
// la place du dernier relevé et de « Relever », juste sous le nom de
// l'appareil : posé sous toute la tuile, il ne se rattachait à rien.
// Crochet du banc : data-haccp-zone.
// ─────────────────────────────────────────────────────────────────────────────

const N = ({ children }) => <span data-no-translate="">{children}</span>;

function DernierJour({ date, today }) {
  const [y, m, d] = String(date).split('-').map(Number);
  const hier = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10) === today;
  if (hier) return <>hier</>;
  return <N>{`${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.`}</N>;
}

const ZoneTile = ({ zone, last, today, trend, actif, valeur, choix, canWrite, enCours, onOuvrir, onFermer, onValeur, onChoix, onEnregistrer }) => {
  // Pastille « +N » du relevé de cette zone (lot P3) : rien si la zone est
  // déjà payée pour la demi-journée, par n'importe qui.
  const pointsZone = usePastillesPoints().pastille('releve_haccp', { zoneId: zone.id });
  const unite = zone.unite || '°C';
  const duJour = last && last.date === today;
  const verdictDernier = last ? verdictReleve(zone, last.valeur) : null;
  // Le dernier chiffre du jour garde la couleur de son résultat enregistré ;
  // un chiffre d'un autre jour reste neutre.
  const couleur = !duJour ? 'var(--text2)' : last.conforme ? 'var(--success-text)' : 'var(--danger-strong)';

  // ─── Indicateur de tendance (par rapport aux 7 jours précédents) ───
  // Icône seule (hausse, baisse, stable) avec un nom accessible fixe : le
  // libellé ne porte pas l'écart chiffré, sinon chaque valeur partirait à la
  // traduction. Pour une zone froide, la hausse est mauvaise ; pour une zone
  // chaude, la baisse.
  let TrendIcon = null, trendColor = null, trendLabel = null;
  if (trend) {
    if (trend.direction === 'up') {
      TrendIcon = TrendingUp;
      trendColor = zone.type === 'froid' ? 'var(--danger-strong)' : 'var(--warning-strong)';
      trendLabel = 'En hausse par rapport à la semaine précédente';
    } else if (trend.direction === 'down') {
      TrendIcon = TrendingDown;
      trendColor = zone.type === 'chaud' ? 'var(--danger-strong)' : 'var(--success-strong)';
      trendLabel = 'En baisse par rapport à la semaine précédente';
    } else {
      TrendIcon = ArrowRight;
      trendColor = 'var(--text2)';
      trendLabel = 'Stable par rapport à la semaine précédente';
    }
  }

  // État en mots, à droite.
  let etat;
  if (!last) etat = <span style={{ color: 'var(--text2)' }}>Pas encore relevé aujourd'hui</span>;
  else if (!duJour) {
    // Un relevé vieux de plusieurs jours se dit en jours, en couleur d'alerte :
    // le chiffre affiché en grand à droite n'est pas la température d'aujourd'hui.
    const joursSans = joursEntre(last.date, today);
    etat = (
      <span style={{ color: 'var(--text2)' }}>
        Dernier relevé <DernierJour date={last.date} today={today} /> à <N>{String(last.heure).slice(0, 5)}</N>
        {joursSans >= 2 && <span style={{ display: 'block', color: 'var(--warning-text)' }}><N>{joursSans}</N> jours sans relevé</span>}
      </span>
    );
  }
  else {
    const Picto = last.conforme ? Check : X;
    etat = (
      <span className="haccp-etat" style={{ color: last.conforme ? 'var(--success-text)' : 'var(--danger-strong)', fontWeight: 'var(--g3)' }}>
        <Picto className="haccp-etat-picto" size={18} strokeWidth={2.5} aria-hidden="true" />
        <span className="haccp-etat-mot">{last.conforme ? 'Validé à' : <>{verdictDernier?.ton === 'danger' ? verdictDernier.mot : 'À surveiller'}, à</>}</span>{' '}
        <N>{String(last.heure).slice(0, 5)}</N>
      </span>
    );
  }

  const verdictSaisie = actif ? verdictReleve(zone, valeur) : null;

  const champ = React.useRef(null);
  const [vide, setVide] = React.useState(false);
  React.useEffect(() => { setVide(false); }, [actif, valeur]);
  const enregistrer = () => {
    if (Number.isNaN(parseHaccpNumber(valeur))) {
      setVide(true);
      jouer(champ.current, 'secousse');
      champ.current?.focus();
      return;
    }
    onEnregistrer();
  };

  return (
    <div data-haccp-zone={zone.id} style={st.zone}>
      {/* Le nom, la plage et l'état ; le chiffre et « Relever » à côté. À
          l'écran, le chiffre passe devant (haccp.css) : sur trois colonnes, il
          reste collé à son nom. L'export garde l'ordre d'avant. */}
      <div className="haccp-zone-haut" style={st.haut}>
        <div style={{ minWidth: 0, flex: '1 1 160px' }}>
          <div style={st.nom}>{zone.nom}</div>
          <div style={st.plage}><PlageTexte zone={zone} /></div>
          {!actif && <div style={st.etat}>{etat}</div>}
        </div>
        {!actif && <div className="haccp-zone-chiffre" style={st.droite}>
          {last && (
            <div style={{ ...st.valeur, color: couleur }}>
              <Mesure valeur={last.valeur} unite={unite} />
              {TrendIcon && (
                <span role="img" aria-label={trendLabel} title={trendLabel} style={{ display: 'inline-flex', alignSelf: 'center', color: trendColor }}>
                  <TrendIcon size={16} strokeWidth={2.2} aria-hidden="true" />
                </span>
              )}
            </div>
          )}
          {/* La pastille suit le mot : posée en coin, elle tombait sur la
              température, écrite juste au-dessus. */}
          {canWrite && <button type="button" style={st.relever} onClick={onOuvrir}>Relever<PastillePoints n={pointsZone} coin="ligne" /></button>}
        </div>}
      </div>

      {actif && (
        <div style={{ paddingTop: 8 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <ChampTemperature
              zone={zone} cadre={st.cadre} champRef={el => { champ.current = el; }}
              autoFocus step="0.1" enterKeyHint="done"
              valeur={valeur} onValeur={onValeur}
              aria-label={`${zone.nom}`}
              placeholder={zone.cible != null ? String(zone.cible) : ''}
              disabled={enCours}
              style={{ ...st.champ, ...(verdictSaisie?.ton === 'danger' ? st.champAlerte : {}) }}
              onKeyDown={e => {
                if (e.key === 'Enter') enregistrer();
                if (e.key === 'Escape') onFermer();
              }}
            />
            <span data-no-translate="" style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text2)', flexShrink: 0 }}>{unite}</span>
            <button type="button" aria-label="Enregistrer" disabled={enCours} style={st.valider} onClick={enregistrer}><Check size={20} strokeWidth={2} aria-hidden="true" /></button>
            <button type="button" aria-label="Annuler le relevé" style={st.annuler} onClick={onFermer}><X size={18} strokeWidth={1.75} aria-hidden="true" /></button>
          </div>
          {vide && <div role="status" style={{ marginTop: 6, fontSize: 'var(--t2)', color: 'var(--danger-text)' }}>Tapez d'abord le chiffre lu sur l'appareil.</div>}
          {verdictSaisie?.ton === 'ok' && <div style={{ marginTop: 6, fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--success-text)' }}>Bon</div>}
          <ActionsCorrectives zone={zone} valeur={valeur} choix={choix} onChoix={onChoix} rappelPlage desactive={enCours} />
        </div>
      )}
    </div>
  );
};

const st = {
  zone: { ...hs.zoneTile, borderRadius: 0, borderBottom: '1px solid var(--rule-soft)', flexDirection: 'column', alignItems: 'stretch', gap: 0, padding: '10px 0', minWidth: 0 },
  haut: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  nom: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  plage: { fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.35 },
  valeur: { fontSize: 'var(--t4)', fontWeight: 'var(--g-chiffre)', fontFamily: 'var(--font-num)', display: 'flex', alignItems: 'baseline', gap: 4, justifyContent: 'flex-end' },
  etat: { fontSize: 'var(--t2)', marginTop: 4, lineHeight: 1.35 },
  droite: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 },
  relever: {
    minHeight: 44, padding: '8px 18px', background: 'var(--btn-fond)', color: 'var(--btn-texte)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', borderRadius: 'var(--r-full)',
    cursor: 'pointer', fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', whiteSpace: 'nowrap',
  },
  cadre: { flex: '1 1 50px' },
  champ: {
    width: '100%', minWidth: 0, height: 44, boxSizing: 'border-box', padding: '0 10px', borderRadius: 'var(--r)',
    borderWidth: 2, borderStyle: 'solid', borderColor: 'var(--champ-bord)',
    fontSize: 'var(--t3)', fontWeight: 'var(--g-chiffre)', textAlign: 'center', fontFamily: 'var(--font-num)', background: 'var(--surface)', color: 'var(--text)',
  },
  champAlerte: { borderColor: 'var(--danger-strong)', color: 'var(--danger-text)' },
  valider: { flexShrink: 0, display: 'grid', placeItems: 'center', padding: 0, width: 44, height: 44, background: 'var(--success-fill)', color: 'var(--on-success)', border: 'none', borderRadius: 'var(--r-full)', cursor: 'pointer', fontSize: 'var(--t3)', fontWeight: 'var(--g3)' },
  annuler: { flexShrink: 0, display: 'grid', placeItems: 'center', padding: 0, width: 44, height: 44, background: 'var(--btn-fond)', color: 'var(--btn-texte)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', borderRadius: 'var(--r-full)', cursor: 'pointer', fontSize: 'var(--t3)' },
};

export default ZoneTile;
