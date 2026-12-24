import React from 'react';
import { Download } from 'lucide-react';
import SegmentedTabs from '../../../components/ui/SegmentedTabs.jsx';
import SearchToggle from '../../../components/ui/SearchToggle.jsx';
import { Btn, CarteRepere, ChoixFiltre, GroupeListe, NavPeriode, Rangee } from '../../../components/ui/index.jsx';
import { BandeCouleurs, CarteCouleur } from '../../../components/ui/Couleurs.jsx';
import { Choix, Fenetre } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { usePlanningGroupes } from '../../../hooks/usePlanningGroupes.js';
import { useReglagesMaison } from '../../../hooks/useReglagesMaison.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { zurichAjouterJours, zurichNowMinutes, zurichToday } from '../../../utils/zurichTime.js';
import { computeReservationStats } from '../../previsions/rapport/computeReservationStats.js';
import { useRapportReservations } from '../../previsions/rapport/useRapportReservations.js';
import { chf } from '../documentsCaisse.js';
import { jourExploitation } from '../tva.js';
import { PHRASES_REGLE, heuresMinutes } from '../pourboires.js';
import { LIBELLES_MOYENS, LIBELLES_SERVICES, trierPlats } from './calculRapports.js';
import { dateCH, dateHeureCH, libelleGenre } from './exportsRapport.js';
import {
  construirePdf, lirePartagePourboires, lireRapport, telechargerCsv, telechargerCsvZip, telechargerDossier, telechargerExcel,
} from './lectureRapport.js';
import {
  ISO_JOUR, TYPES_PERIODE_CAISSE, libellePeriodeCaisse, lundiDe, periodeDe, periodeLibre, periodeSemaine, periodeVoisine,
} from './periodesCaisse.js';

// ─────────────────────────────────────────────────────────────────────────────
// Rapports de la caisse (v8), ouverts sur la semaine en cours : la période
// (service, jour, semaine, mois, année, deux dates) et ses flèches, l'export,
// puis un mot par rapport.
//
// Les chiffres viennent tous de rapportCaisse (calculRapports.js) : ce
// fichier ne fait qu'afficher. La base décide de ce que le rôle lit : tout
// pour consultant et patron ; les plats vendus et les services pour le
// responsable de cuisine (ni moyens de paiement ni écarts de caisse). Les
// onglets suivent le niveau rendu par la base, pas le rôle supposé.
//
// Un jour non clôturé est dit provisoire en tête du rapport et sur chaque
// ligne qui le porte. Les noms de plats, de personnes et les motifs sont des
// données : ils ne partent jamais au traducteur.
// ─────────────────────────────────────────────────────────────────────────────

