import React from 'react';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import { Chf, chfEntier, dateCH, pctTexte, pluriel } from './comptaUi.jsx';
import { ecart } from './syntheseCompta.js';
import { tranchesVentes } from './ventesCompta.js';

// ─────────────────────────────────────────────────────────────────────────────
// Rangée de couleur de l'accueil : le chiffre d'affaires et ses barres (jaune),
// les coûts ligne par ligne (blanc), ce qu'il en reste en demi-arc (bleu). Les
// quatre chiffres se règlent un par un dans les Réglages (voit) : sans coût
// choisi, la carte blanche n'est pas rendue.
// Chaque chiffre porte ce qui le qualifie : jours connus, part du chiffre
// d'affaires, réserves (avant personnel, sans variation de stock). L'écart avec
// la période précédente (nommée une fois, dans la barre de période) n'est écrit
// que si elle se compare. Un résultat négatif n'a pas d'arc : il n'y a rien à
// partager.
// ─────────────────────────────────────────────────────────────────────────────

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const moisCourt = (iso) => MOIS_COURTS[Number(iso.slice(5, 7)) - 1];

function libelleTranche(t) {
  if (t.genre === 'semaine') return dateCH(t.debut).slice(0, 5);
  if (t.genre === 'mois') return moisCourt(t.debut);
  return `${moisCourt(t.debut)}-${moisCourt(t.fin)}`;
}

function etatTexte(etat) {
  if (etat === 'loading') return 'Chargement…';
  if (etat === 'error') return 'Nous n’avons pas pu lire ces informations pour l’instant. Nouvel essai en cours.';
  return null;
}

