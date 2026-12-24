import { useState } from 'react';
import { X } from 'lucide-react';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../components/ui/Fenetres.jsx';
import { LIMITES, erreurQuestion } from '../../reservation/questionsEnLigne.js';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { Ligne } from '../compte/sections/reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Réglage « Questions au client » de la réservation en ligne (lot 18), dans
// la section des réglages (ReglagesTableEnLigne.jsx). Patron et consultant :
// la règle d'écriture de reservation_en_ligne_parametres le garde en base.
//
// Une ou deux questions à choix, posées au visiteur avant l'envoi. La réponse
// arrive comme une étiquette de la réservation. Une question se lit sur une
// ligne et s'écrit dans sa fenêtre ; rien ne part en base avant le bouton
// « Enregistrer » de la section.
// ─────────────────────────────────────────────────────────────────────────────

// Identifiant donné à la création, jamais recalculé ensuite.
const nouvelId = () => `q${Date.now().toString(36)}${Math.floor(Math.random() * 36 * 36).toString(36)}`.slice(0, 24);

export default function QuestionsEnLigneReglage({ questions = [], onChange }) {
  const liste = Array.isArray(questions) ? questions : [];
  const [edition, setEdition] = useState(null); // { rang, question }, rang -1 : une question neuve
  const fermer = () => setEdition(null);
  const garder = (question) => {
    onChange(edition.rang < 0 ? [...liste, question] : liste.map((q, i) => (i === edition.rang ? question : q)));
    fermer();
  };
  const retirer = () => { onChange(liste.filter((_, i) => i !== edition.rang)); fermer(); };

  return (
    <Ligne
      colonne titre="Questions au client"
      aide="Une ou deux questions à choix. La réponse devient une étiquette sur la réservation."
    >
      <div className="resl-questions">
        {liste.map((q, i) => (
          <Rangee
            key={q.id} brut titre={q.libelle}
            detail={(
              <>
                <span data-no-translate="">{q.choix.join(', ')}</span>
                {q.obligatoire && <>. <span>Réponse obligatoire</span></>}
              </>
            )}
            droite={<span className="regl-action">Modifier</span>}
            onClick={() => setEdition({ rang: i, question: q })}
          />
        ))}
      </div>
      {liste.length < LIMITES.questions && (
        <div className="regl-gestes">
          <Btn onClick={() => setEdition({ rang: -1, question: { id: nouvelId(), libelle: '', choix: ['', ''], obligatoire: false } })}>Ajouter une question</Btn>
        </div>
      )}
      {edition && (
        <FenetreQuestion
          key={edition.question.id} depart={edition.question} neuve={edition.rang < 0}
          onGarder={garder} onRetirer={retirer} onClose={fermer}
        />
      )}
    </Ligne>
  );
}

function FenetreQuestion({ depart, neuve, onGarder, onRetirer, onClose }) {
  const [question, setQuestion] = useState(depart);
  const maj = (champs) => setQuestion((q) => ({ ...q, ...champs }));
  const erreur = erreurQuestion(question);
  const commencee = Boolean(question.libelle.trim() || question.choix.some((c) => c.trim()));
  return (
    <Fenetre
      id="resa-question" titre={neuve ? 'Nouvelle question' : 'Question au client'} onClose={onClose}
      pied={(
        <>
          {!neuve && <Btn variant="danger" onClick={onRetirer} style={{ marginRight: 'auto' }}>Retirer</Btn>}
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={Boolean(erreur)} onClick={() => onGarder(question)}>{neuve ? 'Ajouter la question' : 'Appliquer'}</Btn>
        </>
      )}
    >
      <label style={fst.section}>
        <span style={fst.label}>Question</span>
        <input type="text" value={question.libelle} maxLength={LIMITES.longueur} placeholder="Formule" onChange={(e) => maj({ libelle: e.target.value })} style={fst.champ} />
      </label>
      <div style={fst.section} role="group" aria-label="Choix proposés">
        <span style={fst.label}>Choix proposés</span>
        {question.choix.map((c, k) => (
          // Les choix n'ont pas d'identifiant : la place sert de clé (un choix
          // retiré décale les suivants, sans perte de saisie).
          <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
            <input
              type="text" aria-label="Choix proposé" value={c} maxLength={LIMITES.longueur}
              placeholder={k === 0 ? 'Menu du marché' : k === 1 ? 'À la carte' : ''}
              onChange={(e) => maj({ choix: question.choix.map((x, j) => (j === k ? e.target.value : x)) })}
              style={{ ...fst.champ, flex: '1 1 auto', width: 'auto', minWidth: 0 }}
            />
            {question.choix.length > LIMITES.choixMin && (
              <button type="button" className="picto" aria-label="Retirer ce choix" onClick={() => maj({ choix: question.choix.filter((_, j) => j !== k) })}>
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
        {question.choix.length < LIMITES.choixMax && (
          <div className="regl-gestes"><Btn onClick={() => maj({ choix: [...question.choix, ''] })}>Ajouter un choix</Btn></div>
        )}
      </div>
      <LigneInterrupteur checked={question.obligatoire === true} onChange={() => maj({ obligatoire: question.obligatoire !== true })} label="Réponse obligatoire">Réponse obligatoire</LigneInterrupteur>
      {erreur && commencee && <p className="phrase" data-ton="warning" role="status" style={{ padding: 0 }}>{erreur}</p>}
    </Fenetre>
  );
}
