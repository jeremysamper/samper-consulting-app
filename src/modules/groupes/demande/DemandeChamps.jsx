import { Phone } from 'lucide-react';
import { Btn, Rangee } from '../../../components/ui/index.jsx';
import PetitMot from '../../../components/ui/PetitMot.jsx';
import { nomClient } from '../../../hooks/useResaClients.js';
import { detailsClient } from '../../previsions/SuggestionsClients.jsx';
import { metaType, nomEvenement, typesProposes } from '../typesGroupe.js';
import { jourChoisi } from './demande.js';
import { ecartTelephone } from './jours.js';
import { typeDe } from './questions.js';
import { Champ, ChampNombre, DateLue, JourLu, Mots, NombreEtPas, PersonnesLues, TexteLibre } from './piecesDemande.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// La saisie d'une demande : la note d'abord, écrite comme le client parle, puis
// les cases qu'elle a remplies. Une case corrigée à la main ne bouge plus.
// ─────────────────────────────────────────────────────────────────────────────

const EXEMPLE = 'Notez la demande ou collez le message du client. Exemple : mariage le 12 juin, 80 à 100 personnes, Mme Dupont';
export function DemandeNote({ note, onNote, autoFocus, libelle = 'Note de la demande', exemple = EXEMPLE, children }) {
  return (
    <section className="dmg-note">
      <TexteLibre valeur={note} onChange={onNote} rows={3} autoFocus={autoFocus} aria-label={libelle} placeholder={exemple} spellCheck={false} />
      {children}
    </section>
  );
}

const HEURES = [{ id: '12:00', label: 'Midi' }, { id: '19:00', label: 'Soir' }];

