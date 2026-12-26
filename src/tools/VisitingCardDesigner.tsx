import { useRef, useState } from 'react';
import {
  Download,
  Printer,
  Upload,
  Plus,
  Trash2,
  Phone,
  Mail,
  Globe,
  MapPin,
  MessageCircle,
  RotateCw,
  Move,
  Eye,
  EyeOff,
  Check,
  Layers,
} from 'lucide-react';
import StudioShell from './studio-shared/StudioShell';
import { useUndoRedo } from './studio-shared/useUndoRedo';
import { QrBadge } from './studio-shared/QrAndBarcode';
import {
  elementToCanvas,
  exportCanvasesToPdf,
  exportCardsToA4SheetPdf,
  exportElementToImage,
  printCanvasImages,
  readImageFileAsDataUrl,
  sanitizeFilename,
} from './studio-shared/exportEngine';

type CardSide = 'front' | 'back';
type Orientation = 'landscape' | 'portrait';
type BgMode = 'solid' | 'gradient';
type TextAlign = 'left' | 'center' | 'right';
type CustomElementKind = 'text' | 'rect' | 'circle' | 'line';

interface CustomElement {
  id: string;
  side: CardSide;
  kind: CustomElementKind;
  text: string;
  x: number; // percent 0-100
  y: number; // percent 0-100
  width: number; // px relative to base card
  height: number; // px relative to base card
  color: string;
  bgColor: string;
  fontSize: number;
  rotation: number;
  bold: boolean;
}

interface CardStyle {
  bgMode: BgMode;
  bgColor: string;
  bgColor2: string;
  gradientAngle: number;
  accentColor: string;
  textColor: string;
  mutedColor: string;
  fontFamily: string;
  fontScale: number;
  align: TextAlign;
  borderWidth: number;
  borderColor: string;
  borderRadius: number;
  shadow: boolean;
  showQr: boolean;
  showLogo: boolean;
  showPhoto: boolean;
  showSocials: boolean;
  backHeadline: string;
  backTagline: string;
  backServices: string;
  pattern: 'none' | 'corner-slash' | 'side-bar' | 'top-band' | 'subtle-grid';
}

interface CardFields {
  businessName: string;
  tagline: string;
  personName: string;
  designation: string;
  phone: string;
  whatsapp: string;
  email: string;
  website: string;
  address: string;
  instagram: string;
  linkedin: string;
  facebook: string;
}

interface CardProject {
  templateId: string;
  orientation: Orientation;
  widthIn: number;
  heightIn: number;
  showGuides: boolean;
  fields: CardFields;
  frontStyle: CardStyle;
  backStyle: CardStyle;
  logoUrl: string;
  photoUrl: string;
  elements: CustomElement[];
}

interface CardTemplate {
  id: string;
  name: string;
  category: string;
  front: Partial<CardStyle>;
  back: Partial<CardStyle>;
  sample?: Partial<CardFields>;
}

