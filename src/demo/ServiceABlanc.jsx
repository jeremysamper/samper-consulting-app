// Service à blanc (/demo seulement) : la caisse, le passe et la salle sur la
// même base jetable (serviceABlanc.js). Côte à côte quand la place le permet,
// un onglet chacun sinon. Ouvert par le bandeau de la démo.
import React from 'react';
import { Minus, Plus, RotateCcw, Wifi, WifiOff, X } from 'lucide-react';
import { Btn, SegmentedTabs } from '../components/ui/index.jsx';
import { LIBELLES_ETAT } from '../modules/caisse/accueilCaisse.js';
import { chfLong } from '../modules/groupes/facturation/calculs.js';
import { Carte, Compte, Etat, Ligne, Liste, Nombre } from '../modules/espaces/pieces.jsx';
import { creerServiceABlanc } from './serviceABlanc.js';
import '../modules/espaces/espaces.css';
import './serviceABlanc.css';

const TONS = { pret: 'alerte', commander: 'info', cuisine: 'neutre', suite: 'neutre', servi: 'succes', libre: 'neutre' };
const MOYENS = { carte: 'Carte', especes: 'Espèces' };
const heure = (iso) => new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const prix = (n) => <span className="esp-nombre" data-no-translate="">{chfLong(n)}</span>;
const NomTable = ({ nom }) => <><span>Table</span> <Nombre>{nom}</Nombre></>;

function etatLigne(l) {
  if (l.statut === 'servi') return ['succes', 'Servi'];
  if (l.statut === 'en_attente') return ['info', 'Pas encore envoyé'];
  return l.pret_at ? ['alerte', 'Prêt'] : ['neutre', 'En cuisine'];
}

