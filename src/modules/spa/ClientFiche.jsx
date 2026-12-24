import { useMemo, useState } from 'react';
import { Cake, CalendarPlus, ChevronRight, Gift, HeartPulse, Leaf, Mail, MailCheck, NotebookPen, Pencil, Phone, Sprout } from 'lucide-react';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { BoutonActions, st as fenetres } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { zurichToday } from '../../utils/zurichTime.js';
import BonCarte from './BonCarte.jsx';
import SeanceForm from './SeanceForm.jsx';
import { mapBon, mapSeance, seanceVersDB, useSpaTable } from './spaData.js';
import {
  Encart, Mention, Modale, TitreSection, age, dateLongue, heureFin,
  jourComplet, jourMois, metaStatutRdv, nomClient, prochainAnniversaire,
} from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Fiche client, en volet à droite : l'agenda reste visible à côté.
//
// Dans l'ordre où le praticien en a besoin : ce qu'il faut savoir avant
// d'entrer en cabine (santé, préférences, dernier conseil), les rendez-vous à
// venir, le parcours complet des séances, puis les bons cadeaux. Chaque geste est
// dans sa partie : le compte rendu avec les séances, le bon offert avec les bons.
// ─────────────────────────────────────────────────────────────────────────────

const MOIS_ANNEE = new Intl.DateTimeFormat('fr-CH', { month: 'long', year: 'numeric', timeZone: 'Europe/Zurich' });

