import React from 'react';
import { Fenetre } from './planningUi.jsx';
import { encadreStyle } from '../../components/ui/index.jsx';
import { ccnt, ccntCell, pls } from './Planning.styles.js';
import { heuresContractuelles } from './gardesPlanning.js';
import { calcHeures } from './soldesHeures.js';
import { pointeEnEntier } from './pointageRegles.js';
import { alertLegacy } from '../../legacy/legacyApi.js';
import { pdfUtils } from '../../services/pdf.js';

// Relevé CCNT (lot E : sorti de Planning.jsx) : la fenêtre « Générer un relevé
// CCNT » et la zone d'impression cachée que lisent l'impression et le PDF.
// Les choix du relevé restent au parent : la zone les relit tant qu'une
// personne est choisie.
export default function ReleveCcnt({
  ccntEmployeeId, ccntMonth, demoData, equipe, etabId, etablissement, planning, releveCcntPret,
  setCcntEmployeeId, setCcntMonth, setShowCCNTModal, showCCNTModal
}) {
  // Report du mois précédent et compteurs saisis à la main : lus par le seul
  // relevé, toujours monté (lot E : descendus de Planning.jsx, même durée de vie).
  const [ccntSoldePrec, setCcntSoldePrec] = React.useState(0); // solde d'heures supp reporté du mois précédent
  const [ccntVacances, setCcntVacances] = React.useState({ solde: 0, pris: 0 });
  const [ccntJoursRepos, setCcntJoursRepos] = React.useState({ dus: 0, pris: 0 });
  const [ccntJoursFeries, setCcntJoursFeries] = React.useState({ dus: 0, pris: 0 });

  // Paramètres CCNT (durée contractuelle hebdo selon type d'établissement)
  const getHeuresContractuelles = () => heuresContractuelles(etablissement);

  // Calcul du relevé CCNT pour un employé sur un mois donné
  const buildCCNTData = () => {
    if (!ccntEmployeeId) return null;
    const emp = demoData.utilisateurs.find(u => u.id === ccntEmployeeId);
    if (!emp) return null;

    const heuresHebdo = getHeuresContractuelles();
    const heuresParJour = heuresHebdo / 5; // 5 jours ouvrés (42h/5 = 8.4h)

    // Toutes les dates du mois
    const [y, m] = ccntMonth.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const jours = [];
    let totalMois = 0;
    let totalPrev = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dateObj = new Date(dateStr + 'T12:00:00');
      const dayName = dateObj.toLocaleDateString('fr-CH', { weekday: 'short' });
      // Tous les horaires du jour : un service coupé (midi et soir) compte ses
      // deux créneaux. Le premier reste la référence de l'affichage du relevé.
      const shiftsJour = planning
        .filter(s => s.userId === ccntEmployeeId && s.date === dateStr && (s.etablissementId || 'etab-1') === etabId)
        .sort((a, b) => (a.debut || '').localeCompare(b.debut || ''));
      const shift = shiftsJour[0] || null;

      let heuresPrev = 0, heuresReel = 0;
      shiftsJour.forEach(sh => {
        heuresPrev += parseFloat(calcHeures(sh.debut, sh.fin, sh.pause)) || 0;
        // Prédicat unique (lot D) : un pointage à vérifier ne compte pas en réel.
        if (pointeEnEntier(sh)) {
          heuresReel += parseFloat(calcHeures(sh.pointageDebut, sh.pointageFin, sh.pause)) || 0;
        }
      });

      totalPrev += heuresPrev;
      totalMois += heuresReel;

      jours.push({
        date: dateStr,
        jour: d,
        dayName: dayName.charAt(0).toUpperCase() + dayName.slice(1),
        isWeekend: dateObj.getDay() === 0 || dateObj.getDay() === 6,
        shift,
        shifts: shiftsJour,
        heuresPrev,
        heuresReel,
      });
    }

    // Calcul par semaine (pour voir dépassement 42h/sem)
    const semaines = [];
    let currentSemaine = { debut: null, fin: null, heures: 0, depassement: 0 };
    jours.forEach(j => {
      const d = new Date(j.date + 'T12:00:00');
      const dayOfWeek = d.getDay() === 0 ? 7 : d.getDay();
      if (dayOfWeek === 1 || !currentSemaine.debut) {
        if (currentSemaine.debut) semaines.push(currentSemaine);
        currentSemaine = { debut: j.date, fin: j.date, heures: 0, depassement: 0 };
      }
      currentSemaine.fin = j.date;
      currentSemaine.heures += j.heuresReel;
    });
    if (currentSemaine.debut) semaines.push(currentSemaine);
    semaines.forEach(s => {
      s.depassement = Math.max(0, s.heures - heuresHebdo);
    });

    // Solde mensuel d'heures supplémentaires
    const heuresAttendues = semaines.reduce((sum, s) => sum + Math.min(s.heures, heuresHebdo) + s.depassement, 0);
    const soldeHeuresSupp = semaines.reduce((sum, s) => sum + s.depassement, 0);
    const soldeCumule = parseFloat(ccntSoldePrec || 0) + soldeHeuresSupp;

    return {
      emp,
      etab: etablissement,
      mois: ccntMonth,
      moisLabel: new Date(y, m - 1, 1).toLocaleDateString('fr-CH', { month: 'long', year: 'numeric' }),
      heuresHebdo,
      heuresParJour,
      jours,
      semaines,
      totalPrev: totalPrev.toFixed(2),
      totalMois: totalMois.toFixed(2),
      soldeHeuresSupp: soldeHeuresSupp.toFixed(2),
      soldePrec: parseFloat(ccntSoldePrec || 0).toFixed(2),
      soldeCumule: soldeCumule.toFixed(2),
      vacances: ccntVacances,
      joursRepos: ccntJoursRepos,
      joursFeries: ccntJoursFeries,
    };
  };

  const exportCCNT = (action) => {
    const data = buildCCNTData();
    if (!data) { alertLegacy('Sélectionnez un employé.'); return; }
    const filename = `releve-ccnt-${data.emp.nom}-${data.mois}.pdf`;
    const title = `Relevé mensuel CCNT - ${data.emp.prenom} ${data.emp.nom} - ${data.moisLabel}`;
    setTimeout(() => {
      if (action === 'print') pdfUtils?.printElement('ccnt-print', title, { etablissement, orientation: 'portrait', noBrandHeader: true });
      else pdfUtils?.exportElementToPdf('ccnt-print', filename, { etablissement, title, orientation: 'portrait', noBrandHeader: true, fitOnePage: true });
    }, 100);
  };
  return (
    <>
    {/* ═════════ MODALE RELEVÉ CCNT ═════════ */}
    {showCCNTModal && (
      <Fenetre id="planning-ccnt" titre="Générer un relevé CCNT" onClose={() => setShowCCNTModal(false)} largeur={560}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ ...encadreStyle('alerte'), fontSize: 'var(--t1)', lineHeight: 1.5 }}>
              Document conforme aux <strong>articles 15 &amp; 21 CCNT</strong> hôtellerie-restauration suisse. À signer <strong>chaque mois</strong> par le collaborateur et l'employeur, à conserver <strong>5 ans</strong>.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <div>
                <label style={pls.fieldLabel}>Collaborateur</label>
                <select style={pls.fieldInput} value={ccntEmployeeId || ''} onChange={e => setCcntEmployeeId(e.target.value)}>
                  <option value="">Choisir…</option>
                  {equipe.map(u => <option key={u.id} value={u.id} data-no-translate>{u.prenom} {u.nom}</option>)}
                </select>
              </div>
              <div>
                <label style={pls.fieldLabel}>Mois</label>
                <input type="month" style={pls.fieldInput} value={ccntMonth} onChange={e => setCcntMonth(e.target.value)} />
              </div>
            </div>
            <div>
              <label style={pls.fieldLabel}>Solde d'heures supp. reporté du mois précédent (h)</label>
              <input type="number" step="0.25" style={pls.fieldInput} value={ccntSoldePrec} onChange={e => setCcntSoldePrec(parseFloat(e.target.value) || 0)} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={pls.fieldLabel}>Vacances dues (jours)</label>
                <input type="number" step="0.5" style={pls.fieldInput} value={ccntVacances.solde} onChange={e => setCcntVacances({ ...ccntVacances, solde: parseFloat(e.target.value) || 0 })} />
              </div>
              <div>
                <label style={pls.fieldLabel}>Vacances prises ce mois (jours)</label>
                <input type="number" step="0.5" style={pls.fieldInput} value={ccntVacances.pris} onChange={e => setCcntVacances({ ...ccntVacances, pris: parseFloat(e.target.value) || 0 })} />
              </div>
              <div>
                <label style={pls.fieldLabel}>Jours de repos dus</label>
                <input type="number" step="0.5" style={pls.fieldInput} value={ccntJoursRepos.dus} onChange={e => setCcntJoursRepos({ ...ccntJoursRepos, dus: parseFloat(e.target.value) || 0 })} />
              </div>
              <div>
                <label style={pls.fieldLabel}>Jours de repos pris</label>
                <input type="number" step="0.5" style={pls.fieldInput} value={ccntJoursRepos.pris} onChange={e => setCcntJoursRepos({ ...ccntJoursRepos, pris: parseFloat(e.target.value) || 0 })} />
              </div>
              <div>
                <label style={pls.fieldLabel}>Jours fériés dus</label>
                <input type="number" step="0.5" style={pls.fieldInput} value={ccntJoursFeries.dus} onChange={e => setCcntJoursFeries({ ...ccntJoursFeries, dus: parseFloat(e.target.value) || 0 })} />
              </div>
              <div>
                <label style={pls.fieldLabel}>Jours fériés pris</label>
                <input type="number" step="0.5" style={pls.fieldInput} value={ccntJoursFeries.pris} onChange={e => setCcntJoursFeries({ ...ccntJoursFeries, pris: parseFloat(e.target.value) || 0 })} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}>
              <button style={pls.exportBtn} onClick={() => setShowCCNTModal(false)}>Annuler</button>
              <button style={releveCcntPret ? pls.exportBtn : { ...pls.exportBtn, opacity: 0.5 }} onClick={() => exportCCNT('print')} disabled={!releveCcntPret}>Imprimer</button>
              <button style={releveCcntPret ? pls.addBtn : { ...pls.addBtn, opacity: 0.5 }} onClick={() => exportCCNT('pdf')} disabled={!releveCcntPret}>Exporter en PDF</button>
            </div>
          </div>
      </Fenetre>
    )}

    {/* ═════════ ZONE D'IMPRESSION CCNT (cachée, utilisée par PDFUtils) ═════════ */}
    {(() => {
      const data = buildCCNTData();
      if (!data) return null;
      return (
        <div id="ccnt-print" style={ccnt.page}>
          {/* Bloc 1 : identité */}
          <div style={ccnt.bloc}>
            <div style={ccnt.titreDoc}>Contrôle de la durée du travail</div>
            <div style={ccnt.sousTitreDoc}>
              Conformément aux articles 15 &amp; 21 CCNT hôtellerie-restauration suisse
            </div>
            <div style={ccnt.identiteGrille}>
              <div><span style={ccnt.etiquette}>Établissement</span> {data.etab?.nom || '-'}</div>
              <div><span style={ccnt.etiquette}>Adresse</span> {data.etab?.adresse || '-'}</div>
              <div><span style={ccnt.etiquette}>Collaborateur</span> <span data-no-translate>{data.emp.prenom} {data.emp.nom}</span></div>
              <div><span style={ccnt.etiquette}>Fonction</span> {data.emp.poste || demoData.roles[data.emp.role]?.label || '-'}</div>
              <div><span style={ccnt.etiquette}>Mois</span> {data.moisLabel}</div>
              <div><span style={ccnt.etiquette}>Durée hebdomadaire contractuelle</span> {data.heuresHebdo} h</div>
            </div>
          </div>

          {/* Bloc 2 : tableau journalier */}
          <table style={ccnt.table}>
            <thead>
              <tr>
                <th style={ccnt.th}>Date</th>
                <th style={ccnt.th}>Jour</th>
                <th style={ccnt.th}>Arrivée</th>
                <th style={ccnt.th}>Départ</th>
                <th style={ccnt.th}>Pause (min)</th>
                <th style={ccnt.th}>Heures prévues</th>
                <th style={ccnt.th}>Heures effectives</th>
                <th style={ccnt.th}>Observations</th>
              </tr>
            </thead>
            <tbody>
              {data.jours.map(j => (
                <tr key={j.date} style={j.isWeekend ? ccnt.ligneZebre : ccnt.ligneNormale}>
                  <td style={ccntCell}>{String(j.jour).padStart(2, '0')}</td>
                  <td style={ccntCell}>{j.dayName}</td>
                  <td style={ccntCell}>{(j.shifts || []).map((sh, k) => <div key={k}>{sh.pointageDebut || sh.debut}</div>)}</td>
                  <td style={ccntCell}>{(j.shifts || []).map((sh, k) => <div key={k}>{sh.pointageFin || sh.fin}</div>)}</td>
                  <td style={ccntCell}>{j.shifts && j.shifts.length ? j.shifts.reduce((t, sh) => t + (sh.pause || 0), 0) : ''}</td>
                  <td style={{ ...ccntCell, ...ccnt.valeur }}>{j.heuresPrev ? j.heuresPrev.toFixed(2) : ''}</td>
                  <td style={{ ...ccntCell, ...ccnt.valeur }}>{j.heuresReel ? j.heuresReel.toFixed(2) : ''}</td>
                  <td style={ccntCell}></td>
                </tr>
              ))}
              <tr style={ccnt.ligneTotal}>
                <td style={{ ...ccntCell, ...ccnt.etiquette }} colSpan={5}>Total du mois</td>
                <td style={{ ...ccntCell, ...ccnt.valeur }}>{data.totalPrev} h</td>
                <td style={{ ...ccntCell, ...ccnt.valeur }}>{data.totalMois} h</td>
                <td style={ccntCell}></td>
              </tr>
            </tbody>
          </table>

          {/* Bloc 3 : récapitulatif hebdomadaire (détection dépassement 42h/sem) */}
          <div style={{ ...ccnt.bloc, fontSize: 11 }}>
            <div style={ccnt.titreBloc}>Récapitulatif hebdomadaire</div>
            <table style={ccnt.tableInterne}>
              <thead>
                <tr>
                  <th style={ccnt.th}>Semaine</th>
                  <th style={ccnt.th}>Heures effectives</th>
                  <th style={ccnt.th}>Dépassement {data.heuresHebdo}h</th>
                </tr>
              </thead>
              <tbody>
                {data.semaines.map((s, i) => (
                  <tr key={i} style={i % 2 ? ccnt.ligneZebre : ccnt.ligneNormale}>
                    <td style={ccntCell}>Du {s.debut} au {s.fin}</td>
                    <td style={{ ...ccntCell, ...ccnt.valeur }}>{s.heures.toFixed(2)} h</td>
                    <td style={{ ...ccntCell, ...(s.depassement > 0 ? ccnt.depassement : ccnt.valeur) }}>{s.depassement > 0 ? '+' + s.depassement.toFixed(2) + ' h' : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Bloc 4 : soldes */}
          <div style={{ ...ccnt.bloc, fontSize: 11 }}>
            <div style={ccnt.titreBloc}>Communication mensuelle des soldes (art. 15 ch. 5 CCNT)</div>
            <table style={ccnt.tableInterne}>
              <tbody>
                <tr>
                  <td style={{ ...ccntCell, width: '50%' }}>Solde d'heures supp. reporté du mois précédent</td>
                  <td style={{ ...ccntCell, ...ccnt.valeur }}>{data.soldePrec} h</td>
                </tr>
                <tr style={ccnt.ligneZebre}>
                  <td style={ccntCell}>Heures supplémentaires effectuées ce mois</td>
                  <td style={{ ...ccntCell, ...ccnt.valeur }}>+{data.soldeHeuresSupp} h</td>
                </tr>
                <tr style={ccnt.ligneTotal}>
                  <td style={{ ...ccntCell, ...ccnt.etiquette }}>Solde cumulé à fin {data.moisLabel}</td>
                  <td style={{ ...ccntCell, ...ccnt.valeur }}>{data.soldeCumule} h</td>
                </tr>
                <tr><td style={ccntCell}>Vacances : solde dû</td><td style={{ ...ccntCell, ...ccnt.valeur }}>{data.vacances.solde} j</td></tr>
                <tr style={ccnt.ligneZebre}><td style={ccntCell}>Vacances : prises ce mois</td><td style={{ ...ccntCell, ...ccnt.valeur }}>{data.vacances.pris} j</td></tr>
                <tr><td style={ccntCell}>Jours de repos dus / pris</td><td style={{ ...ccntCell, ...ccnt.valeur }}>{data.joursRepos.dus} j / {data.joursRepos.pris} j</td></tr>
                <tr style={ccnt.ligneZebre}><td style={ccntCell}>Jours fériés dus / pris</td><td style={{ ...ccntCell, ...ccnt.valeur }}>{data.joursFeries.dus} j / {data.joursFeries.pris} j</td></tr>
              </tbody>
            </table>
          </div>

          {/* Bloc 5 : zone signatures */}
          <div style={ccnt.bloc}>
            <div style={ccnt.titreBloc}>Attestation et signatures</div>
            <div style={{ marginBottom: 10, fontSize: 11, lineHeight: 1.5 }}>
              Le/la soussigné(e) atteste avoir pris connaissance du présent décompte et confirme l'exactitude des heures enregistrées ci-dessus. Conformément à l'art. 21 ch. 4 CCNT, à défaut de signature mensuelle, les enregistrements personnels du collaborateur feront foi.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginTop: 14 }}>
              <div>
                <div style={ccnt.signatureLigne}></div>
                <div style={{ ...ccnt.etiquette, marginTop: 5 }}>Signature du collaborateur</div>
                <div style={{ fontSize: 11, marginTop: 8 }}>Date : _____________________</div>
              </div>
              <div>
                <div style={ccnt.signatureLigne}></div>
                <div style={{ ...ccnt.etiquette, marginTop: 5 }}>Signature et timbre de l'employeur</div>
                <div style={{ fontSize: 11, marginTop: 8 }}>Date : _____________________</div>
              </div>
            </div>
          </div>

          <div style={ccnt.mentionLegale}>
            Document à conserver 5 ans minimum (art. 73 OLT 1, art. 21 CCNT)
          </div>
        </div>
      );
    })()}
    </>
  );
}