const FONT_OPTIONS = [
  { label: 'Inter / Modern Sans', value: '"Inter", system-ui, sans-serif' },
  { label: 'Poppins / Geometric', value: '"Poppins", "Segoe UI", sans-serif' },
  { label: 'Georgia / Classic Serif', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Trebuchet / Clean Display', value: '"Trebuchet MS", sans-serif' },
  { label: 'Courier / Technical Mono', value: '"Courier New", monospace' },
];

const TEMPLATES: CardTemplate[] = [
  {
    id: 'modern',
    name: 'Modern Business',
    category: 'Business',
    front: {
      bgMode: 'gradient',
      bgColor: '#0f172a',
      bgColor2: '#1e3a8a',
      gradientAngle: 135,
      accentColor: '#38bdf8',
      textColor: '#ffffff',
      mutedColor: '#cbd5e1',
      pattern: 'corner-slash',
      borderWidth: 0,
      borderRadius: 10,
      align: 'left',
    },
    back: {
      bgMode: 'solid',
      bgColor: '#0f172a',
      bgColor2: '#1e293b',
      accentColor: '#38bdf8',
      textColor: '#ffffff',
      mutedColor: '#cbd5e1',
      pattern: 'top-band',
      align: 'center',
    },
  },
  {
    id: 'corporate',
    name: 'Corporate Executive',
    category: 'Corporate',
    front: {
      bgMode: 'solid',
      bgColor: '#ffffff',
      bgColor2: '#f8fafc',
      accentColor: '#1d4ed8',
      textColor: '#0f172a',
      mutedColor: '#475569',
      pattern: 'side-bar',
      borderWidth: 1,
      borderColor: '#cbd5e1',
      borderRadius: 6,
      align: 'left',
    },
    back: {
      bgMode: 'solid',
      bgColor: '#1e3a8a',
      bgColor2: '#1d4ed8',
      accentColor: '#60a5fa',
      textColor: '#ffffff',
      mutedColor: '#dbeafe',
      pattern: 'none',
      align: 'center',
    },
  },
  {
    id: 'minimal',
    name: 'Minimal Clean',
    category: 'Minimal',
    front: {
      bgMode: 'solid',
      bgColor: '#fafafa',
      bgColor2: '#f1f5f9',
      accentColor: '#18181b',
      textColor: '#18181b',
      mutedColor: '#52525b',
      pattern: 'none',
      borderWidth: 1,
      borderColor: '#e4e4e7',
      borderRadius: 4,
      align: 'center',
      fontFamily: 'Georgia, "Times New Roman", serif',
    },
    back: {
      bgMode: 'solid',
      bgColor: '#18181b',
      bgColor2: '#27272a',
      accentColor: '#a1a1aa',
      textColor: '#fafafa',
      mutedColor: '#d4d4d8',
      pattern: 'none',
      align: 'center',
      fontFamily: 'Georgia, "Times New Roman", serif',
    },
  },
  {
    id: 'medical',
    name: 'Medical Professional',
    category: 'Healthcare',
    front: {
      bgMode: 'gradient',
      bgColor: '#ecfeff',
      bgColor2: '#ffffff',
      gradientAngle: 120,
      accentColor: '#0d9488',
      textColor: '#134e4a',
      mutedColor: '#475569',
      pattern: 'top-band',
      borderWidth: 1,
      borderColor: '#99f6e4',
      borderRadius: 10,
      align: 'left',
    },
    back: {
      bgMode: 'solid',
      bgColor: '#0f766e',
      bgColor2: '#115e59',
      accentColor: '#5eead4',
      textColor: '#ffffff',
      mutedColor: '#ccfbf1',
      pattern: 'subtle-grid',
      align: 'center',
    },
    sample: {
      businessName: 'Sunrise Care Clinic',
      tagline: 'Compassionate Family Healthcare',
      personName: 'Dr. Ananya Sharma',
      designation: 'MBBS, MD — General Physician',
    },
  },
  {
    id: 'retail',
    name: 'Shop & Retail',
    category: 'Retail',
    front: {
      bgMode: 'gradient',
      bgColor: '#fff7ed',
      bgColor2: '#ffffff',
      gradientAngle: 135,
      accentColor: '#ea580c',
      textColor: '#1c1917',
      mutedColor: '#57534e',
      pattern: 'corner-slash',
      borderWidth: 2,
      borderColor: '#fed7aa',
      borderRadius: 12,
      align: 'left',
    },
    back: {
      bgMode: 'gradient',
      bgColor: '#ea580c',
      bgColor2: '#c2410c',
      accentColor: '#fde68a',
      textColor: '#ffffff',
      mutedColor: '#ffedd5',
      pattern: 'none',
      align: 'center',
    },
    sample: {
      businessName: 'Shree Ganesh Enterprises',
      tagline: 'Quality Wholesale & Retail Store',
      personName: 'Rajesh Patil',
      designation: 'Proprietor',
    },
  },
  {
    id: 'realestate',
    name: 'Real Estate Agent',
    category: 'Property',
    front: {
      bgMode: 'gradient',
      bgColor: '#1c1917',
      bgColor2: '#292524',
      gradientAngle: 145,
      accentColor: '#d97706',
      textColor: '#fafaf9',
      mutedColor: '#d6d3d1',
      pattern: 'side-bar',
      borderWidth: 1,
      borderColor: '#d97706',
      borderRadius: 6,
      align: 'left',
      fontFamily: 'Georgia, "Times New Roman", serif',
    },
    back: {
      bgMode: 'solid',
      bgColor: '#292524',
      bgColor2: '#1c1917',
      accentColor: '#f59e0b',
      textColor: '#fef3c7',
      mutedColor: '#e7e5e4',
      pattern: 'top-band',
      align: 'center',
      fontFamily: 'Georgia, "Times New Roman", serif',
    },
    sample: {
      businessName: 'PrimeNest Realty',
      tagline: 'Residential • Commercial • Plots',
      personName: 'Vikram Deshmukh',
      designation: 'Senior Property Consultant',
    },
  },
  {
    id: 'digital',
    name: 'Digital Business Card',
    category: 'Tech',
    front: {
      bgMode: 'gradient',
      bgColor: '#312e81',
      bgColor2: '#6d28d9',
      gradientAngle: 130,
      accentColor: '#22d3ee',
      textColor: '#ffffff',
      mutedColor: '#e0e7ff',
      pattern: 'subtle-grid',
      borderWidth: 0,
      borderRadius: 14,
      align: 'left',
      showQr: true,
    },
    back: {
      bgMode: 'gradient',
      bgColor: '#0f172a',
      bgColor2: '#312e81',
      accentColor: '#22d3ee',
      textColor: '#ffffff',
      mutedColor: '#c7d2fe',
      pattern: 'subtle-grid',
      align: 'center',
      showQr: true,
    },
    sample: {
      businessName: 'PixelSpark Studio',
      tagline: 'Web • Mobile • Brand Identity',
      personName: 'Rohan Kulkarni',
      designation: 'Product Designer & Developer',
    },
  },
  {
    id: 'freelancer',
    name: 'Freelancer Creative',
    category: 'Creative',
    front: {
      bgMode: 'gradient',
      bgColor: '#fdf2f8',
      bgColor2: '#eff6ff',
      gradientAngle: 120,
      accentColor: '#db2777',
      textColor: '#1e1b4b',
      mutedColor: '#4c1d95',
      pattern: 'corner-slash',
      borderWidth: 1,
      borderColor: '#fbcfe8',
      borderRadius: 12,
      align: 'left',
    },
    back: {
      bgMode: 'gradient',
      bgColor: '#db2777',
      bgColor2: '#7c3aed',
      accentColor: '#fde047',
      textColor: '#ffffff',
      mutedColor: '#fce7f3',
      pattern: 'none',
      align: 'center',
    },
    sample: {
      businessName: 'Meera Creates',
      tagline: 'UI/UX • Content • Motion Graphics',
      personName: 'Meera Nair',
      designation: 'Independent Creative Consultant',
    },
  },
  {
    id: 'mobilerepair',
    name: 'Mobile Repair Shop',
    category: 'Service',
    front: {
      bgMode: 'gradient',
      bgColor: '#022c22',
      bgColor2: '#065f46',
      gradientAngle: 135,
      accentColor: '#34d399',
      textColor: '#ffffff',
      mutedColor: '#a7f3d0',
      pattern: 'side-bar',
      borderWidth: 0,
      borderRadius: 10,
      align: 'left',
    },
    back: {
      bgMode: 'solid',
      bgColor: '#064e3b',
      bgColor2: '#022c22',
      accentColor: '#34d399',
      textColor: '#ffffff',
      mutedColor: '#d1fae5',
      pattern: 'top-band',
      align: 'center',
    },
    sample: {
      businessName: 'QuickFix Mobile Care',
      tagline: 'Screen • Battery • Chip-Level Repair',
      personName: 'Sandeep Verma',
      designation: 'Certified Technician',
    },
  },
  {
    id: 'banking',
    name: 'Banking & Finance',
    category: 'Finance',
    front: {
      bgMode: 'solid',
      bgColor: '#f8fafc',
      bgColor2: '#e2e8f0',
      accentColor: '#0f172a',
      textColor: '#0f172a',
      mutedColor: '#334155',
      pattern: 'top-band',
      borderWidth: 1,
      borderColor: '#94a3b8',
      borderRadius: 6,
      align: 'left',
    },
    back: {
      bgMode: 'gradient',
      bgColor: '#0f172a',
      bgColor2: '#1e293b',
      accentColor: '#fbbf24',
      textColor: '#ffffff',
      mutedColor: '#cbd5e1',
      pattern: 'side-bar',
      align: 'center',
    },
    sample: {
      businessName: 'Apex Wealth Advisors',
      tagline: 'Mutual Funds • Tax • Insurance',
      personName: 'Amit Joshi',
      designation: 'Financial Advisor',
    },
  },
];

const DEFAULT_FRONT_STYLE: CardStyle = {
  bgMode: 'gradient',
  bgColor: '#0f172a',
  bgColor2: '#1e3a8a',
  gradientAngle: 135,
  accentColor: '#38bdf8',
  textColor: '#ffffff',
  mutedColor: '#cbd5e1',
  fontFamily: '"Inter", system-ui, sans-serif',
  fontScale: 1,
  align: 'left',
  borderWidth: 0,
  borderColor: '#cbd5e1',
  borderRadius: 10,
  shadow: true,
  showQr: true,
  showLogo: true,
  showPhoto: false,
  showSocials: true,
  backHeadline: 'Our Services',
  backTagline: 'Trusted quality, on-time delivery',
  backServices: 'Consulting • Design • Support • Custom Orders',
  pattern: 'corner-slash',
};

const DEFAULT_BACK_STYLE: CardStyle = {
  ...DEFAULT_FRONT_STYLE,
  bgMode: 'solid',
  bgColor: '#0f172a',
  bgColor2: '#1e293b',
  align: 'center',
  pattern: 'top-band',
};

const INITIAL_PROJECT: CardProject = {
  templateId: 'modern',
  orientation: 'landscape',
  widthIn: 3.5,
  heightIn: 2.0,
  showGuides: true,
  fields: {
    businessName: 'BrightWave Solutions',
    tagline: 'Smart Digital & Business Services',
    personName: 'Aarav Mehta',
    designation: 'Founder & Managing Director',
    phone: '+91 98765 43210',
    whatsapp: '+91 98765 43210',
    email: 'hello@brightwave.example',
    website: 'www.brightwave.example',
    address: '204, MG Road, Pune, Maharashtra 411001',
    instagram: '@brightwave.in',
    linkedin: 'in/aaravmehta',
    facebook: 'fb.com/brightwave',
  },
  frontStyle: DEFAULT_FRONT_STYLE,
  backStyle: DEFAULT_BACK_STYLE,
  logoUrl: '',
  photoUrl: '',
  elements: [],
};

const STORAGE_KEY = 'lyt_visiting_card_project_v1';

function buildBgCss(style: CardStyle): string {
  if (style.bgMode === 'gradient') {
    return `linear-gradient(${style.gradientAngle}deg, ${style.bgColor}, ${style.bgColor2})`;
  }
  return style.bgColor;
}

function buildQrPayload(fields: CardFields): string {
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${fields.personName}`,
    `ORG:${fields.businessName}`,
    `TITLE:${fields.designation}`,
    fields.phone ? `TEL;TYPE=CELL:${fields.phone}` : '',
    fields.email ? `EMAIL:${fields.email}` : '',
    fields.website ? `URL:${fields.website.startsWith('http') ? fields.website : `https://${fields.website}`}` : '',
    fields.address ? `ADR:;;${fields.address}` : '',
    'END:VCARD',
  ].filter(Boolean);
  return lines.join('\n');
}

export default function VisitingCardDesigner() {
  const {
    state: project,
    set: setProject,
    undo,
    redo,
    reset,
    saveLocal,
    savedNotice,
    canUndo,
    canRedo,
  } = useUndoRedo<CardProject>(INITIAL_PROJECT, { storageKey: STORAGE_KEY });

  const [activeSide, setActiveSide] = useState<CardSide>('front');
  const [zoom, setZoom] = useState(1);
  const [leftTab, setLeftTab] = useState<'templates' | 'content' | 'elements'>('templates');
  const [selectedElId, setSelectedElId] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const frontRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    cardW: number;
    cardH: number;
  } | null>(null);

  const activeStyle = activeSide === 'front' ? project.frontStyle : project.backStyle;

  // Aspect ratio scaled nicely to pixels for live crisp editing
  const baseW = project.orientation === 'landscape' ? 525 : 320;
  const aspect =
    project.orientation === 'landscape'
      ? Math.max(0.4, project.heightIn / Math.max(0.5, project.widthIn))
      : Math.max(0.4, project.widthIn / Math.max(0.5, project.heightIn));
  const cardW = project.orientation === 'landscape' ? baseW : Math.round(500 * aspect);
  const cardH = project.orientation === 'landscape' ? Math.round(baseW * aspect) : 500;

  const widthMm = (project.orientation === 'landscape' ? project.widthIn : project.heightIn) * 25.4;
  const heightMm = (project.orientation === 'landscape' ? project.heightIn : project.widthIn) * 25.4;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3200);
  };

  const updateField = <K extends keyof CardFields>(key: K, value: CardFields[K]) => {
    setProject((prev) => ({
      ...prev,
      fields: { ...prev.fields, [key]: value },
    }));
  };

  const updateActiveStyle = (patch: Partial<CardStyle>) => {
    setProject((prev) => ({
      ...prev,
      frontStyle: activeSide === 'front' ? { ...prev.frontStyle, ...patch } : prev.frontStyle,
      backStyle: activeSide === 'back' ? { ...prev.backStyle, ...patch } : prev.backStyle,
    }));
  };

  const applyTemplate = (tpl: CardTemplate) => {
    setProject((prev) => ({
      ...prev,
      templateId: tpl.id,
      frontStyle: { ...prev.frontStyle, ...tpl.front },
      backStyle: { ...prev.backStyle, ...tpl.back },
      fields: tpl.sample ? { ...prev.fields, ...tpl.sample } : prev.fields,
    }));
    flashNotice(`Applied "${tpl.name}" template.`);
  };

  const handleImageUpload = async (file: File | undefined, slot: 'logoUrl' | 'photoUrl') => {
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 600);
      setProject((prev) => ({
        ...prev,
        [slot]: dataUrl,
        frontStyle: {
          ...prev.frontStyle,
          showLogo: slot === 'logoUrl' ? true : prev.frontStyle.showLogo,
          showPhoto: slot === 'photoUrl' ? true : prev.frontStyle.showPhoto,
        },
      }));
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const addElement = (kind: CustomElementKind) => {
    const id = `el-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newEl: CustomElement = {
      id,
      side: activeSide,
      kind,
      text: kind === 'text' ? 'Custom Label' : '',
      x: 50,
      y: 50,
      width: kind === 'line' ? 120 : kind === 'text' ? 140 : 48,
      height: kind === 'line' ? 3 : kind === 'text' ? 28 : 48,
      color: activeStyle.accentColor,
      bgColor: activeStyle.accentColor,
      fontSize: 13,
      rotation: 0,
      bold: true,
    };
    setProject((prev) => ({ ...prev, elements: [...prev.elements, newEl] }));
    setSelectedElId(id);
  };

  const updateElement = (id: string, patch: Partial<CustomElement>, recordHistory = true) => {
    setProject(
      (prev) => ({
        ...prev,
        elements: prev.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
      }),
      recordHistory
    );
  };

  const deleteElement = (id: string) => {
    setProject((prev) => ({
      ...prev,
      elements: prev.elements.filter((el) => el.id !== id),
    }));
    if (selectedElId === id) setSelectedElId(null);
  };

  const startDrag = (e: React.PointerEvent, el: CustomElement) => {
    e.stopPropagation();
    setSelectedElId(el.id);
    dragRef.current = {
      id: el.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: el.x,
      origY: el.y,
      cardW: cardW * zoom,
      cardH: cardH * zoom,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dxPct = ((e.clientX - d.startX) / Math.max(1, d.cardW)) * 100;
    const dyPct = ((e.clientY - d.startY) / Math.max(1, d.cardH)) * 100;
    const nx = Math.max(2, Math.min(98, d.origX + dxPct));
    const ny = Math.max(2, Math.min(98, d.origY + dyPct));
    updateElement(d.id, { x: Number(nx.toFixed(1)), y: Number(ny.toFixed(1)) }, false);
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const selectedEl = project.elements.find((e) => e.id === selectedElId) || null;
  const baseName = sanitizeFilename(`${project.fields.businessName}-${project.fields.personName}`, 'visiting-card');

  const withHiddenGuides = async (fn: () => Promise<void>) => {
    const prevGuides = project.showGuides;
    if (prevGuides) {
      setProject((p) => ({ ...p, showGuides: false }), false);
      await new Promise((r) => window.setTimeout(r, 80));
    }
    try {
      await fn();
    } finally {
      if (prevGuides) {
        setProject((p) => ({ ...p, showGuides: true }), false);
      }
    }
  };

  const handleExportImage = async (format: 'png' | 'jpg') => {
    const targetEl = activeSide === 'front' ? frontRef.current : backRef.current;
    if (!targetEl) return;
    setExporting(format.toUpperCase());
    try {
      await withHiddenGuides(async () => {
        await exportElementToImage(targetEl, `${baseName}-${activeSide}.${format}`, format, 3, false);
      });
      flashNotice(`Downloaded ${activeSide} side as ${format.toUpperCase()}.`);
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async (mode: 'dual' | 'a4-front' | 'a4-both') => {
    if (!frontRef.current || !backRef.current) return;
    setExporting('PDF');
    try {
      await withHiddenGuides(async () => {
        const fCanvas = await elementToCanvas(frontRef.current!, 3, '#ffffff');
        if (mode === 'a4-front') {
          const cards = Array.from({ length: 10 }, () => fCanvas);
          exportCardsToA4SheetPdf(cards, `${baseName}-a4-sheet.pdf`, widthMm, heightMm, {
            orientation: 'portrait',
            cropMarks: true,
            marginMm: 10,
            gapMm: 5,
          });
        } else if (mode === 'a4-both') {
          const bCanvas = await elementToCanvas(backRef.current!, 3, '#ffffff');
          const fronts = Array.from({ length: 10 }, () => fCanvas);
          const backs = Array.from({ length: 10 }, () => bCanvas);
          exportCardsToA4SheetPdf([...fronts, ...backs], `${baseName}-a4-front-back.pdf`, widthMm, heightMm, {
            orientation: 'portrait',
            cropMarks: true,
            marginMm: 10,
            gapMm: 5,
          });
        } else {
          const bCanvas = await elementToCanvas(backRef.current!, 3, '#ffffff');
          await exportCanvasesToPdf([fCanvas, bCanvas], `${baseName}-front-back.pdf`, widthMm, heightMm);
        }
      });
      flashNotice('Print-ready PDF exported.');
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExporting(null);
    }
  };

  const handlePrint = async () => {
    if (!frontRef.current || !backRef.current) return;
    setExporting('PRINT');
    try {
      await withHiddenGuides(async () => {
        const fCanvas = await elementToCanvas(frontRef.current!, 2.5, '#ffffff');
        const bCanvas = await elementToCanvas(backRef.current!, 2.5, '#ffffff');
        printCanvasImages(
          [fCanvas.toDataURL('image/png'), bCanvas.toDataURL('image/png')],
          `${project.fields.businessName} Visiting Card`,
          `${widthMm.toFixed(1)}mm ${heightMm.toFixed(1)}mm`
        );
      });
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Print failed.');
    } finally {
      setExporting(null);
    }
  };

  const renderCardFace = (side: CardSide, style: CardStyle, refObj: React.RefObject<HTMLDivElement | null>, interactive: boolean) => {
    const f = project.fields;
    const alignClass =
      style.align === 'center' ? 'items-center text-center' : style.align === 'right' ? 'items-end text-right' : 'items-start text-left';
    const sideEls = project.elements.filter((el) => el.side === side);
    const fs = style.fontScale;

    return (
      <div
        ref={refObj}
        onClick={() => interactive && setSelectedElId(null)}
        style={{
          width: `${cardW}px`,
          height: `${cardH}px`,
          background: buildBgCss(style),
          color: style.textColor,
          fontFamily: style.fontFamily,
          borderRadius: `${style.borderRadius}px`,
          border: style.borderWidth > 0 ? `${style.borderWidth}px solid ${style.borderColor}` : 'none',
          boxShadow: style.shadow ? '0 18px 40px -15px rgba(15,23,42,0.35)' : 'none',
          position: 'relative',
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        {/* Decorative Background Pattern */}
        {style.pattern === 'corner-slash' && (
          <div
            style={{
              position: 'absolute',
              right: '-45px',
              bottom: '-45px',
              width: '180px',
              height: '180px',
              background: style.accentColor,
              opacity: 0.16,
              transform: 'rotate(45deg)',
              pointerEvents: 'none',
            }}
          />
        )}
        {style.pattern === 'side-bar' && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: '10px',
              background: style.accentColor,
              pointerEvents: 'none',
            }}
          />
        )}
        {style.pattern === 'top-band' && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              height: '8px',
              background: style.accentColor,
              pointerEvents: 'none',
            }}
          />
        )}
        {style.pattern === 'subtle-grid' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backgroundImage: `linear-gradient(${style.accentColor}1a 1px, transparent 1px), linear-gradient(90deg, ${style.accentColor}1a 1px, transparent 1px)`,
              backgroundSize: '20px 20px',
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Bleed & Safe Margin Guide */}
        {project.showGuides && interactive && (
          <div
            style={{
              position: 'absolute',
              inset: '14px',
              border: '1px dashed rgba(244,63,94,0.45)',
              borderRadius: '4px',
              pointerEvents: 'none',
              zIndex: 20,
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '-13px',
                left: '4px',
                fontSize: '8px',
                fontWeight: 700,
                color: '#f43f5e',
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
              }}
            >
              Safe margin
            </span>
          </div>
        )}

        {/* Card Content */}
        {side === 'front' ? (
          <div
            className="relative z-10 w-full h-full flex flex-col justify-between"
            style={{ padding: style.pattern === 'side-bar' ? '22px 24px 20px 30px' : '22px 24px' }}
          >
            {/* Header Row */}
            <div className={`flex items-start justify-between gap-3 ${style.align === 'center' ? 'flex-col items-center' : ''}`}>
              <div className={`flex items-center gap-2.5 ${style.align === 'center' ? 'flex-col text-center' : ''}`}>
                {style.showLogo && project.logoUrl && (
                  <img
                    src={project.logoUrl}
                    alt="Logo"
                    className="w-11 h-11 object-contain rounded-md bg-white/90 p-0.5 shrink-0"
                  />
                )}
                <div>
                  <div style={{ fontSize: `${15 * fs}px`, fontWeight: 800, color: style.accentColor, lineHeight: 1.15 }}>
                    {f.businessName || 'Business Name'}
                  </div>
                  {f.tagline && (
                    <div style={{ fontSize: `${9.5 * fs}px`, color: style.mutedColor, marginTop: '2px' }}>
                      {f.tagline}
                    </div>
                  )}
                </div>
              </div>
              {style.showPhoto && project.photoUrl && (
                <img
                  src={project.photoUrl}
                  alt="Profile"
                  className="w-14 h-14 rounded-full object-cover shrink-0"
                  style={{ border: `2px solid ${style.accentColor}` }}
                />
              )}
            </div>

            {/* Person Block */}
            <div className={`flex flex-col ${alignClass} my-1`}>
              <div style={{ fontSize: `${21 * fs}px`, fontWeight: 800, lineHeight: 1.15, letterSpacing: '-0.02em' }}>
                {f.personName || 'Your Name'}
              </div>
              <div
                style={{
                  fontSize: `${11 * fs}px`,
                  fontWeight: 600,
                  color: style.accentColor,
                  textTransform: 'uppercase',
                  letterSpacing: '0.07em',
                  marginTop: '3px',
                }}
              >
                {f.designation || 'Designation'}
              </div>
              <div style={{ width: '42px', height: '2.5px', background: style.accentColor, marginTop: '8px', borderRadius: '2px' }} />
            </div>

            {/* Footer Contact + QR */}
            <div className={`flex items-end justify-between gap-3 ${project.orientation === 'portrait' ? 'flex-col items-start' : ''}`}>
              <div className={`flex flex-col gap-1 ${alignClass}`} style={{ fontSize: `${10 * fs}px`, color: style.mutedColor, lineHeight: 1.35 }}>
                {f.phone && (
                  <div className="flex items-center gap-1.5">
                    <Phone className="w-3 h-3 shrink-0" style={{ color: style.accentColor }} />
                    <span>{f.phone}</span>
                  </div>
                )}
                {f.whatsapp && f.whatsapp !== f.phone && (
                  <div className="flex items-center gap-1.5">
                    <MessageCircle className="w-3 h-3 shrink-0" style={{ color: style.accentColor }} />
                    <span>{f.whatsapp}</span>
                  </div>
                )}
                {f.email && (
                  <div className="flex items-center gap-1.5">
                    <Mail className="w-3 h-3 shrink-0" style={{ color: style.accentColor }} />
                    <span>{f.email}</span>
                  </div>
                )}
                {f.website && (
                  <div className="flex items-center gap-1.5">
                    <Globe className="w-3 h-3 shrink-0" style={{ color: style.accentColor }} />
                    <span>{f.website}</span>
                  </div>
                )}
                {f.address && (
                  <div className="flex items-start gap-1.5 max-w-[290px]">
                    <MapPin className="w-3 h-3 shrink-0 mt-0.5" style={{ color: style.accentColor }} />
                    <span>{f.address}</span>
                  </div>
                )}
                {style.showSocials && (f.instagram || f.linkedin || f.facebook) && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pt-0.5" style={{ fontSize: `${8.5 * fs}px`, opacity: 0.9 }}>
                    {f.instagram && <span>IG: {f.instagram}</span>}
                    {f.linkedin && <span>IN: {f.linkedin}</span>}
                    {f.facebook && <span>FB: {f.facebook}</span>}
                  </div>
                )}
              </div>

              {style.showQr && (
                <div className="bg-white p-1.5 rounded-md shadow-xs shrink-0">
                  <QrBadge value={buildQrPayload(f)} size={project.orientation === 'portrait' ? 68 : 60} fgColor="#0f172a" />
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className={`relative z-10 w-full h-full flex flex-col justify-center ${alignClass} p-7 gap-3`}>
            {style.showLogo && project.logoUrl && (
              <img src={project.logoUrl} alt="Logo" className="w-16 h-16 object-contain rounded-lg bg-white/95 p-1" />
            )}
            <div style={{ fontSize: `${22 * fs}px`, fontWeight: 800, color: style.accentColor, lineHeight: 1.15 }}>
              {f.businessName || 'Business Name'}
            </div>
            <div style={{ fontSize: `${11 * fs}px`, color: style.mutedColor }}>
              {style.backTagline || f.tagline}
            </div>
            <div style={{ width: '56px', height: '2px', background: style.accentColor, borderRadius: '2px' }} />
            <div style={{ fontSize: `${11.5 * fs}px`, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              {style.backHeadline}
            </div>
            <div style={{ fontSize: `${10.5 * fs}px`, color: style.mutedColor, maxWidth: '85%', lineHeight: 1.5 }}>
              {style.backServices}
            </div>
            {style.showQr && (
              <div className="bg-white p-1.5 rounded-lg mt-1">
                <QrBadge value={buildQrPayload(f)} size={66} fgColor="#0f172a" />
              </div>
            )}
            {f.website && (
              <div style={{ fontSize: `${10 * fs}px`, color: style.accentColor, fontWeight: 600 }}>
                {f.website}
              </div>
            )}
          </div>
        )}

        {/* Draggable Custom Elements */}
        {sideEls.map((el) => {
          const isSel = interactive && selectedElId === el.id;
          return (
            <div
              key={el.id}
              onPointerDown={(e) => interactive && startDrag(e, el)}
              onPointerMove={interactive ? moveDrag : undefined}
              onPointerUp={interactive ? endDrag : undefined}
              style={{
                position: 'absolute',
                left: `${el.x}%`,
                top: `${el.y}%`,
                transform: `translate(-50%, -50%) rotate(${el.rotation}deg)`,
                zIndex: 30,
                cursor: interactive ? 'grab' : 'default',
                outline: isSel ? '2px solid #38bdf8' : 'none',
                outlineOffset: '3px',
                userSelect: 'none',
                touchAction: 'none',
              }}
            >
              {el.kind === 'text' && (
                <div
                  style={{
                    color: el.color,
                    fontSize: `${el.fontSize}px`,
                    fontWeight: el.bold ? 700 : 400,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {el.text}
                </div>
              )}
              {el.kind === 'rect' && (
                <div style={{ width: `${el.width}px`, height: `${el.height}px`, background: el.bgColor, borderRadius: '4px', opacity: 0.9 }} />
              )}
              {el.kind === 'circle' && (
                <div style={{ width: `${el.width}px`, height: `${el.width}px`, background: el.bgColor, borderRadius: '9999px', opacity: 0.9 }} />
              )}
              {el.kind === 'line' && (
                <div style={{ width: `${el.width}px`, height: `${Math.max(1, el.height)}px`, background: el.bgColor, borderRadius: '2px' }} />
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const leftPanel = (
    <div className="space-y-3">
      {/* Sub-tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
        {(['templates', 'content', 'elements'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setLeftTab(t)}
            className={`py-1.5 rounded-md text-[11px] font-bold capitalize cursor-pointer ${
              leftTab === t ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {leftTab === 'templates' && (
        <div className="grid grid-cols-2 gap-2">
          {TEMPLATES.map((tpl) => {
            const active = project.templateId === tpl.id;
            const bg =
              tpl.front.bgMode === 'gradient'
                ? `linear-gradient(135deg, ${tpl.front.bgColor}, ${tpl.front.bgColor2})`
                : tpl.front.bgColor || '#ffffff';
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className={`text-left rounded-lg border p-1.5 transition-all cursor-pointer ${
                  active ? 'border-accent ring-2 ring-accent/25' : 'border-border hover:border-accent/50'
                }`}
              >
                <div
                  className="h-12 rounded-md mb-1.5 p-1.5 flex flex-col justify-between relative overflow-hidden"
                  style={{ background: bg, border: '1px solid rgba(148,163,184,0.25)' }}
                >
                  <div className="w-8 h-1 rounded" style={{ background: tpl.front.accentColor }} />
                  <div className="w-14 h-1.5 rounded opacity-80" style={{ background: tpl.front.textColor }} />
                  {active && (
                    <span className="absolute top-1 right-1 bg-accent text-white rounded-full p-0.5">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-bold text-text-primary truncate">{tpl.name}</div>
                <div className="text-[10px] text-text-muted">{tpl.category}</div>
              </button>
            );
          })}
        </div>
      )}

      {leftTab === 'content' && (
        <div className="space-y-2">
          {activeSide === 'front' ? (
            <>
              {(
                [
                  ['businessName', 'Business Name'],
                  ['tagline', 'Tagline'],
                  ['personName', 'Person Name'],
                  ['designation', 'Designation'],
                  ['phone', 'Mobile Number'],
                  ['whatsapp', 'WhatsApp Number'],
                  ['email', 'Email Address'],
                  ['website', 'Website'],
                  ['address', 'Address'],
                  ['instagram', 'Instagram'],
                  ['linkedin', 'LinkedIn'],
                  ['facebook', 'Facebook'],
                ] as [keyof CardFields, string][]
              ).map(([k, label]) => (
                <div key={k}>
                  <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">{label}</label>
                  <input
                    type="text"
                    value={project.fields[k]}
                    onChange={(e) => updateField(k, e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs text-text-primary"
                  />
                </div>
              ))}
            </>
          ) : (
            <>
              <div>
                <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Back Headline</label>
                <input
                  type="text"
                  value={project.backStyle.backHeadline}
                  onChange={(e) => updateActiveStyle({ backHeadline: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs text-text-primary"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Back Tagline</label>
                <input
                  type="text"
                  value={project.backStyle.backTagline}
                  onChange={(e) => updateActiveStyle({ backTagline: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs text-text-primary"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Services / Highlights</label>
                <textarea
                  rows={3}
                  value={project.backStyle.backServices}
                  onChange={(e) => updateActiveStyle({ backServices: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-xs text-text-primary"
                />
              </div>
            </>
          )}
        </div>
      )}

      {leftTab === 'elements' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-text-secondary">Uploads</label>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold text-text-secondary">
                <Upload className="w-3.5 h-3.5" />
                <span>{project.logoUrl ? 'Change Logo' : 'Upload Logo'}</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e.target.files?.[0], 'logoUrl')} />
              </label>
              <label className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold text-text-secondary">
                <Upload className="w-3.5 h-3.5" />
                <span>{project.photoUrl ? 'Change Photo' : 'Upload Photo'}</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e.target.files?.[0], 'photoUrl')} />
              </label>
            </div>
            {(project.logoUrl || project.photoUrl) && (
              <div className="flex gap-2">
                {project.logoUrl && (
                  <button
                    type="button"
                    onClick={() => setProject((p) => ({ ...p, logoUrl: '' }))}
                    className="text-[10px] text-red-600 hover:underline cursor-pointer"
                  >
                    Remove Logo
                  </button>
                )}
                {project.photoUrl && (
                  <button
                    type="button"
                    onClick={() => setProject((p) => ({ ...p, photoUrl: '' }))}
                    className="text-[10px] text-red-600 hover:underline cursor-pointer"
                  >
                    Remove Photo
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-text-secondary">Add Draggable Elements ({activeSide})</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['text', 'Custom Text'],
                  ['rect', 'Rectangle'],
                  ['circle', 'Circle'],
                  ['line', 'Accent Line'],
                ] as [CustomElementKind, string][]
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => addElement(kind)}
                  className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg border border-border bg-bg-secondary/40 text-[11px] font-semibold hover:border-accent cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {selectedEl && (
            <div className="p-2.5 rounded-lg border border-accent/40 bg-accent/5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-accent flex items-center gap-1">
                  <Move className="w-3 h-3" /> Selected: {selectedEl.kind}
                </span>
                <button
                  type="button"
                  onClick={() => deleteElement(selectedEl.id)}
                  className="text-red-600 hover:text-red-700 cursor-pointer"
                  title="Delete element"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {selectedEl.kind === 'text' && (
                <>
                  <input
                    type="text"
                    value={selectedEl.text}
                    onChange={(e) => updateElement(selectedEl.id, { text: e.target.value })}
                    className="w-full px-2 py-1 rounded border border-border bg-surface text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <label className="text-[10px] text-text-secondary">Size</label>
                    <input
                      type="range"
                      min={9}
                      max={32}
                      value={selectedEl.fontSize}
                      onChange={(e) => updateElement(selectedEl.id, { fontSize: Number(e.target.value) })}
                      className="flex-1"
                    />
                    <input
                      type="color"
                      value={selectedEl.color}
                      onChange={(e) => updateElement(selectedEl.id, { color: e.target.value })}
                      className="w-6 h-6 rounded cursor-pointer"
                    />
                  </div>
                </>
              )}
              {selectedEl.kind !== 'text' && (
                <div className="flex items-center gap-2">
                  <label className="text-[10px] text-text-secondary">W</label>
                  <input
                    type="range"
                    min={12}
                    max={260}
                    value={selectedEl.width}
                    onChange={(e) => updateElement(selectedEl.id, { width: Number(e.target.value) })}
                    className="flex-1"
                  />
                  <input
                    type="color"
                    value={selectedEl.bgColor}
                    onChange={(e) => updateElement(selectedEl.id, { bgColor: e.target.value })}
                    className="w-6 h-6 rounded cursor-pointer"
                  />
                </div>
              )}
              <div className="flex items-center gap-2">
                <RotateCw className="w-3 h-3 text-text-secondary" />
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={selectedEl.rotation}
                  onChange={(e) => updateElement(selectedEl.id, { rotation: Number(e.target.value) })}
                  className="flex-1"
                />
                <span className="text-[10px] tabular-nums w-8 text-right">{selectedEl.rotation}°</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const rightPanel = (
    <div className="space-y-3 text-xs">
      {/* Side & Toggles */}
      <div className="space-y-1.5">
        <label className="block text-[11px] font-bold text-text-secondary">Active Side</label>
        <div className="grid grid-cols-2 gap-1.5">
          {(['front', 'back'] as CardSide[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setActiveSide(s)}
              className={`py-1.5 rounded-lg font-bold capitalize border cursor-pointer ${
                activeSide === s
                  ? 'bg-accent text-white border-accent'
                  : 'bg-bg-secondary/40 text-text-primary border-border'
              }`}
            >
              {s} Side
            </button>
          ))}
        </div>
      </div>

      {/* Colors */}
      <div className="space-y-2 border-t border-border pt-2.5">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold text-text-secondary">Background</label>
          <select
            value={activeStyle.bgMode}
            onChange={(e) => updateActiveStyle({ bgMode: e.target.value as BgMode })}
            className="text-[11px] border border-border rounded px-1.5 py-0.5 bg-surface"
          >
            <option value="solid">Solid</option>
            <option value="gradient">Gradient</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1">
            <span className="text-[10px]">Color 1</span>
            <input type="color" value={activeStyle.bgColor} onChange={(e) => updateActiveStyle({ bgColor: e.target.value })} className="w-5 h-5 cursor-pointer" />
          </label>
          {activeStyle.bgMode === 'gradient' && (
            <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1">
              <span className="text-[10px]">Color 2</span>
              <input type="color" value={activeStyle.bgColor2} onChange={(e) => updateActiveStyle({ bgColor2: e.target.value })} className="w-5 h-5 cursor-pointer" />
            </label>
          )}
          <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1">
            <span className="text-[10px]">Accent</span>
            <input type="color" value={activeStyle.accentColor} onChange={(e) => updateActiveStyle({ accentColor: e.target.value })} className="w-5 h-5 cursor-pointer" />
          </label>
          <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1">
            <span className="text-[10px]">Text</span>
            <input type="color" value={activeStyle.textColor} onChange={(e) => updateActiveStyle({ textColor: e.target.value })} className="w-5 h-5 cursor-pointer" />
          </label>
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-text-secondary mb-0.5">Pattern</label>
          <select
            value={activeStyle.pattern}
            onChange={(e) => updateActiveStyle({ pattern: e.target.value as CardStyle['pattern'] })}
            className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
          >
            <option value="none">None</option>
            <option value="corner-slash">Corner Slash</option>
            <option value="side-bar">Side Accent Bar</option>
            <option value="top-band">Top Band</option>
            <option value="subtle-grid">Subtle Tech Grid</option>
          </select>
        </div>
      </div>

      {/* Typography */}
      <div className="space-y-2 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Typography & Layout</label>
        <select
          value={activeStyle.fontFamily}
          onChange={(e) => updateActiveStyle({ fontFamily: e.target.value })}
          className="w-full px-2 py-1.5 rounded-lg border border-border bg-surface text-xs"
        >
          {FONT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-text-secondary w-14">Font Scale</span>
          <input
            type="range"
            min={0.8}
            max={1.25}
            step={0.05}
            value={activeStyle.fontScale}
            onChange={(e) => updateActiveStyle({ fontScale: Number(e.target.value) })}
            className="flex-1"
          />
          <span className="text-[10px] tabular-nums">{Math.round(activeStyle.fontScale * 100)}%</span>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {(['left', 'center', 'right'] as TextAlign[]).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => updateActiveStyle({ align: a })}
              className={`py-1 rounded border text-[11px] font-semibold capitalize cursor-pointer ${
                activeStyle.align === a ? 'border-accent bg-accent/10 text-accent' : 'border-border'
              }`}
            >
              {a}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          {(
            [
              ['showQr', 'QR Code'],
              ['showLogo', 'Show Logo'],
              ['showPhoto', 'Profile Photo'],
              ['showSocials', 'Social Links'],
              ['shadow', 'Card Shadow'],
            ] as [keyof CardStyle, string][]
          ).map(([k, label]) => (
            <label key={k} className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(activeStyle[k])}
                onChange={(e) => updateActiveStyle({ [k]: e.target.checked } as Partial<CardStyle>)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Print Dimensions */}
      <div className="space-y-2 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Print Size & Guides</label>
        <div className="grid grid-cols-2 gap-1.5">
          {(['landscape', 'portrait'] as Orientation[]).map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setProject((p) => ({ ...p, orientation: o }))}
              className={`py-1 rounded-lg border text-[11px] font-semibold capitalize cursor-pointer ${
                project.orientation === o ? 'border-accent bg-accent/10 text-accent' : 'border-border'
              }`}
            >
              {o}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-text-secondary">Width (in)</label>
            <input
              type="number"
              step={0.1}
              min={2}
              max={6}
              value={project.widthIn}
              onChange={(e) => setProject((p) => ({ ...p, widthIn: Number(e.target.value) || 3.5 }))}
              className="w-full px-2 py-1 rounded border border-border bg-surface text-xs"
            />
          </div>
          <div>
            <label className="text-[10px] text-text-secondary">Height (in)</label>
            <input
              type="number"
              step={0.1}
              min={1.5}
              max={5}
              value={project.heightIn}
              onChange={(e) => setProject((p) => ({ ...p, heightIn: Number(e.target.value) || 2 }))}
              className="w-full px-2 py-1 rounded border border-border bg-surface text-xs"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => setProject((p) => ({ ...p, showGuides: !p.showGuides }))}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-[11px] font-semibold cursor-pointer"
        >
          {project.showGuides ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          {project.showGuides ? 'Hide Safe Margin Guide' : 'Show Safe Margin Guide'}
        </button>
      </div>

      {/* Export Controls */}
      <div className="space-y-1.5 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Export & Print</label>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={Boolean(exporting)}
            onClick={() => handleExportImage('png')}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-accent text-white font-bold text-[11px] hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> PNG
          </button>
          <button
            type="button"
            disabled={Boolean(exporting)}
            onClick={() => handleExportImage('jpg')}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 text-white font-bold text-[11px] hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> JPG
          </button>
        </div>
        <button
          type="button"
          disabled={Boolean(exporting)}
          onClick={() => handleExportPdf('dual')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-accent text-accent font-bold text-[11px] hover:bg-accent/5 cursor-pointer"
        >
          <Layers className="w-3.5 h-3.5" /> Front + Back Print PDF
        </button>
        <button
          type="button"
          disabled={Boolean(exporting)}
          onClick={() => handleExportPdf('a4-front')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-text-primary font-semibold text-[11px] cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> A4 Sheet (10 Cards)
        </button>
        <button
          type="button"
          disabled={Boolean(exporting)}
          onClick={() => handleExportPdf('a4-both')}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 text-text-primary font-semibold text-[11px] cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> A4 Sheet (Front & Back)
        </button>
        <button
          type="button"
          disabled={Boolean(exporting)}
          onClick={handlePrint}
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-surface text-text-primary font-semibold text-[11px] hover:bg-bg-secondary cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" /> Print Card
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          {notice}
        </div>
      )}

      <StudioShell
        leftTitle="Templates & Edit"
        rightTitle="Properties & Export"
        leftPanel={leftPanel}
        rightPanel={rightPanel}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onSave={saveLocal}
        savedNotice={savedNotice}
        onReset={() => reset(INITIAL_PROJECT)}
        zoom={zoom}
        onZoomChange={setZoom}
        statusNote={`Standard card size: ${widthMm.toFixed(1)} × ${heightMm.toFixed(1)} mm (${project.orientation}). Drag added text/shapes directly on the card.`}
        toolbarExtra={
          <div className="inline-flex rounded-lg border border-border overflow-hidden bg-surface">
            {(['front', 'back'] as CardSide[]).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => setActiveSide(side)}
                className={`px-3 py-1 text-xs font-bold capitalize cursor-pointer ${
                  activeSide === side ? 'bg-accent text-white' : 'text-text-secondary hover:bg-bg-secondary'
                }`}
              >
                {side}
              </button>
            ))}
          </div>
        }
        centerCanvas={
          <div className="flex flex-col items-center gap-4 py-2 w-full">
            <div className="flex flex-col items-center gap-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                Editing: {activeSide} side {exporting ? `• Exporting ${exporting}...` : ''}
              </div>
              <div
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top center',
                  transition: 'transform 120ms ease',
                }}
              >
                {activeSide === 'front'
                  ? renderCardFace('front', project.frontStyle, frontRef, true)
                  : renderCardFace('back', project.backStyle, backRef, true)}
              </div>
            </div>

            {/* Off-screen mounted opposite face so dual-side PDF/print always captures cleanly */}
            <div
              style={{
                position: 'fixed',
                left: '-9999px',
                top: '0',
                pointerEvents: 'none',
                opacity: 1,
              }}
              aria-hidden="true"
            >
              {activeSide === 'front'
                ? renderCardFace('back', project.backStyle, backRef, false)
                : renderCardFace('front', project.frontStyle, frontRef, false)}
            </div>
          </div>
        }
      />
    </div>
  );
}
