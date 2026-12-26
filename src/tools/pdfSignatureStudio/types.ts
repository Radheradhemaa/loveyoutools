export type AnnotationKind =
  | 'signature'
  | 'initials'
  | 'stamp'
  | 'text'
  | 'date'
  | 'check'
  | 'cross';

export type CreatorTab = 'draw' | 'type' | 'upload' | 'stamp';

export type DateFormatId =
  | 'DD/MM/YYYY'
  | 'MM/DD/YYYY'
  | 'YYYY-MM-DD'
  | 'DD MMM YYYY'
  | 'MMMM D, YYYY';

export type ApplyScope = 'current' | 'all' | 'first' | 'last' | 'range';

export interface SavedSignatureAsset {
  id: string;
  label: string;
  kind: 'signature' | 'initials' | 'stamp';
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface PlacedItem {
  id: string;
  kind: AnnotationKind;
  pageNum: number; // 1-indexed
  xPct: number; // 0..100 (center X)
  yPct: number; // 0..100 (center Y)
  widthPct: number; // % of page width (for image items)
  aspect: number; // height / width (for image items)
  rotation: number; // degrees
  opacity: number; // 0.1..1
  dataUrl?: string; // PNG data URL (signature, initials, stamp)
  text?: string; // text/date content
  caption?: string; // optional signer name / title under signature
  includeDateUnder?: boolean;
  dateFormat?: DateFormatId;
  showLine?: boolean; // signature baseline under image
  fontSizePt?: number; // PDF points (for text, date, check, cross)
  color?: string; // hex color
  bold?: boolean;
  locked?: boolean;
}

export interface ScriptFontOption {
  id: string;
  label: string;
  family: string;
  googleSpec: string;
  weight?: number;
  italic?: boolean;
}

export const SCRIPT_FONTS: ScriptFontOption[] = [
  {
    id: 'great-vibes',
    label: 'Great Vibes',
    family: '"Great Vibes", cursive',
    googleSpec: 'Great+Vibes',
    weight: 400,
  },
  {
    id: 'dancing-script',
    label: 'Dancing Script',
    family: '"Dancing Script", cursive',
    googleSpec: 'Dancing+Script:wght@600;700',
    weight: 700,
  },
  {
    id: 'allura',
    label: 'Allura',
    family: '"Allura", cursive',
    googleSpec: 'Allura',
    weight: 400,
  },
  {
    id: 'sacramento',
    label: 'Sacramento',
    family: '"Sacramento", cursive',
    googleSpec: 'Sacramento',
    weight: 400,
  },
  {
    id: 'satisfy',
    label: 'Satisfy',
    family: '"Satisfy", cursive',
    googleSpec: 'Satisfy',
    weight: 400,
  },
  {
    id: 'caveat',
    label: 'Caveat',
    family: '"Caveat", cursive',
    googleSpec: 'Caveat:wght@600;700',
    weight: 700,
  },
  {
    id: 'pacifico',
    label: 'Pacifico',
    family: '"Pacifico", cursive',
    googleSpec: 'Pacifico',
    weight: 400,
  },
  {
    id: 'alex-brush',
    label: 'Alex Brush',
    family: '"Alex Brush", cursive',
    googleSpec: 'Alex+Brush',
    weight: 400,
  },
];

export const INK_PRESETS = [
  { label: 'Navy Blue', hex: '#1e3a8a' },
  { label: 'Jet Black', hex: '#0f172a' },
  { label: 'Royal Blue', hex: '#1d4ed8' },
  { label: 'Crimson', hex: '#b91c1c' },
  { label: 'Forest Green', hex: '#047857' },
];

export const DATE_FORMATS: { id: DateFormatId; label: string; example: string }[] = [
  { id: 'DD/MM/YYYY', label: 'DD/MM/YYYY', example: '25/12/2026' },
  { id: 'MM/DD/YYYY', label: 'MM/DD/YYYY', example: '12/25/2026' },
  { id: 'YYYY-MM-DD', label: 'YYYY-MM-DD', example: '2026-12-25' },
  { id: 'DD MMM YYYY', label: 'DD MMM YYYY', example: '25 Dec 2026' },
  { id: 'MMMM D, YYYY', label: 'MMMM D, YYYY', example: 'December 25, 2026' },
];

export const STAMP_PRESETS = [
  { title: 'APPROVED', color: '#047857' },
  { title: 'SIGNED', color: '#1e3a8a' },
  { title: 'VERIFIED', color: '#0369a1' },
  { title: 'PAID', color: '#059669' },
  { title: 'CONFIDENTIAL', color: '#b91c1c' },
  { title: 'DRAFT', color: '#b45309' },
  { title: 'RECEIVED', color: '#4338ca' },
  { title: 'REJECTED', color: '#dc2626' },
];

export const SAVED_SIGNATURES_STORAGE_KEY = 'sonupix_pdf_saved_signatures_v1';
