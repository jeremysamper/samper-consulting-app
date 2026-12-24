import React from 'react';
import { ChevronDown } from 'lucide-react';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy, confirmLegacy } from '../../legacy/legacyApi.js';
import { useSelection } from '../../hooks/useSelection.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { SelectionToolbar } from '../../components/ui/SelectionToolbar.jsx';
import { Btn, CarteRepere, Etat, Precisions } from '../../components/ui/index.jsx';
import { useLangueAffichee } from '../../components/ui/PetitMot.jsx';
import { jourEtMois } from '../../i18n/enClair.js';
import { Fenetre, st as stF } from '../../components/ui/Fenetres.jsx';
import { fen } from '../../components/ui/fenetreStyles.js';
import { libelleVoir, VisionneusePieces } from './achatsPieces.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import {
  MODES_REGLEMENT, libelleMode, periodesFactures, rangerParPeriode, statutPaiement,
  totauxFactures, trierParEcheance, joursEntre, dateLongue, intervalleLong, lendemainIso,
} from './facturesLogic.js';
import { libelleTaux, montantTvaAEnregistrer, montantTvaDepuisTotaux, tvaAVerifier } from './tvaAchats.js';
import ChampTauxTva from './ChampTauxTva.jsx';
import FenetreExportFiduciaire from './FenetreExportFiduciaire.jsx';
import './inventaire.css';

// ─────────────────────────────────────────────────────────────────────────────
// Écran « Régler les factures » de l'inventaire (demande de Jérémy,
// 07.10.2026 ; tuile de l'accueil du module depuis le 26.10.2026, pour qui a
// le droit de régler).
//
// Les factures du périmètre affiché, rangées par période d'inventaire : la
// période en cours se clôt toute seule au prochain inventaire du périmètre,
// la suivante démarre le lendemain. « Écarts et documents » reprend les
// factures de chaque période, par les mêmes dates.
//
// Le comptable y marque les factures réglées, une par une ou par sélection,
// avec la date, le mode et une note. Ce droit (manage:factures_achat, réglable
// personne par personne dans Rôles & accès) est vérifié en base par un
// déclencheur : le bouton n'apparaît qu'à qui la base laissera écrire.
//
// Mêmes documents que « Écarts et documents » (achats_documents) : seules les
// factures y sont listées, les bons de livraison et de commande ne se paient
// pas. Une facture réglée reste listée même si son type change ensuite.
//
// Depuis le lot LC (29.10.2026) : la fiche dépliée montre le taux et le montant
// de TVA (le taux se corrige avec le droit de régler), le filtre « À vérifier »
// isole les factures dont HT, TTC ou taux manque ou se contredit, et « Export
// fiduciaire » (même droit) sort le CSV, le classeur Excel et le dossier des
// pièces d'une période (FenetreExportFiduciaire.jsx).
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Number(n) || 0).toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const N = ({ children }) => <span data-no-translate="">{children}</span>;
const perimetreDe = (d) => (d.perimetre || '').trim() || 'Général';
const estFacture = (d) => d.typeDocument === 'facture' || !!d.regleLe;

