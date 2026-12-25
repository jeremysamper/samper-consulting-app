import React from 'react';
import { Gift, HandCoins, Plus, Wallet } from 'lucide-react';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { Btn, CarteRepere, Rangee, SegmentedTabs } from '../../../components/ui/index.jsx';
import { Fenetre } from '../../../components/ui/Fenetres.jsx';
import SearchToggle from '../../../components/ui/SearchToggle.jsx';
import { notify } from '../../../components/toast/index.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { zurichAjouterJours, zurichToday } from '../../../utils/zurichTime.js';
import { listBonsCadeaux, listMouvementsDepuis, trouverBonCadeau } from '../../../services/caisseBonsCadeauxService.js';
import { coordonneesMaison } from '../documentsCaisse.js';
import { bilanDuMois, dateCH, enCirculation, etatBon } from './codeBon.js';
import FenetreNouveauBon from './FenetreNouveauBon.jsx';
import FicheBonCadeau, { PastilleEtat } from './FicheBonCadeau.jsx';
import LecteurBon from './LecteurBon.jsx';
import RegistreBons from './RegistreBons.jsx';
import '../caisse.css';

// ─────────────────────────────────────────────────────────────────────────────
// Bons cadeaux (caisse) : vendre un bon sur mesure, le retrouver par le nom, le
// téléphone ou le code (ou en lisant son QR), suivre ce qui reste à honorer.
// Les repères disent ce qui est en circulation (la somme des soldes : ce que
// la maison doit encore en repas), et ce qui s'est vendu et dépensé ce mois.
// Le paiement par bon se fait à l'encaissement d'un ticket (Encaissement.jsx).
// Hors mode test : l'écran ne montre que de vrais bons.
// Hors caisse (module Bons cadeaux d'une maison qui encaisse sur sa propre
// caisse) : la vente se note après l'encaissement sur la caisse de la maison,
// un bon se débite depuis sa fiche avec le numéro du ticket, et le registre
// du mois sert à la fiduciaire (consultant et patron, comme la base).
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const VUES = [
  { id: 'bons', label: 'Liste des bons' },
  { id: 'registre', label: 'Registre du mois' },
];
const FILTRES = [
  { id: 'actifs', label: 'Actifs' },
  { id: 'epuises', label: 'Épuisés' },
  { id: 'annules', label: 'Annulés' },
  { id: 'tous', label: 'Tous' },
];

