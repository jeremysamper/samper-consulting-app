// Messages de la base qui arrivent à l'écran avec leur code (« caisse: »,
// « note: », « ORDRE_RESERVE: »), dits en clair. La base garde ces codes : les
// dictionnaires des modules s'en servent pour reconnaître un refus. Un message
// que le module traduit déjà lui-même n'a rien à faire ici.

const PHRASES = {
  'Pour gérer les groupes, demandez au patron ou au consultant le droit « Modifier » dans Rôles & accès.': 'Pour modifier un groupe, demandez ce droit à votre responsable.',
  'ORDRE_RESERVE: assigner un ordre à une autre personne demande le droit Modifier de Technique': 'Pour réattribuer cet ordre, demandez ce droit à votre responsable.',
  "ORDRE_RESERVE: le contenu d'un ordre se corrige par son auteur tant qu'il n'est pas commencé, sinon avec le droit Modifier de Technique": 'Vous avez créé cet ordre ? Corrigez-le avant le début des travaux. Ensuite, demandez ce droit à votre responsable.',
  'ORDRE_RESERVE: relier un ordre à un plan préventif demande le droit Modifier de Technique': 'Pour relier l’ordre à un plan préventif, demandez ce droit à votre responsable.',
  'ORDRE_RESERVE: réassigner un ordre demande le droit Modifier de Technique': 'Pour réattribuer cet ordre, demandez ce droit à votre responsable.',
  "ORDRE_RESERVE: seule la personne assignée ou l'auteur fait avancer cet ordre": 'Seuls l’auteur de l’ordre et la personne qui en a la charge peuvent le faire avancer.',
  'ORDRE_RESERVE: un ordre préventif demande le droit Modifier de Technique': 'Pour créer un ordre préventif, demandez ce droit à votre responsable.',
  "caisse: annulation d'un ticket encaisse reservee a la direction": 'Seule la direction peut annuler un ticket déjà encaissé.',
  'caisse: annulation sans motif, auteur ou heure': 'Pour annuler ce ticket, précisez le motif, l’auteur et l’heure de l’annulation.',
  'caisse: categorie inconnue pour cet etablissement': 'Cette catégorie ne figure pas dans votre établissement.',
  'caisse: choix de formation invalide': 'Vérifiez le mode de formation que vous avez choisi.',
  'caisse: choix du client invalide': 'Vérifiez le choix du client.',
  'caisse: des lignes sont parties en cuisine, annulation par la direction seulement': 'Des articles sont déjà partis en cuisine. Seule la direction peut encore annuler le ticket.',
  'caisse: des lignes sont parties en cuisine, suppression par la direction seulement': 'Des articles sont déjà partis en cuisine. Seule la direction peut encore supprimer le ticket.',
  'caisse: etablissement non autorise': 'Vous n’avez pas accès à cet établissement.',
  'caisse: fiche client inconnue pour cet etablissement': 'Cette fiche client ne figure pas dans votre établissement.',
  'caisse: fusion vers un ticket non ouvert': 'Pour réunir les tickets, choisissez un ticket de destination ouvert.',
  'caisse: genre de remise inconnu': 'Choisissez un type de remise disponible.',
  'caisse: jour a cloturer manquant': 'Choisissez la journée que vous souhaitez clôturer.',
  'caisse: le client de la table se corrige depuis le ticket': 'Vous pouvez modifier le client associé à la table depuis le ticket.',
  "caisse: le client de la table se pose a l'ouverture du ticket": 'Choisissez le client de la table à l’ouverture du ticket.',
  "caisse: le numero et le scellement d'un ticket ne s'ecrivent pas depuis l'ecran": 'Vous ne pouvez pas définir le numéro ou le scellement du ticket depuis cet écran.',
  "caisse: le pourboire d'une transaction ne change qu'a l'accord du terminal": 'Le pourboire ne peut changer qu’au moment où le terminal accepte la transaction.',
  "caisse: le resultat d'une transaction de terminal ne se modifie plus": 'Vous ne pouvez plus modifier le résultat d’une transaction du terminal.',
  'caisse: ligne deja envoyee (correction par la direction seulement)': 'Cette ligne a déjà été envoyée. Seule la direction peut la corriger.',
  'caisse: nom du moyen de paiement trop long': 'Raccourcissez le nom de ce moyen de paiement.',
  "caisse: paiement d'un ticket fige (direction seulement)": 'Seule la direction peut encaisser un ticket figé.',
  'caisse: reservation inconnue pour cet etablissement': 'Nous n’avons pas retrouvé cette réservation dans votre établissement.',
  'caisse: reservation requise': 'Choisissez une réservation pour continuer.',
  'caisse: rupture reservee': 'Votre profil ne vous permet pas de signaler une rupture.',
  'caisse: seul un ticket ouvert se supprime (direction pour le reste)': 'Vous pouvez supprimer un ticket ouvert. Pour les autres tickets, adressez-vous à la direction.',
  'caisse: statut de terminal inconnu': 'Nous ne reconnaissons pas l’état du terminal.',
  'caisse: table requise (la vente directe reste anonyme)': 'Choisissez une table. En vente directe, le client reste anonyme.',
  'caisse: ticket deja scelle': 'Ce ticket a déjà été scellé.',
  'caisse: un compteur ne recule pas et ne se supprime pas': 'Vous ne pouvez ni diminuer un compteur ni le supprimer.',
  'caisse: un paiement ne se modifie pas (le retirer et le ressaisir)': 'Pour corriger un paiement, retirez-le puis saisissez-le à nouveau.',
  "caisse: un paiement par bon cadeau passe par l'encaissement": 'Pour régler avec un bon cadeau, passez par l’encaissement.',
  'caisse: un remboursement fait ne se modifie plus': 'Une fois le remboursement effectué, vous ne pouvez plus le modifier.',
  'caisse: un ticket annule ne se modifie plus': 'Ce ticket est annulé. Vous ne pouvez plus le modifier.',
  'caisse: un ticket de test ne se scelle pas': 'Vous ne pouvez pas sceller un ticket de test.',
  'caisse: un ticket encaisse ou abandonne ne se supprime pas': 'Vous ne pouvez pas supprimer un ticket encaissé ou abandonné.',
  'caisse: un ticket nait ouvert': 'Quand vous créez un ticket, il est ouvert.',
  "caisse: une categorie ne change pas d'etablissement": 'Vous ne pouvez pas transférer une catégorie vers un autre établissement.',
  'caisse: une ligne nait en attente': 'Quand vous ajoutez une ligne, elle est d’abord en attente.',
  'caisse: une transaction de terminal garde son ticket, son terminal et son montant': 'Une transaction reste associée à son ticket, à son terminal et à son montant d’origine.',
  'caisse: une transaction de terminal nait en demande': 'Chaque nouvelle transaction du terminal commence par une demande.',
  'caisse: une transaction de terminal ne se supprime pas': 'Vous ne pouvez pas supprimer une transaction du terminal.',
  'caisse_envoyer_bon: suite invalide': 'Vérifiez la suite que vous avez choisie.',
  'caisse_envoyer_bon: ticket non ouvert': 'Ce ticket n’est pas ouvert.',
  "cartes: le genre d'une carte ne change qu'avec le droit boissons": 'Pour changer le type de carte, vous devez avoir le droit de gérer les boissons.',
  'connexions: cle Brevo invalide': 'Vérifiez votre clé Brevo.',
  'kds_bump_item: ligne introuvable': 'Nous n’avons pas retrouvé cette ligne.',
  'kds_set_suite: ligne introuvable': 'Nous n’avons pas retrouvé cette ligne.',
  'note: aucun paiement sur la chambre': 'Vous ne pouvez pas utiliser le paiement sur la chambre.',
  'note: compte sans rôle': 'Aucun rôle n’est encore associé à ce compte.',
  'note: connexion requise': 'Connectez-vous pour continuer.',
  "note: l'origine d'une ligne ne se pose pas après coup": 'Indiquez l’origine de la ligne dès sa création. Vous ne pourrez pas l’ajouter ensuite.',
  'note: séjour introuvable': 'Nous n’avons pas retrouvé ce séjour.',
  'note: séjour pas en maison': 'Ce séjour n’est pas en cours dans l’établissement.',
  'note: ticket déjà porté sur une autre note': 'Ce ticket figure déjà sur une autre note.',
  'note: ticket non encaissé': 'Ce ticket n’a pas encore été encaissé.',
  'note: ticket ou séjour manquant': 'Il manque le ticket ou le séjour.',
  'note: ticket trop ancien': 'Ce ticket est trop ancien pour cette opération.',
  "note: une ligne venue de la Caisse ne s'écrit que par la Caisse": 'Seule la Caisse peut enregistrer une ligne qui provient de ce module.',
  'note: une ligne venue de la Caisse ne se modifie pas': 'Vous ne pouvez pas modifier une ligne issue de la Caisse.',
  "salle_tables: le QR d'une table se change par « Changer le QR »": 'Pour remplacer le QR code d’une table, choisissez « Changer le QR ».',
  'salle_tables: table introuvable ou droit manquant': 'Nous n’avons pas trouvé cette table ou vous n’avez pas le droit d’y accéder.',
  'ventes_jour: la source caisse est ecrite par la cloture de caisse seulement': 'Seule la clôture de caisse peut enregistrer les données issues de la caisse.',
};

