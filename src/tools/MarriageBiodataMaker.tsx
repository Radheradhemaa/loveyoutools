import { useRef, useState } from 'react';
import { Download, Printer, Upload, Eye, EyeOff } from 'lucide-react';
import StudioShell from './studio-shared/StudioShell';
import { useUndoRedo } from './studio-shared/useUndoRedo';
import {
  elementToCanvas,
  exportCanvasesToPdf,
  exportElementToImage,
  printCanvasImages,
  readImageFileAsDataUrl,
  sanitizeFilename,
} from './studio-shared/exportEngine';

type BiodataTemplateId =
  | 'traditional'
  | 'minimal'
  | 'floral'
  | 'premium'
  | 'bw'
  | 'marathi'
  | 'hindi'
  | 'english';

type LangPreset = 'en' | 'hi' | 'mr';

interface BiodataField {
  id: string;
  section: 'personal' | 'family' | 'contact';
  label: string;
  value: string;
  visible: boolean;
}

interface BiodataProject {
  templateId: BiodataTemplateId;
  lang: LangPreset;
  heading: string;
  invocation: string;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  fontFamily: string;
  photoUrl: string;
  photoZoom: number;
  photoY: number;
  showPhoto: boolean;
  showBorder: boolean;
  sectionTitles: { personal: string; family: string; contact: string };
  fields: BiodataField[];
}

const TEMPLATES: {
  id: BiodataTemplateId;
  name: string;
  primary: string;
  accent: string;
  bg: string;
  font: string;
  lang: LangPreset;
  invocation: string;
}[] = [
  { id: 'traditional', name: 'Traditional Indian', primary: '#7c2d12', accent: '#b45309', bg: '#fffbeb', font: 'Georgia, serif', lang: 'en', invocation: '|| Shree Ganeshay Namah ||' },
  { id: 'minimal', name: 'Modern Minimal', primary: '#0f172a', accent: '#2563eb', bg: '#ffffff', font: '"Inter", system-ui, sans-serif', lang: 'en', invocation: 'MARRIAGE BIODATA' },
  { id: 'floral', name: 'Elegant Floral', primary: '#881337', accent: '#be123c', bg: '#fff1f2', font: 'Georgia, serif', lang: 'en', invocation: 'Personal Matrimonial Profile' },
  { id: 'premium', name: 'Premium Matrimonial', primary: '#1e1b4b', accent: '#ca8a04', bg: '#fafaf9', font: 'Georgia, serif', lang: 'en', invocation: 'BIODATA' },
  { id: 'bw', name: 'Simple Black & White', primary: '#111827', accent: '#374151', bg: '#ffffff', font: 'Georgia, serif', lang: 'en', invocation: 'BIODATA' },
  { id: 'marathi', name: 'Marathi Format', primary: '#9a3412', accent: '#c2410c', bg: '#fff7ed', font: '"Noto Sans Devanagari", system-ui, sans-serif', lang: 'mr', invocation: '|| श्री गणेशाय नमः ||' },
  { id: 'hindi', name: 'Hindi Format', primary: '#7f1d1d', accent: '#b91c1c', bg: '#fef2f2', font: '"Noto Sans Devanagari", system-ui, sans-serif', lang: 'hi', invocation: '|| श्री गणेशाय नमः ||' },
  { id: 'english', name: 'Classic English', primary: '#1e3a8a', accent: '#0284c7', bg: '#ffffff', font: '"Inter", system-ui, sans-serif', lang: 'en', invocation: 'MARRIAGE BIODATA' },
];

const LABEL_PRESETS: Record<
  LangPreset,
  {
    heading: string;
    invocation: string;
    sections: { personal: string; family: string; contact: string };
    labels: Record<string, string>;
  }
