import { useState } from 'react';
import { st } from '../../../components/ui/Fenetres.jsx';
import { chf, libelleTaux, planTranches } from '../facturation/calculs.js';
import { sf } from '../facturation/ui.jsx';
import { raisonErreurs } from './gestes.js';

// Récapitulatif d'un devis v2 : ce que le moteur calcule, jamais un calcul de
// l'écran. Total, TVA par taux, montants sans TVA, remises, acompte demandé,
// puis ce qui bloque l'enregistrement (TVA à choisir) ou demande un geste
// (taux d'une autre période). Rendu dans la colonne de droite à l'ordinateur,
// et dans la barre du bas qui se déplie au téléphone et à la tablette.

const s = {
  titre: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  total: { display: 'flex', flexDirection: 'column', gap: 2 },
  libelleTotal: { fontSize: 'var(--t2)', color: 'var(--text3)' },
  chiffreTotal: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t6)', color: 'var(--text)', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' },
  ligne: { ...sf.ligneTotal, fontSize: 'var(--t1)' },
  filet: { borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--rule-soft)', margin: '2px 0' },
  rangee: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  petit: { ...sf.petit, minHeight: 36, padding: '6px 10px', fontSize: 'var(--t1)' },
  nombre: { ...sf.nombre, minHeight: 36, padding: '6px 10px', width: 96, fontSize: 'var(--t1)' },
  boutonSecondaire: { ...st.secondaire, minHeight: 36, padding: '6px 14px', fontSize: 'var(--t1)' },
  croix: { ...sf.suppr, width: 36, height: 36, fontSize: 'var(--t2)' },
};

function Montant({ libelle, valeur, fort = false }) {
  return (
    <div style={fort ? { ...s.ligne, color: 'var(--text)', fontWeight: 'var(--g2)' } : s.ligne}>
      <span style={{ minWidth: 0 }}>{libelle}</span>
      <span style={sf.chiffre} data-no-translate>{chf(valeur)}</span>
    </div>
  );
}