// codeAOuvrir : un bon ouvert depuis son QR (Caisse.jsx) ; sa fiche s'ouvre une fois.
// horsCaisse : maison sans Caisse Jouanet (module Bons cadeaux). peutVendre :
// faux pour un compte sans droit caisse dans une maison qui a la Caisse.
export default function BonsCadeaux({
  etablissement, reglages, role, horsCaisse = false, peutVendre = true, codeAOuvrir = null, onCodeOuvert, onRetour,
}) {
  const etabId = etablissement?.id;
  const maison = React.useMemo(() => coordonneesMaison(etablissement, reglages), [etablissement, reglages]);
  const peutGerer = ['consultant', 'patron'].includes(role);
  const [bons, setBons] = React.useState(null);
  const [mouvements, setMouvements] = React.useState([]);
  const [erreur, setErreur] = React.useState(null);
  const [filtre, setFiltre] = React.useState('actifs');
  const [recherche, setRecherche] = React.useState('');
  const [nouveau, setNouveau] = React.useState(false);
  const [lecture, setLecture] = React.useState(false);
  const [recherchant, setRecherchant] = React.useState(false);
  const [fiche, setFiche] = React.useState(null);
  const [vue, setVue] = React.useState('bons');
  const aujourdhui = zurichToday();
  const mois = aujourdhui.slice(0, 7);

  const charger = React.useCallback(async () => {
    if (!etabId) return;
    const depuis = `${zurichAjouterJours(`${mois}-01`, -2)}T00:00:00Z`;
    const [b, m] = await Promise.all([listBonsCadeaux(etabId), listMouvementsDepuis(etabId, depuis)]);
    if (b.error) { setErreur(b.error); return; }
    setErreur(null);
    setBons(b.data);
    setMouvements(m.data || []);
  }, [etabId, mois]);
  React.useEffect(() => { charger(); }, [charger]);

  const circulation = enCirculation(bons);
  const bilan = bilanDuMois(mouvements, mois);
  const match = makeSearchMatcher(recherche);
  const visibles = (bons || []).filter((b) => {
    const e = etatBon(b, aujourdhui);
    if (filtre === 'actifs' && !(e === 'actif' || e === 'echu')) return false;
    if (filtre === 'epuises' && e !== 'epuise') return false;
    if (filtre === 'annules' && e !== 'annule') return false;
    // Le téléphone se cherche aussi sans ses espaces.
    return match(b.nom, b.code, b.code.replace('-', ''), b.telephone, String(b.telephone).replace(/\s/g, ''), b.message);
  });

  async function codeLu(code) {
    setRecherchant(true);
    try {
      const { data, error } = await trouverBonCadeau(etabId, code);
      if (error) { notify(error, 'error'); return; }
      if (!data) { notify(`Nous n’avons trouvé aucun bon ${code} dans cet établissement.`, 'warning'); return; }
      setLecture(false);
      setFiche(data);
    } finally {
      setRecherchant(false);
    }
  }

  const codeLuRef = React.useRef(codeLu);
  codeLuRef.current = codeLu;
  const onCodeOuvertRef = React.useRef(onCodeOuvert);
  onCodeOuvertRef.current = onCodeOuvert;
  React.useEffect(() => {
    if (!codeAOuvrir || !etabId) return;
    onCodeOuvertRef.current?.();
    codeLuRef.current(codeAOuvrir);
  }, [codeAOuvrir, etabId]);

  function bonChange(b) {
    setBons((liste) => (liste || []).map((x) => (x.id === b.id ? b : x)));
    charger();
  }

  return (
    <EcranTache
      titre="Bons cadeaux"
      etat={horsCaisse
        ? "Vente, débit et solde des bons"
        : "Vente et solde des bons"}
      onRetour={onRetour}
      actions={(
        <>
          {peutGerer && <SegmentedTabs tabs={VUES} active={vue} onChange={setVue} size="sm" />}
          <Btn data-tuto="bon-lire" onClick={() => setLecture(true)} style={s.btn44}>Lire un bon</Btn>
          {peutVendre && <Btn variant="primary" data-tuto="bon-nouveau" onClick={() => setNouveau(true)} style={s.btn44}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Nouveau bon cadeau</span></Btn>}
        </>
      )}
    >
      {vue === 'registre' && peutGerer ? (
        <RegistreBons etablissement={etablissement} bons={bons} horsCaisse={horsCaisse} />
      ) : (
      <div className="caisse-ecran" style={s.page} data-bons-cadeaux="">
        {erreur && (
          <div className="bandeau-alerte" role="alert">
            <span>{erreur}</span>
            <Btn onClick={charger}>Réessayer</Btn>
          </div>
        )}

        {bons && bons.length > 0 && (
          <div>
            <CarteRepere
              Icone={Wallet}
              valeur={<span><span>{chf(circulation.montant)}</span> <span style={s.devise}>CHF</span></span>}
              libelle="en circulation"
              detail={<span><span style={s.num}>{circulation.nombre}</span> <span>{circulation.nombre > 1 ? 'bons à honorer' : 'bon à honorer'}</span></span>}
            />
            <CarteRepere
              Icone={Gift}
              valeur={<span><span>{chf(bilan.vendus.montant)}</span> <span style={s.devise}>CHF</span></span>}
              libelle="vendus ce mois"
              detail={<span><span style={s.num}>{bilan.vendus.nombre}</span> <span>{bilan.vendus.nombre > 1 ? 'bons' : 'bon'}</span></span>}
            />
            <CarteRepere
              Icone={HandCoins}
              valeur={<span><span>{chf(bilan.depenses.montant)}</span> <span style={s.devise}>CHF</span></span>}
              libelle="dépensés ce mois"
              detail={horsCaisse ? 'débités sur la caisse de votre établissement' : 'réglés à la caisse par des bons'}
            />
          </div>
        )}

        <section className="groupe">
          <div className="groupe-tete">
            <SegmentedTabs tabs={FILTRES} active={filtre} onChange={setFiltre} size="sm" />
            <SearchToggle value={recherche} onChange={setRecherche} placeholder="Nom, téléphone ou code" />
          </div>
          {bons == null && !erreur && <p style={s.vide}>Lecture des bons.</p>}
          {bons && bons.length === 0 && (
            <p style={s.vide}>{horsCaisse
              ? "Pour votre premier bon, encaissez la vente puis touchez « Nouveau bon cadeau »."
              : "Pour vendre votre premier bon, touchez « Nouveau bon cadeau »."}</p>
          )}
          {bons && bons.length > 0 && visibles.length === 0 && (
            <p style={s.vide}>{match.active ? 'Nous n’avons trouvé aucun bon correspondant à votre recherche.' : 'Aucun bon ne correspond à votre filtre.'}</p>
          )}
          <div className="bandes">
            {visibles.map((b) => {
              const e = etatBon(b, aujourdhui);
              return (
                <Rangee
                  key={b.id}
                  data-bon={b.code}
                  brut
                  titre={b.nom}
                  detail={(
                    <>
                      <span style={s.num} data-no-translate>{b.code}</span>
                      {b.valable_jusqu_au && <><span>, jusqu’au</span> <span style={s.num}>{dateCH(b.valable_jusqu_au)}</span></>}
                    </>
                  )}
                  droite={(
                    <span style={s.droite}>
                      {e !== 'actif' && <PastilleEtat etat={e} />}
                      <span style={s.montant}><span>{chf(b.solde)}</span> <span style={s.devise}>CHF</span></span>
                    </span>
                  )}
                  onClick={() => setFiche(b)}
                />
              );
            })}
          </div>
        </section>
      </div>
      )}

      {nouveau && (
        <FenetreNouveauBon
          etablissementId={etabId}
          reglages={reglages}
          maison={maison}
          horsCaisse={horsCaisse}
          onClose={() => setNouveau(false)}
          onCree={(b) => { setBons((liste) => [b, ...(liste || [])]); charger(); }}
        />
      )}
      {lecture && (
        <Fenetre id="caisse-bon-lire" titre="Lire un bon cadeau" onClose={() => setLecture(false)} largeur={460}>
          <LecteurBon onCode={codeLu} enCours={recherchant} />
        </Fenetre>
      )}
      {fiche && (
        <FicheBonCadeau
          key={fiche.id}
          bon={fiche}
          reglages={reglages}
          maison={maison}
          peutGerer={peutGerer}
          horsCaisse={horsCaisse}
          onClose={() => setFiche(null)}
          onChange={bonChange}
        />
      )}
    </EcranTache>
  );
}

const s = {
  btn44: { minHeight: 44 },
  page: { display: 'flex', flexDirection: 'column', marginTop: 16, minWidth: 0 },
  vide: { margin: '8px 0 16px', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 },
  droite: { display: 'inline-flex', alignItems: 'baseline', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '2px 16px' },
  montant: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t3)' },
  devise: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  num: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)' },
};
