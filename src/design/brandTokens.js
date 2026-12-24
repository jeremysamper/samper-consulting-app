// ─────────────────────────────────────────────────────────────────────────────
// Samper Consulting brand tokens for EXPORTS (generated PDFs, printable views,
// export previews).
//
// This is the only place an export may take a colour, a family or a type size
// from. Nothing warm survives here: no gold, no beige, no cream, no warm grey.
// Screen UI keeps its own CSS custom properties (var(--accent), var(--surface)
// and friends) and is out of this file's scope: the two systems meet only in
// `THEME_VAR_OVERRIDES`, which resolves the screen tokens to brand hex when a
// live component is captured for print.
// ─────────────────────────────────────────────────────────────────────────────

export const BRAND = {
  color: {
    primary:    '#003042',  // brand blue: titles, table headers, strong rules
    accent:     '#4F818F',  // side bars, accent rules
    tint:       '#E9F0F3',  // total rows and highlighted blocks
    zebra:      '#F4F8F9',  // alternating rows
    rule:       '#CFDBE0',  // outline rules
    ruleLight:  '#E2EAEE',  // inner rules
    ink:        '#26313A',  // body text
    stone:      '#5A6C75',  // notes, secondary mentions
    white:      '#FFFFFF',
  },
  font: {
    serif:       'Lora',          // voice: titles, block titles, amounts
    serifItalic: 'LoraItalic',    // italic notes
    label:       'PoppinsMedium', // labels, sentence case
    body:        'PoppinsLight',  // body copy and cells
  },
  size: {
    title: 14.5, sectionLabel: 7.2, blockTitle: 9.2,
    body: 8, cell: 7.2, amount: 8, amountLarge: 11, note: 7,
  },
  charSpace: { sectionLabel: 0, label: 0, title: 0.9 },
  page: { marginMm: 18 },
};

// Status colours. A compliance register has to say "out of range" in a way a
// health inspector reads at a glance, so these two survive as the single
// non-brand hues of the system. They are desaturated towards the brand blue so
// they sit in the palette rather than shout over it.
export const BRAND_STATUS = {
  ok: '#2F6B4F',
  alert: '#A8322D',
};

// Direct-thermal media (the DK-11209 label roll) has neither colour nor grey:
// the print head either burns a dot or does not. Brand blue would come out as a
// muddy dither and a cold-room label would lose the contrast it exists for, so
// labels print in solid ink and take their identity from the typography alone.
export const THERMAL = { ink: '#000000' };

