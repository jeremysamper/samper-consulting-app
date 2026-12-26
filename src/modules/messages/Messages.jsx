// ═══════════════════════════════════════════════════════════════
// MESSAGERIE PRIVÉE - conversations à deux et fils d'équipe, pour tous les rôles.
// On écrit aux personnes de son établissement, jamais à une personne masquée :
// la base en décide (messagerie_contacts et la politique pm_insert, migration
// 20261226c). Une conversation n'est lisible que par ses deux participants.
//
// Deux vues : Discussions (l'écran d'arrivée : les fils d'équipe, les
// conversations, puis les personnes à qui l'on n'a pas encore écrit) et Contacts
// (l'annuaire par pôle, puis la fiche d'une personne). Liste à gauche, fil ou
// fiche à droite ; au téléphone, la liste seule, et le fil ou la fiche en calque
// refermé par le geste retour.
//
// La page tient dans la hauteur de l'écran, en deux volets de toute la hauteur
// et sans cadre : la liste et le fil défilent chacun dans leur zone, la zone
// de saisie ne quitte pas l'écran. La ligne ouverte prend le gris du fil.
// ═══════════════════════════════════════════════════════════════

import React from 'react';
import { SegmentedTabs } from '../../components/ui/index.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useShellMode, estTactile } from '../../hooks/useShellMode.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useTeamPhones } from '../../hooks/useTeamPhones.js';
import { useHauteurRestante } from '../caisse/mesures.js';
import { formatListDate, fullName, rangerAnnuaire } from './conversations.js';
import { cleFil, poserBrouillon, viderBrouillon } from './brouillons.js';
import { useConversations, useRepere } from './useConversations.js';
import ListeDiscussions, { VideListe, libelleRole } from './ListeDiscussions.jsx';
import LigneMessagerie from './LigneMessagerie.jsx';
import Repere from './Repere.jsx';
import FilConversation from './FilConversation.jsx';
import FicheContact from './FicheContact.jsx';
import { useEnregistreur } from './useEnregistreur.js';
import { cibleDe } from './messagerie.styles.js';
import FilEquipe from './FilEquipe.jsx';
import {
  CLE_CANAUX_LUS, MAX_MESSAGE_EQUIPE, cleLu, equipeDuSoir, libelleFil, lireCanauxLus, participe, premierNonLuDuFil, resumeFils,
} from './filsEquipe.js';
import { useMessagesCanaux } from '../hebergement/hotelData.js';
import { supabase } from '../../services/supabase.js';
import { useUserSettings } from '../../hooks/useUserSettings.js';
import { useDemandeOuverture } from '../../hooks/useDemandeOuverture.js';
import { UI_STORAGE_KEYS } from '../../utils/storage.js';
import { zurichMinuitIso, zurichToday } from '../../utils/zurichTime.js';
import './messages.css';

const VUES = [
  { id: 'discussions', label: 'Discussions' },
  { id: 'contacts', label: 'Contacts' },
];

const DETAIL_FIL = {
  cuisine: 'La brigade de cuisine et la direction',
  restaurant: "L’équipe de salle et la direction",
  tous: "Toute l’équipe de votre établissement",
};

// La loupe dépliée prend toute la ligne de titre : SearchToggle garde seul
// son état ouvert, on le lit donc dans le DOM de la ligne.
function useRechercheOuverte(ref) {
  const [ouverte, setOuverte] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof MutationObserver === 'undefined') return undefined;
    const lire = () => setOuverte(Boolean(el.querySelector('.search-toggle')));
    lire();
    const mo = new MutationObserver(lire);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  });
  return ouverte;
}