> = {
  en: {
    heading: 'MARRIAGE BIODATA',
    invocation: '|| Shree Ganeshay Namah ||',
    sections: { personal: 'Personal Details', family: 'Family Details', contact: 'Contact Details' },
    labels: {
      name: 'Full Name',
      dob: 'Date of Birth',
      time: 'Birth Time',
      place: 'Birth Place',
      height: 'Height',
      complexion: 'Complexion (Optional)',
      religion: 'Religion / Community (Opt.)',
      gotra: 'Gotra / Kul (Optional)',
      manglik: 'Manglik / Horoscope (Opt.)',
      education: 'Education',
      occupation: 'Occupation / Job',
      income: 'Annual Income (Optional)',
      fatherName: "Father's Name",
      fatherOcc: "Father's Occupation",
      motherName: "Mother's Name",
      motherOcc: "Mother's Occupation",
      siblings: 'Siblings',
      native: 'Native Place',
      contactPerson: 'Contact Person',
      phone: 'Mobile Number',
      email: 'Email (Optional)',
      address: 'Residential Address',
    },
  },
  hi: {
    heading: 'विवाह बायोडाटा',
    invocation: '|| श्री गणेशाय नमः ||',
    sections: { personal: 'व्यक्तिगत विवरण', family: 'पारिवारिक विवरण', contact: 'संपर्क विवरण' },
    labels: {
      name: 'पूरा नाम',
      dob: 'जन्म तिथि',
      time: 'जन्म समय',
      place: 'जन्म स्थान',
      height: 'लंबाई',
      complexion: 'रंग (वैकल्पिक)',
      religion: 'धर्म / समुदाय (वैकल्पिक)',
      gotra: 'गोत्र (वैकल्पिक)',
      manglik: 'मांगलिक / राशि (वैकल्पिक)',
      education: 'शिक्षा',
      occupation: 'व्यवसाय / नौकरी',
      income: 'वार्षिक आय (वैकल्पिक)',
      fatherName: 'पिता का नाम',
      fatherOcc: 'पिता का व्यवसाय',
      motherName: 'माता का नाम',
      motherOcc: 'माता का व्यवसाय',
      siblings: 'भाई / बहन',
      native: 'मूल निवास',
      contactPerson: 'संपर्क व्यक्ति',
      phone: 'मोबाइल नंबर',
      email: 'ईमेल (वैकल्पिक)',
      address: 'पता',
    },
  },
  mr: {
    heading: 'विवाह परिचय पत्र (बायोडाटा)',
    invocation: '|| श्री गणेशाय नमः ||',
    sections: { personal: 'वैयक्तिक माहिती', family: 'कौटुंबिक माहिती', contact: 'संपर्क माहिती' },
    labels: {
      name: 'संपूर्ण नाव',
      dob: 'जन्म तारीख',
      time: 'जन्म वेळ',
      place: 'जन्म स्थळ',
      height: 'उंची',
      complexion: 'वर्ण (ऐच्छिक)',
      religion: 'धर्म / समाज (ऐच्छिक)',
      gotra: 'गोत्र / देवक (ऐच्छिक)',
      manglik: 'मांगलिक / रास (ऐच्छिक)',
      education: 'शिक्षण',
      occupation: 'नोकरी / व्यवसाय',
      income: 'वार्षिक उत्पन्न (ऐच्छिक)',
      fatherName: 'वडिलांचे नाव',
      fatherOcc: 'वडिलांचा व्यवसाय',
      motherName: 'आईचे नाव',
      motherOcc: 'आईचा व्यवसाय',
      siblings: 'भाऊ / बहीण',
      native: 'मूळ गाव',
      contactPerson: 'संपर्क व्यक्ती',
      phone: 'मोबाईल क्रमांक',
      email: 'ईमेल (ऐच्छिक)',
      address: 'पत्ता',
    },
  },
};

function createInitialFields(): BiodataField[] {
  const L = LABEL_PRESETS.en.labels;
  return [
    { id: 'name', section: 'personal', label: L.name, value: 'Ananya Kulkarni', visible: true },
    { id: 'dob', section: 'personal', label: L.dob, value: '18 October 1998', visible: true },
    { id: 'time', section: 'personal', label: L.time, value: '07:45 AM', visible: true },
    { id: 'place', section: 'personal', label: L.place, value: 'Pune, Maharashtra', visible: true },
    { id: 'height', section: 'personal', label: L.height, value: '5 ft 5 in', visible: true },
    { id: 'complexion', section: 'personal', label: L.complexion, value: '', visible: false },
    { id: 'religion', section: 'personal', label: L.religion, value: '', visible: false },
    { id: 'gotra', section: 'personal', label: L.gotra, value: '', visible: false },
    { id: 'manglik', section: 'personal', label: L.manglik, value: '', visible: false },
    { id: 'education', section: 'personal', label: L.education, value: 'B.Tech (Computer Science)', visible: true },
    { id: 'occupation', section: 'personal', label: L.occupation, value: 'Software Engineer, Bengaluru', visible: true },
    { id: 'income', section: 'personal', label: L.income, value: '', visible: false },
    { id: 'fatherName', section: 'family', label: L.fatherName, value: 'Mr. Prakash Kulkarni', visible: true },
    { id: 'fatherOcc', section: 'family', label: L.fatherOcc, value: 'Business Owner', visible: true },
    { id: 'motherName', section: 'family', label: L.motherName, value: 'Mrs. Sunita Kulkarni', visible: true },
    { id: 'motherOcc', section: 'family', label: L.motherOcc, value: 'Homemaker', visible: true },
    { id: 'siblings', section: 'family', label: L.siblings, value: '1 Younger Brother (Studying)', visible: true },
    { id: 'native', section: 'family', label: L.native, value: 'Satara, Maharashtra', visible: true },
    { id: 'contactPerson', section: 'contact', label: L.contactPerson, value: 'Mr. Prakash Kulkarni', visible: true },
    { id: 'phone', section: 'contact', label: L.phone, value: '+91 98765 43210', visible: true },
    { id: 'email', section: 'contact', label: L.email, value: '', visible: false },
    { id: 'address', section: 'contact', label: L.address, value: 'Kothrud, Pune, Maharashtra 411038', visible: true },
  ];
}

