import React from 'react';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { zurichAjouterJours, zurichToday } from '../../utils/zurichTime.js';
import { JOURS_RATTRAPAGE, sejoursPourChoix } from '../caisse/noteChambre.js';
import { dateCourte, useChambres, useSejours } from './hotelData.js';

// ─────────────────────────────────────────────────────────────────────────────
// Lot 05 du panel : choisir le séjour qui reçoit un ticket de caisse.
// Ouverte depuis l'encaissement (séjours en maison) ou depuis « Tickets à
// porter » d'Hébergement (avecPartis : aussi les départs des 14 derniers
// jours). N'affiche que le numéro de chambre, le nom de l'hôte et le départ.
// Les séjours ne se lisent que fenêtre ouverte (le parent ne la monte qu'à
// l'ouverture). La fermeture reste possible pendant l'écriture.
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);

export default function ChoixSejour({ etablissementId, montant, avecPartis = false, zIndex = null, onChoisir, onClose }) {
  const [texte, setTexte] = React.useState('');
  const [vise, setVise] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  const montes = React.useRef(true);
  React.useEffect(() => () => { montes.current = false; }, []);

  const aujourdhui = zurichToday();
  const filtres = React.useMemo(() => (avecPartis
    ? [['statut', 'in', ['en_maison', 'parti']], ['depart', 'gte', zurichAjouterJours(aujourdhui, -JOURS_RATTRAPAGE)]]
    : [['statut', 'in', ['en_maison']]]), [avecPartis, aujourdhui]);
  const sej = useSejours(etablissementId, { actif: true, filtres, cle: avecPartis ? `partis-${aujourdhui}` : 'en-maison' });
  const ch = useChambres(etablissementId, { actif: true });

  const liste = React.useMemo(
    () => sejoursPourChoix(sej.rows, ch.rows, texte, { avecPartis, aujourdhui }),
    [sej.rows, ch.rows, texte, avecPartis, aujourdhui],
  );
  const echec = [sej.status, ch.status].some((x) => x === 'error' || x === 'absent');
  const pret = sej.status === 'ready' && ch.status === 'ready';

  async function confirmer() {
    if (!vise || enCours) return;
    setEnCours(true);
    try {
      await onChoisir(vise.sejour, vise.chambre);
    } finally {
      if (montes.current) setEnCours(false);
    }
  }

  return (
    <Fenetre
      id="hotel-choix-sejour"
      titre="Porter sur la note d’une chambre"
      onClose={onClose}
      largeur={480}
      zIndex={zIndex}
      pied={vise ? (
        <>
          <Btn onClick={() => setVise(null)} disabled={enCours} style={{ marginRight: 'auto' }}>Choisir un autre séjour</Btn>
          <Btn variant="primary" onClick={confirmer} disabled={enCours} data-confirmer-chambre="">
            {enCours ? 'Envoi…' : 'Porter sur la note'}
          </Btn>
        </>
      ) : null}
    >
      {!vise && (
        <>
          <ChampRecherche
            value={texte} onChange={setTexte} placeholder="Numéro de chambre ou nom"
            autoFocus={!window.matchMedia?.('(pointer: coarse)').matches} style={{ flex: 'none', maxWidth: 'none' }}
          />
          {echec && <p className="phrase" data-ton="danger" role="alert" style={{ paddingBlock: 0 }}>Nous n’avons pas pu retrouver vos séjours. Réessayez dans un instant.</p>}
          {!echec && !pret && <p className="phrase" style={{ paddingBlock: 0 }}>Chargement…</p>}
          {!echec && pret && liste.length === 0 && (
            <p className="phrase" style={{ paddingBlock: 0 }}>{texte.trim() ? 'Nous n’avons trouvé aucun séjour correspondant à votre recherche.' : 'Vous n’avez pas de séjour en cours dans l’établissement.'}</p>
          )}
          {!echec && pret && liste.length > 0 && (
            <div className="fenetre-bandes" style={s.liste} data-choix-sejours="">
              <div className="bandes">
                {liste.map(({ sejour, chambre }) => (
                  <Rangee
                    key={sejour.id}
                    data-sejour-id={sejour.id}
                    brut
                    titre={sejour.nomHote}
                    detail={(
                      <>
                        <span>{sejour.statut === 'parti' ? 'Parti le' : 'Départ le'}</span>{' '}
                        <span style={s.num} data-no-translate>{dateCourte(sejour.depart)}</span>
                      </>
                    )}
                    droite={<span style={s.chambre}><span>Chambre</span> <span style={s.numero} data-no-translate>{chambre?.numero || '?'}</span></span>}
                    onClick={() => setVise({ sejour, chambre })}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {vise && (
        <div>
          <p style={s.question}>
            <span>Voulez-vous porter</span> <span style={s.num} data-no-translate>{chf(montant)}</span>{' '}
            <span>CHF sur la chambre</span> <span style={s.num} data-no-translate>{vise.chambre?.numero || '?'}</span>{' '}
            <span>?</span>
          </p>
          <p style={s.hote} data-no-translate>{vise.sejour.nomHote}</p>
        </div>
      )}
    </Fenetre>
  );
}
const s = {
  // La liste défile seule : la recherche reste en vue.
  liste: { maxHeight: '50vh', overflowY: 'auto', overflowX: 'hidden', marginInline: -18, paddingInline: 18 },
  num: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)' },
  chambre: { color: 'var(--text2)' },
  numero: { color: 'var(--text)', fontFamily: 'var(--font-num)', fontSize: 'var(--t3)' },
  question: { margin: 0, fontSize: 'var(--t3)', color: 'var(--text)', lineHeight: 1.4 },
  hote: { margin: '4px 0 0', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
};