// Fils d'équipe (plan 15, D5) : les fils de la personne en tête des
// discussions, chacun avec son dernier message et ses non-lus (user_settings,
// canaux_lus), puis « Écrire à l'équipe du soir » quand le planning en
// nomme. La RLS de canaux_messages ne rend que les canaux où l'on participe.
function useFilsEquipe({ etabId, user, actif }) {
  const canaux = useMessagesCanaux(etabId, { actif: Boolean(etabId) });
  const messages = React.useMemo(
    () => canaux.rows.filter((m) => ['cuisine', 'restaurant', 'tous'].includes(m.canal)),
    [canaux.rows],
  );
  const reglages = useUserSettings([CLE_CANAUX_LUS]);
  const [lus, setLus] = React.useState({});
  React.useEffect(() => {
    if (!reglages.loading) setLus(lireCanauxLus(reglages.settings[CLE_CANAUX_LUS]));
  }, [reglages.loading, reglages.settings]);
  const marquerLu = React.useCallback((canal) => {
    const cle = cleLu(etabId, canal);
    setLus((avant) => {
      const suivant = { ...avant, [cle]: new Date().toISOString() };
      Promise.resolve(reglages.setSetting(CLE_CANAUX_LUS, suivant)).catch((e) => console.warn('[messages] lecture du fil non gardée', e));
      return suivant;
    });
  }, [etabId, reglages.setSetting]);

  // Horaires du jour : seulement l'équipe du soir, lue quand le module est
  // affiché. Une lecture en échec retire simplement la ligne du soir.
  const aujourdhui = zurichToday();
  const [soir, setSoir] = React.useState([]);
  React.useEffect(() => {
    if (!etabId || !actif) return undefined;
    let vivant = true;
    supabase.from('shifts').select('id, user_id, date, debut, fin').eq('etablissement_id', etabId).eq('date', aujourdhui)
      .then(({ data, error }) => {
        if (!vivant || error) return;
        const shifts = (data || []).map((r) => ({ userId: r.user_id, date: r.date, debut: String(r.debut || '').slice(0, 5), fin: String(r.fin || '').slice(0, 5) }));
        setSoir(equipeDuSoir(shifts, aujourdhui, { sauf: user.id }));
      });
    return () => { vivant = false; };
  }, [etabId, actif, aujourdhui, user.id]);

  const fils = React.useMemo(() => resumeFils({
    role: user.role, messages, lus, etabId, moi: user.id, debutJour: zurichMinuitIso(aujourdhui),
  }), [user.role, user.id, messages, lus, etabId, aujourdhui]);

  // Noms des auteurs d'un fil. La liste des personnes à qui écrire vient d'ailleurs
  // (messagerie_contacts) : ici, seulement de quoi signer un message déjà écrit.
  const [noms, setNoms] = React.useState(() => new Map());
  React.useEffect(() => {
    if (!actif) return undefined;
    let vivant = true;
    Promise.resolve(dbService.getBridge()?.db.listProfiles())
      .then((rows) => { if (vivant && rows?.length) setNoms(new Map(rows.map((p) => [p.id, fullName(p)]))); })
      .catch((e) => console.warn('[messages] noms non lus', e));
    return () => { vivant = false; };
  }, [actif]);
  const nomDe = React.useCallback((id) => noms.get(id) || 'Ancien compte', [noms]);

  return { fils, messages, soir, lus, debutJour: zurichMinuitIso(aujourdhui), nomDe, marquerLu, inserer: canaux.inserer };
}

