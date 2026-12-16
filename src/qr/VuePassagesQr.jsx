import { useCallback, useEffect, useMemo, useState } from 'react';
import { QrCode, ScanLine } from 'lucide-react';
import { Barres, Btn, CarteRepere, Panneau, ligneStyle } from '../components/ui/index.jsx';
import SegmentedTabs from '../components/ui/SegmentedTabs.jsx';
import { zurichToday } from '../utils/zurichTime.js';
import { PERIODES_CARTE, bornesCarte, pourCent, tranchesCarte } from '../modules/statistiques/carteInteractive.js';
import { PHRASE_PASSAGES, resumePassages } from './liensQr.js';
import { lirePassagesQr, lireQrMaison } from './liensQrService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Statistiques, vue « QR codes » (lot 1b, Q-19) : les passages par les QR
// permanents de la maison, par jour, semaine ou mois, et la part de chaque
// QR. Compteurs anonymes de qr_passages, écrits par qr_resoudre seulement ;
// les essais (?essai), les robots d'aperçu et les aperçus ne comptent pas.
// Mêmes droits que le module : qui ouvre les Statistiques voit cette vue.
// ─────────────────────────────────────────────────────────────────────────────

const sv = {
  page: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  reperes: (colonnes) => ({ display: 'grid', gridTemplateColumns: `repeat(${colonnes}, minmax(0, 1fr))`, gap: 16, minWidth: 0 }),
  carte: { padding: '20px 22px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 },
  titre: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', margin: 0 },
  texte: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5, margin: 0 },
  note: { fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.5, margin: 0 },
  nom: { flex: '1 1 auto', minWidth: 0, fontSize: 'var(--t2)', overflowWrap: 'anywhere' },
  chiffre: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t2)', color: 'var(--text)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 },
  part: { fontSize: 'var(--t1)', color: 'var(--text3)', flexShrink: 0, minWidth: 44, textAlign: 'right' },
};

export default function VuePassagesQr({ etablissement, etroit = false }) {
  const etabId = etablissement?.id || null;
  const [periode, setPeriode] = useState('30');
  const [etat, setEtat] = useState({ statut: 'lecture' });
  const aujourdhui = zurichToday();
  const bornes = useMemo(() => bornesCarte(periode, aujourdhui), [periode, aujourdhui]);

  const lire = useCallback(async () => {
    if (!etabId) return;
    setEtat({ statut: 'lecture' });
    const [qr, passages] = await Promise.all([lireQrMaison(etabId), lirePassagesQr(etabId, bornes.debut, bornes.fin)]);
    if (qr.erreur || passages.erreur) { setEtat({ statut: 'erreur' }); return; }
    setEtat({ statut: 'pret', resume: resumePassages(passages.lignes, qr.liens, bornes, tranchesCarte(bornes)) });
  }, [etabId, bornes]);
  useEffect(() => { lire(); }, [lire]);

  const choixPeriode = (
    <SegmentedTabs tabs={PERIODES_CARTE.map((p) => ({ id: p.id, label: p.label }))} active={periode} onChange={setPeriode} />
  );

  if (etat.statut === 'lecture') {
    return <div style={sv.page} data-stat-qr="lecture">{choixPeriode}<p style={sv.texte}>Lecture en cours</p></div>;
  }
  if (etat.statut === 'erreur') {
    return (
      <div style={sv.page} data-stat-qr="erreur">
        {choixPeriode}
        <Panneau style={sv.carte}>
          <p style={sv.texte}>Les passages par les QR codes n'ont pas pu être lus. Vérifiez la connexion puis réessayez.</p>
          <div><Btn onClick={lire}>Réessayer</Btn></div>
        </Panneau>
      </div>
    );
  }

  const { resume } = etat;
  const valeurs = resume.tranches.map((t) => t.passages);
  const max = Math.max(0, ...valeurs);
  const premier = resume.liens[0];
  return (
    <div style={sv.page} data-stat-qr={resume.total ? 'pret' : 'vide'}>
      {choixPeriode}
      <div style={sv.reperes(etroit ? 1 : 2)}>
        <CarteRepere Icone={ScanLine} valeur={resume.total} libelle="Passages par les QR codes" detail={PHRASE_PASSAGES} />
        {!etroit && premier && resume.total > 0 && (
          <CarteRepere Icone={QrCode} valeur={pourCent(premier.part)} libelle={<>Part du QR <span data-no-translate="">{premier.nom}</span></>} />
        )}
      </div>

      {resume.total === 0 ? (
        <Panneau style={sv.carte}>
          <p style={sv.texte}>Aucun passage par les QR codes sur cette période.</p>
        </Panneau>
      ) : (
        <>
          <Panneau style={sv.carte}>
            <h3 style={sv.titre}>Passages</h3>
            <Barres valeurs={valeurs} libelles={resume.tranches.map((t) => t.libelle)} fort={max > 0 ? valeurs.indexOf(max) : -1} encre="var(--text2)" encreForte="var(--accent)" />
            <p style={sv.texte}>Passages sur la période : <span data-no-translate="">{resume.total}</span></p>
          </Panneau>
          <Panneau style={sv.carte}>
            <h3 style={sv.titre}>Par QR code</h3>
            <div>
              {resume.liens.map((l, i) => (
                <div key={l.id} style={ligneStyle({ serree: true, derniere: i === resume.liens.length - 1 })}>
                  <span style={sv.nom} data-no-translate="">{l.nom}</span>
                  <span style={sv.chiffre} data-no-translate="">{l.passages}</span>
                  <span style={sv.part} data-no-translate="">{pourCent(l.part)}</span>
                </div>
              ))}
            </div>
          </Panneau>
        </>
      )}
      <p style={sv.note}>Les essais depuis les réglages et les aperçus de lien des messageries ne comptent pas.</p>
    </div>
  );
}
