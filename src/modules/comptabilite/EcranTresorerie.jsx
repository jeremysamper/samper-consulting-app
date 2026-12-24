import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import Echeancier from '../factures-achats/Echeancier.jsx';
import { dateLongue } from '../inventaire/facturesLogic.js';
import { caMoyenParJour, previsionTresorerie, SEMAINES_PREVISION } from './tresorerie.js';
import { ajouterJours, libellePeriode } from './periodesCompta.js';
import { Chf, chfEntier, dateCH, pluriel } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Trésorerie (droit « Régler les factures ») : la prévision des 8 prochaines
// semaines (règle D18) : entrées estimées, sorties prévues (factures, charges
// fixes, TVA, salaires estimés), solde estimé depuis le dernier relevé
// importé (somme des comptes quand il y en a plusieurs). Un relevé de plus de
// 7 jours le dit : les paiements faits depuis ne sont pas déduits. Toucher une
// semaine déplie ses sorties. Puis les factures à régler, l'échéancier de
// Factures & achats réutilisé tel quel. Lecture seule.
// ─────────────────────────────────────────────────────────────────────────────

const somme = (semaines, lire) => semaines.reduce((x, s) => x + (lire(s) || 0), 0);

// Les huit semaines d'un coup d'oeil : ce qui sort, par quinzaine (jaune), où
// va le solde (blanc), ce que les entrées laissent après les sorties (bleu).
function Couleurs({ p, soldeDepart, dateSolde }) {
  const sorties = somme(p.semaines, s => s.sorties.total);
  const connues = p.semaines.every(s => s.entrees != null);
  const entrees = connues ? somme(p.semaines, s => s.entrees) : null;
  const reste = connues ? entrees - sorties : null;
  const quinzaines = [];
  for (let i = 0; i < p.semaines.length; i += 2) quinzaines.push(p.semaines.slice(i, i + 2));
  const soldeA = (k) => p.semaines[k]?.solde;
  const montant = (v) => <span style={v < 0 ? { color: 'var(--danger-text)' } : undefined}><Chf v={v} entier /></span>;
  const parts = [
    { id: 'factures', valeur: somme(p.semaines, s => s.sorties.factures), mot: 'factures', couleur: 'var(--serie-2)' },
    { id: 'salaires', valeur: somme(p.semaines, s => s.sorties.salaires), mot: 'salaires', couleur: 'var(--serie-1)' },
    { id: 'charges', valeur: somme(p.semaines, s => s.sorties.charges), mot: 'charges fixes', couleur: 'var(--text3)' },
    { id: 'tva', valeur: somme(p.semaines, s => s.sorties.tva), mot: 'TVA', couleur: 'var(--serie-3)' },
    { id: 'reste', valeur: reste, mot: 'reste', couleur: 'var(--arc-libre)' },
  ].filter(x => x.valeur > 0).map(x => ({ ...x, texte: chfEntier(x.valeur) }));
  return (
    <BandeCouleurs data-huit-semaines="">
      <CarteCouleur
        ton="soleil" titre="Sorties prévues" sous="par quinzaine, sur huit semaines" valeur={chfEntier(sorties)} unite="CHF"
        vide={sorties > 0 ? null : 'Vous n’avez aucune sortie prévue dans les huit prochaines semaines.'}
        barres={{
          valeurs: quinzaines.map(q => somme(q, s => s.sorties.total)),
          textes: quinzaines.map(q => chfEntier(somme(q, s => s.sorties.total))),
          libelles: quinzaines.map(q => dateCH(q[0].debut).slice(0, 5)),
          fort: 0,
        }}
      />
      <CarteCouleur
        titre="Solde estimé"
        vide={soldeDepart == null ? 'Importez un relevé bancaire pour partir du solde réel.' : soldeA(0) == null ? 'Il nous manque des jours de chiffre d’affaires pour estimer vos entrées.' : null}
        lignes={[
          { id: 'depart', titre: 'Dernier relevé', detail: dateSolde ? dateCH(dateSolde) : null, droite: montant(soldeDepart) },
          { id: 'quatre', titre: 'Dans quatre semaines', droite: montant(soldeA(3)) },
          { id: 'huit', titre: 'Dans huit semaines', droite: montant(soldeA(7)) },
        ]}
      />
      <CarteCouleur
        ton="ciel" titre="Reste après les sorties"
        sous={connues ? <><span>sur</span> <Chf v={entrees} entier /> <span>d’entrées estimées</span></> : null}
        valeur={reste < 0 ? <span style={{ color: 'var(--danger-text)' }}>{chfEntier(reste)}</span> : chfEntier(reste)} unite="CHF"
        vide={connues ? null : 'Il nous manque des jours de chiffre d’affaires pour estimer vos entrées.'}
        arc={connues && reste >= 0 && entrees > 0 ? { total: entrees, parts } : null}
      />
    </BandeCouleurs>
  );
}

