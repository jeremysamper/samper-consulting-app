import React from 'react';
import { ChevronLeft, ChevronRight, Gift, HandCoins, Wallet } from 'lucide-react';
import { Btn, CarteRepere, Panneau, ligneStyle } from '../../../components/ui/index.jsx';
import { zurichToday } from '../../../utils/zurichTime.js';
import { listMouvementsRapport } from '../../../services/caisseBonsCadeauxService.js';
import { telechargerFichier } from '../../inventaire/exportXlsxInventaire.js';
import { dateCH, libelleMouvement } from './codeBon.js';
import { csvRegistre, effet, finDuMois, libelleMois, moisVoisin, registreDuMois } from './registreBons.js';

// ─────────────────────────────────────────────────────────────────────────────
// Registre des bons d'un mois, pour la direction et la fiduciaire : ce qui
// était en circulation au début et à la fin (la dette de la maison), les bons
// vendus, débités et remboursés, chaque mouvement avec la référence du ticket
// de la caisse de la maison, et l'export CSV du mois. Un mouvement hors caisse
// compte au jour de Zurich de sa date (listMouvementsRapport).
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);

export default function RegistreBons({ etablissement, bons, horsCaisse = false }) {
  const etabId = etablissement?.id;
  const moisCourant = zurichToday().slice(0, 7);
  const [mois, setMois] = React.useState(moisCourant);
  const [mouvements, setMouvements] = React.useState(null);
  const [erreur, setErreur] = React.useState(null);
  const demande = React.useRef(0);

  const charger = React.useCallback(async () => {
    if (!etabId) return;
    const n = demande.current + 1;
    demande.current = n;
    setMouvements(null);
    const { data, error } = await listMouvementsRapport(etabId, finDuMois(mois));
    if (demande.current !== n) return;
    if (error) { setErreur(error); return; }
    setErreur(null);
    setMouvements(data);
  }, [etabId, mois]);
  React.useEffect(() => { charger(); }, [charger]);

  const registre = React.useMemo(() => (mouvements ? registreDuMois(mouvements, mois) : null), [mouvements, mois]);
  const bonsParId = React.useMemo(() => new Map((bons || []).map((b) => [b.id, b])), [bons]);
  const lignes = registre ? [...registre.lignes].reverse() : [];

  function exporter() {
    if (!registre) return;
    telechargerFichier(new TextEncoder().encode(csvRegistre(registre, bonsParId)), `bons-cadeaux_${mois}.csv`, 'text/csv;charset=utf-8');
  }

  return (
    <div style={s.page} data-registre-bons="">
      {erreur && (
        <Panneau style={s.alerte}>
          <span>{erreur}</span>
          <Btn onClick={charger} style={s.btn44}>Réessayer</Btn>
        </Panneau>
      )}

      {registre && (
        <div style={s.reperes}>
          <CarteRepere
            Icone={Wallet}
            valeur={<span><span>{chf(registre.circulationFin)}</span> <span style={s.devise}>CHF</span></span>}
            libelle="en circulation à la fin du mois"
            detail={<span><span>au début :</span> <span style={s.num}>{chf(registre.circulationDebut)}</span> <span>CHF</span></span>}
          />
          <CarteRepere
            Icone={Gift}
            valeur={<span><span>{chf(registre.vendus.montant)}</span> <span style={s.devise}>CHF</span></span>}
            libelle="vendus"
            detail={registre.rembourses.nombre
              ? <span><span style={s.num}>{registre.vendus.nombre}</span> <span>{registre.vendus.nombre > 1 ? 'bons' : 'bon'}, remboursés :</span> <span style={s.num}>{chf(registre.rembourses.montant)}</span> <span>CHF</span></span>
              : <span><span style={s.num}>{registre.vendus.nombre}</span> <span>{registre.vendus.nombre > 1 ? 'bons' : 'bon'}</span></span>}
          />
          <CarteRepere
            Icone={HandCoins}
            valeur={<span><span>{chf(registre.debitesNet)}</span> <span style={s.devise}>CHF</span></span>}
            libelle="débités, net"
            detail={horsCaisse ? 'sur la caisse de la maison' : 'réglés par des bons'}
          />
        </div>
      )}

      <Panneau style={s.panneau}>
        <div style={s.barre}>
          <div style={s.nav}>
            <button type="button" style={s.fleche} onClick={() => setMois(moisVoisin(mois, -1))} aria-label="Mois précédent">
              <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <span style={s.mois} data-mois-registre={mois}>{libelleMois(mois)}</span>
            <button
              type="button"
              style={{ ...s.fleche, ...(mois >= moisCourant ? s.inactif : null) }}
              disabled={mois >= moisCourant}
              onClick={() => setMois(moisVoisin(mois, 1))}
              aria-label="Mois suivant"
            >
              <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <Btn onClick={exporter} disabled={!registre} style={s.btn44}>Exporter en CSV</Btn>
        </div>
        {!registre && !erreur && <p style={s.vide}>Lecture du registre.</p>}
        {registre && lignes.length === 0 && <p style={s.vide}>Aucun mouvement de bon ce mois-là.</p>}
        <div>
          {lignes.map((m, i) => {
            const bon = bonsParId.get(m.bon_id);
            const montant = effet(m) / 100;
            return (
              <div key={m.id} style={{ ...ligneStyle({ derniere: i === lignes.length - 1 }), justifyContent: 'space-between' }} data-ligne-registre={m.genre}>
                <span style={s.ligneTexte}>
                  <span style={s.nom}>
                    <span>{libelleMouvement(m)}</span>
                    {bon && <>{', '}<span data-no-translate>{bon.nom}</span></>}
                  </span>
                  <span style={s.detail}>
                    <span style={s.num}>{dateCH(m.jour)}</span>
                    {bon && <>{', '}<span style={s.num} data-no-translate>{bon.code}</span></>}
                    {m.ref_externe && <>{', '}<span>ticket n°</span> <span style={s.num} data-no-translate>{m.ref_externe}</span></>}
                  </span>
                </span>
                <span style={s.montant}>{montant > 0 ? '+' : ''}{chf(montant)}</span>
              </div>
            );
          })}
        </div>
      </Panneau>
    </div>
  );
}

const s = {
  btn44: { minHeight: 44 },
  page: { display: 'flex', flexDirection: 'column', gap: 24, marginTop: 16, minWidth: 0 },
  reperes: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16 },
  panneau: { padding: '8px 18px 4px', display: 'flex', flexDirection: 'column', minWidth: 0 },
  barre: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '8px 0 10px' },
  nav: { display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 },
  fleche: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0,
    borderRadius: 'var(--r-full)', borderWidth: 0, borderStyle: 'none', background: 'transparent', color: 'var(--text)', cursor: 'pointer',
  },
  inactif: { opacity: 0.3, cursor: 'default' },
  mois: { fontSize: 'var(--t3)', color: 'var(--text)', minWidth: 120, textAlign: 'center' },
  alerte: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', color: 'var(--danger-text)' },
  vide: { margin: '8px 0 16px', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 },
  ligneTexte: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, padding: '6px 0' },
  nom: { fontSize: 'var(--t2)', color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  detail: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  montant: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t2)', flexShrink: 0 },
  devise: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  num: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)' },
};