export default function ServiceABlanc({ onFermer }) {
  const [service] = React.useState(creerServiceABlanc);
  const vue = React.useSyncExternalStore(service.abonner, service.vue);
  const caisse = React.useSyncExternalStore(service.abonner, service.vueCaisse);
  const [tableId, setTableId] = React.useState('table-4');
  const [volet, setVolet] = React.useState('caisse');
  const [message, setMessage] = React.useState(null);
  const titreId = React.useId();

  React.useEffect(() => {
    const touche = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) onFermer(); };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [onFermer]);

  // Un geste : son refus se dit, sa réussite se voit dans les trois volets.
  const faire = (r, reussite = null) => { setMessage(r.ok ? reussite : r.message); return r; };
  const recommencer = () => { service.reinitialiser(); setTableId('table-4'); setMessage('Vous pouvez recommencer le service depuis le début.'); };
  const reseau = () => {
    if (vue.reseau) { service.couperReseau(); setMessage('La caisse est hors ligne. Le passe et la salle continuent de fonctionner.'); } else {
      service.retablirReseau();
      setMessage(service.vueCaisse().file.length ? 'La connexion est rétablie. Il vous reste une vente à vérifier.' : 'La connexion est rétablie. Votre caisse est à jour.');
    }
  };
  const nbPasse = vue.bons.reduce((s, b) => s + b.plats.filter((p) => !p.pret).length, 0);
  const onglet = (mot, n) => (n ? <><span>{mot}</span> <Nombre>{n}</Nombre></> : mot);

  return (
    <div className="blanc" role="dialog" aria-modal="true" aria-labelledby={titreId} data-service-a-blanc="">
      <div className="esp-page blanc-page">
        <div className="blanc-tete">
          <div className="blanc-titre">
            <h2 id={titreId} className="esp-titre">Service à blanc</h2>
            <p className="esp-muet">Vous faites un service d’essai. Aucune commande ne sera envoyée, imprimée ou encaissée.</p>
          </div>
          <div className="blanc-gestes">
            <Btn onClick={reseau}>{vue.reseau ? <WifiOff size={18} strokeWidth={1.75} aria-hidden="true" /> : <Wifi size={18} strokeWidth={1.75} aria-hidden="true" />}{vue.reseau ? 'Couper le réseau' : 'Rétablir le réseau'}</Btn>
            <Btn onClick={recommencer}><RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />Recommencer</Btn>
            <button type="button" className="blanc-fermer" onClick={onFermer} aria-label="Fermer le service à blanc"><X size={20} strokeWidth={1.75} aria-hidden="true" /></button>
          </div>
        </div>
        <p className="blanc-message" role="status">{message}</p>
        <div className="blanc-onglets">
          <SegmentedTabs active={volet} onChange={setVolet} deroulant={false}
            tabs={[{ id: 'caisse', label: 'Caisse' }, { id: 'passe', label: onglet('Passe', nbPasse) }, { id: 'salle', label: onglet('Salle', vue.aServir.length) }]} />
        </div>
        <div className="blanc-volets">
          <div className="blanc-volet" data-volet="caisse" data-ouvert={volet === 'caisse' ? 'oui' : 'non'}>
            <Caisse service={service} vue={caisse} tableId={tableId} choisir={setTableId} faire={faire} />
          </div>
          <div className="blanc-volet" data-volet="passe" data-ouvert={volet === 'passe' ? 'oui' : 'non'}>
            <Passe service={service} vue={vue} faire={faire} />
          </div>
          <div className="blanc-volet" data-volet="salle" data-ouvert={volet === 'salle' ? 'oui' : 'non'}>
            <Salle service={service} vue={vue} faire={faire} choisir={(id) => { setTableId(id); setVolet('caisse'); }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Tables({ tables, choisie, onChoisir }) {
  return (
    <div className="esp-tables">
      {tables.map((t) => (
        <button key={t.id} type="button" className="esp-table blanc-table" data-table={t.nom} data-etat={t.etat} aria-pressed={choisie ? choisie === t.id : undefined} onClick={() => onChoisir(t.id)}>
          <span className="esp-table-nom" data-no-translate="">{t.nom}</span>
          <Etat ton={TONS[t.etat]}>{LIBELLES_ETAT[t.etat][0]}</Etat>
        </button>
      ))}
    </div>
  );
}

function Caisse({ service, vue, tableId, choisir, faire }) {
  const table = vue.tables.find((t) => t.id === tableId);
  const ticket = vue.tickets.find((t) => t.table_id === tableId) || null;
  const gardee = vue.file.find((e) => e.apercu.tableId === tableId);
  const aEnvoyer = ticket?.lignes.some((l) => l.statut === 'en_attente');
  const libres = vue.tables.filter((t) => t.id !== tableId && !t.ticket);
  // Le premier plat ouvre la table.
  const ajouter = (platId) => {
    const id = ticket?.id || faire(service.ouvrir(tableId)).ticketId;
    if (id) faire(service.ajouter(id, platId));
  };
  const regler = (moyen) => {
    // Double toucher : la vente est déjà faite, rien à redire.
    if (!service.vueCaisse().tickets.some((t) => t.id === ticket.id)) return;
    const r = service.encaisser(ticket.id, moyen);
    faire(r, r.enAttente ? 'Vous êtes hors ligne. Votre vente est conservée et sera envoyée dès le retour de la connexion.' : 'Votre paiement simulé est enregistré. La table est libre.');
  };
  const { nonPartis = 0, enCuisine = 0 } = ticket?.rappel || {};

  return (
    <Carte titre="Caisse" data-blanc="caisse">
      {!vue.reseau && <p className="blanc-coupure"><Etat ton="danger">Hors réseau</Etat> <span>Vous voyez les dernières informations que la caisse a pu récupérer.</span></p>}
      <Tables tables={vue.tables} choisie={tableId} onChoisir={choisir} />
      <h4 className="esp-poste-nom blanc-sous-titre">La carte</h4>
      <Liste>
        {vue.carte.map((p) => (
          <Ligne key={p.id} titre={p.nom} droite={prix(p.prix)} onClick={gardee ? undefined : () => ajouter(p.id)} data-plat={p.id} />
        ))}
      </Liste>
      <h4 className="esp-poste-nom blanc-sous-titre"><NomTable nom={table.nom} /></h4>
      {gardee && (
        <p className="esp-muet" data-vente-gardee={gardee.etat}>
          {gardee.etat === 'attente' ? <>{prix(gardee.apercu.total)} <span>en attente du réseau.</span></> : 'Cette table a déjà été réglée sur un autre poste. Aucun paiement supplémentaire n’a été enregistré.'}
        </p>
      )}
      {!gardee && !ticket?.lignes.length && <p className="esp-muet">Touchez un plat pour commencer la commande.</p>}
      {ticket?.lignes.length > 0 && (
        <>
          <ul className="esp-liste" data-panier="">
            {ticket.lignes.map((l) => <LigneTicket key={l.id} ligne={l} service={service} faire={faire} />)}
          </ul>
          <p className="blanc-total"><span>Total</span> <span data-total="">{prix(ticket.total)}</span></p>
          {aEnvoyer && <Btn variant="primary" onClick={() => faire(service.envoyer(ticket.id), 'Votre commande est arrivée au passe.')} style={{ width: '100%' }}>Envoyer en cuisine</Btn>}
          {(nonPartis > 0 || enCuisine > 0) && (
            <p className="esp-muet" data-rappel="">
              <span>Avant de régler :</span>{' '}
              {nonPartis > 0 && <Compte n={nonPartis} un="plat pas encore envoyé en cuisine" des="plats pas encore envoyés en cuisine" />}
              {nonPartis > 0 && enCuisine > 0 && ', '}
              {enCuisine > 0 && <Compte n={enCuisine} un="plat encore en cuisine" des="plats encore en cuisine" />}
            </p>
          )}
          <div className="blanc-reglement">
            <Btn variant={aEnvoyer ? 'ghost' : 'primary'} onClick={() => regler('carte')}>Régler par carte</Btn>
            <Btn onClick={() => regler('especes')}>Régler en espèces</Btn>
          </div>
          {libres.length > 0 && (
            <label className="blanc-transfert">
              <span>Changer de table</span>
              <select className="blanc-choix" value="" onChange={(e) => { const vers = e.target.value; if (vers && faire(service.transferer(ticket.id, vers), 'Vous avez changé de table. La commande suit la nouvelle table.').ok) choisir(vers); }}>
                <option value="">Choisir</option>
                {libres.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}
              </select>
            </label>
          )}
        </>
      )}
    </Carte>
  );
}

function LigneTicket({ ligne: l, service, faire }) {
  const id = React.useId();
  const [ton, mot] = etatLigne(l);
  const modifiable = l.statut === 'en_attente';
  return (
    <li className="esp-rang blanc-ligne" data-ligne={l.plat_id}>
      <div className="blanc-ligne-tete">
        <span id={id} className="esp-ligne-titre">{l.libelle}</span>
        {prix(l.quantite * l.prix_unitaire)}
      </div>
      <div className="blanc-ligne-tete">
        <Etat ton={ton}>{mot}</Etat>
        {modifiable ? (
          <span className="blanc-quantite">
            <button type="button" aria-label="Retirer un" aria-describedby={id} onClick={() => faire(service.quantite(l.id, l.quantite - 1))}><Minus size={16} aria-hidden="true" /></button>
            <Nombre>{l.quantite}</Nombre>
            <button type="button" aria-label="Ajouter un" aria-describedby={id} onClick={() => faire(service.quantite(l.id, l.quantite + 1))}><Plus size={16} aria-hidden="true" /></button>
          </span>
        ) : <span data-no-translate="" className="esp-nombre">× {l.quantite}</span>}
      </div>
      {modifiable
        ? <input key={l.note || ''} className="blanc-note" type="text" maxLength={120} defaultValue={l.note || ''} placeholder="Note pour la cuisine" aria-label="Note pour la cuisine" aria-describedby={id}
          onBlur={(e) => { if (e.target.value.trim() !== (l.note || '')) faire(service.noter(l.id, e.target.value)); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        : l.note && <p className="esp-ligne-detail blanc-precision">{l.note}</p>}
    </li>
  );
}

function Passe({ service, vue, faire }) {
  return (
    <Carte titre="Passe" compte={vue.bons.length || null} vide={vue.bons.length ? null : 'Vous n’avez aucun bon en cours.'} data-blanc="passe">
      {vue.bons.map((b) => (
        <section key={b.id} className="blanc-bon" data-bon={b.table}>
          <div className="blanc-ligne-tete"><h4 className="esp-poste-nom"><NomTable nom={b.table} /></h4><Nombre>{heure(b.depuis)}</Nombre></div>
          <Liste>
            {b.plats.map((p) => (
              <li key={p.id} className="esp-rang blanc-plat" data-pret={p.pret ? 'oui' : 'non'}>
                <span className="esp-ligne-corps">
                  <span className="esp-ligne-titre"><Nombre>{p.quantite}</Nombre> <span>{p.nom}</span></span>
                  {p.precisions.map((x) => <span key={x} className="blanc-precision">{x}</span>)}
                </span>
                <Btn variant={p.pret ? 'ghost' : 'primary'} onClick={() => faire(service.cocher(p.ligneId, !p.pret), p.pret ? 'Le plat a été renvoyé en cuisine.' : 'Le plat est prêt. Nous avons prévenu la salle.')}>{p.pret ? 'Rouvrir' : 'Prêt'}</Btn>
              </li>
            ))}
          </Liste>
        </section>
      ))}
    </Carte>
  );
}

function Salle({ service, vue, faire, choisir }) {
  return (
    <>
      <Carte titre="Salle" data-blanc="salle">
        <Tables tables={vue.tables} onChoisir={choisir} />
        <h4 className="esp-poste-nom blanc-sous-titre">À servir</h4>
        {vue.aServir.length === 0 ? <p className="esp-muet">Vous n’avez aucun plat en attente au passe.</p> : (
          <Liste>
            {vue.aServir.map((l) => (
              <li key={l.id} className="esp-rang blanc-plat">
                <span className="esp-ligne-corps">
                  <span className="esp-ligne-titre"><Nombre>{l.quantite}</Nombre> <span>{l.libelle}</span></span>
                  <span className="esp-ligne-detail"><NomTable nom={l.table} /></span>
                </span>
                <Btn onClick={() => faire(service.servir(l.id, true))}>Servi</Btn>
              </li>
            ))}
          </Liste>
        )}
      </Carte>
      <Carte titre="Règlements simulés" compte={vue.ventes.length || null} vide={vue.ventes.length ? null : 'Vous n’avez aucun règlement pour le moment.'} data-blanc="ventes">
        <Liste>
          {vue.ventes.map((v) => <Ligne key={v.id} titre={<NomTable nom={v.table} />} detail={MOYENS[v.moyen] || null} droite={prix(v.total)} data-vente="" />)}
        </Liste>
      </Carte>
    </>
  );
}