// Une sortie d'une semaine dépliée : son nom, ses échéances, son total.
function Sortie({ id, libelle, v, items = [] }) {
  return (
    <Rangee
      className="compta-sous" data-sortie={id} titre={libelle} droite={<Chf v={v} />}
      detail={items.length ? items.map(x => <span key={x.cle} style={{ display: 'block' }}>{x.texte}</span>) : null}
    />
  );
}

export default function EcranTresorerie({
  docs, charges, chargesAbsentes, decomptesTva, salaireMensuel, moisSalaires, direction, parJour, aujourdhui, solde, onRegler,
}) {
  const [ouverte, setOuverte] = React.useState(null);
  const ca = React.useMemo(() => caMoyenParJour(parJour, aujourdhui), [parJour, aujourdhui]);
  const echeancesTva = React.useMemo(() => (decomptesTva || []).map(d => ({
    date: d.periode.echeance, montant: d.etat.due, libelle: d.periode.libelle,
  })), [decomptesTva]);
  const soldeDepart = solde?.montant ?? null;
  const dateSolde = solde?.date || null;
  // Relevé ancien : les factures réglées et charges payées depuis manquent.
  const ancien = soldeDepart != null && !!dateSolde && dateSolde < ajouterJours(aujourdhui, -7);
  const p = React.useMemo(() => previsionTresorerie({
    aujourdhui, semaines: SEMAINES_PREVISION, docs, charges, echeancesTva, salaireMensuel: direction ? salaireMensuel : null,
    caMoyenJour: ca.moyenne, soldeDepart,
  }), [aujourdhui, docs, charges, echeancesTva, direction, salaireMensuel, ca.moyenne, soldeDepart]);
  const tvaIncompletes = (decomptesTva || []).filter(d => d.etat.ventesCompletes === false && d.periode.echeance >= aujourdhui && d.periode.echeance <= p.fin);

  return (
    <div className="pile" data-tresorerie="">
      <Couleurs p={p} soldeDepart={soldeDepart} dateSolde={dateSolde} />

      {ancien && (
        <p className="phrase" data-ton="warning" data-releve-ancien="">
          <span>Relevé du</span> <span>{dateCH(dateSolde)}</span> <span>: les paiements suivants ne sont pas comptés. Importez un relevé plus récent.</span>
        </p>
      )}
      {tvaIncompletes.map(d => (
        <p key={d.periode.debut} className="phrase" data-ton="warning" data-tva-incomplete="">
          <span>{d.periode.libelle}</span> <span>: chiffre d’affaires incomplet, TVA à vérifier.</span>
        </p>
      ))}

      <GroupeListe titre="Semaine par semaine" data-prevision="">
        {p.semaines.map((s, k) => {
          const deplie = ouverte === s.debut;
          const Chevron = deplie ? ChevronDown : ChevronRight;
          const chiffre = s.solde ?? s.cumul;
          return (
            <React.Fragment key={s.debut}>
              <Rangee
                data-semaine={k + 1} aria-expanded={deplie} onClick={() => setOuverte(deplie ? null : s.debut)}
                avant={<Chevron size={18} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />}
                titre={k === 0 ? 'Cette semaine' : <><span>Semaine du</span> <span>{dateLongue(s.debut, { sansAnnee: true })}</span></>}
                detail={(
                  <>
                    <span>sorties prévues</span> <Chf v={s.sorties.total} entier />
                    {s.entrees != null && <>, <span>entrées estimées</span> <Chf v={s.entrees} entier /></>}
                  </>
                )}
                droite={(
                  <span data-solde-semaine="" style={chiffre < 0 ? { color: 'var(--danger-text)' } : undefined}>
                    <Chf v={chiffre} entier />
                    <span className="rangee-detail" style={{ display: 'block' }}>{s.solde != null ? 'solde estimé' : 'flux cumulé'}</span>
                  </span>
                )}
              />
              {deplie && (
                <>
                  <Sortie
                    id="factures" libelle="Factures" v={s.sorties.factures}
                    items={s.detail.factures.map(x => ({
                      cle: x.facture.id,
                      texte: (
                        <>
                          <span data-no-translate>{x.facture.fournisseurNom || 'Nous n’avons pas pu récupérer le fournisseur.'}</span>
                          {x.enRetard ? <>{x.facture.fournisseurNom ? ', ' : ' '}<span style={{ color: 'var(--danger-text)' }}>en retard</span></> : <>{x.facture.fournisseurNom ? ', ' : ' '}<span>le</span> <span>{dateCH(x.facture.dateEcheance)}</span></>}
                          {', '}{x.montant == null ? <span>TTC à saisir</span> : <Chf v={x.montant} />}
                        </>
                      ),
                    }))}
                  />
                  <Sortie
                    id="charges" libelle="Charges fixes" v={s.sorties.charges}
                    items={s.detail.charges.map(x => ({
                      cle: `${x.charge.id}-${x.date}`,
                      texte: <><span data-no-translate>{x.charge.libelle}</span>, <span>le</span> <span>{dateCH(x.date)}</span>, <Chf v={x.montant} /></>,
                    }))}
                  />
                  <Sortie
                    id="tva" libelle="TVA" v={s.sorties.tva}
                    items={s.detail.tva.map(x => ({ cle: x.date, texte: <><span>{x.libelle}</span>, <span>le</span> <span>{dateCH(x.date)}</span></> }))}
                  />
                  <Sortie id="salaires" libelle="Salaires estimés" v={s.sorties.salaires} />
                </>
              )}
            </React.Fragment>
          );
        })}
      </GroupeListe>
      {p.sansEcheance.n > 0 && (
        <p className="phrase">
          <span>{p.sansEcheance.n}</span> <span>{pluriel(p.sansEcheance.n, 'facture sans échéance n’est pas placée dans les semaines.', 'factures sans échéance ne sont pas placées dans les semaines.')}</span>
        </p>
      )}

      <Precisions data-tresorerie-notes="">
        <p>
          {soldeDepart != null && solde.comptes > 1
            ? <><span>Solde de départ :</span> <Chf v={soldeDepart} /><span>, somme des derniers relevés de</span> <span>{solde.comptes}</span> <span>comptes, le plus ancien au</span> <span>{dateCH(dateSolde)}</span>.</>
            : soldeDepart != null
              ? <><span>Solde de départ :</span> <Chf v={soldeDepart} /> <span>au</span> <span>{dateCH(dateSolde)}</span><span>, dernier relevé importé.</span></>
              : solde ? 'Le dernier relevé ne donne pas de solde de fin : flux seuls.'
                : 'Importez un relevé bancaire pour partir du solde réel.'}
        </p>
        <p>
          {ca.moyenne != null
            ? 'Entrées estimées : moyenne du chiffre d’affaires des 28 derniers jours.'
            : 'Il nous manque des jours de chiffre d’affaires pour estimer vos entrées.'}
        </p>
        <p>
          {!direction ? 'Salaires : réservés à la direction, pas comptés ici.'
            : salaireMensuel != null
              ? <><span>Salaires estimés : coût du personnel de</span> <span>{libellePeriode(moisSalaires)}</span><span>, compté le dernier jour du mois.</span></>
              : 'Salaires : pas encore estimés, pas comptés ici.'}
        </p>
        {chargesAbsentes && <p>Charges fixes : pas encore activées, pas comptées ici.</p>}
        <p>TVA : montant estimé de chaque décompte, à son échéance.</p>
      </Precisions>

      <Echeancier docs={docs} aujourdhui={aujourdhui} onRegler={onRegler} />
    </div>
  );
}
