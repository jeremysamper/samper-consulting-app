import { useState } from 'react';
import { SegmentedTabs } from '../../../components/ui/index.jsx';
import { st } from '../../../components/ui/Fenetres.jsx';
import { chf, libelleTaux, planTranches } from '../facturation/calculs.js';
import { sf } from '../facturation/ui.jsx';
import { raisonErreurs } from './gestes.js';
import { ETATS_OPTION } from './variantes.js';

// Récapitulatif d'un devis v2 : ce que le moteur calcule, jamais un calcul de
// l'écran. Total, TVA par taux, montants sans TVA, remises, acompte demandé,
// puis ce qui bloque l'enregistrement (TVA à choisir) ou demande un geste
// (taux d'une autre période). Rendu dans la colonne de droite à l'ordinateur,
// et dans la barre du bas qui se déplie au téléphone et à la tablette.
//
// Lot 5 : le total est celui de la variante affichée ; avec deux variantes ou
// plus, le total de chacune suit, avec une phrase qui dit laquelle compte (la
// première jusqu'à l'acceptation, puis la retenue). Les options de la variante
// affichée sont listées avec leur montant et leur état, qui se change d'un
// toucher ; seules les retenues comptent.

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
  sousTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  option: { display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 0', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)' },
  optionTete: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, fontSize: 'var(--t1)', color: 'var(--text)' },
  variante: { ...sf.ligneTotal, fontSize: 'var(--t1)', alignItems: 'baseline' },
};

const ETAT_LU = { proposee: 'proposée', retenue: 'retenue', refusee: 'refusée' };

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
  varianteAffichee = null, varianteComptee = null, accepte = false, onEtatOption = null,
}) {
  const variantes = calcul?.variantes || [];
  const plusieurs = variantes.length > 1;
  const nomAffichee = variantes.find((v) => v.id === varianteAffichee)?.nom || '';
  const nomComptee = variantes.find((v) => v.id === varianteComptee)?.nom || '';
  const options = calcul?.options || [];
  const [code, setCode] = useState('');
  const nbSansTaux = (calcul?.erreurs || []).filter((e) => e.motif === 'tva_a_choisir').length;
  const autresErreurs = (calcul?.erreurs || []).filter((e) => e.motif !== 'tva_a_choisir');
  const acompte = calcul && acomptePct > 0 ? planTranches('acompte_solde', calcul.total, { pct: acomptePct })[0] : null;
  const remise = remiseGlobale || null;
  // Prix hors taxes (lot 6) : montants des lignes HT, TVA ajoutée par taux sur
  // sa base HT ; le total reste le TTC dû.
  const ht = calcul?.prixMode === 'ht';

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
            {plusieurs && <span style={s.libelleTotal}>Variante affichée : {nomAffichee || 'sans nom'}</span>}
          </div>
          {ht && <p style={{ ...sf.remarque, margin: 0 }} data-recap-ht="">Prix hors taxes : les montants des lignes sont HT, la TVA s&apos;ajoute taux par taux.</p>}

          {plusieurs && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-recap-variantes="">
              {variantes.map((v) => (
                <div key={v.id} style={v.id === varianteAffichee ? { ...s.variante, color: 'var(--text)' } : s.variante}>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{v.nom || 'Variante sans nom'}</span>
                  <span style={sf.chiffre} data-no-translate>{chf(v.total)}</span>
                </div>
              ))}
              <p style={{ ...sf.remarque, margin: 0 }}>
                {accepte
                  ? <>Variante retenue : {nomComptee || 'sans nom'}. Son total est celui du devis.</>
                  : <>Jusqu&apos;à l&apos;acceptation, le total enregistré est celui de la première variante.</>}
              </p>
            </div>
          )}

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
                    {ht
                      ? <>TVA <span data-no-translate>{libelleTaux(g.taux)}</span> sur <span data-no-translate>{chf(g.ht)}</span> HT</>
                      : <>dont TVA <span data-no-translate>{libelleTaux(g.taux)}</span> sur <span data-no-translate>{chf(g.base)}</span></>}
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

          {options.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-recap-options="">
              <div style={s.filet} />
              <span style={s.sousTitre}>Options</span>
              {options.map((o) => (
                <div key={o.ligneId} style={s.option} data-option-recap={o.ligneId}>
                  <span style={s.optionTete}>
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{o.libelle || 'Option sans désignation'}</span>
                    <span style={sf.chiffre} data-no-translate>{chf(o.montant)}{ht ? ' HT' : ''}</span>
                  </span>
                  {lectureSeule || !onEtatOption ? (
                    <span style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>Option {ETAT_LU[o.etat] || 'proposée'}</span>
                  ) : (
                    <SegmentedTabs
                      tabs={ETATS_OPTION} active={o.etat} size="sm" deroulant={false} titre={o.libelle || 'Option'}
                      onChange={(e) => onEtatOption(o.ligneId, e)}
                    />
                  )}
                </div>
              ))}
              <p style={{ ...sf.remarque, margin: '4px 0 0' }}>Seules les options retenues comptent dans le total.</p>
            </div>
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
