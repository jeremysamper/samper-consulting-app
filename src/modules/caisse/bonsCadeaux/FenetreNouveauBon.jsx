import React from 'react';
import { Btn, Input } from '../../../components/ui/index.jsx';
import { Fenetre, fen, st as fst } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { zurichToday } from '../../../utils/zurichTime.js';
import { emettreBonCadeau, vendreBonHorsCaisse } from '../../../services/caisseBonsCadeauxService.js';
import {
  MONTANTS_RAPIDES, VALIDITES, VALIDITE_DEFAUT, dateCH, montantValide, telephoneValide, validiteDepuis,
} from './codeBon.js';
import QrBon from './QrBon.jsx';
import { envoyerSms, imprimerBon, imprimerEtiquetteBon, partagerBon, peutPartagerFichier } from './actionsBon.js';
import { prechargerEtiquetteBon } from './etiquetteBon.js';

// ─────────────────────────────────────────────────────────────────────────────
// Vendre un bon cadeau sur mesure : le montant (raccourcis ou montant libre),
// le nom et le téléphone de la personne, un mot facultatif, la validité. Un
// tap sur le moyen de paiement encaisse et crée le bon (RPC
// caisse_bon_cadeau_emettre) ; l'écran montre alors le QR et le code, prêts à
// imprimer, partager ou envoyer par SMS.
// La vente d'un bon n'est pas une vente de la carte : pas de ticket numéroté,
// pas de TVA. Elle compte dans la clôture du jour, à part.
// Hors caisse : l'argent est déjà encaissé sur la caisse de la maison ; un
// seul bouton crée le bon (RPC bon_cadeau_vendre_hors_caisse), avec le
// numéro du ticket de la maison s'il est noté.
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);