const INITIAL_PROJECT: BiodataProject = {
  templateId: 'traditional',
  lang: 'en',
  heading: 'MARRIAGE BIODATA',
  invocation: '|| Shree Ganeshay Namah ||',
  primaryColor: '#7c2d12',
  accentColor: '#b45309',
  bgColor: '#fffbeb',
  fontFamily: 'Georgia, serif',
  photoUrl: '',
  photoZoom: 1,
  photoY: 30,
  showPhoto: true,
  showBorder: true,
  sectionTitles: LABEL_PRESETS.en.sections,
  fields: createInitialFields(),
};

const STORAGE_KEY = 'lyt_marriage_biodata_v1';

export default function MarriageBiodataMaker() {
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
  } = useUndoRedo<BiodataProject>(INITIAL_PROJECT, { storageKey: STORAGE_KEY });

  const [zoom, setZoom] = useState(0.85);
  const [sectionTab, setSectionTab] = useState<'personal' | 'family' | 'contact'>('personal');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3000);
  };

  const applyLanguage = (lang: LangPreset) => {
    const preset = LABEL_PRESETS[lang];
    setProject((p) => ({
      ...p,
      lang,
      heading: preset.heading,
      invocation: preset.invocation,
      sectionTitles: preset.sections,
      fields: p.fields.map((f) => ({
        ...f,
        label: preset.labels[f.id] || f.label,
      })),
    }));
  };

  const applyTemplate = (tpl: (typeof TEMPLATES)[number]) => {
    const preset = LABEL_PRESETS[tpl.lang];
    setProject((p) => ({
      ...p,
      templateId: tpl.id,
      primaryColor: tpl.primary,
      accentColor: tpl.accent,
      bgColor: tpl.bg,
      fontFamily: tpl.font,
      lang: tpl.lang,
      heading: preset.heading,
      invocation: tpl.invocation,
      sectionTitles: preset.sections,
      fields: p.fields.map((f) => ({ ...f, label: preset.labels[f.id] || f.label })),
    }));
  };

  const updateField = (id: string, patch: Partial<BiodataField>) => {
    setProject((p) => ({
      ...p,
      fields: p.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    }));
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const url = await readImageFileAsDataUrl(file, 900);
      setProject((p) => ({ ...p, photoUrl: url, showPhoto: true }));
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleExport = async (mode: 'pdf' | 'png' | 'jpg' | 'print') => {
    if (!sheetRef.current) return;
    setBusy(true);
    const nameField = project.fields.find((f) => f.id === 'name')?.value || 'biodata';
    const base = sanitizeFilename(`${nameField}-marriage-biodata`, 'marriage-biodata');
    try {
      if (mode === 'png' || mode === 'jpg') {
        await exportElementToImage(sheetRef.current, `${base}.${mode}`, mode, 2.5, false);
      } else if (mode === 'pdf') {
        const c = await elementToCanvas(sheetRef.current, 2.4, project.bgColor);
        await exportCanvasesToPdf([c], `${base}.pdf`, 210, 297);
      } else {
        const c = await elementToCanvas(sheetRef.current, 2.2, project.bgColor);
        printCanvasImages([c.toDataURL('image/jpeg', 0.95)], 'Marriage Biodata Print', 'A4 portrait');
      }
      flash(`Downloaded ${mode.toUpperCase()}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const renderSection = (sec: 'personal' | 'family' | 'contact') => {
    const rows = project.fields.filter((f) => f.section === sec && f.visible && f.value.trim().length > 0);
    if (rows.length === 0) return null;
    return (
      <div className="mb-5">
        <div
          className="text-sm font-extrabold uppercase tracking-wider pb-1 mb-2.5 border-b-2 flex items-center gap-2"
          style={{ color: project.primaryColor, borderColor: project.accentColor }}
        >
          <span className="w-2 h-2 rounded-full" style={{ background: project.accentColor }} />
          {project.sectionTitles[sec]}
        </div>
        <div className="space-y-1.5">
          {rows.map((f) => (
            <div key={f.id} className="grid grid-cols-[185px_12px_minmax(0,1fr)] text-[13px] leading-snug">
              <div className="font-bold" style={{ color: project.primaryColor }}>
                {f.label}
              </div>
              <div className="font-bold text-slate-400">:</div>
              <div className="text-slate-900 font-medium break-words">{f.value}</div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const leftPanel = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
        {(['personal', 'family', 'contact'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSectionTab(s)}
            className={`py-1.5 rounded-md text-[11px] font-bold capitalize cursor-pointer ${
              sectionTab === s ? 'bg-surface text-accent shadow-xs' : 'text-text-secondary'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <p className="text-[10.5px] text-text-muted">
        Toggle the eye icon to show or hide any field. Optional fields stay hidden unless you enable them.
      </p>

      <div className="space-y-2">
        {project.fields
          .filter((f) => f.section === sectionTab)
          .map((f) => (
            <div key={f.id} className={`p-2 rounded-lg border ${f.visible ? 'border-border bg-bg-secondary/20' : 'border-dashed border-border opacity-65'} space-y-1`}>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={f.label}
                  onChange={(e) => updateField(f.id, { label: e.target.value })}
                  className="flex-1 text-[10.5px] font-bold bg-transparent outline-none text-text-secondary"
                />
                <button
                  type="button"
                  onClick={() => updateField(f.id, { visible: !f.visible })}
                  className="p-0.5 text-text-secondary hover:text-accent cursor-pointer"
                  title={f.visible ? 'Hide field' : 'Show field'}
                >
                  {f.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
              </div>
              {f.visible && (
                <input
                  type="text"
                  placeholder="Enter value..."
                  value={f.value}
                  onChange={(e) => updateField(f.id, { value: e.target.value })}
                  className="w-full px-2 py-1 rounded border border-border bg-surface text-xs text-text-primary"
                />
              )}
            </div>
          ))}
      </div>
    </div>
  );

  const rightPanel = (
    <div className="space-y-3 text-xs">
      <div>
        <label className="block text-[11px] font-bold text-text-secondary mb-1">Language Preset</label>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              ['en', 'English'],
              ['hi', 'हिन्दी'],
              ['mr', 'मराठी'],
            ] as [LangPreset, string][]
          ).map(([l, label]) => (
            <button
              key={l}
              type="button"
              onClick={() => applyLanguage(l)}
              className={`py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                project.lang === l ? 'border-accent bg-accent/10 text-accent' : 'border-border'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary mb-1.5">Templates (8 Designs)</label>
        <div className="grid grid-cols-2 gap-1.5">
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => applyTemplate(tpl)}
              className={`px-2 py-1.5 rounded-lg border text-left text-[11px] font-semibold cursor-pointer ${
                project.templateId === tpl.id ? 'border-accent ring-1 ring-accent bg-accent/5' : 'border-border'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: tpl.primary }} />
                <span className="truncate">{tpl.name}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Header & Colors</label>
        <input type="text" value={project.invocation} onChange={(e) => setProject((p) => ({ ...p, invocation: e.target.value }))} className="w-full px-2 py-1 rounded border border-border bg-surface text-xs" placeholder="Top invocation / phrase" />
        <input type="text" value={project.heading} onChange={(e) => setProject((p) => ({ ...p, heading: e.target.value }))} className="w-full px-2 py-1 rounded border border-border bg-surface text-xs" placeholder="Document heading" />
        <div className="grid grid-cols-3 gap-1.5">
          <label className="flex flex-col items-center gap-0.5 border border-border rounded p-1">
            <span className="text-[9.5px]">Primary</span>
            <input type="color" value={project.primaryColor} onChange={(e) => setProject((p) => ({ ...p, primaryColor: e.target.value }))} className="w-6 h-5 cursor-pointer" />
          </label>
          <label className="flex flex-col items-center gap-0.5 border border-border rounded p-1">
            <span className="text-[9.5px]">Accent</span>
            <input type="color" value={project.accentColor} onChange={(e) => setProject((p) => ({ ...p, accentColor: e.target.value }))} className="w-6 h-5 cursor-pointer" />
          </label>
          <label className="flex flex-col items-center gap-0.5 border border-border rounded p-1">
            <span className="text-[9.5px]">Paper</span>
            <input type="color" value={project.bgColor} onChange={(e) => setProject((p) => ({ ...p, bgColor: e.target.value }))} className="w-6 h-5 cursor-pointer" />
          </label>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={project.showBorder} onChange={(e) => setProject((p) => ({ ...p, showBorder: e.target.checked }))} />
          <span>Decorative page border</span>
        </label>
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Profile Photo</label>
        <label className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[11px] font-semibold">
          <Upload className="w-3.5 h-3.5" /> {project.photoUrl ? 'Change Photo' : 'Upload Photo'}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => handlePhotoUpload(e.target.files?.[0])} />
        </label>
        {project.photoUrl && (
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[10.5px]">
              <span className="w-10">Zoom</span>
              <input type="range" min={1} max={2} step={0.05} value={project.photoZoom} onChange={(e) => setProject((p) => ({ ...p, photoZoom: Number(e.target.value) }))} className="flex-1" />
            </div>
            <div className="flex items-center gap-2 text-[10.5px]">
              <span className="w-10">Pos Y</span>
              <input type="range" min={0} max={100} value={project.photoY} onChange={(e) => setProject((p) => ({ ...p, photoY: Number(e.target.value) }))} className="flex-1" />
            </div>
            <button type="button" onClick={() => setProject((p) => ({ ...p, photoUrl: '' }))} className="text-[10.5px] text-red-600 hover:underline cursor-pointer">
              Remove Photo
            </button>
          </div>
        )}
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={project.showPhoto} onChange={(e) => setProject((p) => ({ ...p, showPhoto: e.target.checked }))} />
          <span>Show photo box</span>
        </label>
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <button type="button" disabled={busy} onClick={() => handleExport('pdf')} className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-accent text-white font-bold text-[11px] cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Download A4 PDF
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" disabled={busy} onClick={() => handleExport('png')} className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-border font-semibold text-[11px] cursor-pointer">
            <Download className="w-3 h-3" /> PNG
          </button>
          <button type="button" disabled={busy} onClick={() => handleExport('jpg')} className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-border font-semibold text-[11px] cursor-pointer">
            <Download className="w-3 h-3" /> JPG
          </button>
        </div>
        <button type="button" disabled={busy} onClick={() => handleExport('print')} className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer">
          <Printer className="w-3.5 h-3.5" /> Print Biodata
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
        leftTitle="Biodata Fields"
        rightTitle="Templates & Export"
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
        statusNote="A4 print layout • All personal details remain 100% private in your browser."
        centerCanvas={
          <div className="w-full overflow-x-auto flex justify-center py-2">
            <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}>
              <div
                ref={sheetRef}
                style={{
                  width: '700px',
                  minHeight: '990px',
                  background: project.bgColor,
                  fontFamily: project.fontFamily,
                  color: '#1e293b',
                  padding: '26px',
                  boxShadow: '0 16px 36px -14px rgba(15,23,42,0.22)',
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    minHeight: '938px',
                    border: project.showBorder ? `3px double ${project.accentColor}` : 'none',
                    outline: project.showBorder ? `1px solid ${project.primaryColor}40` : 'none',
                    outlineOffset: '5px',
                    padding: '32px 36px',
                    borderRadius: '4px',
                  }}
                >
                  {/* Header */}
                  <div className="text-center mb-6">
                    {project.invocation && (
                      <div className="text-xs font-bold tracking-widest mb-1.5" style={{ color: project.accentColor }}>
                        {project.invocation}
                      </div>
                    )}
                    <h1 className="text-2xl font-black tracking-wide" style={{ color: project.primaryColor }}>
                      {project.heading}
                    </h1>
                    <div className="w-28 h-0.5 mx-auto mt-2.5" style={{ background: project.accentColor }} />
                  </div>

                  {/* Personal + Photo */}
                  <div className={`grid gap-6 items-start ${project.showPhoto ? 'grid-cols-[minmax(0,1fr)_155px]' : 'grid-cols-1'}`}>
                    <div>{renderSection('personal')}</div>
                    {project.showPhoto && (
                      <div
                        className="w-[148px] h-[182px] rounded-md overflow-hidden flex items-center justify-center bg-white/80 shrink-0"
                        style={{ border: `2.5px solid ${project.accentColor}` }}
                      >
                        {project.photoUrl ? (
                          <img
                            src={project.photoUrl}
                            alt="Profile"
                            className="w-full h-full object-cover"
                            style={{
                              objectPosition: `50% ${project.photoY}%`,
                              transform: `scale(${project.photoZoom})`,
                            }}
                          />
                        ) : (
                          <span className="text-[11px] font-bold text-slate-400 text-center px-2">Upload Photo</span>
                        )}
                      </div>
                    )}
                  </div>

                  {renderSection('family')}
                  {renderSection('contact')}
                </div>
              </div>
            </div>
          </div>
        }
      />
    </div>
  );
}