export default function DevisRecap({
  calcul, statutTaux, onRelireTaux, codes, onAppliquerTaux, onMajTaux, remiseGlobale, onRemiseGlobale,
  lectureSeule = false, assujetti = true, acomptePct = 0, totalEnregistre = null,
}) {
  const [code, setCode] = useState('');
  const nbSansTaux = (calcul?.erreurs || []).filter((e) => e.motif === 'tva_a_choisir').length;
  const autresErreurs = (calcul?.erreurs || []).filter((e) => e.motif !== 'tva_a_choisir');
  const acompte = calcul && acomptePct > 0 ? planTranches('acompte_solde', calcul.total, { pct: acomptePct })[0] : null;
  const remise = remiseGlobale || null;

  return (
    <div className="dv-recap" style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <div style={s.titre}>Récapitulatif</div>

      {statutTaux === 'erreur' && (
        <div style={{ ...sf.encart('danger'), display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span>Les taux de TVA ne sont pas lus : le devis n&apos;est pas calculé et ne peut pas être enregistré.</span>
          <span><button type="button" style={s.boutonSecondaire} onClick={onRelireTaux}>Réessayer</button></span>
        </div>
      )}
      {statutTaux === 'chargement' && <p style={{ ...sf.remarque, margin: 0 }}>Lecture des taux de TVA…</p>}
      {!calcul && statutTaux !== 'chargement' && totalEnregistre !== null && (
        <Montant libelle="Total enregistré" valeur={totalEnregistre} fort />
      )}

      {calcul && (
        <>
          <div style={s.total}>
            <span style={s.libelleTotal}>Total TTC, en CHF</span>
            <span style={s.chiffreTotal} data-no-translate>{chf(calcul.total)}</span>
          </div>

          {(calcul.remiseLignes !== 0 || calcul.offerts !== 0) && (
            <Montant libelle="Remises et offerts sur les lignes" valeur={calcul.remiseLignes + calcul.offerts} />
          )}
          {calcul.remiseGlobale !== 0 && (
            <Montant libelle={remise?.libelle?.trim() || 'Remise globale'} valeur={calcul.remiseGlobale} />
          )}

          {assujetti ? (
            <>
              {calcul.parTaux.map((g) => (
                <div key={g.taux} style={s.ligne}>
                  <span style={{ minWidth: 0 }}>
                    dont TVA <span data-no-translate>{libelleTaux(g.taux)}</span> sur <span data-no-translate>{chf(g.base)}</span>
                  </span>
                  <span style={sf.chiffre} data-no-translate>{chf(g.tva)}</span>
                </div>
              ))}
              {calcul.exclu !== 0 && <Montant libelle="Exclu du champ de la TVA" valeur={calcul.exclu} />}
              {calcul.exonere !== 0 && <Montant libelle="Exonéré de TVA" valeur={calcul.exonere} />}
              {calcul.horsTva !== 0 && <Montant libelle="Hors TVA" valeur={calcul.horsTva} />}
              {calcul.tvaAChoisir !== 0 && <Montant libelle="TVA à choisir" valeur={calcul.tvaAChoisir} />}
            </>
          ) : (
            <div style={s.ligne}><span>Non assujetti à la TVA</span></div>
          )}
          {calcul.taxes !== 0 && <Montant libelle="Taxes" valeur={calcul.taxes} />}
          {calcul.debours !== 0 && <Montant libelle="Débours" valeur={calcul.debours} />}
          {assujetti && calcul.parTaux.length > 0 && nbSansTaux === 0 && (
            <>
              <div style={s.filet} />
              <Montant libelle="Total hors TVA" valeur={calcul.totalHt} />
              <Montant libelle="TVA au total" valeur={calcul.tva} />
            </>
          )}
          {acompte && (
            <>
              <div style={s.filet} />
              <div style={s.ligne}>
                <span>Acompte demandé, <span data-no-translate>{String(acomptePct).replace('.', ',')} %</span></span>
                <span style={sf.chiffre} data-no-translate>{chf(acompte.montant)}</span>
              </div>
            </>
          )}

          {nbSansTaux > 0 && (
            <div className="dv-alerte" style={{ ...sf.encart('alerte'), display: 'flex', flexDirection: 'column', gap: 8 }} data-alerte="tva">
              <span>
                {nbSansTaux > 1
                  ? <><span data-no-translate>{nbSansTaux}</span> lignes sans taux de TVA : l&apos;enregistrement, le PDF et l&apos;envoi attendent leur taux.</>
                  : <>Une ligne sans taux de TVA : l&apos;enregistrement, le PDF et l&apos;envoi attendent son taux.</>}
              </span>
              {!lectureSeule && codes.length > 0 && (
                <span style={s.rangee}>
                  <select style={{ ...s.petit, flex: '1 1 160px', width: 'auto' }} value={code} onChange={(e) => setCode(e.target.value)} aria-label="Taux à appliquer">
                    <option value="">Choisir un taux</option>
                    {codes.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                  </select>
                  <button type="button" style={s.boutonSecondaire} disabled={!code} onClick={() => onAppliquerTaux(code)}>
                    Appliquer ce taux aux lignes sans taux
                  </button>
                </span>
              )}
            </div>
          )}
          {autresErreurs.length > 0 && <div style={sf.encart('danger')}>{raisonErreurs(autresErreurs)}</div>}
          {!lectureSeule && calcul.ecartsTaux.length > 0 && (
            <div style={{ ...sf.encart('info'), display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span>
                {calcul.ecartsTaux.length > 1
                  ? <><span data-no-translate>{calcul.ecartsTaux.length}</span> lignes portent un taux qui n&apos;est pas celui en vigueur à la date de l&apos;événement.</>
                  : <>Une ligne porte un taux qui n&apos;est pas celui en vigueur à la date de l&apos;événement.</>}
              </span>
              <span><button type="button" style={s.boutonSecondaire} onClick={onMajTaux}>Mettre à jour les taux</button></span>
            </div>
          )}

          {!lectureSeule && (
            remise ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-remise-globale="">
                <div style={s.filet} />
                <span style={st.label}>Remise globale</span>
                <span style={s.rangee}>
                  <select
                    style={{ ...s.petit, width: 76 }} value={remise.type} aria-label="Type de remise globale"
                    onChange={(e) => onRemiseGlobale({ ...remise, type: e.target.value })}
                  >
                    <option value="pct">%</option>
                    <option value="montant">CHF</option>
                  </select>
                  <input
                    style={s.nombre} inputMode="decimal" value={remise.valeur ?? ''} aria-label="Valeur de la remise globale"
                    onChange={(e) => onRemiseGlobale({ ...remise, valeur: e.target.value })}
                  />
                  <button type="button" style={s.croix} onClick={() => onRemiseGlobale(null)} aria-label="Retirer la remise globale" title="Retirer la remise globale">×</button>
                </span>
                <input
                  style={{ ...s.petit, width: '100%' }} value={remise.libelle || ''} placeholder="Libellé, par exemple Remise fidélité"
                  aria-label="Libellé de la remise globale" onChange={(e) => onRemiseGlobale({ ...remise, libelle: e.target.value })}
                />
              </div>
            ) : (
              <span>
                <button type="button" style={s.boutonSecondaire} onClick={() => onRemiseGlobale({ type: 'pct', valeur: '', libelle: '' })}>
                  Ajouter une remise globale
                </button>
              </span>
            )
          )}
        </>
      )}
    </div>
  );
}
