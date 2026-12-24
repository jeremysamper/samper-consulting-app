import React from 'react';
import { Gift, HandCoins, Wallet } from 'lucide-react';
import { Btn, CarteRepere, NavPeriode, Rangee } from '../../../components/ui/index.jsx';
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
    <div className="caisse-ecran" style={s.page} data-registre-bons="">
      {erreur && (
        <div className="bandeau-alerte" role="alert">
          <span>{erreur}</span>
          <Btn onClick={charger}>Réessayer</Btn>
        </div>
      )}

      {registre && (
        <div>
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
            detail={horsCaisse ? 'sur la caisse de votre établissement' : 'réglés par des bons'}
          />
        </div>
      )}

      <section className="groupe">
        <div className="groupe-tete">
          <NavPeriode
            titre={<span data-mois-registre={mois}>{libelleMois(mois)}</span>}
            precedent="Mois précédent" suivant="Mois suivant"
            onPrecedent={() => setMois(moisVoisin(mois, -1))} onSuivant={() => setMois(moisVoisin(mois, 1))} peutSuivant={mois < moisCourant}
          />
          <Btn onClick={exporter} disabled={!registre} style={s.btn44}>Exporter en CSV</Btn>
        </div>
        {!registre && !erreur && <p style={s.vide}>Lecture du registre.</p>}
        {registre && lignes.length === 0 && <p style={s.vide}>Vous n’avez aucun mouvement de bon ce mois-là.</p>}
        <div className="bandes">
          {lignes.map((m) => {
            const bon = bonsParId.get(m.bon_id);
            const montant = effet(m) / 100;
            return (
              <Rangee
                key={m.id}
                data-ligne-registre={m.genre}
                titre={<><span>{libelleMouvement(m)}</span>{bon && <><span>,</span> <span data-no-translate>{bon.nom}</span></>}</>}
                detail={(
                  <>
                    <span style={s.num}>{dateCH(m.jour)}</span>
                    {bon && <>{', '}<span style={s.num} data-no-translate>{bon.code}</span></>}
                    {m.ref_externe && <>{', '}<span>ticket n°</span> <span style={s.num} data-no-translate>{m.ref_externe}</span></>}
                  </>
                )}
                droite={<span style={s.num}>{montant > 0 ? '+' : ''}{chf(montant)}</span>}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}

const s = {
  btn44: { minHeight: 44 },
  page: { display: 'flex', flexDirection: 'column', marginTop: 16, minWidth: 0 },
  vide: { margin: '8px 0 16px', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 },
  devise: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  num: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)' },
};