const Messages = ({ user, etablissement, isActive = true }) => {
  const etabId = etablissement?.id || null;
  const isMobile = useIsMobile();
  const cible = cibleDe(estTactile(useShellMode()));
  const [vue, setVue] = React.useState('discussions');
  const [selectedId, setSelectedId] = React.useState(null);
  const [ficheId, setFicheId] = React.useState(null);
  const [search, setSearch] = React.useState('');
  const composerRef = React.useRef(null);
  const cadreRef = React.useRef(null);
  const titreRef = React.useRef(null);
  const rechercheOuverte = useRechercheOuverte(titreRef);

  const conv = useConversations({ userId: user.id, etabId, actif: isActive, filId: vue === 'discussions' ? selectedId : null, search });
  const { contactDe, brouillons } = conv;
  const pret = conv.etat === 'pret';
  const fiche = ficheId ? contactDe(ficheId) : null;
  // La personne vient d'être masquée, ou n'est plus d'ici : son fil et sa fiche
  // se referment, et ne se rouvrent pas seuls si elle revient.
  React.useEffect(() => {
    if (!pret) return;
    if (selectedId && !contactDe(selectedId)) setSelectedId(null);
    if (ficheId && !contactDe(ficheId)) setFicheId(null);
  }, [pret, contactDe, selectedId, ficheId]);

  // Fil d'équipe ouvert (canal), et « pour l'équipe du soir ».
  const equipe = useFilsEquipe({ etabId, user, actif: isActive });
  const [filCanal, setFilCanal] = React.useState(null);
  const [filSoir, setFilSoir] = React.useState(false);
  const [filEnvoi, setFilEnvoi] = React.useState(false);
  // Une personne masquée ne se propose pas non plus dans l'équipe du soir.
  const soir = equipe.soir.filter((id) => contactDe(id)?.ouvert);
  const prenomsSoir = soir.map((id) => contactDe(id).prenom || fullName(contactDe(id)));

  const filOuvert = Boolean(conv.selected);
  const filEquipeOuvert = vue === 'discussions' && Boolean(filCanal);
  const ficheOuverte = vue === 'contacts' && Boolean(fiche);

  // Un vocal en cours appartient au fil où il a commencé : il est abandonné,
  // sans rien laisser, dès que ce fil n'est plus affiché (autre personne,
  // autre vue, page masquée).
  const enregistreur = useEnregistreur({
    filAffiche: isActive && filOuvert ? selectedId : null,
    expediteur: user.id,
    onEnvoye: conv.ajouter,
  });

  // Téléphone : le fil et la fiche sont des calques, « retour » ramène à la
  // liste. Une seule entrée à la fois : « Écrire » depuis la fiche referme la
  // sienne et pose celle du fil dans le même geste (historyNav l'ordonne).
  const closeThread = React.useCallback(() => setSelectedId(null), []);
  const closeFiche = React.useCallback(() => setFicheId(null), []);
  const closeFilEquipe = React.useCallback(() => { setFilCanal(null); setFilSoir(false); }, []);
  useBackLayer(isMobile && filOuvert, closeThread, 'message-thread');
  useBackLayer(isMobile && ficheOuverte, closeFiche, 'contact-fiche');
  useBackLayer(isMobile && filEquipeOuvert, closeFilEquipe, 'message-fil-equipe');

  // À l'ordinateur et à la tablette, ouvrir un fil met le curseur dans son champ.
  const viserChamp = () => { if (!isMobile) requestAnimationFrame(() => composerRef.current?.focus()); };

  // Un fil d'équipe : la conversation à deux se referme, le texte de l'alerte ou
  // les noms du soir se posent. Sans texte, celui que l'on avait commencé reste.
  const ouvrirFil = (canal, { texte = '', soir: pourLeSoir = false } = {}) => {
    const c = participe(canal, user.role) ? canal : 'tous';
    setVue('discussions');
    setFicheId(null);
    setSelectedId(null);
    setFilCanal(c);
    setFilSoir(pourLeSoir);
    if (texte) poserBrouillon(user.id, cleFil(c), texte);
    viserChamp();
  };

  // Raccourci d'une alerte (« Prévenir l'équipe ») ou de l'accueil.
  useDemandeOuverture(UI_STORAGE_KEYS.messagesOuvrir, 'sc:messages-ouvrir', (d) => {
    ouvrirFil(d.canal || 'tous', { texte: d.texte || '', soir: Boolean(d.soir) });
  });

  // Fil d'équipe affiché : il est lu.
  const messagesFil = React.useMemo(
    () => (filCanal ? equipe.messages.filter((m) => m.canal === filCanal)
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))) : []),
    [equipe.messages, filCanal],
  );
  const filAffiche = isActive && filEquipeOuvert && messagesFil.length > 0;
  const repereFil = useRepere(filAffiche ? filCanal : null, () => premierNonLuDuFil(messagesFil, {
    lu: equipe.lus[cleLu(etabId, filCanal)] || null, moi: user.id, depuis: equipe.debutJour,
  }));
  const { marquerLu } = equipe;
  const nonLusFil = equipe.fils.find((f) => f.canal === filCanal)?.nonLus || 0;
  React.useEffect(() => {
    if (filAffiche && nonLusFil > 0) marquerLu(filCanal);
  }, [filAffiche, filCanal, nonLusFil, marquerLu]);

  const filTexte = (filCanal && brouillons[cleFil(filCanal)]) || '';
  const versLeSoir = filSoir && filCanal === 'tous';
  const envoyerEquipe = async () => {
    const texte = filTexte.trim();
    if (!texte || !filCanal || filEnvoi) return;
    if (texte.length > MAX_MESSAGE_EQUIPE) {
      notifyLegacy(`Message trop long (${MAX_MESSAGE_EQUIPE} caractères au maximum)`, 'warning');
      return;
    }
    setFilEnvoi(true);
    const r = await equipe.inserer({ canal: filCanal, contenu: texte, mentions: versLeSoir ? soir : [], created_by: user.id });
    setFilEnvoi(false);
    if (r.error) { notifyLegacy('Nous n’avons pas pu envoyer le message. ' + r.error, 'error'); return; }
    viderBrouillon(user.id, cleFil(filCanal), filTexte);
    setFilSoir(false);
    marquerLu(filCanal);
    composerRef.current?.focus();
  };

  // Hauteur du cadre : le reste de la zone de contenu sous lui, mesuré contre
  // le conteneur qui défile (jamais innerHeight, faux sur iPad).
  const hauteur = useHauteurRestante(cadreRef, isActive, 0);

  const annuaire = React.useMemo(() => rangerAnnuaire({ contacts: conv.contacts, etabId, search }), [conv.contacts, etabId, search]);
  // Numéros : lus seulement quand la vue Contacts est ouverte, et seulement
  // par qui la base les laisse lire (consultant, patron).
  const telephones = useTeamPhones(vue === 'contacts' ? user.role : null);

  const openConversation = (id) => {
    setVue('discussions');
    setFicheId(null);
    closeFilEquipe();
    setSelectedId(id);
    viserChamp();
  };
  const envoyer = async () => { if (await conv.envoyer()) composerRef.current?.focus(); };

  // Vocal : depuis le micro du fil, ou depuis « Vocal » de la fiche (le fil
  // s'ouvre et l'enregistrement part dans le même geste).
  const vocal = (id) => {
    if (vue !== 'discussions' || selectedId !== id) openConversation(id);
    enregistreur.demarrer(id);
  };

  // Fils d'équipe en tête des discussions (sans recherche en cours) : un
  // toucher ouvre le fil ; « Écrire à l'équipe du soir » ouvre Toute
  // l'équipe avec les noms de ceux qui travaillent ce soir.
  const lignesEquipe = !search && equipe.fils.length > 0 && (
    <>
      <h2 className="msg-rubrique">Équipe</h2>
      {equipe.fils.map((f) => (
        <LigneMessagerie
          key={f.canal} repere={<Repere picto={f.canal} />} nom={f.libelle}
          date={f.dernier ? formatListDate(f.dernier.createdAt) : null}
          deMoi={f.dernier?.createdBy === user.id}
          apercu={f.dernier ? f.dernier.contenu : 'Vous n’avez aucun message pour le moment.'} apercuDonnee={Boolean(f.dernier)}
          brouillon={filCanal === f.canal ? '' : brouillons[cleFil(f.canal)]}
          nonLus={f.nonLus}
          actif={filCanal === f.canal && !filSoir}
          onClick={() => ouvrirFil(f.canal)}
        />
      ))}
      {soir.length > 0 && participe('tous', user.role) && (
        <LigneMessagerie
          repere={<Repere picto="soir" />} nom="Écrire à l'équipe du soir"
          apercu={prenomsSoir.join(', ')} apercuDonnee
          actif={filCanal === 'tous' && filSoir}
          onClick={() => ouvrirFil('tous', { soir: true })}
        />
      )}
    </>
  );
  const listeContacts = pret && annuaire.length > 0 ? annuaire.map((g) => (
    <React.Fragment key={g.id}>
      <h2 className="msg-rubrique">{g.label}</h2>
      {g.personnes.map((p) => (
        <LigneMessagerie
          key={p.id} repere={<Repere profile={p} />} nom={fullName(p)} nomDonnee apercu={libelleRole(p.role)}
          actif={ficheId === p.id} onClick={() => setFicheId(p.id)}
        />
      ))}
    </React.Fragment>
  )) : <VideListe etat={conv.etat} search={search} onReessayer={conv.relire} />;

  // Ligne de titre de la liste : le choix de la vue et la loupe. Dépliée, la
  // recherche prend la ligne entière ; refermée, elle s'efface et les vues
  // reviennent.
  const listPanel = (
    <div className="msg-volet msg-volet--liste">
      <div ref={titreRef} className="msg-tete">
        {!rechercheOuverte && (
          <SegmentedTabs tabs={VUES} active={vue} onChange={setVue} />
        )}
        <SearchToggle value={search} onChange={setSearch} placeholder="Rechercher une personne…" style={{ minWidth: cible, minHeight: cible }} />
      </div>
      <div className="msg-liste">
        {vue === 'contacts' ? listeContacts : (
          <>
            {lignesEquipe}
            <ListeDiscussions conv={conv} userId={user.id} filId={selectedId} search={search} onOuvrir={openConversation} />
          </>
        )}
      </div>
    </div>
  );

  const videDroite = (
    <div className="msg-volet">
      <div className="msg-fil-tete"><h2 className="groupe-titre">{vue === 'discussions' && equipe.fils.length ? 'Choisissez un fil ou une personne' : 'Choisissez une personne'}</h2></div>
      <p className="phrase" style={{ paddingBlock: 0, marginInline: 'var(--msg-bord)' }}>Une conversation à deux n’est visible que par ses deux participants.</p>
    </div>
  );

  let detail = null;
  if (ficheOuverte) {
    detail = (
      <FicheContact
        profile={fiche} tel={telephones[fiche.id]} cible={cible}
        onEcrire={() => openConversation(fiche.id)}
        onVocal={enregistreur.disponible ? () => vocal(fiche.id) : undefined}
        onRetour={isMobile ? closeFiche : undefined}
      />
    );
  } else if (filOuvert) {
    detail = (
      <FilConversation
        conv={conv} userId={user.id} composerRef={composerRef} onEnvoyer={envoyer}
        onRetour={isMobile ? closeThread : undefined} court={isMobile} cible={cible}
        enregistreur={enregistreur} onVocal={() => vocal(selectedId)}
      />
    );
  } else if (filEquipeOuvert) {
    detail = (
      <FilEquipe
        canal={filCanal} libelle={libelleFil(filCanal)} detail={DETAIL_FIL[filCanal] || null}
        messages={messagesFil} repere={repereFil} nomDe={equipe.nomDe} userId={user.id}
        composerRef={composerRef} texte={filTexte} onTexte={(v) => poserBrouillon(user.id, cleFil(filCanal), v)}
        onEnvoyer={envoyerEquipe} envoi={filEnvoi}
        mentions={versLeSoir ? prenomsSoir : []} onRetirerMentions={() => setFilSoir(false)}
        onRetour={isMobile ? closeFilEquipe : undefined} court={isMobile} cible={cible}
      />
    );
  }
  const volet = detail && <div className="msg-volet">{detail}</div>;

  return (
    <div className="msg-page">
      <div
        ref={cadreRef} className={isMobile ? 'msg-cadre' : 'msg-cadre msg-cadre--deux'}
        style={{ height: hauteur == null ? undefined : `calc(${hauteur}px + var(--bas-page, 0px))` }}
      >
        {isMobile ? volet || listPanel : <>{listPanel}{volet || videDroite}</>}
      </div>
    </div>
  );
};
export default Messages;
