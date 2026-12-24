import React from 'react';
import { Download } from 'lucide-react';
import { GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import EtatAbsent from './EtatAbsent.jsx';
import { achatsPeriode } from './syntheseCompta.js';
import { doublonsCharges } from './chargesFixes.js';
import { BandeauMontant, Chf, Montant, dateCH, pluriel, tauxTexte } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// TVA (droit « Régler les factures ») : l'état du décompte à déclarer et de
// celui en cours. Méthode effective : TVA sur les ventes par taux, impôt
// préalable des factures d'achat (mêmes montants que l'export fiduciaire) et
// des charges fixes, TVA estimée à payer. Taux de la dette fiscale nette :
// chiffre d'affaires TVA comprise fois le taux saisi. Une estimation pour
// préparer le décompte, jamais le décompte officiel. Le montant à payer et son
// échéance sont en tête, dans un bandeau ; son calcul dessous, ligne à ligne.
// « Exporter l'état TVA » ouvre l'export réglé sur le décompte affiché.
//
//   decomptes : [{ periode, etat }] de useCompta (précédent, en cours)
// ─────────────────────────────────────────────────────────────────────────────

const NOMS_TAUX = { 8.1: 'Sur place', 2.6: 'À l\'emporter', 3.8: 'Hébergement' };
const COLONNES_ACHATS = [['tva26', 2.6], ['tva81', 8.1], ['tva38', 3.8], ['tvaAutre', null]];

function Ligne({ libelle, base, tva, fort, id }) {
  return (
    <tr data-ligne-tva={id} className={fort ? 'total' : undefined}>
      <td>{libelle}</td>
      {base !== undefined && <td className="num"><Montant v={base} /></td>}
      <td className="num"><Montant v={tva} /></td>
    </tr>
  );
}

export default function EcranTva({ decomptes, defaut, etat, chargesAbsentes, charges, docs, onExporter }) {
  const [choix, setChoix] = React.useState(defaut);
  const { periode, etat: e } = decomptes[choix] || decomptes[defaut];
  const effective = e.methode === 'effective';

  const doublons = React.useMemo(() => (charges ? doublonsCharges(charges, achatsPeriode(docs, periode).liste) : []), [charges, docs, periode]);

  if (etat === 'loading') return <p className="phrase">Chargement…</p>;
  if (etat === 'error') return <p className="phrase" data-ton="danger">Nous n’avons pas pu lire ces informations pour l’instant. Nouvel essai en cours.</p>;

  const achats = e.achats;
  const lignesAchats = COLONNES_ACHATS.filter(([k]) => achats[k] != null);
  const cv = e.couverture;
  const incomplete = !!cv && e.ventesCompletes === false && e.ventes.ttc != null;

  const credit = e.due != null && e.due < 0;
  const taux = (nom, t) => <><span>{nom}</span> <span style={{ color: 'var(--text2)' }}>{t}</span></>;

  return (
    <div className="pile" data-tva="">
      <div className="pile-tete">
        <div role="radiogroup" aria-label="Période de TVA" className="mots">
          {decomptes.map((d, i) => (
            <button key={d.periode.debut} type="button" role="radio" aria-checked={i === choix} data-decompte={d.periode.enCours ? 'courant' : 'precedent'} onClick={() => setChoix(i)}>
              {d.periode.libelle}
            </button>
          ))}
        </div>
        <GestesTete
          id="tva-gestes" titre="TVA"
          gestes={[onExporter ? { titre: "Exporter l'état TVA", Icone: Download, picto: true, onClick: () => onExporter(periode) } : null]}
        />
      </div>

      {chargesAbsentes && <EtatAbsent />}

      <BandeauMontant
        data-tva-due=""
        titre={credit ? 'Crédit de TVA estimé' : 'TVA estimée à payer'}
        sous={periode.enCours
          ? <><span>décompte en cours, à déclarer avant le</span> <span>{dateCH(periode.echeance)}</span></>
          : <><span>à déclarer avant le</span> <span>{dateCH(periode.echeance)}</span></>}
        valeur={e.due == null ? null : Math.abs(e.due)}
      >
        {/* Trop peu de jours de ventes : la TVA due (et un crédit) n'est pas à prendre telle quelle. */}
        {incomplete && (
          <p className="phrase" data-ton="warning" data-tva-incomplete="">
            <span>Chiffre d’affaires connu</span> <span>{cv.avec}</span> <span>{pluriel(cv.avec, 'jour sur', 'jours sur')}</span> <span>{cv.attendus}</span> <span>: TVA incomplète.</span>
          </p>
        )}
      </BandeauMontant>

      {effective && achats.nonDeduites > 0 && (
        <p className="phrase" data-ton="warning" data-non-deduites="">
          <span>{achats.nonDeduites}</span> <span>{pluriel(achats.nonDeduites, 'facture d’achat sans taux n’est pas déduite : à vérifier dans Factures & achats.', 'factures d’achat sans taux ne sont pas déduites : à vérifier dans Factures & achats.')}</span>
        </p>
      )}
      {effective && doublons.length > 0 && (
        <p className="phrase" data-ton="warning">
          <span>{doublons.length}</span> <span>{pluriel(doublons.length, 'possible doublon avec une charge fixe : sa TVA peut compter deux fois.', 'possibles doublons avec une charge fixe : leur TVA peut compter deux fois.')}</span>
        </p>
      )}

      {effective ? (
        <>
          <section className="groupe" data-tva-ventes="">
            <div className="groupe-tete"><h2 className="groupe-titre">TVA sur les ventes</h2></div>
            {e.ventes.ttc == null ? <p className="phrase">Vous n’avez aucune vente connue sur cette période.</p> : (
              <div className="tableau">
                <table>
                  <thead><tr><th>Taux</th><th className="num">Base hors TVA</th><th className="num">TVA</th></tr></thead>
                  <tbody>
                    {e.ventes.parTaux.map(l => <Ligne key={l.taux} id={`ventes-${l.taux}`} libelle={taux(NOMS_TAUX[l.taux] || 'Autre taux', tauxTexte(l.taux))} base={l.ht} tva={l.tva} />)}
                    <Ligne id="ventes-total" libelle="Total" base={e.ventes.ht} tva={e.ventes.tva} fort />
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="groupe" data-tva-prealable="">
            <div className="groupe-tete"><h2 className="groupe-titre">Impôt préalable</h2></div>
            <div className="tableau">
              <table>
                <tbody>
                  {lignesAchats.map(([k, t]) => <Ligne key={k} id={`achats-${k}`} libelle={taux('Factures d\'achat', t == null ? 'autre taux' : tauxTexte(t))} tva={achats[k]} />)}
                  {!lignesAchats.length && <Ligne id="achats-aucune" libelle="Factures d'achat" tva={0} />}
                  {e.charges.map(c => <Ligne key={c.taux} id={`charges-${c.taux}`} libelle={taux('Charges fixes (estimé)', tauxTexte(c.taux))} tva={c.tva} />)}
                  <Ligne id="prealable" libelle="Total de l'impôt préalable" tva={e.prealable} fort />
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <GroupeListe data-tva-tdfn="">
          <Rangee titre="Chiffre d’affaires TVA comprise" droite={<Chf v={e.ventes.ttc} />} />
          <Rangee
            titre="Taux de la dette fiscale nette"
            detail={e.tauxTdfn == null ? <span style={{ color: 'var(--warning-text)' }}>Saisissez votre taux de la dette fiscale nette dans les Réglages.</span> : null}
            droite={e.tauxTdfn == null ? 'pas encore de chiffre' : tauxTexte(e.tauxTdfn)}
          />
        </GroupeListe>
      )}

      <Precisions data-tva-notes="">
        {!incomplete && (
          <p>
            {cv
              ? <><span>Chiffre d’affaires connu</span> <span>{cv.avec}</span> <span>{pluriel(cv.avec, 'jour sur', 'jours sur')}</span> <span>{cv.attendus}</span>.</>
              : <><span>Chiffre d’affaires connu pour</span> <span>{e.ventes.nbJours}</span> <span>{pluriel(e.ventes.nbJours, 'jour de la période.', 'jours de la période.')}</span></>}
          </p>
        )}
        <p>
          {effective
            ? 'Méthode effective : TVA des ventes moins impôt préalable des achats et des charges fixes.'
            : 'Taux de la dette fiscale nette : chiffre d’affaires, TVA comprise, multiplié par votre taux.'}
        </p>
        <p>Estimation. Votre fiduciaire établit le décompte officiel.</p>
      </Precisions>
    </div>
  );
}