// `fourchette` : « 80 à 100 » pour une demande ; un groupe confirmé a un seul
// nombre, entre ses deux touches. `unJour` : un seul jour d'un séjour.
export function DemandeEssentiel({ d, aujourdhui, onPoser, onRetenir, fourchette = true, unJour = false, children }) {
  const type = typeDe(d);
  // Un nom lu dans la note part avec le type qu'elle avait donné ; un nom écrit à
  // la main, ou déjà enregistré, reste.
  const nomLu = fourchette && !d.mains.includes('occasion');
  const types = typesProposes(type);
  const seule = d.dates.length === 1 ? d.dates[0] : null;
  // Un séminaire dure souvent plusieurs jours : sa fin se demande.
  const plusieursJours = !unJour && (Boolean(seule?.fin) || type === 'seminaire');
  const deux = d.nbMin && d.nbMax && d.nbMin !== d.nbMax;
  const poserDate = (date) => onPoser({ dates: date ? [jourChoisi(d, date)] : [], periode: null });
  return (
    <section className="dmg-essentiel">
      <Mots libelle="Type de groupe" choix={types.map((t) => ({ id: t.id, label: t.label }))} valeur={type || null} vidable={false} onChange={(v) => onPoser({ type: v, ...(nomLu ? { occasion: '' } : {}) })} />
      <div className="dmg-ligne">
        {d.dates.length > 1 ? (
          // Il hésite entre deux dates : on touche la sienne quand il la dit.
          <div className="dmg-case" data-manque="date">
            <span className="dmg-nom">Date à choisir</span>
            <Mots libelle="Date à choisir" choix={d.dates.map((x) => ({ id: x.date, label: <DateLue date={x.date} annee={false} /> }))} valeur={null} onChange={onRetenir} />
          </div>
        ) : (
          <>
            <Champ nom={plusieursJours ? 'Premier jour' : 'Date'} data-manque="date">
              <input type="date" className="dmg-champ dmg-champ--date" value={seule?.date || ''} min={aujourdhui} onChange={(e) => poserDate(e.target.value)} />
            </Champ>
            {plusieursJours && (
              <Champ nom="Dernier jour">
                <input type="date" className="dmg-champ dmg-champ--date" value={seule?.fin || ''} min={seule?.date || aujourdhui} disabled={!seule} onChange={(e) => onPoser({ dates: [{ ...seule, fin: e.target.value && e.target.value > seule.date ? e.target.value : null }] })} />
              </Champ>
            )}
          </>
        )}
        <div className="dmg-case" data-manque="heure">
          <label className="dmg-nom" htmlFor="dmg-heure">Heure</label>
          <span className="dmg-suite">
            <input id="dmg-heure" type="time" className="dmg-champ dmg-champ--heure" value={d.heure} onChange={(e) => onPoser({ heure: e.target.value, moment: '' })} />
            <Mots libelle="Service" choix={HEURES} valeur={d.heure || (d.moment === 'midi' ? '12:00' : d.moment === 'soir' ? '19:00' : null)} onChange={(v) => onPoser({ heure: v || '', moment: '' })} />
          </span>
        </div>
      </div>
      <div className="dmg-ligne">
        {!fourchette && (
          <div className="dmg-case" data-manque="nombre">
            <span className="dmg-nom" id="dmg-nb">Personnes</span>
            <NombreEtPas valeur={d.nbMax} aria-labelledby="dmg-nb" moins="Une personne de moins" plus="Une personne de plus" onChange={(n) => onPoser({ nbMin: n, nbMax: n })} />
          </div>
        )}
        {fourchette && <div className="dmg-case" data-manque="nombre">
          <span className="dmg-nom" id="dmg-nb">Personnes</span>
          <span className="dmg-suite" role="group" aria-labelledby="dmg-nb">
            <ChampNombre
              valeur={deux ? d.nbMin : d.nbMax} aria-label="Personnes" placeholder="0"
              onChange={(n) => onPoser({ nbMin: n, nbMax: deux ? d.nbMax : n })}
            />
            <PetitMot mot="a" />
            <ChampNombre
              valeur={deux ? d.nbMax : null} aria-label="Personnes, au plus"
              onChange={(n) => onPoser({ nbMin: d.nbMin ?? d.nbMax ?? n, nbMax: n ?? d.nbMin })}
              onSortie={() => { if (d.nbMin && d.nbMax && d.nbMax < d.nbMin) onPoser({ nbMin: d.nbMax, nbMax: d.nbMin }); }}
            />
          </span>
        </div>}
        <Champ nom="Enfants" className="dmg-case--court"><ChampNombre valeur={d.enfants} placeholder="0" onChange={(n) => onPoser({ enfants: n })} /></Champ>
        <Champ nom="Végétariens" className="dmg-case--court"><ChampNombre valeur={d.vegetariens} placeholder="0" onChange={(n) => onPoser({ vegetariens: n })} /></Champ>
        <Champ nom="Nom de l'événement" className="dmg-case--nom"><input type="text" className="dmg-champ" value={d.occasion} maxLength={80} autoComplete="off" placeholder="Exemple : baptême" onChange={(e) => onPoser({ occasion: e.target.value })} /></Champ>
      </div>
      {children}
    </section>
  );
}

const LANGUES = [{ id: 'fr', label: 'Français' }, { id: 'en', label: 'English' }, { id: 'de', label: 'Deutsch' }, { id: 'it', label: 'Italiano' }];

// Un chiffre manque ou est de trop : on le voit avant de raccrocher.
function Ecart({ telephone }) {
  const ecart = ecartTelephone(telephone);
  if (!ecart) return null;
  const n = Math.abs(ecart);
  return (
    <span className="dmg-ecart" role="status">
      <span data-no-translate="">{n}</span> <span>{ecart < 0 ? (n > 1 ? 'chiffres manquants' : 'chiffre manquant') : (n > 1 ? 'chiffres en trop' : 'chiffre en trop')}</span>
    </span>
  );
}