// « 1'234.50 », « 1 234,50 », « 454.5 » : saisie libre du montant.
const lireMontant = (texte) => {
  const t = String(texte ?? '').replace(/[\s'’]/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
};

const FILTRES = [
  { id: 'toutes', label: 'Toutes' },
  { id: 'a_regler', label: 'À régler' },
  { id: 'en_retard', label: 'En retard' },
  { id: 'reglees', label: 'Réglées' },
  { id: 'a_verifier', label: 'À vérifier' },
];

export default function FacturesPanel({
  etabId, perimetreActif, datesInventaires, canRegler, canModifier, achats,
}) {
  const legacySB = dbService.getBridge();
  // Documents partagés avec « Écarts et documents » (useAchatsDocuments, tenu par Inventaire.jsx).
  const {
    docs, tousLesDocs, tableAbsente, loadError, docsRef, majDocs, reload, avecPieces,
  } = achats;
  const aujourdhui = zurichToday();

  // Ouvert sur ce qu'il reste à payer : c'est pour ça qu'on vient ici.
  const [filtre, setFiltre] = React.useState('a_regler');
  const [recherche, setRecherche] = React.useState('');
  // Périodes dépliées ou repliées à la main ; les autres suivent leur défaut.
  const [plis, setPlis] = React.useState({});
  const [ouverte, setOuverte] = React.useState(null); // id de la facture dépliée
  const [apercu, setApercu] = React.useState(null);
  const fermerApercu = React.useCallback(() => setApercu(null), []);
  // { ids, regleLe, regleMode, regleNote, modification } | null
  const [reglement, setReglement] = React.useState(null);
  const fermerReglement = React.useCallback(() => setReglement(null), []);
  // « Export fiduciaire » : la fenêtre porte sa propre entrée d'historique (Fenetre).
  const [exportOuvert, setExportOuvert] = React.useState(false);
  const fermerExport = React.useCallback(() => setExportOuvert(false), []);
  const sel = useSelection();

  // Une sélection ne survit pas à un changement de ce qui est affiché :
  // cocher « tout » doit toujours vouloir dire « tout ce que je vois ».
  React.useEffect(() => { sel.exit(); setOuverte(null); }, [perimetreActif, etabId]);
  React.useEffect(() => { sel.clear(); }, [filtre, recherche]);

  // ── Données ──
  const factures = React.useMemo(
    () => tousLesDocs.filter(d => estFacture(d) && perimetreDe(d) === perimetreActif),
    [docs, perimetreActif],
  );
  // Factures à régler rangées dans les autres périmètres : signalées, pour
  // que le comptable ne croie pas avoir tout vu.
  const autresARegler = React.useMemo(() => {
    const m = new Map();
    tousLesDocs.forEach(d => {
      if (!estFacture(d) || d.regleLe || perimetreDe(d) === perimetreActif) return;
      m.set(perimetreDe(d), (m.get(perimetreDe(d)) || 0) + 1);
    });
    return Array.from(m.entries());
  }, [docs, perimetreActif]);
  const nbBons = React.useMemo(
    () => tousLesDocs.filter(d => !estFacture(d) && perimetreDe(d) === perimetreActif).length,
    [docs, perimetreActif],
  );

  const cleDates = (datesInventaires || []).join('|');
  const periodes = React.useMemo(() => periodesFactures(datesInventaires), [cleDates]);
  const totaux = React.useMemo(() => totauxFactures(factures, aujourdhui), [factures, aujourdhui]);
  const nbAVerifier = React.useMemo(() => factures.filter(tvaAVerifier).length, [factures]);

  const match = makeSearchMatcher(recherche);
  const visible = (f) => {
    const s = statutPaiement(f, aujourdhui);
    if (filtre === 'a_regler' && s === 'reglee') return false;
    if (filtre === 'en_retard' && s !== 'en_retard') return false;
    if (filtre === 'reglees' && s !== 'reglee') return false;
    if (filtre === 'a_verifier' && !tvaAVerifier(f)) return false;
    return match(f.fournisseurNom, f.numero, f.regleNote);
  };
  const facturesVisibles = factures.filter(visible);
  const groupes = rangerParPeriode(facturesVisibles, periodes);
  const groupesTous = rangerParPeriode(factures, periodes);

  // Groupes affichés : la période en cours toujours (c'est là qu'arrivent les
  // nouvelles factures), la dernière période close aussi (celle que l'on
  // boucle), les autres dès qu'elles contiennent une facture.
  const derniereClose = periodes.find(p => !p.ouverte && !p.anterieures);
  const blocs = [
    ...(groupes.get('sans-date').length ? [{ id: 'sans-date', sansDate: true }] : []),
    ...periodes,
  ].filter(p => {
    const n = groupes.get(p.id).length;
    if (n) return true;
    if (filtre !== 'toutes' || match.active) return false;
    return p.ouverte || p.id === derniereClose?.id;
  });

  // Pli par défaut : ouvert s'il reste à régler. Décidé à la première
  // apparition de la période puis figé : sinon, marquer réglée la dernière
  // facture d'une période la replierait sous le doigt du comptable.
  // Clés préfixées par l'établissement et le périmètre : Cuisine et Boissons
  // ont souvent les mêmes dates d'inventaire, donc les mêmes ids de période.
  const plisParDefautRef = React.useRef(new Map());
  const clePli = (p) => `${etabId}|${perimetreActif}|${p.id}`;
  const estDeplie = (p) => {
    if (plis[clePli(p)] != null) return plis[clePli(p)];
    if (match.active || filtre !== 'toutes') return true;
    if (p.ouverte || p.sansDate) return true;
    if (!plisParDefautRef.current.has(clePli(p))) {
      plisParDefautRef.current.set(clePli(p), groupesTous.get(p.id).some(f => !f.regleLe));
    }
    return plisParDefautRef.current.get(clePli(p));
  };

  // ── Écritures ──
  // Optimiste : la liste suit tout de suite. En cas d'échec on remet d'abord
  // les valeurs d'avant, PUIS on relit : hors réseau la relecture échoue
  // aussi et garde la liste telle quelle, une facture non réglée resterait
  // affichée « réglée ».
  const restaurer = (avant) => majDocs(liste => liste.map(d => (avant.has(d.id) ? avant.get(d.id) : d)));

  const poserReglement = async (ids, valeur, { nouveau = false } = {}) => {
    const avant = new Map((docsRef.current || []).filter(d => ids.includes(d.id)).map(d => [d.id, d]));
    majDocs(liste => liste.map(d => (avant.has(d.id)
      ? { ...d, regleLe: valeur?.regleLe || null, regleMode: valeur?.regleMode || '', regleNote: valeur?.regleNote || '' }
      : d)));
    try {
      const faits = await legacySB.db.reglerFacturesAchat(ids, valeur, { nouveau });
      const n = faits.length;
      if (n < ids.length) {
        // Une autre personne les a réglées entre-temps, ou elles ne sont plus visibles.
        restaurer(avant);
        notifyLegacy(n
          ? `${n} facture${n > 1 ? 's' : ''} mise${n > 1 ? 's' : ''} à jour ; ${ids.length - n} déjà réglée${ids.length - n > 1 ? 's' : ''} ou introuvable${ids.length - n > 1 ? 's' : ''} : la liste est rechargée.`
          : 'Ces factures ont déjà été réglées entre-temps : la liste est rechargée.', 'warning');
        reload();
        return;
      }
      notifyLegacy(valeur
        ? `${n > 1 ? `${n} factures marquées réglées` : 'Vous avez marqué la facture comme réglée'}.`
        : `${n > 1 ? `Règlement annulé pour ${n} factures` : 'Le règlement a été annulé'}.`, 'success');
    } catch (err) {
      restaurer(avant);
      notifyLegacy(`Nous n’avons pas pu enregistrer le règlement. ${messageErreur(err, 'factures des achats')}`, 'error');
      reload();
    }
  };

  const ouvrirReglement = (ids, existant) => {
    if (!ids.length) return;
    setReglement({
      ids,
      modification: !!existant,
      regleLe: existant?.regleLe || aujourdhui,
      regleMode: existant ? (existant.regleMode || '') : 'virement',
      regleNote: existant?.regleNote || '',
    });
  };

  const validerReglement = () => {
    const r = reglement;
    if (!r?.regleLe) return;
    setReglement(null);
    sel.exit();
    poserReglement(r.ids, { regleLe: r.regleLe, regleMode: r.regleMode || null, regleNote: r.regleNote }, { nouveau: !r.modification });
  };

  const annulerReglement = (ids) => {
    if (!ids.length) return;
    const texte = ids.length > 1
      ? `Annuler le paiement de ${ids.length} factures ?\nElles repasseront « à régler ». La date, le mode et la note de paiement seront effacés.`
      : 'Annuler ce paiement ?\nLa facture repassera « à régler ». La date, le mode et la note de paiement seront effacés.';
    if (!confirmLegacy(texte)) return;
    sel.exit();
    poserReglement(ids, null);
  };

  const majFacture = async (f, patch) => {
    const avant = new Map((docsRef.current || []).filter(d => d.id === f.id).map(d => [d.id, d]));
    majDocs(liste => liste.map(d => (d.id === f.id ? { ...d, ...patch } : d)));
    try {
      await legacySB.db.majFactureAchat(f.id, patch);
    } catch (err) {
      restaurer(avant);
      notifyLegacy(`Nous n’avons pas pu enregistrer la facture. ${messageErreur(err, 'factures des achats')}`, 'error');
      reload();
    }
  };

  // ─────────── Rendu ───────────
  if (docs === null) return <p className="phrase">Nous chargeons les factures…</p>;

  // « Tout sélectionner » = ce qui est à l'écran : les périodes repliées n'en
  // font pas partie (leur propre case reste là pour les prendre en bloc).
  const idsVisibles = blocs.filter(estDeplie).flatMap(p => groupes.get(p.id).map(f => f.id));
  const selection = factures.filter(f => sel.ids.has(f.id));
  const selectionAReglee = selection.filter(f => !f.regleLe);
  const selectionReglee = selection.filter(f => f.regleLe);
  const montantSelection = selection.reduce((t, f) => t + (Number(f.totalTTC) || 0), 0);
  const selectionSansTTC = selection.filter(f => f.totalTTC == null).length;

  return (
    <div className="inv-ecran pile">
      {tableAbsente && (
        <p className="phrase" data-ton="warning" role="alert">
          Pour activer les documents d’achat, demandez au support la mise à jour « 20260928_achats_documents ».
        </p>
      )}
      {loadError && (
        <div className="bandeau-alerte" role="alert">
          <span>Nous n’avons pas pu récupérer les factures. La liste peut être incomplète.</span>
          <Btn onClick={reload}>Réessayer</Btn>
        </div>
      )}

      {/* Ce qui est dû, ce qui presse, ce qui est fait. Nombres dans leur
          propre nœud : la phrase autour reste la même d'un jour à l'autre et ne
          repart pas à la traduction. */}
      <div className="ach-totaux">
        <CarteRepere
          valeur={chf(totaux.aRegler.montant)} libelle="CHF à régler"
          detail={totaux.aRegler.n
            ? <><N>{totaux.aRegler.n}</N> <span>{totaux.aRegler.n > 1 ? 'factures, montants TTC' : 'facture, montant TTC'}</span></>
            : <span>tout est réglé</span>}
        />
        <CarteRepere
          valeur={totaux.enRetard.n ? <span style={{ color: 'var(--danger-text)' }}>{chf(totaux.enRetard.montant)}</span> : chf(0)} libelle="CHF en retard"
          detail={totaux.enRetard.n
            ? <><N>{totaux.enRetard.n}</N> <span>{totaux.enRetard.n > 1 ? 'factures dont l’échéance est passée' : 'facture dont l’échéance est passée'}</span></>
            : <span>Vous n’avez aucune échéance dépassée.</span>}
        />
        <CarteRepere
          valeur={chf(totaux.reglees.montant)} libelle="CHF réglés"
          detail={<><N>{totaux.reglees.n}</N> <span>{totaux.reglees.n > 1 ? 'factures' : 'facture'}</span></>}
        />
      </div>

      {/* Une seule barre : filtres, recherche, sélection (l'import a sa tuile
          « Facture reçue » sur l'accueil du module). */}
      <div className="pile-tete inv-barre">
        <SegmentedTabs
          titre="Factures"
          active={filtre}
          onChange={setFiltre}
          tabs={FILTRES.map(f => {
            const n = f.id === 'toutes' ? totaux.n
              : f.id === 'a_regler' ? totaux.aRegler.n
                : f.id === 'en_retard' ? totaux.enRetard.n
                  : f.id === 'a_verifier' ? nbAVerifier
                    : totaux.reglees.n;
            // Compteur dans son propre nœud : le libellé reste une entrée du
            // glossaire au lieu de partir à l'IA à chaque nouveau nombre.
            return { id: f.id, label: <>{f.label} <span>({n})</span></> };
          })}
        />
        <div className="module-actions">
          <SearchToggle value={recherche} onChange={setRecherche} placeholder="Fournisseur, numéro…" />
          {canRegler && !sel.active && <Btn onClick={() => setExportOuvert(true)}>Export fiduciaire</Btn>}
          {canRegler && !sel.active && factures.length > 0 && <Btn onClick={sel.enter}>Sélectionner</Btn>}
        </div>
      </div>

      {sel.active && (
        <SelectionToolbar
          count={sel.count}
          total={idsVisibles.length}
          allSelected={sel.count > 0 && idsVisibles.every(id => sel.ids.has(id))}
          onToggleAll={() => (idsVisibles.every(id => sel.ids.has(id)) ? sel.clear() : sel.selectAll(idsVisibles))}
          onCancel={sel.exit}
        >
          {sel.count > 0 && (
            <span>
              <strong style={{ fontWeight: 'var(--g3)' }} data-no-translate>CHF {chf(montantSelection)}</strong>
              {/* Une facture sans TTC n'entre pas dans la somme : le dire. */}
              {selectionSansTTC > 0 && (
                <span style={{ color: 'var(--warning-text)' }}>
                  {selectionSansTTC > 1 ? <>, <span>hors</span> <N>{selectionSansTTC}</N> <span>factures sans montant TTC</span></> : <>, <span>hors une facture sans montant TTC</span></>}
                </span>
              )}
            </span>
          )}
          {selectionReglee.length > 0 && (
            <Btn onClick={() => annulerReglement(selectionReglee.map(f => f.id))}>
              <span><span>Annuler le règlement</span> <N>({selectionReglee.length})</N></span>
            </Btn>
          )}
          <Btn variant="primary" onClick={() => ouvrirReglement(selectionAReglee.map(f => f.id))} disabled={!selectionAReglee.length}>
            <span><span>Marquer réglées</span> <N>({selectionAReglee.length})</N></span>
          </Btn>
        </SelectionToolbar>
      )}

      {(totaux.sansTTC > 0 || autresARegler.length > 0) && (
        <ul className="inv-avis">
          {totaux.sansTTC > 0 && (
            <li>
              {totaux.sansTTC > 1
                ? <><N>{totaux.sansTTC}</N> <span>factures sans montant TTC, absentes des totaux. Ouvrez-les pour le saisir.</span></>
                : <span>Une facture sans montant TTC, absente des totaux. Ouvrez-la pour le saisir.</span>}
            </li>
          )}
          {autresARegler.map(([p, n]) => (
            <li key={p}>
              {n > 1 ? <><N>{n}</N> <span>autres factures à régler sont rangées dans</span></> : <span>Une autre facture à régler est rangée dans</span>} « <N>{p}</N> ».
            </li>
          ))}
        </ul>
      )}

      {factures.length === 0 && (
        <p className="phrase">
          <span>Aucune facture</span> « <N>{perimetreActif}</N> »<span>. Déposez-les avec « Facture reçue », sur l&apos;accueil du module.</span>
          {nbBons > 0 && (nbBons > 1
            ? <> <N>{nbBons}</N> <span>bons de livraison ou de commande sont dans « Écarts et documents ».</span></>
            : <> <span>Un bon de livraison ou de commande est dans « Écarts et documents ».</span></>)}
        </p>
      )}
      {factures.length > 0 && facturesVisibles.length === 0 && (
        <p className="phrase">
          {match.active ? 'Nous n’avons trouvé aucune facture correspondant à votre recherche.'
            : filtre === 'a_regler' ? 'Vous avez réglé toutes vos factures.'
              : filtre === 'en_retard' ? 'Vous n’avez aucune facture en retard.'
                : filtre === 'a_verifier' ? 'Vous n’avez aucune facture à vérifier.'
                  : 'Aucune facture n’a été réglée pour l’instant.'}
        </p>
      )}

      {/* ── Périodes ── */}
      {blocs.map(p => {
        // La plus pressée en tête : échéance croissante, sans échéance ensuite, réglées en dernier.
        const liste = trierParEcheance(groupes.get(p.id));
        // Totaux et état sur TOUTES les factures de la période, pas sur
        // celles que le filtre ou la recherche laissent voir : sinon, filtre
        // « Réglées » actif, une période encore due s'affichait « tout est réglé ».
        const t = totauxFactures(groupesTous.get(p.id), aujourdhui);
        const deplie = estDeplie(p);
        const idsPeriode = liste.map(f => f.id);
        const nbCoches = idsPeriode.filter(id => sel.ids.has(id)).length;
        const { titre, detail } = enteteDePeriode(p, perimetreActif);
        return (
          <section key={p.id} className="groupe">
            <div className="ach-periode">
              {sel.active && liste.length > 0 && (
                <label className="ach-case" title="Toute la période">
                  <input
                    type="checkbox"
                    checked={nbCoches === liste.length}
                    ref={el => { if (el) el.indeterminate = nbCoches > 0 && nbCoches < liste.length; }}
                    onChange={() => {
                      if (nbCoches === liste.length) sel.selectAll(Array.from(sel.ids).filter(id => !idsPeriode.includes(id)));
                      else sel.selectAll([...new Set([...sel.ids, ...idsPeriode])]);
                    }}
                    aria-label={`Sélectionner les factures, ${titre}`}
                  />
                </label>
              )}
              <button
                type="button"
                className="ach-periode-tete"
                onClick={() => setPlis(x => ({ ...x, [clePli(p)]: !deplie }))}
                aria-expanded={deplie}
              >
                <span className="ach-periode-nom">
                  <span className="groupe-titre">{titre}</span>
                  <span className="rangee-detail">{detail}</span>
                </span>
                <span className="ach-periode-totaux">
                  <span>
                    <N>{t.n}</N> <span>{t.n > 1 ? 'factures' : 'facture'}</span>
                    {t.n > 0 && <>, <N>CHF {chf(t.total)}</N></>}
                    {t.sansTTC > 0 && <>, <span>{t.sansTTC > 1 ? <><span>dont</span> <N>{t.sansTTC}</N> <span>sans montant TTC</span></> : 'dont une sans montant TTC'}</span></>}
                    {liste.length !== t.n && <>, <N>{liste.length}</N> <span>{liste.length > 1 ? 'affichées' : 'affichée'}</span></>}
                  </span>
                  {/* Montant à régler seulement s'il diffère du total : « 3 factures,
                      CHF 2 432,40, à régler CHF 2 432,40 » se répétait. */}
                  {t.aRegler.n > 0 && (
                    <Etat ton={t.enRetard.n ? 'danger' : 'warning'}>
                      {t.aRegler.n !== t.n && <><N>CHF {chf(t.aRegler.montant)}</N> </>}
                      <span>à régler</span>
                      {t.enRetard.n > 0 && <>, <N>{t.enRetard.n}</N> <span>en retard</span></>}
                    </Etat>
                  )}
                  {t.n > 0 && t.aRegler.n === 0 && <Etat ton="success">tout est réglé</Etat>}
                </span>
                <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="ach-chevron" />
              </button>
            </div>

            {deplie && (
              <div className="bandes">
                {liste.length === 0 && <p>Aucune facture n’a été importée pour cette période.</p>}
                {liste.map(f => (
                  <LigneFacture
                    key={f.id}
                    f={f}
                    aujourdhui={aujourdhui}
                    ouverte={ouverte === f.id}
                    onBasculer={() => setOuverte(o => (o === f.id ? null : f.id))}
                    selectionActive={sel.active}
                    coche={sel.ids.has(f.id)}
                    onCocher={() => sel.toggle(f.id)}
                    canRegler={canRegler}
                    canModifier={canModifier}
                    avecPiece={avecPieces.has(f.id)}
                    onVoir={() => setApercu(f)}
                    onRegler={() => ouvrirReglement([f.id])}
                    onModifierReglement={() => ouvrirReglement([f.id], f)}
                    onAnnulerReglement={() => annulerReglement([f.id])}
                    onMaj={(patch) => majFacture(f, patch)}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}

      {factures.length > 0 && (
        <Precisions titre="Classement des factures">
          <p>
            <span>Chaque inventaire</span> « <N>{perimetreActif}</N> » <span>clôt une période. Consultez sa consommation dans « Écarts et documents ».</span>
          </p>
        </Precisions>
      )}

      {apercu && <VisionneusePieces doc={apercu} etabId={etabId} onClose={fermerApercu} />}

      {exportOuvert && canRegler && (
        <FenetreExportFiduciaire
          docs={tousLesDocs}
          periodes={periodes}
          avecPieces={avecPieces}
          etabId={etabId}
          aujourdhui={aujourdhui}
          onFiltrerAVerifier={() => setFiltre('a_verifier')}
          onClose={fermerExport}
        />
      )}

      {reglement && (
        <FenetreReglement
          reglement={reglement}
          factures={factures.filter(f => reglement.ids.includes(f.id))}
          aujourdhui={aujourdhui}
          onChange={(patch) => setReglement(r => ({ ...r, ...patch }))}
          onValider={validerReglement}
          onFermer={fermerReglement}
        />
      )}
    </div>
  );
}

// Titre (texte, sert aussi aux libellés d'accessibilité) et sous-titre d'une
// période, en toutes lettres. Le nom du périmètre n'est jamais traduit.
function enteteDePeriode(p, perimetre) {
  const nom = <span data-no-translate>{perimetre}</span>;
  if (p.sansDate) {
    return { titre: 'Sans date', detail: 'Saisissez la date pour ranger la facture dans sa période.' };
  }
  if (p.ouverte) {
    return p.debut
      ? { titre: 'Période en cours', detail: <>Cette période a commencé le {dateLongue(lendemainIso(p.debut))}. Elle se terminera au prochain inventaire « {nom} ».</> }
      : { titre: 'Période en cours', detail: <>Vous n’avez pas encore d’inventaire « {nom} ». La période prendra fin au premier inventaire.</> };
  }
  if (p.anterieures) {
    return { titre: `Avant le ${dateLongue(p.fin)}`, detail: <>Factures datées d’avant le premier inventaire « {nom} ».</> };
  }
  const debut = p.debutInclus ? p.debut : lendemainIso(p.debut);
  const titre = intervalleLong(debut, p.fin);
  return {
    titre: titre.charAt(0).toUpperCase() + titre.slice(1),
    detail: p.premiere
      ? <>Le premier inventaire « {nom} » a clos cette période le {dateLongue(p.fin)}.</>
      : <>L’inventaire « {nom} » du {dateLongue(p.fin)} a clos cette période.</>,
  };
}

// Date saisie au clavier : un brouillon, écrit seulement à la sortie du champ
// (ou Entrée). En écrivant à chaque frappe, Chrome envoyait 0002, 0020,
// 0202 puis 2026 : la facture changeait de période à chaque chiffre et le
// champ perdait la main. Une date hors 2000-2099 est refusée.
const DATE_VALIDE = /^20\d{2}-\d{2}-\d{2}$/;
function ChampDate({ valeur, onValider, style, ariaLabel, disabled }) {
  const [brouillon, setBrouillon] = React.useState(valeur || '');
  React.useEffect(() => { setBrouillon(valeur || ''); }, [valeur]);
  const valider = () => {
    if (brouillon === (valeur || '')) return;
    if (brouillon && !DATE_VALIDE.test(brouillon)) {
      notifyLegacy('Nous n’avons pas pu lire la date. Choisissez un jour dans le calendrier.', 'warning');
      setBrouillon(valeur || '');
      return;
    }
    onValider(brouillon || null);
  };
  return (
    <input
      type="date"
      data-saisie-libre=""
      value={brouillon}
      min="2000-01-01"
      max="2099-12-31"
      onChange={e => setBrouillon(e.target.value)}
      onBlur={valider}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      style={style}
      aria-label={ariaLabel}
      disabled={disabled}
    />
  );
}

function LigneFacture({
  f, aujourdhui, ouverte, onBasculer, selectionActive, coche, onCocher,
  canRegler, canModifier, avecPiece, onVoir, onRegler, onModifierReglement, onAnnulerReglement, onMaj,
}) {
  const statut = statutPaiement(f, aujourdhui);
  const [montant, setMontant] = React.useState(f.totalTTC != null ? String(f.totalTTC) : '');
  React.useEffect(() => { setMontant(f.totalTTC != null ? String(f.totalTTC) : ''); }, [f.totalTTC]);

  const langue = useLangueAffichee();
  const enLettres = (iso, annee = true) => jourEtMois(iso, langue, { annee });
  const retard = statut === 'en_retard' ? joursEntre(f.dateEcheance, aujourdhui) : 0;
  const echeance = statut === 'reglee' ? null
    : statut === 'en_retard'
      ? {
        // Au-delà de deux mois, le nombre de jours ne dit plus rien : la date suffit.
        texte: retard > 60
          ? <><span>échéance dépassée depuis le</span> <N>{enLettres(f.dateEcheance)}</N></>
          : <><span>échéance dépassée de</span> <N>{retard}</N> <span>{retard > 1 ? 'jours' : 'jour'}</span> <N>({enLettres(f.dateEcheance)})</N></>,
        presse: true,
      }
      : f.dateEcheance
        ? { texte: <><span>à régler avant le</span> <N>{enLettres(f.dateEcheance)}</N></> }
        : { texte: 'Nous n’avons pas pu récupérer l’échéance.' };

  const enregistrerMontant = () => {
    const v = lireMontant(montant);
    if (v === undefined) { notifyLegacy('Saisissez le montant en chiffres, par exemple 454.50.', 'warning'); return; }
    if (v === (f.totalTTC != null ? Number(f.totalTTC) : null)) return;
    // Le montant de TVA suit le TTC corrigé (TTC moins HT, quand les deux sont connus).
    onMaj({ totalTTC: v, montantTva: montantTvaAEnregistrer({ totalHT: f.totalHT, totalTTC: v }) });
  };
  const tva = montantTvaDepuisTotaux(f);
  // Une facture réglée est une pièce comptable : montant, échéance et date ne
  // se changent plus sans le droit de régler (vérifié en base).
  const saisie = canModifier && (!f.regleLe || canRegler);
  const contenu = (
    <>
      <span className="rangee-corps">
        <span className="rangee-titre" data-no-translate={f.fournisseurNom ? '' : undefined}>{f.fournisseurNom || 'Fournisseur non lu'}</span>
        <span className="rangee-detail">
          {f.numero ? <><N>n° {f.numero}</N>, </> : null}
          {f.dateDocument ? <><span>facture du</span> <N>{enLettres(f.dateDocument)}</N></> : <span style={{ color: 'var(--warning-text)' }}>date non lue</span>}
          {echeance && <>, <span style={echeance.presse ? { color: 'var(--danger-text)', fontWeight: 'var(--g2)' } : undefined}>{echeance.texte}</span></>}
          {statut === 'reglee' && (
            <>, <span>réglée le</span> <N>{enLettres(f.regleLe, f.regleLe?.slice(0, 4) !== aujourdhui.slice(0, 4))}</N>
              {f.regleMode ? <>, <span>{libelleMode(f.regleMode).toLowerCase()}</span></> : null}</>
          )}
        </span>
      </span>
      <span className="rangee-droite">
        {f.totalTTC != null ? <N>CHF {chf(f.totalTTC)}</N> : (
          <>
            {f.totalHT != null && <N>CHF {chf(f.totalHT)}</N>}
            <span className="rangee-detail" style={{ color: 'var(--warning-text)' }}>{f.totalHT != null ? 'HT, TTC à saisir' : 'montant à saisir'}</span>
          </>
        )}
      </span>
    </>
  );

  // En sélection, toucher la ligne la coche.
  if (selectionActive) {
    return (
      <label className="rangee" style={{ cursor: 'pointer' }}>
        <span className="ach-case">
          <input type="checkbox" checked={coche} onChange={onCocher} aria-label={`Sélectionner la facture ${f.fournisseurNom || ''} ${f.numero || ''}`} />
        </span>
        {contenu}
      </label>
    );
  }

  return (
    <div data-facture={f.id}>
      <div className="rangee">
        <button type="button" className="rangee-bouton" onClick={onBasculer} aria-expanded={ouverte}>{contenu}</button>
        {statut !== 'reglee' && canRegler && (
          <span className="rangee-gestes"><Btn variant="success" onClick={onRegler}>Marquer réglée</Btn></span>
        )}
      </div>

      {ouverte && (
        <div className="ach-detail">
          {saisie && (
            <div className="ach-champs">
              <label>
                <span style={stF.label}>Montant à payer TTC, en CHF</span>
                <input
                  type="text"
                  inputMode="decimal"
                  data-saisie-libre=""
                  value={montant}
                  onChange={e => setMontant(e.target.value)}
                  onBlur={enregistrerMontant}
                  onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                  placeholder={f.totalHT != null ? `HT : ${chf(f.totalHT)}` : '0.00'}
                  style={stF.champ}
                />
              </label>
              <label>
                <span style={stF.label}>Échéance</span>
                <ChampDate valeur={f.dateEcheance} onValider={v => onMaj({ dateEcheance: v })} style={stF.champ} />
              </label>
              <label>
                <span style={stF.label}>Date de la facture</span>
                <ChampDate
                  valeur={f.dateDocument}
                  onValider={v => onMaj({ dateDocument: v })}
                  style={{ ...stF.champ, ...(f.dateDocument ? {} : { borderColor: 'var(--warning-bd)' }) }}
                />
              </label>
              {/* Le taux se corrige avec le droit de régler ; les autres le lisent. */}
              {canRegler && (
                <div>
                  <span style={stF.label}>Taux de TVA</span>
                  <ChampTauxTva valeur={f.tvaTaux} onChange={t => onMaj({ tvaTaux: t, montantTva: montantTvaAEnregistrer(f) })} style={stF.champ} />
                </div>
              )}
            </div>
          )}
          <p>
            {f.totalHT != null && <><span>Total hors taxes :</span> <N>CHF {chf(f.totalHT)}</N>. </>}
            {tva.montantTva != null
              ? <><span>TVA</span>{f.tvaTaux != null ? <> <N>{libelleTaux(f.tvaTaux)}</N></> : null} : <N>CHF {chf(tva.montantTva)}</N>{tva.estime ? <>, <span>estimée depuis le taux</span></> : null}.</>
              : <span>TVA : taux ou montant non lu.</span>}
            {tva.coherent === false && <span style={{ color: 'var(--warning-text)' }}> Le taux ne correspond pas aux totaux : à vérifier.</span>}
          </p>
          {canModifier && f.regleLe && !canRegler && (
            <p>Facture déjà réglée. Pour la modifier, demandez le droit « Régler les factures ».</p>
          )}
          {f.regleNote && <p><span>Note du règlement :</span> <N>{f.regleNote}</N></p>}
          {f.exclu && <p>Facture exclue du calcul des achats.</p>}
          {!avecPiece && <p>Aucune photo n’a été conservée pour cette facture.</p>}
          {(avecPiece || (statut === 'reglee' && canRegler)) && (
            <div className="module-actions">
              {avecPiece && <Btn onClick={onVoir}>{libelleVoir(f)}</Btn>}
              {statut === 'reglee' && canRegler && (
                <>
                  <Btn onClick={onModifierReglement}>Modifier le règlement</Btn>
                  <Btn onClick={onAnnulerReglement}>Annuler le règlement</Btn>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
// Marquer une ou plusieurs factures réglées : la date, le moyen, une note.
function FenetreReglement({ reglement, factures, aujourdhui, onChange, onValider, onFermer }) {
  const n = factures.length;
  const total = factures.reduce((t, f) => t + (Number(f.totalTTC) || 0), 0);
  const sansTTC = factures.filter(f => f.totalTTC == null).length;
  const seule = n === 1 ? factures[0] : null;
  return (
    <Fenetre
      id="factures-reglement"
      titre={reglement.modification ? 'Modifier le règlement'
        : n > 1 ? <><span>Marquer</span> <N>{n}</N> <span>factures réglées</span></> : 'Marquer la facture réglée'}
      sousTitre={seule
        ? <><span data-no-translate={seule.fournisseurNom ? '' : undefined}>{seule.fournisseurNom || 'Nous n’avons pas pu récupérer le fournisseur.'}</span>{seule.numero ? <>{seule.fournisseurNom ? ', ' : ' '}<N>n° {seule.numero}</N></> : null}{seule.totalTTC != null ? <>, <N>CHF {chf(seule.totalTTC)}</N></> : null}</>
        : <><span>Total</span> <N>CHF {chf(total)}</N>{sansTTC > 0 && <>, <span>{sansTTC > 1 ? <><span>hors</span> <N>{sansTTC}</N> <span>factures sans montant TTC</span></> : 'hors une facture sans montant TTC'}</span></>}</>}
      onClose={onFermer}
      pied={(
        <>
          <Btn onClick={onFermer}>Annuler</Btn>
          <Btn variant="primary" type="submit" form="factures-reglement-saisie" disabled={!reglement.regleLe}>
            {reglement.modification ? 'Enregistrer' : n > 1 ? 'Marquer réglées' : 'Marquer réglée'}
          </Btn>
        </>
      )}
    >
      <form id="factures-reglement-saisie" onSubmit={e => { e.preventDefault(); onValider(); }} style={fen.colonne}>
        <label>
          <span style={stF.label}>Date du règlement</span>
          <input
            type="date"
            required
            value={reglement.regleLe}
            max={aujourdhui}
            onChange={e => onChange({ regleLe: e.target.value })}
            style={stF.champ}
          />
        </label>
        <div>
          <span style={stF.label} id="factures-reglement-mode">Mode de paiement</span>
          <div className="mots" role="group" aria-labelledby="factures-reglement-mode">
            {[...MODES_REGLEMENT, { id: '', label: 'Non précisé' }].map(m => (
              <button key={m.id || 'aucun'} type="button" aria-pressed={reglement.regleMode === m.id} onClick={() => onChange({ regleMode: m.id })}>{m.label}</button>
            ))}
          </div>
        </div>
        <label>
          <span style={stF.label}>Note ou référence</span>
          <input
            type="text"
            value={reglement.regleNote}
            onChange={e => onChange({ regleNote: e.target.value })}
            placeholder="Référence du virement, remarque…"
            maxLength={300}
            style={stF.champ}
          />
        </label>
      </form>
    </Fenetre>
  );
}
