import {
  BedDouble, BookOpen, Briefcase, Gift, BrushCleaning, ChartLine, Croissant, NotebookPen, Ticket, CalendarCheck, CalendarClock, CircleQuestionMark, ConciergeBell, CookingPot, Flower2, FolderOpen,
  Gauge, LayoutGrid, ListChecks, MessageSquare, Monitor, Package, Receipt, ReceiptSwissFranc, ReceiptText, ScrollText,
  ShieldCheck, ShoppingCart, Tags, Trash2, Users, Utensils, Wallet, Wine, Wrench,
  Calculator, GraduationCap, LifeBuoy, TicketPercent,
} from 'lucide-react';

// Pictogramme au trait (lucide) de chaque module : menu, barre du haut et
// palette « Aller à ». Jamais d'emoji.
const ICONES = {
  // Le compteur d'un tableau de bord (05.12.2026, à la demande de Jérémy, à
  // la place de la grille de blocs).
  dashboard: Gauge,
  planning: CalendarClock,
  messages: MessageSquare,
  journal: ScrollText,
  comptabilite: Wallet,
  notes_frais: ReceiptText,
  // Hors menu : au pied de la barre, au-dessus des réglages.
  signalements: LifeBuoy,
  tutoriels: GraduationCap,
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
  consultant_tools: Briefcase,
  previsions: CalendarCheck,
  groupes: Users,
  commande: ShoppingCart,
  mep: CookingPot,
  pos: Receipt,
  caisse: Calculator,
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
