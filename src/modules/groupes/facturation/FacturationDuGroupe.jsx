import { Plus } from 'lucide-react';
import { Btn, Rangee } from '../../../components/ui/index.jsx';
import { fen } from '../../../components/ui/Fenetres.jsx';
import { NUMERO_COMPLEMENTS, typeMenu } from '../typesGroupe.js';
import { convives } from '../choixMenu.js';
import {
  ETATS_FACTURE, STATUTS_DEVIS, chf, dateFr, etatDevis, etatFacture, lignesDepuisGroupe,
} from './calculs.js';
import { Montant } from './FacturationGroupes.jsx';
import { Pastille, TON_DEVIS, TON_FACTURE, sf } from './ui.jsx';
import './facturation.css';

// Onglet « Devis et factures » de la fiche d'un groupe : ce qui est relié à ce
// groupe, et un devis neuf prérempli (client, événement, convives, lignes du
// menu et des choix du client, versées dans un premier bloc par l'éditeur).

export function devisDepuisGroupe(groupe, ctx) {
  const contact = String(groupe.contact || '');
  const email = (contact.match(/[^\s,;]+@[^\s,;]+/) || [''])[0];
  const telephone = email ? contact.replace(email, '').replace(/[,;]\s*$/, '').trim() : contact;
  const menu = groupe.menuNumero ? ctx.menuDe(typeMenu(groupe), groupe.menuNumero) : null;
  const c = convives(groupe);
  return {
    groupeEvenementId: groupe.id,
    clientNom: groupe.nom,
    clientEmail: email,
    clientTelephone: telephone,
    typeGroupe: groupe.typeGroupe,
    dateEvenement: groupe.dateEvenement,
    heure: groupe.heure || '',
    nbPax: groupe.nbPax,
    convives: { adultes: c.adultes, enfants: c.enfants, vegetariens: c.vegetariens },
    // Un devis lit son menu dans son propre type : celui d'un autre type y est
    // par ses lignes.
    menuNumero: typeMenu(groupe) === groupe.typeGroupe ? groupe.menuNumero || null : null,
    lignes: lignesDepuisGroupe({ groupe, menu, complements: ctx.menuDe(typeMenu(groupe), NUMERO_COMPLEMENTS), menus: ctx.menus }),
  };
}

export default function FacturationDuGroupe({ groupe, ctx, fenetres }) {
  const { facturation, aujourdhui } = ctx;
  if (facturation.status === 'loading') return <p style={sf.remarque}>Lecture en cours</p>;
  if (facturation.status !== 'ready') return <p style={sf.remarque}>Vous ne pouvez pas consulter vos devis et factures pour l’instant.</p>;
  const devis = facturation.devis.filter((d) => d.groupeEvenementId === groupe.id);
  const idsDevis = new Set(devis.map((d) => d.id));
  const factures = facturation.factures
    .filter((f) => f.groupeEvenementId === groupe.id || (f.devisId && idsDevis.has(f.devisId)))
    .sort((a, b) => a.ordre - b.ordre);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <section>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ ...fen.rubrique, margin: 0 }}>Devis</div>
          {!groupe.annule && (
            <Btn onClick={() => fenetres.ouvrirDevis(devisDepuisGroupe(groupe, ctx))}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Nouveau devis</span>
            </Btn>
          )}
        </div>
        {devis.length === 0 && <p style={{ ...sf.remarque, margin: '4px 0 0' }}>Aucun devis pour ce groupe. Quand vous le créerez, il reprendra le menu et les choix du client.</p>}
        {devis.map((d) => {
          const e = etatDevis(d, aujourdhui);
          return (
            <Rangee
              key={d.id} brut titre={d.numero} onClick={() => fenetres.ouvrirDevis(d)}
              detail={<><span>du</span> <span data-no-translate>{dateFr(d.dateDevis)}</span></>}
              droite={<Montant valeur={d.total}><Pastille ton={TON_DEVIS[e]}>{STATUTS_DEVIS[e]?.label}</Pastille></Montant>}
            />
          );
        })}
      </section>

      {factures.length > 0 && (
        <section>
          <div style={{ ...fen.rubrique, margin: 0 }}>Factures</div>
          {factures.map((f) => {
            const e = etatFacture(f, facturation.paiements, aujourdhui);
            return (
              <Rangee
                key={f.id} titre={f.libelle || 'Facture'} onClick={() => fenetres.ouvrirFacture(f)}
                detail={f.numero ? <span data-no-translate>{f.numero}</span> : null}
                droite={<Montant valeur={f.montant}><Pastille ton={TON_FACTURE[e.etat]}>{ETATS_FACTURE[e.etat].label}</Pastille></Montant>}
              />
            );
          })}
        </section>
      )}
    </div>
  );
}
