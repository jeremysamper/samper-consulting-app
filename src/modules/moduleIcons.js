import {
  BedDouble, BookOpen, Briefcase, ChefHat, ClipboardList, Hotel, UtensilsCrossed, Gift, BrushCleaning, ChartLine, Croissant, NotebookPen, Ticket, CalendarCheck, CalendarClock, CircleQuestionMark, ConciergeBell, CookingPot, Flower2, FolderOpen,
  LayoutDashboard, LayoutGrid, ListChecks, MessageSquare, Monitor, Package, Receipt, ReceiptSwissFranc, ScrollText,
  ShieldCheck, ShoppingCart, Tags, Trash2, Users, Utensils, Wallet, Wine, Wrench,
} from 'lucide-react';

// Pictogramme au trait (lucide) de chaque module, pour les gros boutons de la
// page d'accueil tactile. Jamais d'emoji. Le champ `icon` de tousLesNavItems
// (symboles texte) reste celui de la palette de commandes.
const ICONES = {
  dashboard: LayoutDashboard,
  planning: CalendarClock,
  messages: MessageSquare,
  journal: ScrollText,
  comptabilite: Wallet,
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

export function getCategorieIcon(id) {
  return ICONES_CATEGORIES[id] || LayoutGrid;
}