// Montants écrits comme sur la quittance et la clôture (1'234.50) : les mêmes
// chiffres, au caractère près, à l'écran, dans le PDF et dans les fichiers.
const qte = (q) => String(+Number(q || 0).toFixed(3)).replace('.', ',');
const pct = (p) => (p == null ? null : (Math.round(p * 1000) / 10).toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
// Accord en nombre : 0 et 1 au singulier.
const pl = (n, un, plusieurs) => (Math.abs(Number(n) || 0) > 1 ? plusieurs : un);
const majuscule = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const ONGLETS = [
  { id: 'synthese', label: 'Synthèse', direction: true },
  { id: 'moyens', label: 'Paiements', direction: true },
  // Lot 11 du panel : le partage selon la règle de la maison, jamais pour
  // une période de service (les heures pointées ne se découpent pas ainsi).
  { id: 'pourboires', label: 'Pourboires', direction: true, horsService: true },
  { id: 'plats', label: 'Plats vendus' },
  { id: 'services', label: 'Services' },
  { id: 'heures', label: 'Heures', direction: true },
  { id: 'personnes', label: 'Personnes', direction: true },
  { id: 'journal', label: 'Écarts', direction: true },
  { id: 'clients', label: 'Clients', direction: true },
];
const TRIS = [
  { id: 'qte', label: 'Par quantité' },
  { id: 'ttc', label: 'Par montant' },
  { id: 'nom', label: 'Par nom' },
];

// Un montant : le nombre dans son propre nœud, l'unité à côté.
function Chf({ v, fort = false }) {
  return <span style={fort ? st.numFort : st.num}><span>{chf(v)}</span> <span style={st.unite}>CHF</span></span>;
}
const Carte = ({ titre, children, detail }) => <CarteRepere valeur={children} libelle={titre} detail={detail} />;
const Rang = ({ titre, detail, children, brut = false }) => <Rangee titre={titre} detail={detail} droite={children} brut={brut} />;
// Une liste de toute la largeur, ou (cote) une moitié de .paire.
const Section = ({ titre, outils, cote = false, children }) => (cote
  ? <section className="bandeau"><h2 className="groupe-titre">{titre}</h2>{children}</section>
  : <GroupeListe titre={titre} outils={outils}>{children}</GroupeListe>);
const Provisoire = () => <span style={st.provisoire}>provisoire</span>;

// Le chiffre en quelques barres : par jour jusqu'à huit jours, par semaine
// jusqu'à deux mois, par mois au-delà.
const jourCourt = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
function barresDuChiffre(jours) {
  if (jours.length < 2) return null;
  const parMois = jours.length > 62;
  const cleDe = jours.length <= 8 ? (j) => j.jour : parMois ? (j) => j.jour.slice(0, 7) : (j) => lundiDe(j.jour);
  const groupes = new Map();
  [...jours].sort((a, b) => a.jour.localeCompare(b.jour)).forEach((j) => { const k = cleDe(j); groupes.set(k, (groupes.get(k) || 0) + j.ttc); });
  const valeurs = [...groupes.values()].map((v) => Math.max(0, Math.round(v)));
  if (valeurs.length < 2) return null;
  return {
    valeurs, fort: valeurs.indexOf(Math.max(...valeurs)), textes: valeurs.map((v) => v.toLocaleString('fr-CH')),
    libelles: [...groupes.keys()].map((k) => (parMois ? `${k.slice(5, 7)}.${k.slice(2, 4)}` : jourCourt(k))),
  };
}

// ── 1. Synthèse ──
function Synthese({ r, comparaison, noShow }) {
  const s = r.synthese;
  const ecart = comparaison?.ttc;
  const barres = barresDuChiffre(r.jours);
  const deuxServices = s.midi.ttc > 0 && s.soir.ttc > 0;
  return (
    <>
      <BandeCouleurs>
        <CarteCouleur
          ton="soleil" titre="Chiffre d’affaires TVA comprise" valeur={chf(s.ttc)} unite="CHF" barres={barres}
          sous={ecart && ecart.pct != null ? (
            <span data-caisse-comparaison="">
              <span data-no-translate>{ecart.ecart >= 0 ? '+' : ''}{pct(ecart.pct)}</span> <span>% par rapport à</span>{' '}
              <span data-no-translate>{libellePeriodeCaisse(comparaison.precedente)}</span>
            </span>
          ) : null}
          lignes={[
            { id: 'ht', titre: 'Hors TVA', droite: <span data-no-translate>{chf(s.ht)}</span> },
            { id: 'tva', titre: 'TVA', droite: <span data-no-translate>{chf(s.tva)}</span> },
          ]}
        />
        <CarteCouleur
          titre="Tickets" valeur={s.tickets} unite={pl(s.tickets, 'ticket', 'tickets')}
          lignes={[
            { id: 'couverts', titre: 'Couverts', droite: <span data-no-translate>{s.couverts}</span> },
            { id: 'moyen', titre: 'Ticket moyen', droite: <span data-no-translate>{s.ticketMoyen == null ? 'n/a' : chf(s.ticketMoyen)}</span> },
            { id: 'couvert', titre: 'Par couvert', droite: <span data-no-translate>{s.parCouvert == null ? 'n/a' : chf(s.parCouvert)}</span> },
            s.annulations ? { id: 'annules', titre: 'Tickets annulés', droite: <span data-no-translate>{s.annulations}</span> } : null,
          ].filter(Boolean)}
        />
        {deuxServices ? (
          <CarteCouleur
            ton="ciel" titre="Midi et soir" valeur={`${pct(s.soir.part)} %`} unite="du chiffre au service du soir"
            arc={{
              total: s.midi.ttc + s.soir.ttc,
              parts: [
                { id: 'midi', valeur: s.midi.ttc, texte: chf(s.midi.ttc), mot: 'midi', couleur: 'var(--warning-strong)' },
                { id: 'soir', valeur: s.soir.ttc, texte: chf(s.soir.ttc), mot: 'soir', couleur: 'var(--serie-1)' },
              ],
            }}
          />
        ) : null}
      </BandeCouleurs>

      <Section titre="TVA par taux">
        {s.parTaux.map((t) => (
          <Rang
            key={t.taux}
            titre={<><span style={st.num}>{String(t.taux).replace('.', ',')}</span> <span>%</span></>}
            detail={<><span>hors TVA</span> <span style={st.num}>{chf(t.ht)}</span>{', '}<span>TVA</span> <span style={st.num}>{chf(t.tva)}</span></>}
          >
            <Chf v={t.ttc} />
          </Rang>
        ))}
        {!s.parTaux.length && <p style={st.vide}>Vous n’avez aucune vente sur cette période.</p>}
      </Section>

      <Section titre="Répartition">
        {[...(deuxServices ? [] : [['Midi', s.midi], ['Soir', s.soir]]), ['Sur place', s.surPlace], ['À emporter', s.emporter]].map(([nom, x]) => (
          <Rang key={nom} titre={nom} detail={x.part == null ? null : <><span style={st.num}>{pct(x.part)}</span> <span>% du chiffre</span></>}>
            <Chf v={x.ttc} />
          </Rang>
        ))}
        <Rang titre="Ventes encaissées"><Chf v={s.ventesTtc} /></Rang>
        <Rang titre="Annulations" detail={<><span style={st.num}>{s.annulations}</span> <span>{pl(s.annulations, 'ticket', 'tickets')}</span></>}><Chf v={s.annulationsTtc ? -s.annulationsTtc : 0} /></Rang>
        {noShow && (
          <Rang titre="No-show" detail="selon le rapport des réservations">
            <span style={st.num}>{noShow.tables}</span> <span>{pl(noShow.tables, 'table,', 'tables,')}</span> <span style={st.num}>{noShow.couverts}</span> <span>{pl(noShow.couverts, 'couvert', 'couverts')}</span>
          </Rang>
        )}
      </Section>

      {r.jours.length > 1 && (
        <Section titre="Par jour">
          {r.jours.map((j) => (
            <Rang
              key={j.jour}
              titre={<span style={st.num}>{dateCH(j.jour)}</span>}
              detail={j.provisoire ? <Provisoire /> : <><span>clôture n°</span> <span style={st.num}>{j.cloture.numero}</span></>}
            >
              <Chf v={j.ttc} />
            </Rang>
          ))}
        </Section>
      )}
    </>
  );
}

// ── 2. Moyens de paiement ──
function Moyens({ r }) {
  const m = r.moyens;
  return (
    <>
      <Section titre="Par moyen de paiement">
        {m.lignes.map((l) => (
          <Rang
            key={`${l.moyen}|${l.libelle}|${l.mode || ''}`}
            titre={l.mode ? (
              <>
                {l.libelle ? <span data-no-translate>{l.libelle}</span> : <span>{LIBELLES_MOYENS[l.moyen] || l.moyen}</span>}
                {', '}
                <span>{l.mode === 'relie' ? 'terminal relié' : 'saisie à la main'}</span>
              </>
            ) : (l.libelle ? <span data-no-translate>{l.libelle}</span> : l.nom)}
            detail={(
              <>
                <span style={st.num}>{l.nombre}</span> <span>{pl(l.nombre, 'paiement', 'paiements')}</span>
                {l.annulations ? <>{', '}<span>dont annulé</span> <span style={st.num}>{chf(l.annulations)}</span></> : null}
                {l.pourboires ? <>{', '}<span>pourboires</span> <span style={st.num}>{chf(l.pourboires)}</span></> : null}
              </>
            )}
          >
            <Chf v={l.net} />
          </Rang>
        ))}
        {!m.lignes.length && <p style={st.vide}>Vous n’avez aucun paiement sur cette période.</p>}
        <Rang titre="Net encaissé"><Chf v={m.net} fort /></Rang>
        <Rang titre="Pourboires" detail="saisis à part, hors chiffre d’affaires"><Chf v={m.pourboires} /></Rang>
        <Rang titre="Écarts d'arrondi" detail="arrondi aux 5 centimes des espèces"><Chf v={m.arrondis} /></Rang>
      </Section>
      {r.bons && <BonsDuRapport r={r} />}
      {r.ecartsCaisse && (
        <Section titre="Écarts de caisse des clôtures">
          {r.ecartsCaisse.lignes.map((e) => (
            <Rang
              key={e.jour}
              titre={<span style={st.num}>{dateCH(e.jour)}</span>}
              detail={(
                <>
                  <span>clôture n°</span> <span style={st.num}>{e.numeroRetenu}</span>
                  {e.motif ? <>{', '}<span data-no-translate>{e.motif}</span></> : null}
                </>
              )}
            >
              <Chf v={e.ecart} />
            </Rang>
          ))}
          {!r.ecartsCaisse.lignes.length && <p style={st.vide}>Vous n’avez aucune clôture sur cette période.</p>}
          {r.ecartsCaisse.lignes.length > 0 && <Rang titre="Total des écarts"><Chf v={r.ecartsCaisse.total} fort /></Rang>}
        </Section>
      )}
    </>
  );
}

// ── 2 bis. Pourboires (lot 11 du panel) ──
// Le total du rapport partagé selon la règle de la maison (pourboires.js).
// Dans les états vides (sans règle, règle à revoir, aucune heure, lecture en
// échec), aucun montant par personne n'est affiché.
function HeuresPointees({ h }) {
  const { h: hh, min } = heuresMinutes(h);
  return (
    <>
      <span style={st.num}>{hh}</span> <span>h</span>
      {min ? <>{' '}<span style={st.num}>{String(min).padStart(2, '0')}</span></> : null}
      {' '}<span>pointées</span>
    </>
  );
}
function LignePersonne({ l }) {
  return (
    <Rang titre={l.nom} brut detail={<HeuresPointees h={l.heures} />}>
      <Chf v={l.montant} />
    </Rang>
  );
}
function Pourboires({ r, partage, onReessayer }) {
  const total = r.moyens?.pourboires ?? 0;
  const p = partage.data;
  const pret = partage.status === 'ready' && Boolean(p);
  const ok = pret && p.etat === 'ok';
  const parGroupe = ok && p.mode === 'cle';
  return (
    <div data-caisse-pourboires={pret ? p.etat : partage.status}>
      <div>
        <Carte titre="Pourboires de la période" detail={r.provisoire ? <Provisoire /> : null}><Chf v={total} fort /></Carte>
        <Carte titre="Répartis">{ok ? <Chf v={p.reparti} fort /> : <span style={st.numFort}>n/a</span>}</Carte>
        <Carte titre="Non répartis">{ok ? <Chf v={p.nonReparti} fort /> : <span style={st.numFort}>n/a</span>}</Carte>
      </div>
      {(partage.status === 'loading' || partage.status === 'idle') && <p className="phrase">Lecture en cours</p>}
      {partage.status === 'error' && (
        <div className="bandeau-alerte" role="alert">
          <span>{partage.erreur}</span>
          <Btn onClick={onReessayer}>Réessayer</Btn>
        </div>
      )}
      {pret && !ok && <p className="phrase" data-caisse-pourboires-raison="">{p.raison}</p>}
      {ok && <p className="phrase">{PHRASES_REGLE[p.mode]}</p>}
      {parGroupe && p.groupes.map((g) => {
        const lignes = p.lignes.filter((l) => l.groupeId === g.id);
        return (
          <Section key={g.id} titre={<><span data-no-translate>{g.nom}</span>{', '}<span style={st.num}>{g.part}</span> <span>%</span></>}>
            <Rang titre="Part de la catégorie"><Chf v={g.montant} /></Rang>
            {lignes.map((l) => <LignePersonne key={l.id} l={l} />)}
            {!lignes.length && <p style={st.vide}>Personne de cette catégorie n’a pointé sur la période. Sa part n’est pas répartie.</p>}
          </Section>
        );
      })}
      {ok && !parGroupe && (
        <Section titre="Part de chacun">
          {p.lignes.map((l) => <LignePersonne key={l.id} l={l} />)}
        </Section>
      )}
      {pret && p.horsPartage.length > 0 && (
        <Section titre="Hors partage">
          <p style={st.vide}>Ces personnes ont pointé, mais leur catégorie ne partage pas les pourboires.</p>
          {p.horsPartage.map((h) => <Rang key={h.id} titre={h.nom} brut detail={<HeuresPointees h={h.heures} />} />)}
        </Section>
      )}
    </div>
  );
}

// Bons cadeaux (19.11.2026), hors chiffre d'affaires : vendus par moyen,
// dépensés sur les tickets, remboursés, et ce qui reste à honorer à la fin
// de la période (bonsCadeaux de calculRapports.js).
function BonsDuRapport({ r }) {
  const b = r.bons;
  const auJour = r.jourCourant && r.periode.fin > r.jourCourant ? r.jourCourant : r.periode.fin;
  return (
    <Section titre="Bons cadeaux, hors chiffre d’affaires">
      {b.vendus.moyens.map((l) => (
        <Rang
          key={`v|${l.moyen}|${l.libelle}`}
          titre={<><span>Vendus</span>{', '}{l.libelle ? <span data-no-translate>{l.libelle}</span> : <span>{l.nom}</span>}</>}
          detail={<><span style={st.num}>{l.nombre}</span> <span>{pl(l.nombre, 'bon', 'bons')}</span></>}
        >
          <Chf v={l.montant} />
        </Rang>
      ))}
      {!b.vendus.nombre && <Rang titre="Vendus"><Chf v={0} /></Rang>}
      <Rang
        titre="Dépensés sur les tickets"
        detail={(
          <>
            <span style={st.num}>{b.utilises.nombre}</span> <span>{pl(b.utilises.nombre, 'paiement', 'paiements')}</span>
            {b.recredites.nombre ? <>{', '}<span>rendus aux bons</span> <span style={st.num}>{chf(b.recredites.montant)}</span></> : null}
          </>
        )}
      >
        <Chf v={b.depenses} />
      </Rang>
      {b.rendus.moyens.map((l) => (
        <Rang
          key={`r|${l.moyen}|${l.libelle}`}
          titre={<><span>Remboursés</span>{', '}{l.libelle ? <span data-no-translate>{l.libelle}</span> : <span>{l.nom}</span>}</>}
          detail={<><span style={st.num}>{l.nombre}</span> <span>{pl(l.nombre, 'bon', 'bons')}</span></>}
        >
          <Chf v={-l.montant} />
        </Rang>
      ))}
      {b.circulation != null && (
        <Rang titre="En circulation" detail={<><span>soldes à honorer au</span> <span style={st.num}>{dateCH(auJour)}</span></>}>
          <Chf v={b.circulation} fort />
        </Rang>
      )}
    </Section>
  );
}

// ── 3. Plats vendus ──
const CelluleService = ({ x }) => <td className="num"><span>{qte(x.qte)}</span><small>{chf(x.ttc)}</small></td>;
function LignePlat({ l }) {
  return (
    <tr data-caisse-plat="">
      <td>
        <span style={{ fontWeight: 'var(--g3)' }} data-no-translate>{l.libelle}</span>
        <small data-no-translate>{l.categorie}</small>
        {(l.offertsQte || l.remises) ? (
          <small>
            {l.offertsQte ? <><span>offerts</span> <span style={st.num}>{qte(l.offertsQte)}</span></> : null}
            {l.offertsQte && l.remises ? ', ' : null}
            {l.remises ? <><span>remises</span> <span style={st.num}>{chf(l.remises)}</span></> : null}
          </small>
        ) : null}
      </td>
      <CelluleService x={l} />
      <CelluleService x={l.midi} />
      <CelluleService x={l.soir} />
    </tr>
  );
}
function Plats({ r, tri, setTri, recherche, setRecherche }) {
  const p = r.plats;
  const match = React.useMemo(() => makeSearchMatcher(recherche), [recherche]);
  const lignes = React.useMemo(() => trierPlats(p.lignes, tri).filter((l) => match(l.libelle, l.categorie)), [p.lignes, tri, match]);
  return (
    <>
      <div>
        <Carte titre="Produits vendus" detail={<><span style={st.num}>{p.lignes.length}</span> <span>{pl(p.lignes.length, 'produit', 'produits')}</span></>}>
          <span style={st.numFort}>{qte(p.qte)}</span>
        </Carte>
        <Carte titre="Midi" detail={<Chf v={p.midi.ttc} />}><span style={st.numFort}>{qte(p.midi.qte)}</span></Carte>
        <Carte titre="Soir" detail={<Chf v={p.soir.ttc} />}><span style={st.numFort}>{qte(p.soir.qte)}</span></Carte>
        <Carte titre="Chiffre des plats"><Chf v={p.ttc} fort /></Carte>
      </div>

      {!recherche && p.meilleurs.length > 0 && (
        <div className="paire">
          <Section cote titre="Cinq meilleures ventes">
            {p.meilleurs.map((l) => <Rang key={l.cle} titre={l.libelle} brut><span style={st.num}>{qte(l.qte)}</span></Rang>)}
          </Section>
          {p.moinsVendus.length > 0 && (
            <Section cote titre="Cinq moins vendus">
              {p.moinsVendus.map((l) => <Rang key={l.cle} titre={l.libelle} brut><span style={st.num}>{qte(l.qte)}</span></Rang>)}
            </Section>
          )}
        </div>
      )}

      <Section titre="Par catégorie de caisse">
        {p.categories.map((c) => (
          <Rang key={c.nom} titre={c.nom} brut detail={<><span style={st.num}>{qte(c.qte)}</span> <span>{pl(c.qte, 'vendu', 'vendus')}</span></>}><Chf v={c.ttc} /></Rang>
        ))}
        {!p.categories.length && <p style={st.vide}>Vous n’avez aucun plat vendu sur cette période.</p>}
      </Section>

      <section className="groupe">
        <div className="groupe-tete">
          <h2 className="groupe-titre">Tous les produits</h2>
          <span className="stat-outils">
            <ChoixFiltre libelle="Trier" valeur={tri} options={TRIS} onChange={setTri} />
            <SearchToggle value={recherche} onChange={setRecherche} placeholder="Chercher un produit" />
          </span>
        </div>
        {lignes.length ? (
          <div className="tableau stat-lignes">
            <table>
              <thead><tr><th>Produit</th><th className="num">Total</th><th className="num">Midi</th><th className="num">Soir</th></tr></thead>
              <tbody>{lignes.map((l) => <LignePlat key={l.cle} l={l} />)}</tbody>
            </table>
          </div>
        ) : <p className="phrase">{recherche ? 'Nous n’avons pas trouvé de produit correspondant à votre recherche.' : 'Vous n’avez aucun plat vendu sur cette période.'}</p>}
      </section>
    </>
  );
}

// ── 4. Services ──
function Services({ r }) {
  return (
    <Section titre="Chaque service de la période">
      {r.services.map((s) => (
        <Rang
          key={`${s.jour}|${s.service}`}
          titre={<><span style={st.num}>{dateCH(s.jour)}</span> <span>{LIBELLES_SERVICES[s.service]}</span></>}
          detail={(
            <>
              <span style={st.num}>{s.tickets}</span> <span>{pl(s.tickets, 'ticket,', 'tickets,')}</span> <span style={st.num}>{s.couverts}</span> <span>{pl(s.couverts, 'couvert', 'couverts')}</span>
              {s.annulations ? <>{', '}<span style={st.num}>{s.annulations}</span> <span>{pl(s.annulations, 'annulé', 'annulés')}</span></> : null}
              {s.dureeMoyenneMin != null ? <>{', '}<span>table</span> <span style={st.num}>{s.dureeMoyenneMin}</span> <span>min en moyenne</span></> : null}
              {r.provisoires.includes(s.jour) ? <>{' '}<Provisoire /></> : null}
            </>
          )}
        >
          <Chf v={s.ttc} />
        </Rang>
      ))}
      {!r.services.length && <p style={st.vide}>Vous n’avez aucun service sur cette période.</p>}
    </Section>
  );
}

// ── 5. Heures d'ouverture des tickets ──
function Heures({ r }) {
  const heure = (h) => `${String(h.heure).padStart(2, '0')} h`;
  const forte = r.heures.reduce((m, h) => (!m || h.tickets > m.tickets ? h : m), null);
  return (
    <>
      {forte && (
        <BandeCouleurs>
          <CarteCouleur
            ton="soleil" titre="Tickets ouverts par heure" valeur={heure(forte)} unite="l’heure la plus chargée"
            barres={{ valeurs: r.heures.map((h) => h.tickets), libelles: r.heures.map(heure), fort: r.heures.indexOf(forte) }}
          />
        </BandeCouleurs>
      )}
      <Section titre="Heure par heure">
        {r.heures.map((h) => (
          <Rang
            key={h.heure}
            titre={<span data-no-translate>{heure(h)}</span>}
            detail={<><span style={st.num}>{h.tickets}</span> <span>{pl(h.tickets, 'ticket,', 'tickets,')}</span> <span style={st.num}>{h.couverts}</span> <span>{pl(h.couverts, 'couvert', 'couverts')}</span></>}
          >
            <Chf v={h.ttc} />
          </Rang>
        ))}
        {!r.heures.length && <p>Vous n’avez aucun ticket sur cette période.</p>}
      </Section>
    </>
  );
}

// ── 6. Personnes ──
function Personnes({ r }) {
  return (
    <Section titre="Par personne">
      {r.personnes.map((p) => (
        <Rang
          key={p.id || 'x'}
          titre={p.id ? <span data-no-translate>{p.nom}</span> : p.nom}
          detail={(
            <>
              <span style={st.num}>{p.ouverts}</span> <span>{pl(p.ouverts, 'ouvert,', 'ouverts,')}</span> <span style={st.num}>{p.encaisses}</span> <span>{pl(p.encaisses, 'encaissé', 'encaissés')}</span>
              {p.annulations ? <>{', '}<span style={st.num}>{p.annulations}</span> <span>{pl(p.annulations, 'annulation', 'annulations')}</span> <span style={st.num}>{chf(p.annulationsTtc)}</span></> : null}
              {p.remisesLignes ? <>{', '}<span style={st.num}>{p.remisesLignes}</span> <span>{pl(p.remisesLignes, 'remise', 'remises')}</span> <span style={st.num}>{chf(p.remises)}</span></> : null}
              {p.offertsLignes ? <>{', '}<span style={st.num}>{p.offertsLignes}</span> <span>{pl(p.offertsLignes, 'offert', 'offerts')}</span> <span style={st.num}>{chf(p.offertsValeur)}</span></> : null}
            </>
          )}
        >
          <Chf v={p.ttc} />
        </Rang>
      ))}
      {!r.personnes.length && <p style={st.vide}>Vous n’avez aucun ticket sur cette période.</p>}
    </Section>
  );
}

// ── 7. Journal des écarts ──
function Journal({ r }) {
  const j = r.journal;
  return (
    <>
      <div>
        <Carte titre="Annulations" detail={<Chf v={j.annulations.montant} />}><span style={st.numFort}>{j.annulations.nombre}</span></Carte>
        <Carte titre="Remises" detail={<Chf v={j.remises.montant} />}><span style={st.numFort}>{j.remises.nombre}</span></Carte>
        <Carte titre="Offerts" detail={<Chf v={j.offerts.montant} />}><span style={st.numFort}>{j.offerts.nombre}</span></Carte>
        <Carte titre="Tickets abandonnés" detail={<Chf v={j.abandons.montant} />}><span style={st.numFort}>{j.abandons.nombre}</span></Carte>
      </div>
      <Section titre="Mode test">
        <Rang
          titre="Usage du mode test"
          detail={(
            <>
              <span style={st.num}>{j.tests.entrees}</span> <span>{pl(j.tests.entrees, 'entrée,', 'entrées,')}</span> <span style={st.num}>{j.tests.sorties}</span> <span>{pl(j.tests.sorties, 'sortie,', 'sorties,')}</span>{' '}
              <span style={st.num}>{j.tests.purges}</span> <span>{pl(j.tests.purges, 'purge', 'purges')}</span>
            </>
          )}
        >
          <span style={st.num}>{j.tests.tickets}</span> <span>{pl(j.tests.tickets, 'ticket de test,', 'tickets de test,')}</span> <Chf v={j.tests.montant} />
        </Rang>
        <p style={st.vide}>Les tickets de test ne comptent dans aucun chiffre.</p>
      </Section>
      <Section titre="Journal">
        {j.entrees.map((e, i) => (
          <Rang
            key={i}
            titre={<><span>{libelleGenre(e.genre)}</span>{e.piece ? <>{' '}<span style={st.num} data-no-translate>{e.piece}</span></> : null}</>}
            detail={(
              <>
                <span style={st.num}>{dateHeureCH(e.quand)}</span>
                {e.auteur ? <>{', '}<span data-no-translate>{e.auteur}</span></> : null}
                {e.detail ? <>{', '}<span data-no-translate>{e.detail}</span></> : null}
                {e.motif ? <>{', '}<span data-no-translate>{e.motif}</span></> : null}
              </>
            )}
          >
            {e.montant != null ? <Chf v={e.montant} /> : null}
          </Rang>
        ))}
        {!j.entrees.length && <p style={st.vide}>Vous n’avez aucun écart sur cette période.</p>}
      </Section>
    </>
  );
}

// ── 8. Clients et réservations ──
function Clients({ r, noShow }) {
  const c = r.clients;
  const ligne = (titre, x, detail) => (
    <Rang
      titre={titre}
      detail={<><span style={st.num}>{x.tickets}</span> <span>{pl(x.tickets, 'ticket,', 'tickets,')}</span> <span style={st.num}>{x.couverts}</span> <span>{pl(x.couverts, 'couvert', 'couverts')}</span>{detail ? <>{', '}<span>{detail}</span></> : null}</>}
    >
      <Chf v={x.ttc} />
    </Rang>
  );
  return (
    <Section titre="Origine des tickets">
      {ligne('Sur réservation', c.reservation)}
      {ligne('De passage, à table', c.passage)}
      {ligne('Vente directe', c.direct)}
      {ligne('Comptes clients', c.comptes, 'déjà comptés ci-dessus')}
      {noShow ? (
        <Rang titre="No-show" detail="selon le rapport des réservations">
          <span style={st.num}>{noShow.tables}</span> <span>{pl(noShow.tables, 'table,', 'tables,')}</span> <span style={st.num}>{noShow.couverts}</span> <span>{pl(noShow.couverts, 'couvert', 'couverts')}</span>
        </Rang>
      ) : <p style={st.vide}>Retrouvez les réservations non honorées dans le rapport des réservations.</p>}
    </Section>
  );
}

// ── Fenêtre d'export ──
function FenetreExport({ rapport, onglet, tri, noShow, pourboires = null, comparaison, etablissement, reglages, onClose }) {
  const [enCours, setEnCours] = React.useState(false);
  const direction = rapport.niveau === 'direction';
  const options = { tri, noShow, pourboires };
  const faire = async (action, message) => {
    if (enCours) return;
    setEnCours(true);
    try {
      const erreur = await action();
      if (erreur) notify(erreur, 'error');
      else { notify(message, 'success'); onClose(); }
    } catch (e) {
      console.error('[caisse] export du rapport', e);
      notify("Nous n’avons pas pu créer le fichier. Réessayez dans un instant.", 'error');
    } finally {
      setEnCours(false);
    }
  };
  const pdf = () => faire(async () => {
    const doc = await construirePdf({ rapport, etablissement, reglages, comparaison, noShow });
    doc.save(`rapport-caisse_${rapport.periode.debut}_${rapport.periode.fin}.pdf`);
    return null;
  }, 'Synthèse PDF téléchargée.');
  const dossier = () => faire(async () => {
    const { error } = await telechargerDossier({ etablissement, reglages, debut: rapport.periode.debut, fin: rapport.periode.fin });
    return error;
  }, 'Votre dossier fiduciaire a été téléchargé.');
  return (
    <Fenetre id="caisse-rapport-export" titre="Exporter le rapport" sousTitre={<span data-no-translate>{majuscule(libellePeriodeCaisse(rapport.periode))}</span>} onClose={onClose} largeur={480}>
      {rapport.provisoire && <p style={st.alerte}>Rapport provisoire : un jour non clôturé peut encore changer.</p>}
      <Choix titre="Excel" detail="Tous les rapports de la période, une feuille par rapport." disabled={enCours} onClick={() => faire(async () => { telechargerExcel(rapport, options); return null; }, 'Classeur Excel téléchargé.')} />
      <Choix titre="CSV, tous les rapports" detail="Un fichier par rapport, dans un zip." disabled={enCours} onClick={() => faire(async () => { telechargerCsvZip(rapport, options); return null; }, 'Les fichiers CSV ont été téléchargés.')} />
      <Choix titre="CSV, ce rapport seulement" detail="Le rapport affiché, en un fichier." disabled={enCours} onClick={() => faire(async () => (telechargerCsv(rapport, onglet, options) ? null : 'Vous ne pouvez pas télécharger ce rapport séparément.'), 'Le fichier CSV a été téléchargé.')} />
      <Choix titre="PDF de synthèse" detail="La synthèse de la période, à imprimer ou à envoyer." disabled={enCours} onClick={pdf} />
      {direction && rapport.periode.type !== 'service' && (
        <Choix titre="Dossier fiduciaire" detail="Ventes, encaissements, clôtures, tickets et annulations des jours clôturés." disabled={enCours} onClick={dossier} />
      )}
    </Fenetre>
  );
}

// ── Le rapport d'une période ──
function EcranRapport({ etablissement, reglages, periode, setPeriode, jourCourant }) {
  const etabId = etablissement?.id;
  const [etat, setEtat] = React.useState({ status: 'loading', data: null, erreur: null });
  const [onglet, setOnglet] = React.useState(null);
  const [tri, setTri] = React.useState('qte');
  const [recherche, setRecherche] = React.useState('');
  const [exportOuvert, setExportOuvert] = React.useState(false);
  const tour = React.useRef(0);
  const cle = `${etabId}|${periode.type}|${periode.debut}|${periode.fin}|${periode.service || ''}`;

  const charger = React.useCallback(async () => {
    if (!etabId) return;
    const moi = ++tour.current;
    setEtat((e) => ({ ...e, status: e.data ? 'reloading' : 'loading', erreur: null }));
    const { data, error } = await lireRapport(etabId, periode);
    if (moi !== tour.current) return;
    if (error) { setEtat({ status: 'error', data: null, erreur: error }); return; }
    setEtat({ status: 'ready', data, erreur: null });
    // cle : la période, sous une forme stable.
  }, [etabId, cle]);
  React.useEffect(() => { setEtat({ status: 'loading', data: null, erreur: null }); charger(); }, [charger]);

  const rapport = etat.data?.rapport || null;
  const direction = rapport?.niveau === 'direction';
  // Les mots des rapports restent en place pendant la lecture d'une autre
  // période : le niveau rendu par la base est celui de la lecture d'avant.
  const niveauVu = React.useRef('');
  if (rapport) niveauVu.current = rapport.niveau;
  const onglets = ONGLETS.filter((o) => (!o.direction || niveauVu.current === 'direction') && !(o.horsService && periode.type === 'service'));
  const actif = onglets.some((o) => o.id === onglet) ? onglet : onglets[0]?.id;

  // No-show : lecture du rapport des réservations, sans le recalculer.
  const resas = useRapportReservations(direction ? etabId : null, periode.debut, periode.fin);
  const noShow = React.useMemo(() => {
    const d = resas.donnees;
    if (!direction || resas.status !== 'ready' || !d || d.debut > periode.debut || d.fin < periode.fin) return null;
    try {
      const aujourdhui = zurichToday();
      const bornes = { debut: periode.debut, fin: periode.fin };
      const stats = computeReservationStats({
        lignes: d.lignes, periode: bornes, comparaison: bornes, aujourdhui, reference: aujourdhui,
        service: periode.type === 'service' ? periode.service : 'tous', parametres: d.parametres, tables: d.tables,
      });
      return { tables: stats.chiffres.noShowTables, couverts: stats.chiffres.noShowCouverts };
    } catch (e) {
      console.error('[caisse] no-show du rapport', e);
      return null;
    }
  }, [direction, resas.donnees, resas.status, periode.debut, periode.fin, periode.type, periode.service]);

  // Pourboires (lot 11) : la règle de la maison, les groupes du Planning et
  // les règles de pointage (retenues par useReglagesMaison, lues par
  // heuresPointees). La lecture des heures n'est lancée qu'au niveau
  // direction, hors période de service, une fois les deux crochets lus ; un
  // crochet en échec dit l'échec, jamais un calcul sur des défauts.
  const planning = usePlanningGroupes(etabId);
  const maison = useReglagesMaison(etabId);
  const regle = reglages?.pourboires || null;
  const totalPourboires = rapport?.moyens?.pourboires ?? null;
  const voitPourboires = direction && periode.type !== 'service' && totalPourboires != null;
  const [partage, setPartage] = React.useState({ status: 'idle', data: null, erreur: null });
  const tourPartage = React.useRef(0);
  const [relirePartage, setRelirePartage] = React.useState(0);
  const groupesNoms = React.useMemo(() => planning.groupes.map((g) => ({ id: g.id, nom: g.nom })), [planning.groupes]);
  React.useEffect(() => {
    const moi = ++tourPartage.current;
    if (!voitPourboires) { setPartage({ status: 'idle', data: null, erreur: null }); return; }
    if (planning.status === 'loading' || maison.status === 'loading') { setPartage({ status: 'loading', data: null, erreur: null }); return; }
    if (planning.status === 'error' || maison.status === 'error') {
      setPartage({ status: 'error', data: null, erreur: "Catégories ou règles de pointage indisponibles. Réessayez dans un instant." });
      return;
    }
    setPartage((x) => ({ ...x, status: 'loading', erreur: null }));
    lirePartagePourboires(etabId, periode, { regle, total: totalPourboires, groupes: groupesNoms, groupeDe: planning.groupeDe })
      .then(({ data, error }) => {
        if (moi !== tourPartage.current) return;
        setPartage(error ? { status: 'error', data: null, erreur: error } : { status: 'ready', data, erreur: null });
      });
    // cle : la période, sous une forme stable.
  }, [voitPourboires, etabId, cle, regle, totalPourboires, planning.status, maison.status, groupesNoms, planning.groupeDe, relirePartage]);
  const reessayerPartage = () => {
    if (maison.status === 'error') maison.recharger?.();
    setRelirePartage((n) => n + 1);
  };

  const suivante = periodeVoisine(periode, 1);
  const peutSuivant = suivante && suivante.debut <= jourCourant;
  const changerType = (type) => {
    const jour = periode.debut <= jourCourant && periode.fin >= jourCourant ? jourCourant : periode.debut;
    setPeriode(type === 'libre' ? periodeLibre(periode.debut, periode.fin > jourCourant ? jourCourant : periode.fin) : periodeDe(type, jour, { service: periode.service || 'midi' }));
  };
  const changerDate = (champ, valeur) => {
    if (!ISO_JOUR.test(valeur)) return;
    const p = periodeLibre(champ === 'debut' ? valeur : periode.debut, champ === 'fin' ? valeur : periode.fin);
    if (p) setPeriode(p);
  };
  return (
    <div className="caisse-rapport" data-caisse-rapport={etat.status} data-caisse-niveau={rapport?.niveau || ''}>
      <div className="pile-tete no-print">
        {/* Une seule barre : la partie du rapport, la période, l'export. */}
        <div className="caisse-rapport-barre" style={{ flex: '1 1 auto' }}>
          {onglets.length > 1 && <SegmentedTabs deroulant titre="Partie du rapport" tabs={onglets} active={actif} onChange={setOnglet} />}
          <ChoixFiltre libelle="Type de période" valeur={periode.type} options={TYPES_PERIODE_CAISSE} onChange={changerType} />
          <NavPeriode
            titre={periode.type === 'libre' ? null : <span data-no-translate data-caisse-periode="">{majuscule(libellePeriodeCaisse(periode).replace(/^(semaine|année) /, ''))}</span>}
            onPrecedent={() => setPeriode(periodeVoisine(periode, -1))} onSuivant={() => setPeriode(suivante)} peutSuivant={Boolean(peutSuivant)}
          >
            {periode.type === 'libre' && (
              <span style={st.dates}>
                <input type="date" data-saisie-libre="" aria-label="Premier jour" value={periode.debut} max={jourCourant} onChange={(e) => changerDate('debut', e.target.value)} style={st.date} />
                <input type="date" data-saisie-libre="" aria-label="Dernier jour" value={periode.fin} max={jourCourant} onChange={(e) => changerDate('fin', e.target.value)} style={st.date} />
              </span>
            )}
          </NavPeriode>
          <Btn variant="primary" onClick={() => setExportOuvert(true)} disabled={!rapport} style={{ marginLeft: 'auto' }}>
            <Download size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>Exporter</span>
          </Btn>
        </div>
      </div>

      {etat.status === 'error' && (
        <div className="bandeau-alerte" role="alert">
          <span>{etat.erreur}</span>
          <Btn onClick={charger}>Réessayer</Btn>
        </div>
      )}
      {etat.status === 'loading' && <p className="phrase">Lecture en cours</p>}

      {rapport && (
        <>
          {rapport.provisoire && (
            <p className="phrase" data-ton="warning" data-caisse-provisoire="" style={{ paddingTop: 0 }}>
              <span style={{ fontWeight: 'var(--g3)' }}>Rapport provisoire.</span>{' '}
              <span style={st.num}>{rapport.provisoires.length}</span> <span>{pl(rapport.provisoires.length, "jour n’est pas clôturé :", 'jours ne sont pas clôturés :')}</span>{' '}
              <span style={st.num}>{rapport.provisoires.map(dateCH).join(', ')}</span><span>. Ses chiffres peuvent encore changer.</span>
            </p>
          )}
          {rapport.vide ? <section className="bandeau"><p className="phrase">Vous n’avez aucun ticket encaissé sur cette période.</p></section> : (
            <>
              {actif === 'synthese' && <Synthese r={rapport} comparaison={etat.data.comparaison} noShow={noShow} />}
              {actif === 'moyens' && <Moyens r={rapport} />}
              {actif === 'pourboires' && <Pourboires r={rapport} partage={partage} onReessayer={reessayerPartage} />}
              {actif === 'plats' && <Plats r={rapport} tri={tri} setTri={setTri} recherche={recherche} setRecherche={setRecherche} />}
              {actif === 'services' && <Services r={rapport} />}
              {actif === 'heures' && <Heures r={rapport} />}
              {actif === 'personnes' && <Personnes r={rapport} />}
              {actif === 'journal' && <Journal r={rapport} />}
              {actif === 'clients' && <Clients r={rapport} noShow={noShow} />}
            </>
          )}
        </>
      )}
      {exportOuvert && rapport && (
        <FenetreExport
          rapport={rapport}
          onglet={actif}
          tri={tri}
          noShow={noShow}
          pourboires={partage.status === 'ready' && partage.data?.etat === 'ok' ? partage.data : null}
          comparaison={etat.data.comparaison}
          etablissement={etablissement}
          reglages={reglages}
          onClose={() => setExportOuvert(false)}
        />
      )}
    </div>
  );
}

export default function Rapports({ etablissement, reglages }) {
  const jourCourant = jourExploitation({
    aujourdhui: zurichToday(), minutes: zurichNowMinutes(), finJournee: reglages.fin_journee, veille: (d) => zurichAjouterJours(d, -1),
  });
  const [periode, setPeriode] = React.useState(() => periodeSemaine(jourCourant));
  // Changement de maison : on repart de la semaine en cours.
  const maisonVue = React.useRef(etablissement?.id);
  React.useEffect(() => {
    if (maisonVue.current === etablissement?.id) return;
    maisonVue.current = etablissement?.id;
    setPeriode(periodeSemaine(jourCourant));
  }, [etablissement?.id, jourCourant]);
  return <EcranRapport etablissement={etablissement} reglages={reglages} periode={periode} setPeriode={setPeriode} jourCourant={jourCourant} />;
}

const st = {
  dates: { flex: '1 1 260px', maxWidth: 360, minWidth: 0, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 },
  date: {
    minHeight: 44, minWidth: 0, width: '100%', boxSizing: 'border-box', padding: '0 8px', fontFamily: 'var(--font)', fontSize: 'var(--t2)',
    color: 'var(--text)', background: 'var(--surface)', borderRadius: 'var(--r)',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',
  },
  vide: { color: 'var(--text2)', fontSize: 'var(--t2)', margin: 0, lineHeight: 1.4 },
  alerte: { color: 'var(--warning-text)', fontSize: 'var(--t2)', margin: '0 0 8px', lineHeight: 1.4 },
  provisoire: { color: 'var(--warning-text)', fontWeight: 'var(--g3)' },
  num: { fontFamily: 'var(--font-num)' },
  numFort: { fontFamily: 'var(--font-num)', fontSize: 'var(--t5)', fontWeight: 'var(--g-chiffre)', lineHeight: 1.15 },
  unite: { fontSize: 'var(--t1)', color: 'var(--text2)', fontFamily: 'var(--font)', fontWeight: 'var(--g1)' },
};