// Le client que l'on reconnaît : sa fiche, son dernier groupe, sa demande restée
// sans suite.
function DejaConnu({ fiches, ancien, classee, onFiche, onAncien, onReprendre }) {
  if (!fiches.length && !ancien && !classee) return null;
  return (
    <div className="dmg-connu">
      {classee && (
        <Rangee
          titre="Demande précédente" detail={<><Resume d={classee} />{classee.motif && <>, <span>{classee.motif}</span></>}</>}
          droite={<span className="dmg-geste">Reprendre</span>} onClick={onReprendre}
        />
      )}
      {ancien && (
        <Rangee
          titre={<><span>Déjà venu</span> : <span>{nomEvenement(ancien).toLowerCase()}</span></>}
          detail={<><DateLue date={ancien.dateEvenement} />, <PersonnesLues max={ancien.nbPax} />{ancien.allergiesNote ? <>, <span data-no-translate="">{ancien.allergiesNote}</span></> : null}</>}
          droite={<span className="dmg-geste">Recopier</span>}
          onClick={() => onAncien(ancien)}
        />
      )}
      {fiches.map((c) => (
        <Rangee
          key={c.id} brut titre={nomClient(c)}
          detail={<>{detailsClient(c)}{c.allergies && <>, <span>allergies</span> : <span data-no-translate="">{c.allergies}</span></>}</>}
          droite={<span className="dmg-geste">Choisir</span>}
          onMouseDown={(e) => e.preventDefault()} onClick={() => onFiche(c)}
        />
      ))}
    </div>
  );
}

export function Resume({ d }) {
  const jour = d.dates[0];
  return (
    <>
      <span>{d.occasion || (d.type ? metaType(d.type).label : 'Groupe')}</span>
      {jour && <>, <JourLu jour={jour} />{d.dates.length > 1 && <> <PetitMot mot="ou" /> <DateLue date={d.dates[1].date} /></>}</>}
      {d.nbMax ? <>, <PersonnesLues min={d.nbMin} max={d.nbMax} /></> : null}
    </>
  );
}

export function DemandeClient({ d, connu, onPoser }) {
  return (
    <section className="dmg-client" aria-labelledby="dmg-client-titre">
      <div className="dmg-tete">
        <h3 id="dmg-client-titre">Client</h3>
        <Mots libelle="Langue du client" choix={LANGUES} brut valeur={d.langue || 'fr'} vidable={false} onChange={(v) => onPoser({ langue: v })} />
      </div>
      <div className="dmg-ligne">
        <Champ nom="Nom" large data-manque="nom">
          <input type="text" className="dmg-champ" value={d.nom} autoComplete="off" onChange={(e) => onPoser({ nom: e.target.value })} />
        </Champ>
        <div className="dmg-case" data-manque="telephone">
          <label className="dmg-nom" htmlFor="dmg-tel">Téléphone</label>
          <span className="dmg-suite">
            <input id="dmg-tel" type="tel" inputMode="tel" className="dmg-champ dmg-champ--tel" value={d.telephone} autoComplete="off" onChange={(e) => onPoser({ telephone: e.target.value })} />
            {d.telephone && !ecartTelephone(d.telephone) && (
              <a className="dmg-appel" href={`tel:${d.telephone.replace(/[^0-9+]/g, '')}`} aria-label="Appeler" title="Appeler"><Phone size={20} strokeWidth={1.75} aria-hidden="true" /></a>
            )}
          </span>
          <Ecart telephone={d.telephone} />
        </div>
        <Champ nom="E-mail" large>
          <input type="email" inputMode="email" className="dmg-champ" value={d.email} autoComplete="off" autoCapitalize="none" onChange={(e) => onPoser({ email: e.target.value })} />
        </Champ>
      </div>
      <DejaConnu {...connu} />
    </section>
  );
}

// Ce que la brigade lira sur la fiche du groupe. Le texte suit les réponses
// tant que personne n'y a touché.
export function DemandeBrigade({ texte, propose, onTexte }) {
  return (
    <section className="dmg-brigade" aria-labelledby="dmg-brigade-titre">
      <div className="dmg-tete">
        <h3 id="dmg-brigade-titre">Note pour la brigade</h3>
        {texte !== propose && <Btn onClick={() => onTexte(null)}>Reprendre le texte proposé</Btn>}
      </div>
      <TexteLibre valeur={texte} onChange={onTexte} aria-labelledby="dmg-brigade-titre" />
    </section>
  );
}
