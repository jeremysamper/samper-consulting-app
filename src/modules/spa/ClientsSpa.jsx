import { useMemo, useState } from 'react';
import { HeartPulse, MailCheck, UserPlus } from 'lucide-react';
import { Btn, SegmentedTabs } from '../../components/ui/index.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { Encart, EtatVide, jourMois, nomClient, prochainAnniversaire, st } from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Fichier clients, une bande par personne. Recherche par mots (nom, prénom,
// téléphone, e-mail, dans n'importe quel ordre) et quatre filtres : tous,
// anniversaires des 30 prochains jours, clients qui acceptent les e-mails,
// fiches archivées. Le champ de recherche reste ouvert : c'est le premier geste
// de la réception.
// ─────────────────────────────────────────────────────────────────────────────

export default function ClientsSpa({
  clients, status, statsClients, aujourdhui, filtre, setFiltre, onOuvrir, onNouveau,
}) {
  const [recherche, setRecherche] = useState('');

  const enrichis = useMemo(
    () => clients.map((c) => ({ c, anniv: prochainAnniversaire(c.dateNaissance, aujourdhui) })),
    [clients, aujourdhui]
  );

  const compte = useMemo(() => ({
    tous: clients.filter((c) => !c.archive).length,
    anniversaires: enrichis.filter(({ c, anniv }) => !c.archive && anniv && anniv.jours <= 30).length,
    emails: clients.filter((c) => !c.archive && c.consentementMarketing && c.email).length,
    archives: clients.filter((c) => c.archive).length,
  }), [clients, enrichis]);

  const visibles = useMemo(() => {
    const match = makeSearchMatcher(recherche);
    let liste = enrichis.filter(({ c }) => match(c.prenom, c.nom, c.telephone, c.email));
    liste = filtre === 'archives' ? liste.filter(({ c }) => c.archive) : liste.filter(({ c }) => !c.archive);
    if (filtre === 'anniversaires') {
      return liste.filter(({ anniv }) => anniv && anniv.jours <= 30).sort((a, b) => a.anniv.jours - b.anniv.jours);
    }
    if (filtre === 'emails') liste = liste.filter(({ c }) => c.consentementMarketing && c.email);
    return liste.sort((a, b) => nomTri(a.c).localeCompare(nomTri(b.c), 'fr'));
  }, [enrichis, recherche, filtre]);

  const filtres = [
    ['tous', 'Tous'], ['anniversaires', 'Anniversaires à venir'], ['emails', 'Acceptent les e-mails'], ['archives', 'Archivés'],
  ].map(([id, mot]) => ({ id, label: <><span>{mot}</span> <span data-no-translate>{compte[id]}</span></> }));

  return (
    <div>
      <div className="spa-barre">
        <SegmentedTabs tabs={filtres} active={filtre} onChange={setFiltre} size="sm" titre="Filtrer les clients" />
        <input
          type="search"
          className="spa-recherche"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Rechercher un client"
          aria-label="Rechercher un client"
          style={st.champ}
          autoComplete="off"
        />
      </div>

      {status === 'error' && <Encart ton="danger">Nous n’avons pas pu récupérer les clients. Nouvel essai en cours.</Encart>}

      {status === 'ready' && !clients.length && (
        <EtatVide
          titre="Premier client"
          texte="Créez une fiche ici ou en prenant un rendez-vous."
          action={onNouveau && (
            <Btn onClick={onNouveau} style={{ marginLeft: -8 }}>
              <UserPlus size={18} strokeWidth={1.75} aria-hidden="true" /> <span>Accueillir un client</span>
            </Btn>
          )}
        />
      )}
      {status === 'ready' && clients.length > 0 && !visibles.length && <EtatVide texte="Nous n’avons trouvé aucun client correspondant à votre recherche." />}

      {visibles.length > 0 && (
        <div className="bandes">
          {visibles.map(({ c, anniv }) => {
            const stat = statsClients.get(c.id);
            const accord = c.consentementMarketing && c.email;
            return (
              <button key={c.id} type="button" className="spa-ligne spa-client" data-archive={c.archive ? '' : undefined} onClick={() => onOuvrir(c)}>
                <span className="spa-ligne-corps">
                  <span className="spa-ligne-nom"><span data-no-translate>{nomClient(c)}</span></span>
                  {c.telephone || c.email
                    ? <span className="spa-ligne-detail" data-no-translate>{c.telephone || c.email}</span>
                    : <span className="spa-ligne-detail">Pas de coordonnées</span>}
                </span>
                <span className="spa-client-suite">
                  {stat ? (
                    <><span data-no-translate>{stat.nb}</span> <span>{stat.nb > 1 ? 'séances, la dernière le' : 'séance, le'}</span> <span data-no-translate>{jourMois(stat.derniere)}</span></>
                  ) : <span>Ce client n’a pas encore de séance.</span>}
                </span>
                <span className="spa-client-suite">
                  {anniv && anniv.jours <= 30 && (anniv.jours === 0
                    ? <span>Anniversaire aujourd'hui</span>
                    : <><span>Anniversaire le</span> <span data-no-translate>{jourMois(anniv.date)}</span></>)}
                </span>
                <span className="spa-client-signes">
                  {c.notesSante && <HeartPulse size={18} strokeWidth={1.75} data-sante="" aria-label="Note santé" />}
                  {accord && <MailCheck size={18} strokeWidth={1.75} aria-label="Accepte les e-mails" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const nomTri = (c) => `${c.nom || ''} ${c.prenom || ''}`.trim().toLowerCase();