// Messages qui portent une valeur : la phrase la reprend.
const MODELES = [
  [/^caisse: (.+) ne se modifie ni ne se supprime$/, (m) => `Vous ne pouvez ni modifier ni supprimer ${m[1]}.`],
  [/^caisse: paiements insuffisants \((.+) sur (.+)\)$/, (m) => `Il reste une partie du ticket à régler. Les paiements couvrent ${m[1]} sur ${m[2]}.`],
  [/^caisse: transition de terminal impossible \((.+) vers (.+)\)$/, (m) => `Vous ne pouvez pas faire passer le terminal de ${m[1]} à ${m[2]}.`],
  [/^SEJOUR_CHEVAUCHEMENT:\s*la chambre est déjà prise du (\S+) au (\S+) \((.*)\)$/s, (m) => `La chambre est déjà occupée du ${m[1]} au ${m[2]} (${m[3]}).`],
  [/^DROIT_EPUISE:\s*(.+) déjà pris sur (.+) aujourd'hui$/, (m) => `Vous avez déjà utilisé ${m[1]} sur ${m[2]} aujourd’hui.`],
  [/^DROIT_EPUISE:\s*(.+) déjà pris sur (.+) pour le séjour$/, (m) => `Vous avez déjà utilisé ${m[1]} sur ${m[2]} pour ce séjour.`],
  [/^ACTIVITE_COMPLETE:\s*il reste (.+) place\(s\) sur (.+)$/, (m) => `Il vous reste ${m[1]} ${Number(m[1]) > 1 ? 'places' : 'place'} sur ${m[2]}.`],
];

// La phrase d'un message de la base, ou null quand il n'est pas connu d'ici.
export function phraseBase(brut) {
  const t = String(brut || '').trim();
  if (Object.prototype.hasOwnProperty.call(PHRASES, t)) return PHRASES[t];
  for (const [motif, dire] of MODELES) {
    const m = motif.exec(t);
    if (m) return dire(m);
  }
  return null;
}

// Refus de la branche Hôtel, « CODE: la raison ». Un même texte sert à plusieurs
// codes : la phrase se lit sur la raison.
const RAISONS_HOTEL = {
  'ce compte est désactivé, il ne reçoit plus de nouvelle affectation': 'Compte désactivé. Choisissez une autre personne pour cette tâche.',
  'chaque article porte un libellé': 'Donnez un nom à chaque article.',
  'établissement et jour requis': 'Choisissez un établissement et un jour.',
  "l'activité n'appartient pas à cet établissement": 'Cette activité appartient à un autre établissement.',
  "l'auteur d'une ligne ne se réécrit pas au nom d'un collègue": 'Vous ne pouvez pas attribuer la création d’une ligne à un collègue.',
  "l'avancement d'une intervention passe par ses gestes (Commencer, Terminer, Valider)": 'Pour faire avancer l’intervention, choisissez « Commencer », « Terminer » ou « Valider ».',
  "l'équipement n'appartient pas à cet établissement": 'Cet équipement appartient à un autre établissement.',
  "la chambre n'appartient pas à cet établissement": 'Cette chambre appartient à un autre établissement.',
  "la chambre, le jour, le type et l'origine d'une intervention ne changent pas": 'Vous ne pouvez pas modifier la chambre, le jour, le type ou l’origine d’une intervention.',
  "la fiche client n'appartient pas à cet établissement": 'Cette fiche client appartient à un autre établissement.',
  "la fiche hôte n'appartient pas à cet établissement": 'Cette fiche hôte appartient à un autre établissement.',
  "la fiche restaurant n'appartient pas à cet établissement": 'Cette fiche restaurant appartient à un autre établissement.',
  "la fiche spa n'appartient pas à cet établissement": 'Cette fiche spa appartient à un autre établissement.',
  "la passation n'appartient pas à cet établissement": 'Cette passation appartient à un autre établissement.',
  "la personne n'appartient pas à cet établissement": 'Cette personne ne fait pas partie de votre établissement.',
  "la réservation n'appartient pas à cet établissement": 'Cette réservation appartient à un autre établissement.',
  "la tâche n'appartient pas à cet établissement": 'Cette tâche appartient à un autre établissement.',
  "le contrôle d'une intervention terminée ou annulée ne change plus": 'L’intervention est terminée ou annulée. Vous ne pouvez plus modifier son contrôle.',
  "le forfait n'appartient pas à cet établissement": 'Ce forfait appartient à un autre établissement.',
  "le groupe n'appartient pas à cet établissement": 'Ce groupe appartient à un autre établissement.',
  "le plan n'appartient pas à cet établissement": 'Ce plan appartient à un autre établissement.',
  "le séjour n'appartient pas à cet établissement": 'Ce séjour appartient à un autre établissement.',
  "le tarif n'appartient pas à cet établissement": 'Ce tarif appartient à un autre établissement.',
  "les dates de l'occupant sortent du séjour": 'Les dates de présence de l’occupant doivent être comprises dans les dates du séjour.',
  'modifier les articles demande le droit Modifier de Repas hôtel': 'Pour modifier les articles, demandez ce droit à votre responsable.',
  "porter une commande sur la note demande le droit Modifier d'Hébergement": 'Pour ajouter une commande à la note, demandez ce droit à votre responsable.',
  'quantité et prix sont des nombres positifs': 'Saisissez une quantité et un prix supérieurs à zéro.',
  'quantité positive et prix non négatif': 'Saisissez une quantité supérieure à zéro et un prix supérieur ou égal à zéro.',
  'répartir et régler les interventions demande la gouvernance des étages': 'Pour répartir et régler les interventions, vous devez être responsable des étages.',
  "une chambre ne change pas d'établissement": 'Vous ne pouvez pas attribuer cette chambre à un autre établissement.',
  'une commande se porte sur la note une fois livrée': 'Une fois la commande livrée, vous pouvez la porter sur la note.',
  "une demande ne change pas d'établissement": 'Vous ne pouvez pas transférer cette demande vers un autre établissement.',
  "une fiche hôte ne change pas d'établissement": 'Vous ne pouvez pas transférer une fiche hôte vers un autre établissement.',
  "une ligne ne change pas d'établissement": 'Vous ne pouvez pas transférer cette ligne vers un autre établissement.',
  "une personne mentionnée n'appartient pas à cet établissement": 'L’une des personnes mentionnées ne fait pas partie de votre établissement.',
  "vous n'avez pas accès à cet établissement": 'Vous n’avez pas accès à cet établissement.',
};

export function phraseHotel(brut) {
  const raison = String(brut || '').trim().replace(/^[A-Z][A-Z0-9_]*:\s*/, '');
  return Object.prototype.hasOwnProperty.call(RAISONS_HOTEL, raison) ? RAISONS_HOTEL[raison] : null;
}
