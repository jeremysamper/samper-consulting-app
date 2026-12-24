import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import { BandeauGestes } from '../../components/ui/Couleurs.jsx';
import { zurichLundi } from '../../utils/zurichTime.js';
import { dateLongue } from '../inventaire/facturesLogic.js';
import { Chf, Montant, chf, jourCourt, pluriel, tauxTexte } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Ventes de la période : par taux (TVA comprise, hors TVA, TVA), les jours
// ouverts sans chiffre dans le bandeau pétrole (chacun avec « Saisir »), puis
// le détail par jour, replié par semaine. D'où elles viennent se lit au pied.
// ─────────────────────────────────────────────────────────────────────────────

const NOMS_TAUX = { 8.1: 'Sur place', 2.6: 'À l\'emporter', 3.8: 'Hébergement' };

export default function EcranVentes({ s, parJour, peutEcrire, couverturePrete, hebergement, onSaisir }) {
  const v = s.ventes || { parTaux: [], jours: { manuel: 0, pos: 0, notes: 0 }, notesTtc: 0, manquants: [] };
  // Jours de caisse : la caisse reliée et les clôtures de la caisse native.
  const joursCaisse = (v.jours.pos || 0) + (v.jours.caisse || 0);
  const [ouvertes, setOuvertes] = React.useState(() => new Set());
  const basculer = (cle) => setOuvertes((o) => {
    const n = new Set(o);
    if (n.has(cle)) n.delete(cle); else n.add(cle);
    return n;
  });

  const semaines = React.useMemo(() => {
    const parSemaine = new Map();
    parJour.filter(j => j.source || j.avecNotes).forEach((j) => {
      const lundi = zurichLundi(j.jour);
      if (!parSemaine.has(lundi)) parSemaine.set(lundi, { lundi, jours: [], ttc: 0 });
      const x = parSemaine.get(lundi);
      x.jours.push(j);
      x.ttc += j.ttc;
    });
    return [...parSemaine.values()].sort((a, b) => b.lundi.localeCompare(a.lundi))
      .map(x => ({ ...x, jours: x.jours.sort((a, b) => b.jour.localeCompare(a.jour)) }));
  }, [parJour]);

  const cellule = (v) => <td className="num"><Montant v={v} /></td>;
  return (
    <div className="pile">
      {v.ttc == null ? (
        <p className="phrase">Aucune vente pour cette période. Vous pouvez saisir le chiffre du jour ou connecter votre caisse.</p>
      ) : (
        <div className="tableau">
          <table data-ventes-taux="">
            <thead>
              <tr><th>Taux</th><th className="num">TVA comprise</th><th className="num">Hors TVA</th><th className="num">TVA</th></tr>
            </thead>
            <tbody>
              {v.parTaux.map(l => (
                <tr key={l.taux}>
                  <td><span>{NOMS_TAUX[l.taux] || 'Autre taux'}</span> <span style={{ color: 'var(--text2)' }}>{tauxTexte(l.taux)}</span></td>
                  {cellule(l.ttc)}{cellule(l.ht)}{cellule(l.tva)}
                </tr>
              ))}
              <tr className="total"><td>Total</td>{cellule(v.ttc)}{cellule(v.ht)}{cellule(v.tva)}</tr>
            </tbody>
          </table>
        </div>
      )}

      {couverturePrete && v.manquants.length > 0 && (
        <div style={{ paddingTop: 24 }}>
          <BandeauGestes
            titre="Jours sans chiffre d'affaires"
            data-jours-manquants=""
            lignes={v.manquants.slice().reverse().map(j => ({ id: j, titre: jourCourt(j), geste: peutEcrire ? 'Saisir' : null, onClick: peutEcrire ? () => onSaisir(j) : null }))}
          />
        </div>
      )}

      {semaines.length > 0 && (
        <GroupeListe titre="Par jour" data-ventes-jours="">
          {semaines.map((sem) => {
            const ouverte = ouvertes.has(sem.lundi);
            const Chevron = ouverte ? ChevronDown : ChevronRight;
            return (
              <React.Fragment key={sem.lundi}>
                <Rangee
                  avant={<Chevron size={18} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />}
                  titre={<><span>Semaine du</span> <span>{dateLongue(sem.lundi, { sansAnnee: true })}</span></>}
                  droite={<Chf v={sem.ttc} />}
                  onClick={() => basculer(sem.lundi)} aria-expanded={ouverte}
                />
                {ouverte && sem.jours.map(j => (
                  <div key={j.jour} className="rangee compta-sous">
                    <span className="rangee-corps">{jourCourt(j.jour)}</span>
                    <span className="rangee-droite"><Chf v={j.ttc} /> <span className="rangee-detail">{j.source === 'manuel' ? 'saisi' : (j.source === 'pos' || j.source === 'caisse') ? 'caisse' : 'notes de séjour'}</span></span>
                  </div>
                ))}
              </React.Fragment>
            );
          })}
        </GroupeListe>
      )}

      <Precisions>
        <p>
          <span>Saisi à la main</span> <span>{v.jours.manuel}</span> <span>{pluriel(v.jours.manuel, 'jour,', 'jours,')}</span>{' '}
          <span>caisse</span> <span>{joursCaisse}</span> <span>{pluriel(joursCaisse, 'jour', 'jours')}</span>
          {(hebergement || v.notesTtc) ? <>, <span>notes de séjour</span> <span>CHF</span> <span>{chf(v.notesTtc)}</span></> : null}.
        </p>
        {v.jours.pos > 0 && <p>Ventes de la caisse comptées à 8,1 %, vente à emporter comprise.</p>}
      </Precisions>
    </div>
  );
}