// jsPDF wants colour components, not strings.
export const rgb = (hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

// Same tokens, pre-split for jsPDF calls: doc.setTextColor(...PDF.primary).
export const PDF = {
  primary:   rgb(BRAND.color.primary),
  accent:    rgb(BRAND.color.accent),
  tint:      rgb(BRAND.color.tint),
  zebra:     rgb(BRAND.color.zebra),
  rule:      rgb(BRAND.color.rule),
  ruleLight: rgb(BRAND.color.ruleLight),
  ink:       rgb(BRAND.color.ink),
  stone:     rgb(BRAND.color.stone),
  white:     rgb(BRAND.color.white),
  ok:        rgb(BRAND_STATUS.ok),
  alert:     rgb(BRAND_STATUS.alert),
  thermalInk: rgb(THERMAL.ink),
};

// ─── Inventory statement (Excel + PDF) ──────────────────────────────────────
// The single deliberate exception to the "nothing warm" rule above. The
// inventory statement reproduces, cell for cell, the workbook Jeremy hands to
// the establishments (Le Rucher, August 2026): navy title band, gold header,
// cream zebra, Arial. Asked for explicitly on 27.09.2026 ("exactement comme
// ça"). To move it onto the brand palette, point these five at BRAND.color.
export const INVENTAIRE_MODELE = {
  titre:  '#1E3A5F', // title band and TOTAL row
  entete: '#B8860B', // table header
  zebra:  '#F5F0E6', // alternating rows (odd data rows)
  filet:  '#BFBFBF', // cell borders
  note:   '#595959', // packaging column
  source: '#808080', // suppliers and documents column
};

// Rule weights, in millimetres of line width. Named rather than repeated so a
// document never invents its own hierarchy of strokes.
export const RULE = {
  strong: 0.56,   // 1.6 pt: under the document title
  accentBar: 0.78, // 2.2 pt: identity block side bar
  medium: 0.3,
  hair: 0.15,
};

// ─── Screen tokens resolved to brand hex for capture and print ──────────────
// html2canvas cannot parse oklch() and the print window inherits nothing from
// the app document, so every CSS custom property a captured component may use
// is redeclared here in hex. Values are the brand palette, not the screen
// palette: a captured view must come out looking like a brand document.
export const THEME_VAR_OVERRIDES = `
  .pdf-render-root, .pdf-render-root * {
    --bg: ${BRAND.color.white};
    --bg2: ${BRAND.color.zebra};
    --surface: ${BRAND.color.white};
    --surface2: ${BRAND.color.zebra};
    --border: ${BRAND.color.rule};
    --border2: ${BRAND.color.ruleLight};
    --text: ${BRAND.color.ink};
    --text2: ${BRAND.color.stone};
    --text3: ${BRAND.color.stone};
    --accent: ${BRAND.color.primary};
    --accent2: ${BRAND.color.accent};
    --accent-encre: ${BRAND.color.primary};
    --accent-light: ${BRAND.color.tint};
    --accent-bd: ${BRAND.color.rule};
    --on-accent: ${BRAND.color.white};
    --serie-1: ${BRAND.color.primary};
    --serie-2: #c2410c;
    --serie-3: #1e40af;
    --serie-4: #047857;
    --serie-5: #7e22ce;
    --serie-6: #92400e;
    /* Palette des boutons de la Caisse (app.css), valeurs claires en hex. */
    --caisse-rouge: #ffd8d4;
    --caisse-orange: #fedec4;
    --caisse-jaune: #efe5c0;
    --caisse-anis: #ddebc7;
    --caisse-vert: #d1eed1;
    --caisse-turquoise: #c0f0e9;
    --caisse-ciel: #c0eefa;
    --caisse-bleu: #c7eaff;
    --caisse-indigo: #dbe4fd;
    --caisse-violet: #e9deff;
    --caisse-fuchsia: #f6daf7;
    --caisse-rose: #ffd8e9;
    --caisse-rouge-vif: #feb5ae;
    --caisse-orange-vif: #fbbb87;
    --caisse-jaune-vif: #dfca7d;
    --caisse-anis-vif: #bcd68e;
    --caisse-vert-vif: #a1dca2;
    --caisse-turquoise-vif: #77e0d3;
    --caisse-ciel-vif: #76dbf3;
    --caisse-bleu-vif: #96d3fe;
    --caisse-indigo-vif: #b7c9fe;
    --caisse-violet-vif: #d3bdfe;
    --caisse-fuchsia-vif: #ecb4ef;
    --caisse-rose-vif: #fdb0d4;
    --caisse-gris: #e4e4e4;
    --caisse-ardoise: #c3cbd4;
    --caisse-sable: #efe3cf;
    --caisse-caramel: #e7c3a2;
    --nav: ${BRAND.color.primary};
    --nav-text: ${BRAND.color.white};
    --nav-active: ${BRAND.color.tint};
    --nav-border: ${BRAND.color.ruleLight};
    --nav-grad: ${BRAND.color.primary};
    --nav-text-active: ${BRAND.color.white};
    --nav-accent: ${BRAND.color.accent};
    --nav-glow: none;
    --sh-xs: none;
    --sh-sm: none;
    --sh: none;
    --sh-lg: none;
    --glow-accent: none;
    --glow-soft: none;
    --focus-ring: transparent;
    --grad-brand: ${BRAND.color.primary};
    --grad-scrim: rgba(0, 22, 32, 0.55);
    --grad-accent-wash: ${BRAND.color.tint};
    --ambient: none;
    --filtre-photo: none;
    --voile-fond: rgba(0, 22, 32, 0.45);
    --voile-fond-plein: rgba(0, 22, 32, 0.6);
    --cx-fond: #ffffff;
    --cx-marque: #003042;
    --cx-marque-encre: #efe8dd;
    --cx-titre: #003042;
    --cx-encre: #082938;
    --cx-encre2: #476a7b;
    --cx-champ: #ffffff;
    --cx-bord: #b6c4ca;
    --cx-bord-doux: #cddae1;
    --cx-filet: #d0dde1;
    --cx-action: #003042;
    --cx-sur-action: #ffffff;
    --cx-doux: #f4f7f8;
    --cx-halo: #e1ecef;
    --cx-teinte-1: #e3eff2;
    --cx-teinte-1-encre: #144f62;
    --cx-teinte-2: #f2ebde;
    --cx-teinte-2-encre: #7b562d;
    --cx-teinte-3: #e1eee9;
    --cx-teinte-3-encre: #24594e;
    --cx-teinte-4: #e9e9f1;
    --cx-teinte-4-encre: #464d74;
    --cx-teinte-5: #ede6e1;
    --cx-teinte-5-encre: #764937;
    --cx-teinte-6: #dbe8ef;
    --cx-teinte-6-encre: #2c4f68;
    --qr-fond: ${BRAND.color.white};
    --qr-encre: ${BRAND.color.ink};
    --success-bg: ${BRAND.color.tint};
    --success-bg-soft: ${BRAND.color.zebra};
    --success-text: ${BRAND_STATUS.ok};
    --success-bd: ${BRAND.color.rule};
    --success-strong: ${BRAND_STATUS.ok};
    --danger-bg: ${BRAND.color.tint};
    --danger-bg-soft: ${BRAND.color.zebra};
    --danger-text: ${BRAND_STATUS.alert};
    --danger-bd: ${BRAND.color.rule};
    --danger-strong: ${BRAND_STATUS.alert};
    --interdit: ${BRAND_STATUS.alert};
    --sur-interdit: ${BRAND.color.white};
    --warning-bg: ${BRAND.color.tint};
    --warning-bg-soft: ${BRAND.color.zebra};
    --warning-text: ${BRAND.color.stone};
    --warning-bd: ${BRAND.color.rule};
    --warning-strong: ${BRAND.color.stone};
    --info-bg: ${BRAND.color.tint};
    --info-bg-soft: ${BRAND.color.zebra};
    --info-text: ${BRAND.color.primary};
    --info-bd: ${BRAND.color.rule};
    --info-strong: ${BRAND.color.accent};
    --controle-bg: ${BRAND.color.tint};
    --controle-text: ${BRAND.color.primary};
    --controle-bd: ${BRAND.color.rule};
    /* Rôles d'Office (app.css) : chacun reprend la valeur de marque du jeton
       qu'il remplace à l'écran, pour qu'une vue capturée sorte comme avant
       (bouton secondaire sans contour, texte d'accent en pétrole). */
    --btn-fond: ${BRAND.color.zebra};
    --btn-texte: ${BRAND.color.primary};
    --btn-bord: transparent;
    --selection: ${BRAND.color.tint};
    --ton-doux: ${BRAND.color.tint};
    --filet: ${BRAND.color.tint};
    --bloc-midi: #fcebdc;
    --bloc-soir: #e0eaf8;
    --bloc-longue: #dff0e4;
    --bloc-simple: ${BRAND.color.tint};
    --zone-demi: ${BRAND.color.zebra};
    --damier: ${BRAND.color.tint};
    --zone: ${BRAND.color.white};
    --champ-bord: ${BRAND.color.rule};
    --onglet: ${BRAND.color.primary};
    --lien: ${BRAND.color.primary};
    --icone: ${BRAND.color.stone};
    --coche: ${BRAND.color.primary};
    --nav-marque: ${BRAND.color.white};
    --toast-fond: ${BRAND.color.primary};
    --toast-texte: ${BRAND.color.white};
    --toast-succes: ${BRAND.color.white};
    --toast-danger: ${BRAND.color.white};
    --toast-alerte: ${BRAND.color.white};
    --logo-fond: ${BRAND.color.primary};
    --barre-fond: ${BRAND.color.primary};
    --barre-texte: ${BRAND.color.white};
    --barre-icone: ${BRAND.color.white};
    --barre-survol: ${BRAND.color.primary};
    --barre-actif: ${BRAND.color.accent};
    --barre-actif-texte: ${BRAND.color.white};
    --barre-actif-icone: ${BRAND.color.white};
    --barre-filet: ${BRAND.color.accent};
    --barre-pastille: ${BRAND.color.white};
    --barre-pastille-texte: ${BRAND.color.primary};
    --barre-rapide: ${BRAND.color.white};
    --barre-rapide-texte: ${BRAND.color.primary};
    /* Direction Galet : le fond d'un groupe de pilules sort en fond zébré ;
       les cartes de mise en avant sortent en document de marque (aplat
       pétrole et texte blanc pour la sombre, teinte de marque et encre pour
       les deux pastel). */
    --piste: ${BRAND.color.zebra};
    --carte-nuit: ${BRAND.color.primary};
    --carte-nuit-texte: ${BRAND.color.white};
    --carte-nuit-doux: ${BRAND.color.white};
    --carte-nuit-piste: #2d5868;
    --carte-nuit-tuile: ${BRAND.color.accent};
    --carte-nuit-danger: ${BRAND.color.white};
    --carte-nuit-alerte: ${BRAND.color.white};
    --carte-nuit-succes: ${BRAND.color.white};
    --carte-nuit-info: ${BRAND.color.white};
    --carte-nuit-action: ${BRAND.color.white};
    --carte-nuit-action-texte: ${BRAND.color.primary};
    --carte-soleil: ${BRAND.color.tint};
    --carte-soleil-texte: ${BRAND.color.ink};
    --carte-soleil-trait: ${BRAND.color.ink};
    --carte-ciel: ${BRAND.color.tint};
    --carte-ciel-texte: ${BRAND.color.ink};
    --degrade-nuit: ${BRAND.color.primary};
    --degrade-soleil: ${BRAND.color.tint};
    --degrade-ciel: ${BRAND.color.tint};
    --medaille-or: #d9a93a;
    --medaille-argent: #c3cbd1;
    --medaille-bronze: #c98a5c;
    --medaille-texte: ${BRAND.color.ink};
    --medaille-ruban: ${BRAND.color.primary};
    /* Fond personnel, modes Dépoli et Contraste (apparence.css) : une vue
       capturée ne montre ni l'image ni le verre, ses teintes sortent en
       blanc comme les cartes. */
    --verre-teinte-voile-haut: ${BRAND.color.white};
    --verre-teinte-voile-milieu: ${BRAND.color.white};
    --verre-teinte-voile-bas: ${BRAND.color.white};
    --verre-teinte-laterale: ${BRAND.color.white};
    --verre-teinte-barre: ${BRAND.color.white};
    --verre-teinte-cadre: ${BRAND.color.white};
    --verre-teinte-dialogue: ${BRAND.color.white};
  }
`;

// @font-face block for the print window and any captured DOM. Same four static
// instances jsPDF embeds, so an on-screen preview and the produced file share
// one typography. Paths are absolute: the print window is a blank document with
// no base URL of its own.
export const PRINT_FONT_FACES = `
  @font-face { font-family: 'Lora'; src: url('/fonts/Lora-Regular.ttf') format('truetype'); font-weight: 400; font-style: normal; font-display: block; }
  @font-face { font-family: 'Lora'; src: url('/fonts/Lora-Italic.ttf') format('truetype'); font-weight: 400; font-style: italic; font-display: block; }
  @font-face { font-family: 'Poppins'; src: url('/fonts/Poppins-Light.ttf') format('truetype'); font-weight: 300; font-style: normal; font-display: block; }
  @font-face { font-family: 'Poppins'; src: url('/fonts/Poppins-Medium.ttf') format('truetype'); font-weight: 500; font-style: normal; font-display: block; }
`;

// Stylesheet for the browser's own print dialog (Ctrl+P on the app), as opposed
// to the export buttons, which go through pdfUtils and its dedicated sheet.
// Built from the tokens rather than written into app.css, so this file stays
// the only place a colour or a family is declared for a printed page.
// Installed once at boot by installBrandPrintStyles().
export const BROWSER_PRINT_CSS = `
  @media print {
    @page { size: A4 portrait; margin: ${BRAND.page.marginMm}mm; }
    html, body {
      background: ${BRAND.color.white};
      color: ${BRAND.color.ink};
      font-family: 'Poppins', sans-serif;
      font-weight: 300;
    }
    /* Aucun gras : la hiérarchie passe par le corps, la couleur et la famille.
       Ni ombre ni dégradé, qui ne survivent pas au papier. */
    body * {
      font-weight: 300 !important;
      box-shadow: none !important;
      text-shadow: none !important;
      background-image: none !important;
    }
    h1, h2, h3 { font-family: 'Lora', serif; color: ${BRAND.color.primary}; }
    th {
      background: ${BRAND.color.primary} !important;
      color: ${BRAND.color.white} !important;
      font-family: 'Poppins', sans-serif;
      font-weight: 500 !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    td { border-bottom: 0.5pt solid ${BRAND.color.ruleLight}; }
  }
`;

// CSS families for web-side export markup. No system face is ever named: the
// stacks end on a generic category keyword only, so a browser that failed to
// fetch the file still lands in the right register instead of on a face
// somebody chose.
export const WEB_FONT = {
  serif: "'Lora', serif",
  body: "'Poppins', sans-serif",
};

// The three typographic levels, as ready-made CSS fragments. A printable view
// composes these instead of restating a family, a weight and a letterspacing.
export const WEB_TYPE = {
  // Voice: document title, block titles, amounts.
  voice: { fontFamily: WEB_FONT.serif, fontWeight: 400 },
  voiceItalic: { fontFamily: WEB_FONT.serif, fontWeight: 400, fontStyle: 'italic' },
  // Label: section titles, table headers, row labels.
  label: { fontFamily: WEB_FONT.body, fontWeight: 500, letterSpacing: 0 },
  // Data: body copy, cells, lists.
  data: { fontFamily: WEB_FONT.body, fontWeight: 300 },
};