export default function ClientFiche({
  client, etablissementId, reservations, stats, peutGerer, peutSupprimer, peutEffacer, peutOffrir,
  onModifier, onReserver, onOffrirBon, onArchiver, onSupprimer, onExporter, onEffacer, onClose,
}) {
  const aujourdhui = zurichToday();
  const [seanceOuverte, setSeanceOuverte] = useState(null); // {} = nouvelle, sinon séance
  const [deplie, setDeplie] = useState(null);

  const seances = useSpaTable('spa_seances', etablissementId, {
    map: mapSeance, filtres: [['client_id', 'eq', client.id]], cle: client.id, order: [['date_seance', false]], limit: 500,
  });
  const bons = useSpaTable('spa_bons', etablissementId, {
    map: mapBon, filtres: [['client_id', 'eq', client.id]], cle: client.id, order: [['created_at', false]], limit: 200,
  });

  const historique = useMemo(
    () => [...seances.rows].sort((a, b) => b.dateSeance.localeCompare(a.dateSeance) || String(b.createdAt).localeCompare(String(a.createdAt))),
    [seances.rows]
  );
  const aVenir = useMemo(
    () => reservations
      .filter((r) => r.clientId === client.id && r.dateRdv >= aujourdhui && !['annulee', 'terminee', 'absent'].includes(r.statut))
      .sort((a, b) => (a.dateRdv + a.heureDebut).localeCompare(b.dateRdv + b.heureDebut)),
    [reservations, client.id, aujourdhui]
  );
  const nbAbsences = reservations.filter((r) => r.clientId === client.id && r.statut === 'absent').length;
  const bonsTries = useMemo(() => [...bons.rows].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), [bons.rows]);

  const ans = age(client.dateNaissance, aujourdhui);
  const anniv = prochainAnniversaire(client.dateNaissance, aujourdhui);
  const derniere = historique[0] || null;
  // Seul le dernier compte rendu fait foi : un conseil plus ancien a été
  // remplacé par la séance qui a suivi.
  const conseil = derniere?.prochaineSeance && derniere.prochaineSeance >= aujourdhui ? derniere : null;
  const depuis = client.createdAt ? MOIS_ANNEE.format(new Date(client.createdAt)) : null;

  async function sauverSeance(sv) {
    const valeurs = seanceVersDB(sv);
    return seanceOuverte?.id ? seances.modifier(seanceOuverte.id, valeurs) : seances.inserer(valeurs);
  }

  async function basculerBon(bon) {
    const utilise = !bon.utiliseAt;
    if (!utilise && !window.confirm(`Remettre le bon ${bon.code} comme non utilisé ?`)) return;
    if (utilise && bon.valableJusqu && bon.valableJusqu < aujourdhui
      && !window.confirm(`Ce bon a expiré le ${dateLongue(bon.valableJusqu)}. Le marquer utilisé quand même ?`)) return;
    const { error } = await bons.modifier(bon.id, { utilise_at: utilise ? new Date().toISOString() : null });
    if (error) { notify(error, 'error'); return; }
    notify(utilise ? 'Bon marqué utilisé.' : 'Bon de nouveau disponible.', 'success');
  }

  return (
    <>
      <Modale
        titre={nomClient(client)}
        brut
        sousTitre={(
          <>

            {ans !== null && <><span data-no-translate>{ans}</span> <span>ans</span></>}
            {ans !== null && depuis && <span>, </span>}
            {depuis && <><span>client depuis</span> <span data-no-translate>{depuis}</span></>}
            {client.archive && (ans !== null || depuis) && <span>. </span>}
            {client.archive && <span>La fiche a été archivée.</span>}
          </>
        )}
        volet
        largeur={640}
        onClose={onClose}
        pied={(
          <>
            <span style={{ marginRight: 'auto' }}>
              <BoutonActions
                id="spa-gerer-fiche"
                label="Gérer"
                style={fenetres.secondaire}
                titre="Gérer la fiche"
                sousTitre={<span data-no-translate>{nomClient(client)}</span>}
                sections={[{
                  items: [
                    peutGerer && {
                      titre: client.archive ? 'Réactiver la fiche' : 'Archiver la fiche',
                      detail: client.archive ? 'Retour dans la liste des clients' : 'Visible avec le filtre « Archivés »',
                      onClick: () => onArchiver(client, !client.archive),
                    },
                    // Droit d'accès et droit à l'effacement (SI3) : consultant et patron.
                    peutEffacer && { titre: 'Exporter les données', detail: 'Fiche, rendez-vous, séances et bons', onClick: () => onExporter(client) },
                    peutEffacer && { titre: 'Effacer les données', detail: 'Nom, coordonnées et notes effacés. La fiche reste, sans nom.', onClick: () => onEffacer(client) },
                    peutSupprimer && { titre: 'Supprimer la fiche', detail: 'Rendez-vous, séances et bons supprimés aussi', danger: true, onClick: () => onSupprimer(client) },
                  ],
                }]}
              />
            </span>
            {peutGerer && (
              <Btn ariaLabel="Modifier la fiche" onClick={() => onModifier(client)}>
                <Pencil size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Modifier</span>
              </Btn>
            )}
            {peutGerer && (
              <Btn variant="primary" onClick={() => onReserver(client)}>
                <CalendarPlus size={18} strokeWidth={1.75} aria-hidden="true" /> <span>Réserver un soin</span>
              </Btn>
            )}
          </>
        )}
      >
        <div className="spa-mentions">
          {client.telephone && (
            <a className="spa-contact" href={`tel:${client.telephone.replace(/\s+/g, '')}`} data-no-translate aria-label={`Appeler ${nomClient(client)}`}>
              <Phone size={17} strokeWidth={1.75} aria-hidden="true" /> {client.telephone}
            </a>
          )}
          {client.email && (
            <a className="spa-contact" href={`mailto:${client.email}`} data-no-translate aria-label={`Écrire à ${nomClient(client)}`}>
              <Mail size={17} strokeWidth={1.75} aria-hidden="true" /> {client.email}
            </a>
          )}
        </div>
        <div className="spa-mentions">
          {anniv && (
            <Mention icone={Cake} ton="alerte">
              {anniv.jours === 0 ? <span>Anniversaire aujourd'hui</span> : (
                <>
                  <span>Anniversaire le</span> <span data-no-translate>{jourMois(client.dateNaissance)}</span>
                  {anniv.jours <= 30 && <><span>, dans</span> <span data-no-translate>{anniv.jours}</span> <span>{anniv.jours > 1 ? 'jours' : 'jour'}</span></>}
                </>
              )}
            </Mention>
          )}
          {client.consentementMarketing
            ? <Mention icone={MailCheck} ton="bien">Accepte les e-mails</Mention>
            : <Mention icone={Mail}>{client.desinscritAt ? 'Désinscrit des e-mails' : "Pas d’accord e-mail"}</Mention>}
          {nbAbsences > 0 && <Etat ton="danger"><span data-no-translate>{nbAbsences}</span> <span>{nbAbsences > 1 ? 'absences' : 'absence'}</span></Etat>}
        </div>

        {/* ── Chiffres ── */}
        <div className="spa-chiffres">
          <div><b data-no-translate>{stats?.nb || historique.length || 0}</b><span>{(stats?.nb || historique.length) > 1 ? 'séances' : 'séance'}</span></div>
          <div>{derniere ? <b data-no-translate>{jourMois(derniere.dateSeance)}</b> : <b>Aucune</b>}<span>dernière visite</span></div>
          <div>{stats?.soinPrefere ? <b data-no-translate>{stats.soinPrefere}</b> : <b>Aucun</b>}<span>soin favori</span></div>
        </div>

        {/* ── Avant la séance ── */}
        {(client.notesSante || client.preferences || conseil || client.notes) && (
          <section>
            <TitreSection>Avant la séance</TitreSection>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {client.notesSante && <Encart icone={HeartPulse} ton="danger"><b>Santé :</b> <span data-no-translate>{client.notesSante}</span></Encart>}
              {client.preferences && <Encart icone={Leaf}><b>Préférences :</b> <span data-no-translate>{client.preferences}</span></Encart>}
              {conseil && (
                <Encart icone={Sprout} ton="bien">
                  <span>Revenir vers le</span> <b data-no-translate>{dateLongue(conseil.prochaineSeance)}</b>
                  {conseil.recommandations ? <span data-no-translate>{` : ${conseil.recommandations}`}</span> : '.'}
                </Encart>
              )}
              {client.notes && <Encart><span data-no-translate>{client.notes}</span></Encart>}
            </div>
          </section>
        )}

        {/* ── À venir ── */}
        {aVenir.length > 0 && (
          <section>
            <TitreSection>À venir</TitreSection>
            {aVenir.map((r) => {
              const m = metaStatutRdv(r.statut);
              return (
                <div key={r.id} className="spa-ligne spa-ligne--sans-repere">
                  <span className="spa-ligne-corps">
                    <span className="spa-ligne-nom"><span>{r.soinLibelle || 'Soin à préciser'}</span></span>
                    <span className="spa-ligne-detail">
                      <span data-no-translate>{jourComplet(r.dateRdv)}</span><span>, de </span><span data-no-translate>{r.heureDebut}</span><span> à </span><span data-no-translate>{heureFin(r.heureDebut, r.dureeMin)}</span>
                      {r.praticien && <><span> avec </span><span data-no-translate>{r.praticien}</span></>}
                    </span>
                  </span>
                  <span className="spa-ligne-fin"><Etat ton={m.ton}>{m.label}</Etat></span>
                </div>
              );
            })}
          </section>
        )}

        {/* ── Parcours des séances ── */}
        <section>
          <TitreSection
            action={(
              <Btn onClick={() => setSeanceOuverte({})}>
                <NotebookPen size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Compte rendu</span>
              </Btn>
            )}
          >
            Parcours des séances
          </TitreSection>
          {seances.status === 'error' && <Encart ton="danger">Nous n’avons pas pu récupérer l’historique. Vérifiez votre connexion.</Encart>}
          {seances.status === 'ready' && !historique.length && (
            <p className="spa-note">Aucune séance pour le moment. Vous retrouverez ici les comptes rendus de vos soins.</p>
          )}
          {historique.map((sc, i) => {
            const ouvert = deplie === sc.id || (deplie === null && i === 0);
            const details = [
              ['Observations', sc.observations], ['Produits', sc.produits],
              ['Ressenti', sc.ressenti], ['Conseils', sc.recommandations],
            ].filter(([, v]) => v);
            // Libellé : le soin (traduisible), puis la praticienne isolée en
            // data-no-translate ; « Séance » seul quand la ligne n'a ni l'un ni l'autre.
            const soin = sc.soin || (sc.praticien ? '' : 'Séance');
            const praticienne = sc.praticien ? (soin ? `, ${sc.praticien}` : sc.praticien) : null;
            return (
              <div key={sc.id} className="spa-seance">
                <button type="button" className="spa-ligne spa-ligne--sans-repere" onClick={() => setDeplie(ouvert ? '' : sc.id)} aria-expanded={ouvert}>
                  <span className="spa-ligne-corps">
                    <span className="spa-ligne-nom"><span data-no-translate>{dateLongue(sc.dateSeance)}</span></span>
                    <span className="spa-ligne-detail">
                      {soin}
                      {praticienne && <span data-no-translate>{praticienne}</span>}
                    </span>
                  </span>
                  <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
                {ouvert && (
                  <div className="spa-seance-details">
                    {details.map(([l, v]) => (
                      <div key={l}><b>{l}</b><span data-no-translate>{v}</span></div>
                    ))}
                    {!details.length && <div>Compte rendu vide.</div>}
                    {sc.prochaineSeance && (
                      <div><b>Prochaine venue conseillée</b><span data-no-translate>{dateLongue(sc.prochaineSeance)}</span></div>
                    )}
                    <div>
                      <Btn onClick={() => setSeanceOuverte(sc)}>
                        <Pencil size={16} strokeWidth={1.75} aria-hidden="true" /> <span>Modifier</span>
                      </Btn>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {/* ── Bons cadeaux ── */}
        <section>
          <TitreSection
            action={peutOffrir && (
              <Btn onClick={() => onOffrirBon(client)}>
                <Gift size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Offrir un bon</span>
              </Btn>
            )}
          >
            Bons cadeaux
          </TitreSection>
          {bons.status === 'ready' && !bonsTries.length && <p className="spa-note">Vous n’avez aucun bon émis.</p>}
          <div style={{ display: 'grid', gap: 24, paddingTop: 6 }}>
            {bonsTries.map((b) => (
              <BonCarte key={b.id} bon={b} aujourdhui={aujourdhui} compact onBasculer={() => basculerBon(b)} />
            ))}
          </div>
        </section>
      </Modale>

      {seanceOuverte && (
        <SeanceForm
          client={client}
          seance={seanceOuverte.id ? seanceOuverte : null}
          onSave={sauverSeance}
          onClose={() => setSeanceOuverte(null)}
        />
      )}
    </>
  );
}