export default function CouleursCompta({ s, p, precedente, periode, aujourdhui, parJour, etats, direction, comparable, voit, onOuvrir }) {
  const tranches = React.useMemo(() => tranchesVentes(parJour, periode, aujourdhui), [parJour, periode, aujourdhui]);
  // « +8 % », ou null quand la période précédente ne se compare pas.
  const ecartDe = (a, b, vendu = false) => {
    if (!precedente || (vendu && !comparable)) return null;
    const e = ecart(a, b);
    return e === 'n/a' ? null : <span data-no-translate="">{e}</span>;
  };
  const ecartCa = ecartDe(s.ca, p?.ca, true);
  const jours = etats.couverture === 'ready' && s.ventes?.attendus
    ? <><span>{s.ventes.avec}</span> <span>{pluriel(s.ventes.avec, 'jour sur', 'jours sur')}</span> <span>{s.ventes.attendus}</span></>
    : null;

  const part = (pct) => (pct == null ? null : <><span data-no-translate="">{pctTexte(pct)}</span> <span>du chiffre d'affaires</span></>);
  // Ce qu'une ligne de coût dit à droite : le montant, et son écart dessous.
  const montant = (v, e) => (
    <span style={{ display: 'block', textAlign: 'right' }}>
      <Chf v={v} entier />
      {e && <small>{e}</small>}
    </span>
  );
  const etatPersonnel = etats.personnel;
  const personnelVide = s.personnel == null && s.personnelDetail
    ? (s.personnelDetail.lignes.length ? 'salaires à saisir' : 'aucun contrat ni horaire sur la période') : null;
  const lignePersonnel = !direction ? { detail: 'réservé à la direction' }
    : etatPersonnel === 'absente' ? { detail: 'Pas encore activé' }
      : etatTexte(etatPersonnel) ? { detail: etatTexte(etatPersonnel) }
        : personnelVide ? { detail: personnelVide, onClick: () => onOuvrir('personnel') }
          : { detail: part(s.ratios.personnelPct), droite: montant(s.personnel, ecartDe(s.personnel, p?.personnel)), onClick: () => onOuvrir('personnel') };
  const couts = [
    voit('matiere') && {
      id: 'matiere', titre: 'Coût matière', onClick: () => onOuvrir('achats'),
      ...(etatTexte(etats.matiere) ? { detail: etatTexte(etats.matiere) } : {
        detail: (
          <>
            {part(s.ratios.matierePct)}{s.ratios.matierePct != null && ', '}
            <span>{periode?.type !== 'inventaire' ? 'sans variation de stock' : s.matiere.variationStock != null ? 'variation de stock comprise' : 'pas d’inventaire au début ou à la fin'}</span>
          </>
        ),
        droite: montant(s.matiere.ht, ecartDe(s.matiere.ht, p?.matiere.ht)),
      }),
    },
    voit('personnel') && { id: 'personnel', titre: 'Coût du personnel', ...lignePersonnel },
    voit('resultat') && !s.avantCharges && {
      id: 'charges', titre: 'Charges fixes', onClick: () => onOuvrir('charges'),
      detail: s.prorata ? <><span>{s.prorata.ecoules}</span> <span>{pluriel(s.prorata.ecoules, 'jour sur', 'jours sur')}</span> <span>{s.prorata.total}</span></> : null,
      droite: montant(s.charges, null),
    },
  ].filter(Boolean);
  const negatif = s.resultat != null && s.resultat < 0;
  const parts = [
    { id: 'matiere', valeur: s.matiere.ht || 0, mot: 'matière', couleur: 'var(--serie-2)' },
    { id: 'personnel', valeur: s.personnel || 0, mot: 'personnel', couleur: 'var(--serie-1)' },
    { id: 'charges', valeur: s.charges || 0, mot: 'charges fixes', couleur: 'var(--text3)' },
    { id: 'reste', valeur: s.resultat || 0, mot: 'résultat', couleur: 'var(--arc-libre)' },
  ].map((x) => ({ ...x, texte: s.ca > 0 ? pctTexte((x.valeur / s.ca) * 100) : null }));
  // Un stock qui a monté rend un coût matière négatif : l'arc n'a plus de sens.
  const avecArc = s.ca > 0 && !negatif && parts.every((x) => x.valeur >= 0);
  const reserves = [
    s.avantCharges && 'avant charges fixes',
    s.avantPersonnel && 'avant personnel',
    s.personnelPartiel && 'personnel partiel',
  ].filter(Boolean);
  const ecartResultat = ecartDe(s.resultat, p?.resultat, true);

  return (
    <BandeCouleurs data-cartes="">
      {voit('ca') && (
        <CarteCouleur
          ton="soleil" titre="Chiffre d'affaires" sous={jours} data-carte="ca"
          valeur={chfEntier(s.ca)}
          unite={<><span>CHF hors TVA</span>{ecartCa && <>, {ecartCa}</>}</>}
          vide={etatTexte(etats.ventes) || (s.ca == null ? 'Vous n’avez aucune vente connue sur cette période.' : null)}
          barres={tranches.length > 1 ? {
            valeurs: tranches.map((t) => t.ht || 0),
            textes: tranches.map((t) => (t.ht == null ? '' : chfEntier(t.ht))),
            libelles: tranches.map(libelleTranche),
            fort: tranches.findIndex((t) => t.fin >= aujourdhui),
          } : null}
          onOuvrir={() => onOuvrir('ventes')} libelleOuvrir="Ouvrir les ventes"
        />
      )}
      {couts.length > 0 && (
        <CarteCouleur
          titre="Coûts" data-carte="couts"
          lignes={couts}
        />
      )}
      {voit('resultat') && (
        <CarteCouleur
          ton="ciel" titre="Résultat estimé" data-carte="resultat"
          sous={(
            <>
              {reserves.length
                ? reserves.map((r, i) => <React.Fragment key={r}>{i > 0 && ', '}<span>{r}</span></React.Fragment>)
                : <><span>après</span> <Chf v={s.charges} entier /> <span>de charges fixes</span></>}
              {ecartResultat && <>, {ecartResultat}</>}
            </>
          )}
          valeur={negatif ? <span style={{ color: 'var(--danger-text)' }}>{chfEntier(s.resultat)}</span> : chfEntier(s.resultat)}
          unite="CHF"
          vide={etatTexte(etats.resultat) || (s.resultat == null ? 'Il manque des ventes ou des achats pour cette période.' : null)}
          arc={avecArc ? { total: s.ca, parts } : null}
          onOuvrir={periode?.type === 'inventaire' ? () => onOuvrir('ensemble') : undefined} libelleOuvrir="Ouvrir la vue d’ensemble"
        />
      )}
    </BandeCouleurs>
  );
}
