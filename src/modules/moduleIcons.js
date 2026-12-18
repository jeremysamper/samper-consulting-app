import {
  BedDouble, BookOpen, Briefcase, ChefHat, ClipboardList, Hotel, UtensilsCrossed, Gift, BrushCleaning, ChartLine, Croissant, NotebookPen, Ticket, CalendarCheck, CalendarClock, CircleQuestionMark, ConciergeBell, CookingPot, Flower2, FolderOpen,
  Gauge, LayoutGrid, ListChecks, MessageSquare, Monitor, Package, Receipt, ReceiptSwissFranc, ReceiptText, ScrollText,
  ShieldCheck, ShoppingCart, Tags, Trash2, Users, Utensils, Wallet, Wine, Wrench,
  Coffee, Star, Sparkles, Folder, CalendarDays, Calculator, TicketPercent,
} from 'lucide-react';

// Pictogramme au trait (lucide) de chaque module, pour les gros boutons de la
// page d'accueil tactile. Jamais d'emoji. Le champ `icon` de tousLesNavItems
// (symboles texte) reste celui de la palette de commandes.
const ICONES = {
  // Le compteur d'un tableau de bord (05.12.2026, à la demande de Jérémy, à
  // la place de la grille de blocs).
  dashboard: Gauge,
  planning: CalendarClock,
  messages: MessageSquare,
  journal: ScrollText,
  comptabilite: Wallet,
  notes_frais: ReceiptText,
  statistiques: ChartLine,
  cartes: BookOpen,
  inventaire: Package,
  achats: ReceiptSwissFranc,
  pertes: Trash2,
  haccp: ShieldCheck,
  sop: ListChecks,
  fiches_salle: Utensils,
  documents: FolderOpen,
  catalogue: Tags,
  consultant_tools: Wrench,
  previsions: CalendarCheck,
  groupes: Users,
  commande: ShoppingCart,
  mep: CookingPot,
  pos: Receipt,
  boissons: Wine,
  kds: Monitor,
  spa: Flower2,
  // Branche Hôtel (lot H0).
  hebergement: BedDouble,
  etages: BrushCleaning,
  demandes: ConciergeBell,
  activites: Ticket,
  passations: NotebookPen,
  repas: Croissant,
  technique: Wrench,
  faq: CircleQuestionMark,
  points: Gift,
  bons_cadeaux: TicketPercent,
};

// Module sans pictogramme attitré (ajouté au code après cette table) : grille.
export function getModuleIcon(id) {
  return ICONES[id] || LayoutGrid;
}

// Pictogramme de chaque catégorie du menu (CATEGORIES_MENU) : le rail de
// l'ordinateur et la barre de la tablette, où la catégorie n'a pas la place
// de son libellé. Distincts des pictos des modules qu'elle contient.
const ICONES_CATEGORIES = {
  cuisine: ChefHat,
  salle: UtensilsCrossed,
  administratif: ClipboardList,
  hotel: Hotel,
  consultant: Briefcase,
};

// Pictos qu'une catégorie rangée par la maison ou par la personne peut prendre
// (utils/menuConfig.js, champ `icone`). La clé est gardée en base : ne pas en
// renommer une, en ajouter seulement. Le libellé nomme le picto pour le
// lecteur d'écran du sélecteur.
export const ICONES_CATEGORIE_AU_CHOIX = [
  { cle: 'dossier', libelle: 'Dossier', Icone: Folder },
  { cle: 'toque', libelle: 'Toque', Icone: ChefHat },
  { cle: 'couverts', libelle: 'Couverts', Icone: UtensilsCrossed },
  { cle: 'marmite', libelle: 'Marmite', Icone: CookingPot },
  { cle: 'vin', libelle: 'Vin', Icone: Wine },
  { cle: 'cafe', libelle: 'Café', Icone: Coffee },
  { cle: 'equipe', libelle: 'Équipe', Icone: Users },
  { cle: 'agenda', libelle: 'Agenda', Icone: CalendarDays },
  { cle: 'liste', libelle: 'Liste', Icone: ClipboardList },
  { cle: 'calculs', libelle: 'Calculs', Icone: Calculator },
  { cle: 'stock', libelle: 'Stock', Icone: Package },
  { cle: 'hotel', libelle: 'Hôtel', Icone: Hotel },
  { cle: 'cloche', libelle: 'Réception', Icone: ConciergeBell },
  { cle: 'fleur', libelle: 'Fleur', Icone: Flower2 },
  { cle: 'mallette', libelle: 'Mallette', Icone: Briefcase },
  { cle: 'etoile', libelle: 'Étoile', Icone: Star },
  { cle: 'eclat', libelle: 'Éclat', Icone: Sparkles },
  { cle: 'grille', libelle: 'Grille', Icone: LayoutGrid },
];
const ICONES_PAR_CLE = Object.fromEntries(ICONES_CATEGORIE_AU_CHOIX.map((i) => [i.cle, i.Icone]));

// Le picto choisi l'emporte ; sinon celui de la catégorie d'origine ; sinon
// la grille (catégorie créée sans picto).
export function getCategorieIcon(id, icone = null) {
  return (icone && ICONES_PAR_CLE[icone]) || ICONES_CATEGORIES[id] || LayoutGrid;
}