export default function FenetreNouveauBon({ etablissementId, reglages, maison, horsCaisse = false, onClose, onCree }) {
  const [rapide, setRapide] = React.useState(50);
  const [libre, setLibre] = React.useState('');
  const [nom, setNom] = React.useState('');
  const [tel, setTel] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [validite, setValidite] = React.useState(VALIDITE_DEFAUT);
  const [ref, setRef] = React.useState('');
  const [essai, setEssai] = React.useState(false); // les erreurs ne s'affichent qu'après un premier essai
  const [enCours, setEnCours] = React.useState(false);
  const [cree, setCree] = React.useState(null);
  const verrou = React.useRef(false);
  // L'étiquette se construit au geste, sans attente : tout est chargé d'avance.
  React.useEffect(() => { if (cree?.code) prechargerEtiquetteBon(cree.code); }, [cree?.code]);

  const montant = libre !== '' ? montantValide(libre) : rapide;
  const nomOk = nom.trim().length > 0 && nom.trim().length <= 80;
  const telOk = telephoneValide(tel);
  const pret = montant != null && nomOk && telOk && message.length <= 160;
  const aujourdhui = zurichToday();
  const jusquau = validiteDepuis(aujourdhui, validite);
  const moyens = reglages?.moyens_paiement || [];
  const perso = Boolean(reglages?.perso?.moyens_paiement);

  async function encaisser(m) {
    setEssai(true);
    if (!pret || verrou.current) return;
    verrou.current = true;
    setEnCours(true);
    try {
      const commun = {
        etablissementId,
        montant,
        nom: nom.trim(),
        telephone: tel.trim(),
        valableJusquAu: jusquau,
        message: message.trim() || null,
      };
      const { data, error } = horsCaisse
        ? await vendreBonHorsCaisse({ ...commun, refExterne: ref.trim() || null })
        : await emettreBonCadeau({ ...commun, moyen: m.cle, libelle: perso ? m.libelle : null });
      if (error) { notify(error, 'error'); return; }
      setCree(data);
      onCree?.(data);
      notify('Bon cadeau créé', 'success');
    } finally {
      verrou.current = false;
      setEnCours(false);
    }
  }

  if (cree) {
    return (
      <Fenetre id="caisse-bon-cree" titre="Bon cadeau créé" onClose={onClose} largeur={460}
        pied={(
          <>
            <Btn onClick={onClose}>Terminer</Btn>
            <Btn variant="primary" onClick={() => imprimerBon(cree, maison)}>Imprimer le bon</Btn>
          </>
        )}
      >
        <div style={s.carteBon} data-bon-cree={cree.code}>
          <QrBon code={cree.code} taille={156} />
          <div style={s.infosBon}>
            <span style={s.libelle}>Code du bon</span>
            <span style={s.code} data-no-translate>{cree.code}</span>
            <span style={s.montant}><span>{chf(cree.montant_initial)}</span> <span style={s.devise}>CHF</span></span>
            <span style={s.detail}><span>pour</span> <span data-no-translate>{cree.nom}</span></span>
            <span style={s.detail}>{cree.valable_jusqu_au
              ? <><span>Valable jusqu’au</span> <span style={s.num}>{dateCH(cree.valable_jusqu_au)}</span></>
              : <span>Sans limite de validité</span>}</span>
          </div>
        </div>
        <div className="caisse-mots">
          <Btn onClick={() => imprimerEtiquetteBon(cree)}>Imprimer l'étiquette</Btn>
          <Btn onClick={() => envoyerSms(cree, maison)}>Envoyer le code par SMS</Btn>
          {peutPartagerFichier() && <Btn onClick={() => partagerBon(cree, maison)}>Partager le PDF</Btn>}
        </div>
      </Fenetre>
    );
  }

  return (
    <Fenetre id="caisse-bon-nouveau" titre="Nouveau bon cadeau" onClose={onClose} largeur={560}>
      <div style={fen.colonne}>
      <section>
        <h3 style={fen.rubrique}>Montant</h3>
        <div data-tuto="bon-montant" className="caisse-mots" role="group" aria-label="Montant du bon">
          {MONTANTS_RAPIDES.map((m) => (
            <Btn key={m} choisi={libre === '' && rapide === m} onClick={() => { setRapide(m); setLibre(''); }}>
              <span style={s.num}>{m}</span>
            </Btn>
          ))}
        </div>
        <label style={{ ...fst.section, marginTop: 8 }}>
          <span style={fst.label}>Autre montant, en francs</span>
          <Input value={libre} onChange={(e) => setLibre(e.target.value)} placeholder="Par exemple 75" inputMode="decimal" style={s.champ} />
        </label>
        {essai && montant == null && <p style={s.erreur} role="alert">Montant de 0.05 à 5000 francs, au multiple de 5 centimes.</p>}
      </section>

      <section>
        <h3 style={fen.rubrique}>Bénéficiaire</h3>
        <div style={s.champs} data-tuto="bon-nom">
          <label style={fst.section}>
            <span style={fst.label}>Nom et prénom</span>
            <Input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Marie Dupont" autoComplete="off" maxLength={80} style={s.champ} />
            {essai && !nomOk && <span style={s.erreur} role="alert">Indiquez le nom pour continuer.</span>}
          </label>
          <label style={fst.section}>
            <span style={fst.label}>Téléphone</span>
            <Input value={tel} onChange={(e) => setTel(e.target.value)} placeholder="079 123 45 67" type="tel" inputMode="tel" autoComplete="off" style={s.champ} />
            {essai && !telOk && <span style={s.erreur} role="alert">Vérifiez le numéro de téléphone.</span>}
          </label>
        </div>
        <p style={{ ...s.aide, margin: '6px 0 14px' }}>Le téléphone permet de retrouver le bon s’il est perdu. Il n’est pas imprimé.</p>
        <label style={fst.section}>
          <span style={fst.label}>Mot sur le bon, facultatif</span>
          <Input value={message} onChange={(e) => setMessage(e.target.value.slice(0, 160))} placeholder="Joyeux anniversaire" style={s.champ} />
        </label>
      </section>

      <section>
        <h3 style={fen.rubrique}>Validité</h3>
        <div className="caisse-mots" role="group" aria-label="Validité du bon">
          {VALIDITES.map((v) => (
            <Btn key={v.id} choisi={validite === v.id} onClick={() => setValidite(v.id)}>{v.label}</Btn>
          ))}
        </div>
        <p style={s.aide}>{jusquau
          ? <><span>Valable jusqu’au</span> <span style={s.num}>{dateCH(jusquau)}</span><span>.</span></>
          : <span>Le bon ne périme pas.</span>}</p>
      </section>

      {horsCaisse ? (
        <section data-bon-hors-caisse="">
          <h3 style={fen.rubrique}>Encaissement</h3>
          <p style={{ ...s.aide, marginBottom: 12 }}>
            {montant != null
              ? <><span>Encaissez</span> <span style={s.num}>{chf(montant)}</span> <span>CHF sur votre caisse, puis touchez le bouton pour créer le bon.</span></>
              : <span>Choisissez d’abord le montant.</span>}
          </p>
          <label style={fst.section}>
            <span style={fst.label}>Numéro du ticket de votre caisse, si vous l’avez</span>
            <Input value={ref} onChange={(e) => setRef(e.target.value.slice(0, 40))} placeholder="Par exemple 10452" autoComplete="off" style={s.champ} />
          </label>
          <Btn variant="primary" data-tuto="bon-encaisser" disabled={enCours} onClick={() => encaisser(null)} style={{ width: '100%', minHeight: 52, marginTop: 14, justifyContent: 'center' }}>Encaissé sur la caisse de votre établissement</Btn>
        </section>
      ) : (
      <section data-bon-moyens="">
        <h3 style={fen.rubrique}>Encaisser</h3>
        <p style={{ ...s.aide, marginBottom: 12 }}>
          {montant != null
            ? <><span>Le bon de</span> <span style={s.num}>{chf(montant)}</span> <span>CHF est créé dès que vous touchez le moyen de paiement.</span></>
            : <span>Choisissez d’abord le montant.</span>}
        </p>
        <div className="touches touches--libres">
          {moyens.map((m, i) => (
            <Btn key={m.cle + i} variant={i === 0 ? 'primary' : 'ghost'} disabled={enCours} onClick={() => encaisser(m)}>
              {perso ? <span data-no-translate>{m.libelle}</span> : m.libelle}
            </Btn>
          ))}
        </div>
      </section>
      )}
      </div>
    </Fenetre>
  );
}

const s = {
  champs: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '14px 18px' },
  champ: { width: '100%', boxSizing: 'border-box' },
  aide: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
  erreur: { margin: '6px 0 0', fontSize: 'var(--t2)', color: 'var(--danger-text)', lineHeight: 1.45 },
  num: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)' },
  carteBon: { display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' },
  infosBon: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 160px' },
  libelle: { fontSize: 'var(--t1)', color: 'var(--text3)' },
  code: { fontFamily: 'var(--font-num)', fontSize: 'var(--t5)', letterSpacing: '0.06em', color: 'var(--text)' },
  montant: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t4)', color: 'var(--text)', marginTop: 6 },
  devise: { fontSize: 'var(--t2)', color: 'var(--text2)' },
  detail: { fontSize: 'var(--t2)', color: 'var(--text2)' },
};
