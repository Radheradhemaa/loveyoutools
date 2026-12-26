import { useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Download,
  Printer,
  Upload,
  FileSpreadsheet,
  Archive,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import StudioShell from './studio-shared/StudioShell';
import { useUndoRedo } from './studio-shared/useUndoRedo';
import { BarcodeBadge, QrBadge } from './studio-shared/QrAndBarcode';
import {
  canvasToBlob,
  downloadTextFile,
  elementToCanvas,
  exportCanvasesToPdf,
  exportCardsToA4SheetPdf,
  exportElementToImage,
  parseCsvText,
  printCanvasImages,
  readImageFileAsDataUrl,
  sanitizeFilename,
  triggerBlobDownload,
} from './studio-shared/exportEngine';

type IdTemplateId = 'employee' | 'student' | 'school' | 'college' | 'office' | 'visitor' | 'membership' | 'event';
type CardSide = 'front' | 'back';

interface IdRecord {
  name: string;
  idNumber: string;
  designation: string;
  department: string;
  dob: string;
  bloodGroup: string;
  joiningDate: string;
  expiryDate: string;
  phone: string;
  emergencyPhone: string;
  address: string;
}

interface IdProject {
  templateId: IdTemplateId;
  orientation: 'portrait' | 'landscape';
  institutionName: string;
  institutionTagline: string;
  institutionAddress: string;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  showBloodGroup: boolean;
  showQr: boolean;
  showBarcode: boolean;
  photoZoom: number;
  photoY: number;
  logoUrl: string;
  photoUrl: string;
  signatureUrl: string;
  backTerms: string;
  record: IdRecord;
}

const TEMPLATES: { id: IdTemplateId; name: string; primary: string; accent: string; orientation: 'portrait' | 'landscape'; badge: string }[] = [
  { id: 'employee', name: 'Employee ID', primary: '#0f172a', accent: '#2563eb', orientation: 'portrait', badge: 'EMPLOYEE' },
  { id: 'student', name: 'Student ID', primary: '#1e3a8a', accent: '#0ea5e9', orientation: 'portrait', badge: 'STUDENT' },
  { id: 'school', name: 'School ID', primary: '#047857', accent: '#f59e0b', orientation: 'portrait', badge: 'SCHOOL ID' },
  { id: 'college', name: 'College ID', primary: '#4c1d95', accent: '#a855f7', orientation: 'landscape', badge: 'COLLEGE' },
  { id: 'office', name: 'Corporate Office', primary: '#1e293b', accent: '#0d9488', orientation: 'landscape', badge: 'STAFF PASS' },
  { id: 'visitor', name: 'Visitor Pass', primary: '#b45309', accent: '#f59e0b', orientation: 'portrait', badge: 'VISITOR' },
  { id: 'membership', name: 'Membership Card', primary: '#881337', accent: '#f43f5e', orientation: 'landscape', badge: 'MEMBER' },
  { id: 'event', name: 'Event Pass', primary: '#312e81', accent: '#22d3ee', orientation: 'portrait', badge: 'EVENT PASS' },
];

const INITIAL_PROJECT: IdProject = {
  templateId: 'employee',
  orientation: 'portrait',
  institutionName: 'BrightWave Technologies',
  institutionTagline: 'Innovation & Digital Systems',
  institutionAddress: '204 MG Road, Pune, Maharashtra 411001',
  primaryColor: '#0f172a',
  accentColor: '#2563eb',
  bgColor: '#ffffff',
  showBloodGroup: false,
  showQr: true,
  showBarcode: true,
  photoZoom: 1,
  photoY: 50,
  logoUrl: '',
  photoUrl: '',
  signatureUrl: '',
  backTerms:
    '1. This card is non-transferable and remains the property of the issuing organization.\n2. Please wear this card visibly inside the premises.\n3. If found, kindly return to the address listed below.',
  record: {
    name: 'Aarav Mehta',
    idNumber: 'EMP-2026-0142',
    designation: 'Software Engineer',
    department: 'Product Engineering',
    dob: '14 Aug 1996',
    bloodGroup: '',
    joiningDate: '01 Apr 2024',
    expiryDate: '31 Mar 2028',
    phone: '+91 98765 43210',
    emergencyPhone: '+91 98765 00001',
    address: 'Kothrud, Pune 411038',
  },
};

const STORAGE_KEY = 'lyt_id_card_maker_v1';

const CSV_FIELDS: { key: keyof IdRecord; label: string }[] = [
  { key: 'name', label: 'Full Name' },
  { key: 'idNumber', label: 'ID Number' },
  { key: 'designation', label: 'Designation / Class' },
  { key: 'department', label: 'Department / Section' },
  { key: 'dob', label: 'Date of Birth' },
  { key: 'bloodGroup', label: 'Blood Group (Opt.)' },
  { key: 'joiningDate', label: 'Joining / Issue Date' },
  { key: 'expiryDate', label: 'Expiry Date' },
  { key: 'phone', label: 'Phone' },
  { key: 'emergencyPhone', label: 'Emergency Phone' },
  { key: 'address', label: 'Address' },
];

export default function IdCardMaker() {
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
  } = useUndoRedo<IdProject>(INITIAL_PROJECT, { storageKey: STORAGE_KEY });

  const [side, setSide] = useState<CardSide>('front');
  const [zoom, setZoom] = useState(1);
  const [leftTab, setLeftTab] = useState<'design' | 'details' | 'bulk'>('design');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // Bulk CSV state
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([]);
  const [colMap, setColMap] = useState<Partial<Record<keyof IdRecord, string>>>({});
  const [previewIdx, setPreviewIdx] = useState(0);
  const [renderOverride, setRenderOverride] = useState<IdRecord | null>(null);

  const frontRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const batchRef = useRef<HTMLDivElement>(null);

  const tpl = TEMPLATES.find((t) => t.id === project.templateId) || TEMPLATES[0];
  const cardW = project.orientation === 'portrait' ? 270 : 428;
  const cardH = project.orientation === 'portrait' ? 428 : 270;
  const mmW = project.orientation === 'portrait' ? 54 : 85.6;
  const mmH = project.orientation === 'portrait' ? 85.6 : 54;

  const activeRecord: IdRecord = renderOverride || (csvRows.length > 0 && leftTab === 'bulk' ? rowToRecord(csvRows[previewIdx], colMap, project.record) : project.record);

  function rowToRecord(row: Record<string, string>, map: Partial<Record<keyof IdRecord, string>>, fallback: IdRecord): IdRecord {
    const out: IdRecord = { ...fallback };
    CSV_FIELDS.forEach(({ key }) => {
      const col = map[key];
      if (col && row[col] !== undefined) out[key] = row[col];
    });
    return out;
  }

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const updateRec = <K extends keyof IdRecord>(k: K, v: IdRecord[K]) => {
    setProject((p) => ({ ...p, record: { ...p.record, [k]: v } }));
  };

  const handleUpload = async (file: File | undefined, key: 'logoUrl' | 'photoUrl' | 'signatureUrl') => {
    if (!file) return;
    try {
      const url = await readImageFileAsDataUrl(file, 700);
      setProject((p) => ({ ...p, [key]: url }));
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleCsvUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { headers, rows } = parseCsvText(String(reader.result || ''), 200);
      if (headers.length === 0 || rows.length === 0) {
        flash('CSV file appears empty or invalid.');
        return;
      }
      setCsvHeaders(headers);
      setCsvRows(rows);
      setPreviewIdx(0);
      const autoMap: Partial<Record<keyof IdRecord, string>> = {};
      CSV_FIELDS.forEach(({ key, label }) => {
        const match = headers.find((h) => {
          const hl = h.toLowerCase();
          return hl === key.toLowerCase() || hl.includes(label.toLowerCase().split(' ')[0]) || hl.includes(key.toLowerCase().slice(0, 4));
        });
        if (match) autoMap[key] = match;
      });
      setColMap(autoMap);
      flash(`Loaded ${rows.length} records from CSV. Check column mapping below.`);
    };
    reader.readAsText(file);
  };

  const downloadSampleCsv = () => {
    const csv = [
      'name,idNumber,designation,department,dob,bloodGroup,joiningDate,expiryDate,phone,emergencyPhone,address',
      'Aarav Mehta,EMP-101,Engineer,Tech,1996-08-14,,2024-04-01,2028-03-31,+91 9876543210,+91 9876500001,Pune',
      'Diya Patel,EMP-102,Designer,Product,1997-02-20,,2024-05-01,2028-04-30,+91 9876543211,+91 9876500002,Mumbai',
      'Kabir Joshi,EMP-103,Analyst,Finance,1995-11-09,,2023-06-15,2027-06-14,+91 9876543212,+91 9876500003,Nagpur',
    ].join('\n');
    downloadTextFile(csv, 'id-card-bulk-sample.csv', 'text/csv;charset=utf-8');
  };

  const fileBase = sanitizeFilename(`${project.institutionName}-${activeRecord.idNumber}`, 'id-card');

  const handleSingleExport = async (mode: 'png' | 'jpg' | 'pdf' | 'a4' | 'print') => {
    const target = side === 'front' ? frontRef.current : backRef.current;
    if (!target || !frontRef.current || !backRef.current) return;
    setBusy(mode.toUpperCase());
    try {
      if (mode === 'png' || mode === 'jpg') {
        await exportElementToImage(target, `${fileBase}-${side}.${mode}`, mode, 3, false);
      } else if (mode === 'pdf') {
        const fc = await elementToCanvas(frontRef.current, 3, '#ffffff');
        const bc = await elementToCanvas(backRef.current, 3, '#ffffff');
        await exportCanvasesToPdf([fc, bc], `${fileBase}-front-back.pdf`, mmW, mmH);
      } else if (mode === 'a4') {
        const fc = await elementToCanvas(frontRef.current, 2.5, '#ffffff');
        const bc = await elementToCanvas(backRef.current, 2.5, '#ffffff');
        exportCardsToA4SheetPdf([fc, bc, fc, bc], `${fileBase}-a4-sheet.pdf`, mmW, mmH, {
          orientation: 'portrait',
          cropMarks: true,
        });
      } else {
        const fc = await elementToCanvas(frontRef.current, 2.5, '#ffffff');
        const bc = await elementToCanvas(backRef.current, 2.5, '#ffffff');
        printCanvasImages([fc.toDataURL('image/png'), bc.toDataURL('image/png')], 'ID Card Print', `${mmW}mm ${mmH}mm`);
      }
      flash(`Exported ${mode.toUpperCase()} successfully.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleBulkExport = async (format: 'zip' | 'pdf') => {
    if (csvRows.length === 0) {
      flash('Import a CSV file first in the Bulk tab.');
      return;
    }
    setBusy(format === 'zip' ? 'ZIP' : 'A4 PDF');
    setProgress({ done: 0, total: csvRows.length });
    const zip = format === 'zip' ? new JSZip() : null;
    const canvases: HTMLCanvasElement[] = [];

    try {
      for (let i = 0; i < csvRows.length; i++) {
        const rec = rowToRecord(csvRows[i], colMap, project.record);
        setRenderOverride(rec);
        await new Promise((r) => window.setTimeout(r, 70));
        if (batchRef.current) {
          const canvas = await elementToCanvas(batchRef.current, 2.2, '#ffffff');
          if (zip) {
            const blob = await canvasToBlob(canvas, 'image/png', 0.95);
            zip.file(`${String(i + 1).padStart(3, '0')}-${sanitizeFilename(rec.name || rec.idNumber)}.png`, blob);
            canvas.width = 0;
            canvas.height = 0;
          } else {
            canvases.push(canvas);
          }
        }
        setProgress({ done: i + 1, total: csvRows.length });
      }
      setRenderOverride(null);

      if (zip) {
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        triggerBlobDownload(zipBlob, `${sanitizeFilename(project.institutionName)}-id-cards.zip`);
        flash(`Downloaded ZIP containing ${csvRows.length} ID cards.`);
      } else if (canvases.length > 0) {
        exportCardsToA4SheetPdf(canvases, `${sanitizeFilename(project.institutionName)}-all-id-cards-a4.pdf`, mmW, mmH, {
          orientation: 'portrait',
          cropMarks: true,
        });
        flash(`Downloaded A4 sheet PDF with ${canvases.length} ID cards.`);
      }
    } catch (err) {
      setRenderOverride(null);
      flash(err instanceof Error ? err.message : 'Bulk export failed.');
    } finally {
      setProgress(null);
      setBusy(null);
    }
  };

  const renderFront = (rec: IdRecord, refObj?: React.RefObject<HTMLDivElement | null>) => {
    const isPortrait = project.orientation === 'portrait';
    const qrValue = `${project.institutionName} | ${rec.name} | ID: ${rec.idNumber} | ${rec.phone}`;

    return (
      <div
        ref={refObj}
        style={{
          width: `${cardW}px`,
          height: `${cardH}px`,
          background: project.bgColor,
          borderRadius: '12px',
          border: '1px solid #cbd5e1',
          overflow: 'hidden',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 14px 30px -14px rgba(15,23,42,0.28)',
          fontFamily: '"Inter", system-ui, sans-serif',
          color: '#0f172a',
        }}
      >
        {/* Header Banner */}
        <div
          style={{
            background: project.primaryColor,
            color: '#ffffff',
            padding: isPortrait ? '12px 14px 18px' : '10px 16px',
            borderBottom: `4px solid ${project.accentColor}`,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          {project.logoUrl ? (
            <img src={project.logoUrl} alt="Logo" className="w-9 h-9 rounded-md bg-white p-0.5 object-contain shrink-0" />
          ) : (
            <div
              className="w-9 h-9 rounded-md flex items-center justify-center font-black text-xs shrink-0"
              style={{ background: project.accentColor, color: '#fff' }}
            >
              {(project.institutionName || 'ID').slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-extrabold leading-tight truncate">{project.institutionName}</div>
            <div className="text-[9px] opacity-80 truncate">{project.institutionTagline}</div>
          </div>
          <span
            className="text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0"
            style={{ background: project.accentColor, color: '#fff' }}
          >
            {tpl.badge}
          </span>
        </div>

        {/* Body */}
        <div
          className={`flex-1 flex ${isPortrait ? 'flex-col items-center text-center px-4 pt-3 pb-2' : 'flex-row items-center gap-4 px-4 py-2.5'}`}
        >
          {/* Photo */}
          <div
            className="rounded-lg overflow-hidden shrink-0 flex items-center justify-center bg-slate-100"
            style={{
              width: isPortrait ? '96px' : '92px',
              height: isPortrait ? '112px' : '110px',
              border: `2.5px solid ${project.accentColor}`,
            }}
          >
            {project.photoUrl ? (
              <img
                src={project.photoUrl}
                alt="Photo"
                className="w-full h-full object-cover"
                style={{
                  objectPosition: `50% ${project.photoY}%`,
                  transform: `scale(${project.photoZoom})`,
                }}
              />
            ) : (
              <span className="text-[10px] font-bold text-slate-400">PHOTO</span>
            )}
          </div>

          <div className={`flex-1 min-w-0 ${isPortrait ? 'mt-2 w-full' : ''}`}>
            <div className="text-[16px] font-black leading-tight text-slate-900 truncate">{rec.name || 'Full Name'}</div>
            <div className="text-[10.5px] font-bold uppercase tracking-wide mt-0.5" style={{ color: project.accentColor }}>
              {rec.designation}
            </div>
            <div className="text-[9.5px] font-semibold text-slate-500">{rec.department}</div>

            <div className={`mt-2 space-y-0.5 text-[9.5px] text-slate-700 ${isPortrait ? 'text-left bg-slate-50 border border-slate-200 rounded-md p-2' : ''}`}>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 font-semibold">ID No:</span>
                <span className="font-extrabold text-slate-900">{rec.idNumber}</span>
              </div>
              {rec.dob && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-semibold">DOB:</span>
                  <span className="font-semibold">{rec.dob}</span>
                </div>
              )}
              {project.showBloodGroup && rec.bloodGroup && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-semibold">Blood Grp:</span>
                  <span className="font-bold text-rose-700">{rec.bloodGroup}</span>
                </div>
              )}
              {rec.joiningDate && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-semibold">Issued:</span>
                  <span className="font-semibold">{rec.joiningDate}</span>
                </div>
              )}
              {rec.expiryDate && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-semibold">Valid Thru:</span>
                  <span className="font-semibold">{rec.expiryDate}</span>
                </div>
              )}
              {rec.phone && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-semibold">Phone:</span>
                  <span className="font-semibold">{rec.phone}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer with Barcode / Signature */}
        <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          {project.showBarcode ? (
            <div className="max-w-[160px] overflow-hidden">
              <BarcodeBadge value={rec.idNumber || 'ID-001'} height={22} width={1.1} fontSize={8} background="#f8fafc" />
            </div>
          ) : (
            <div className="text-[8.5px] font-semibold text-slate-500 truncate">{project.institutionAddress}</div>
          )}
          <div className="text-center shrink-0">
            {project.signatureUrl && (
              <img src={project.signatureUrl} alt="Sign" className="h-6 mx-auto object-contain" />
            )}
            <div className="text-[7.5px] font-bold uppercase text-slate-500 border-t border-slate-400 px-2 pt-0.5">
              Auth. Sign
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderBack = (rec: IdRecord, refObj?: React.RefObject<HTMLDivElement | null>) => {
    const qrValue = `${project.institutionName} | ${rec.name} | ID: ${rec.idNumber} | Emergency: ${rec.emergencyPhone}`;
    return (
      <div
        ref={refObj}
        style={{
          width: `${cardW}px`,
          height: `${cardH}px`,
          background: project.bgColor,
          borderRadius: '12px',
          border: '1px solid #cbd5e1',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 14px 30px -14px rgba(15,23,42,0.28)',
          fontFamily: '"Inter", system-ui, sans-serif',
          color: '#0f172a',
        }}
      >
        <div style={{ background: project.primaryColor, color: '#fff', padding: '10px 16px', borderBottom: `4px solid ${project.accentColor}` }}>
          <div className="text-xs font-extrabold uppercase tracking-wider">Terms & Return Details</div>
        </div>
        <div className="flex-1 p-4 flex flex-col justify-between gap-2 text-[10px]">
          <div className="space-y-1">
            {rec.address && (
              <div>
                <span className="font-bold text-slate-500">Address: </span>
                <span className="text-slate-800">{rec.address}</span>
              </div>
            )}
            {rec.emergencyPhone && (
              <div>
                <span className="font-bold text-slate-500">Emergency Contact: </span>
                <span className="font-bold text-rose-700">{rec.emergencyPhone}</span>
              </div>
            )}
          </div>

          <div className="text-[9.5px] whitespace-pre-line leading-relaxed text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-2">
            {project.backTerms}
          </div>

          <div className="flex items-center justify-between gap-3">
            {project.showQr && (
              <div className="p-1 bg-white border border-slate-200 rounded shrink-0">
                <QrBadge value={qrValue} size={56} />
              </div>
            )}
            <div className="text-right text-[9px] text-slate-600">
              <div className="font-extrabold text-slate-900">{project.institutionName}</div>
              <div>{project.institutionAddress}</div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const leftPanel = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
        {(['design', 'details', 'bulk'] as const).map((t) => (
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

      {leftTab === 'design' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            {TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() =>
                  setProject((p) => ({
                    ...p,
                    templateId: t.id,
                    primaryColor: t.primary,
                    accentColor: t.accent,
                    orientation: t.orientation,
                  }))
                }
                className={`p-2 rounded-lg border text-left text-[11px] font-semibold cursor-pointer ${
                  project.templateId === t.id ? 'border-accent ring-1 ring-accent bg-accent/5' : 'border-border'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ background: t.primary }} />
                  <span className="truncate">{t.name}</span>
                </div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col items-center gap-1 p-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[10px] font-semibold text-center">
              <Upload className="w-3.5 h-3.5" />
              <span>Logo</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'logoUrl')} />
            </label>
            <label className="flex flex-col items-center gap-1 p-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[10px] font-semibold text-center">
              <Upload className="w-3.5 h-3.5" />
              <span>Photo</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'photoUrl')} />
            </label>
            <label className="flex flex-col items-center gap-1 p-2 rounded-lg border border-dashed border-border hover:border-accent cursor-pointer text-[10px] font-semibold text-center">
              <Upload className="w-3.5 h-3.5" />
              <span>Sign</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'signatureUrl')} />
            </label>
          </div>

          {project.photoUrl && (
            <div className="space-y-1 p-2 rounded-lg bg-bg-secondary/40 border border-border">
              <div className="flex items-center gap-2 text-[10.5px]">
                <span className="w-12">Zoom</span>
                <input type="range" min={1} max={2} step={0.05} value={project.photoZoom} onChange={(e) => setProject((p) => ({ ...p, photoZoom: Number(e.target.value) }))} className="flex-1" />
              </div>
              <div className="flex items-center gap-2 text-[10.5px]">
                <span className="w-12">Crop Y</span>
                <input type="range" min={0} max={100} value={project.photoY} onChange={(e) => setProject((p) => ({ ...p, photoY: Number(e.target.value) }))} className="flex-1" />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Organization / School Name</label>
            <input type="text" value={project.institutionName} onChange={(e) => setProject((p) => ({ ...p, institutionName: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-surface text-xs" />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Tagline</label>
            <input type="text" value={project.institutionTagline} onChange={(e) => setProject((p) => ({ ...p, institutionTagline: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-surface text-xs" />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-text-secondary mb-0.5">Address</label>
            <input type="text" value={project.institutionAddress} onChange={(e) => setProject((p) => ({ ...p, institutionAddress: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-surface text-xs" />
          </div>
        </div>
      )}

      {leftTab === 'details' && (
        <div className="space-y-2">
          {CSV_FIELDS.map(({ key, label }) => (
            <div key={key}>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">{label}</label>
              <input
                type="text"
                value={project.record[key]}
                onChange={(e) => updateRec(key, e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs"
              />
            </div>
          ))}
          <div>
            <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Back Side Terms</label>
            <textarea
              rows={3}
              value={project.backTerms}
              onChange={(e) => setProject((p) => ({ ...p, backTerms: e.target.value }))}
              className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs"
            />
          </div>
        </div>
      )}

      {leftTab === 'bulk' && (
        <div className="space-y-2.5">
          <div className="flex gap-1.5">
            <label className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-lg border border-dashed border-accent text-accent font-bold text-[11px] cursor-pointer hover:bg-accent/5">
              <FileSpreadsheet className="w-3.5 h-3.5" /> Import CSV
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => handleCsvUpload(e.target.files?.[0])} />
            </label>
            <button
              type="button"
              onClick={downloadSampleCsv}
              className="px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-[11px] font-semibold cursor-pointer"
            >
              Sample CSV
            </button>
          </div>

          {csvRows.length > 0 && (
            <>
              <div className="flex items-center justify-between bg-bg-secondary/50 border border-border rounded-lg px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                  className="p-1 hover:bg-surface rounded cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-bold">
                  Record {previewIdx + 1} / {csvRows.length}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => Math.min(csvRows.length - 1, i + 1))}
                  className="p-1 hover:bg-surface rounded cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                <div className="text-[10.5px] font-bold text-text-secondary">Column Mapping</div>
                {CSV_FIELDS.slice(0, 8).map(({ key, label }) => (
                  <div key={key} className="flex items-center gap-1.5">
                    <span className="text-[10px] w-20 truncate">{label}</span>
                    <select
                      value={colMap[key] || ''}
                      onChange={(e) => setColMap((m) => ({ ...m, [key]: e.target.value }))}
                      className="flex-1 px-1.5 py-1 rounded border border-border bg-surface text-[10.5px]"
                    >
                      <option value="">(Keep Default)</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {progress && (
                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-bg-secondary overflow-hidden">
                    <div className="h-full bg-accent transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                  </div>
                  <div className="text-[10px] text-text-muted text-center">
                    Generating {progress.done} of {progress.total}...
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => handleBulkExport('zip')}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-accent text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                >
                  <Archive className="w-3.5 h-3.5" /> Export All as ZIP
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => handleBulkExport('pdf')}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-accent text-accent font-bold text-[11px] cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" /> Bulk A4 Sheet PDF
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  const rightPanel = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-2 gap-1.5">
        {(['portrait', 'landscape'] as const).map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => setProject((p) => ({ ...p, orientation: o }))}
            className={`py-1.5 rounded-lg border text-[11px] font-semibold capitalize cursor-pointer ${
              project.orientation === o ? 'border-accent bg-accent/10 text-accent' : 'border-border'
            }`}
          >
            {o}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1">
          <span className="text-[10.5px]">Primary</span>
          <input type="color" value={project.primaryColor} onChange={(e) => setProject((p) => ({ ...p, primaryColor: e.target.value }))} className="w-5 h-5 cursor-pointer" />
        </label>
        <label className="flex items-center justify-between border border-border rounded-lg px-2 py-1">
          <span className="text-[10.5px]">Accent</span>
          <input type="color" value={project.accentColor} onChange={(e) => setProject((p) => ({ ...p, accentColor: e.target.value }))} className="w-5 h-5 cursor-pointer" />
        </label>
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={project.showQr} onChange={(e) => setProject((p) => ({ ...p, showQr: e.target.checked }))} />
          <span>Show QR code (back)</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={project.showBarcode} onChange={(e) => setProject((p) => ({ ...p, showBarcode: e.target.checked }))} />
          <span>Show Code128 barcode (front)</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={project.showBloodGroup} onChange={(e) => setProject((p) => ({ ...p, showBloodGroup: e.target.checked }))} />
          <span>Show optional blood group</span>
        </label>
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <label className="block text-[11px] font-bold text-text-secondary">Download & Print</label>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" disabled={Boolean(busy)} onClick={() => handleSingleExport('png')} className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-accent text-white font-bold text-[11px] cursor-pointer">
            <Download className="w-3.5 h-3.5" /> PNG
          </button>
          <button type="button" disabled={Boolean(busy)} onClick={() => handleSingleExport('jpg')} className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 text-white font-bold text-[11px] cursor-pointer">
            <Download className="w-3.5 h-3.5" /> JPG
          </button>
        </div>
        <button type="button" disabled={Boolean(busy)} onClick={() => handleSingleExport('pdf')} className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-accent text-accent font-bold text-[11px] cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Front + Back PDF (CR80)
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => handleSingleExport('a4')} className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-bg-secondary/40 font-semibold text-[11px] cursor-pointer">
          <Download className="w-3.5 h-3.5" /> A4 Sheet with Cut Marks
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => handleSingleExport('print')} className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer">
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
        leftTitle="Templates & Bulk"
        rightTitle="Style & Export"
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
        statusNote={`Standard CR80 ID size: ${mmW} × ${mmH} mm (${project.orientation}). All CSV data stays 100% inside your browser.`}
        toolbarExtra={
          <div className="inline-flex rounded-lg border border-border overflow-hidden bg-surface">
            {(['front', 'back'] as CardSide[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSide(s)}
                className={`px-3 py-1 text-xs font-bold capitalize cursor-pointer ${
                  side === s ? 'bg-accent text-white' : 'text-text-secondary'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        }
        centerCanvas={
          <div className="flex flex-col items-center gap-3 py-2">
            <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}>
              {side === 'front' ? renderFront(activeRecord, frontRef) : renderBack(activeRecord, backRef)}
            </div>

            <div style={{ position: 'fixed', left: '-9999px', top: 0 }} aria-hidden="true">
              {side === 'front' ? renderBack(activeRecord, backRef) : renderFront(activeRecord, frontRef)}
              {renderOverride && renderFront(renderOverride, batchRef)}
            </div>
          </div>
        }
      />
    </div>
  );
}
