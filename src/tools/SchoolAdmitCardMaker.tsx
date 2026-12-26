import { useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Download,
  Printer,
  Upload,
  Plus,
  Trash2,
  FileSpreadsheet,
  Archive,
  RefreshCw,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import StudioShell from './studio-shared/StudioShell';
import { useUndoRedo } from './studio-shared/useUndoRedo';
import { QrBadge } from './studio-shared/QrAndBarcode';
import {
  canvasToBlob,
  downloadTextFile,
  elementToCanvas,
  exportCanvasesToPdf,
  exportElementToImage,
  parseCsvText,
  printCanvasImages,
  readImageFileAsDataUrl,
  sanitizeFilename,
  triggerBlobDownload,
} from './studio-shared/exportEngine';

type AdmitTemplateId = 'school' | 'college' | 'competitive' | 'coaching' | 'semester' | 'annual';

interface ExamSubject {
  id: string;
  subject: string;
  date: string;
  startTime: string;
  endTime: string;
  room: string;
}

interface StudentInfo {
  name: string;
  rollNo: string;
  regNo: string;
  className: string;
  section: string;
  fatherName: string;
  motherName: string;
  dob: string;
  examCenter: string;
  reportingTime: string;
}

interface AdmitProject {
  templateId: AdmitTemplateId;
  institutionName: string;
  institutionSubtitle: string;
  institutionAddress: string;
  examTitle: string;
  academicYear: string;
  primaryColor: string;
  accentColor: string;
  logoUrl: string;
  photoUrl: string;
  studentSignUrl: string;
  principalSignUrl: string;
  showQr: boolean;
  showBackSide: boolean;
  instructions: string;
  student: StudentInfo;
  timetable: ExamSubject[];
}

const TEMPLATES: { id: AdmitTemplateId; label: string; primary: string; accent: string; title: string }[] = [
  { id: 'school', label: 'School Exam', primary: '#1e3a8a', accent: '#2563eb', title: 'MID-TERM EXAMINATION ADMIT CARD' },
  { id: 'college', label: 'College Exam', primary: '#312e81', accent: '#7c3aed', title: 'END-SEMESTER HALL TICKET' },
  { id: 'competitive', label: 'Competitive Mock', primary: '#0f172a', accent: '#0d9488', title: 'MOCK TEST ADMIT CARD' },
  { id: 'coaching', label: 'Coaching Test', primary: '#9a3412', accent: '#ea580c', title: 'TEST SERIES ENTRY PASS' },
  { id: 'semester', label: 'Semester Exam', primary: '#14532d', accent: '#059669', title: 'SEMESTER EXAMINATION PASS' },
  { id: 'annual', label: 'Annual Exam', primary: '#831843', accent: '#db2777', title: 'ANNUAL EXAMINATION ADMIT CARD' },
];

const INITIAL_PROJECT: AdmitProject = {
  templateId: 'school',
  institutionName: 'Vidya Vikas Public School',
  institutionSubtitle: 'Affiliated Sample Institution • Mock Template',
  institutionAddress: '12 College Road, Nashik, Maharashtra 422005',
  examTitle: 'ANNUAL EXAMINATION ADMIT CARD',
  academicYear: '2026–2027',
  primaryColor: '#1e3a8a',
  accentColor: '#2563eb',
  logoUrl: '',
  photoUrl: '',
  studentSignUrl: '',
  principalSignUrl: '',
  showQr: true,
  showBackSide: false,
  instructions:
    '1. Carry this admit card and your valid school/college ID card to the exam hall.\n2. Report at least 30 minutes before the examination start time.\n3. Electronic gadgets, calculators, and smartwatches are prohibited unless instructed.\n4. Check all candidate details carefully before the examination date.',
  student: {
    name: 'Diya Rajesh Patel',
    rollNo: 'VV-2026-041',
    regNo: 'REG-884120',
    className: 'Class 10',
    section: 'A',
    fatherName: 'Rajesh Patel',
    motherName: 'Kavita Patel',
    dob: '12 May 2011',
    examCenter: 'Main Examination Block — Hall 2',
    reportingTime: '09:30 AM',
  },
  timetable: [
    { id: 't1', subject: 'Mathematics', date: '10 Mar 2027', startTime: '10:00 AM', endTime: '01:00 PM', room: 'Room 101' },
    { id: 't2', subject: 'Science', date: '12 Mar 2027', startTime: '10:00 AM', endTime: '01:00 PM', room: 'Room 101' },
    { id: 't3', subject: 'English', date: '14 Mar 2027', startTime: '10:00 AM', endTime: '01:00 PM', room: 'Room 104' },
    { id: 't4', subject: 'Social Studies', date: '16 Mar 2027', startTime: '10:00 AM', endTime: '01:00 PM', room: 'Room 104' },
  ],
};

const STORAGE_KEY = 'lyt_admit_card_v1';

export default function SchoolAdmitCardMaker() {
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
  } = useUndoRedo<AdmitProject>(INITIAL_PROJECT, { storageKey: STORAGE_KEY });

  const [zoom, setZoom] = useState(0.85);
  const [leftTab, setLeftTab] = useState<'student' | 'timetable' | 'bulk'>('student');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([]);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [overrideStudent, setOverrideStudent] = useState<StudentInfo | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  const batchRef = useRef<HTMLDivElement>(null);

  const rowToStudent = (row: Record<string, string>): StudentInfo => ({
    name: row.name || row.studentName || project.student.name,
    rollNo: row.rollNo || row.roll || project.student.rollNo,
    regNo: row.regNo || row.reg || project.student.regNo,
    className: row.className || row.class || project.student.className,
    section: row.section || project.student.section,
    fatherName: row.fatherName || row.father || project.student.fatherName,
    motherName: row.motherName || row.mother || project.student.motherName,
    dob: row.dob || project.student.dob,
    examCenter: row.examCenter || row.center || project.student.examCenter,
    reportingTime: row.reportingTime || project.student.reportingTime,
  });

  const activeStudent = overrideStudent || (csvRows.length > 0 && leftTab === 'bulk' ? rowToStudent(csvRows[previewIdx]) : project.student);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3200);
  };

  const updateStudent = <K extends keyof StudentInfo>(k: K, v: StudentInfo[K]) => {
    setProject((p) => ({ ...p, student: { ...p.student, [k]: v } }));
  };

  const autoGenerateIds = () => {
    const rand4 = Math.floor(1000 + Math.random() * 9000);
    const rand6 = Math.floor(100000 + Math.random() * 900000);
    const prefix = project.institutionName.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'SC';
    setProject((p) => ({
      ...p,
      student: { ...p.student, rollNo: `${prefix}-${rand4}`, regNo: `REG-${rand6}` },
    }));
  };

  const handleUpload = async (file: File | undefined, key: 'logoUrl' | 'photoUrl' | 'studentSignUrl' | 'principalSignUrl') => {
    if (!file) return;
    try {
      const url = await readImageFileAsDataUrl(file, 700);
      setProject((p) => ({ ...p, [key]: url }));
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const addSubject = () => {
    setProject((p) => ({
      ...p,
      timetable: [
        ...p.timetable,
        { id: `sub-${Date.now()}`, subject: 'New Subject', date: '', startTime: '10:00 AM', endTime: '01:00 PM', room: 'Room 101' },
      ],
    }));
  };

  const updateSubject = (id: string, patch: Partial<ExamSubject>) => {
    setProject((p) => ({
      ...p,
      timetable: p.timetable.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const handleCsvUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { rows } = parseCsvText(String(reader.result || ''), 200);
      if (rows.length === 0) {
        flash('CSV file has no valid student rows.');
        return;
      }
      setCsvRows(rows);
      setPreviewIdx(0);
      flash(`Imported ${rows.length} student records.`);
    };
    reader.readAsText(file);
  };

  const downloadSampleCsv = () => {
    const csv = [
      'name,rollNo,regNo,className,section,fatherName,motherName,dob,examCenter,reportingTime',
      'Diya Patel,VV-101,REG-880101,Class 10,A,Rajesh Patel,Kavita Patel,12 May 2011,Main Block Hall 1,09:30 AM',
      'Aarav Mehta,VV-102,REG-880102,Class 10,A,Suresh Mehta,Neha Mehta,04 Jan 2011,Main Block Hall 1,09:30 AM',
      'Kabir Joshi,VV-103,REG-880103,Class 10,B,Anil Joshi,Pooja Joshi,19 Sep 2011,Main Block Hall 2,09:30 AM',
    ].join('\n');
    downloadTextFile(csv, 'admit-card-students-sample.csv', 'text/csv;charset=utf-8');
  };

  const handleExport = async (mode: 'png' | 'jpg' | 'pdf' | 'print') => {
    if (!cardRef.current) return;
    setBusy(mode.toUpperCase());
    const base = sanitizeFilename(`${project.institutionName}-${activeStudent.rollNo}`, 'admit-card');
    try {
      if (mode === 'png' || mode === 'jpg') {
        await exportElementToImage(cardRef.current, `${base}.${mode}`, mode, 2.5, false);
      } else if (mode === 'pdf') {
        const canvas = await elementToCanvas(cardRef.current, 2.4, '#ffffff');
        await exportCanvasesToPdf([canvas], `${base}.pdf`, 210, 297);
      } else {
        const canvas = await elementToCanvas(cardRef.current, 2.2, '#ffffff');
        printCanvasImages([canvas.toDataURL('image/jpeg', 0.95)], 'Admit Card Print', 'A4 portrait');
      }
      flash(`Downloaded ${mode.toUpperCase()}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleBulkExport = async (format: 'zip' | 'pdf') => {
    if (csvRows.length === 0) {
      flash('Import a student CSV first.');
      return;
    }
    setBusy(format.toUpperCase());
    setProgress({ done: 0, total: csvRows.length });
    const zip = format === 'zip' ? new JSZip() : null;
    const canvases: HTMLCanvasElement[] = [];
    try {
      for (let i = 0; i < csvRows.length; i++) {
        const st = rowToStudent(csvRows[i]);
        setOverrideStudent(st);
        await new Promise((r) => window.setTimeout(r, 70));
        if (batchRef.current) {
          const c = await elementToCanvas(batchRef.current, 2, '#ffffff');
          if (zip) {
            const blob = await canvasToBlob(c, 'image/png', 0.94);
            zip.file(`${String(i + 1).padStart(3, '0')}-${sanitizeFilename(st.rollNo || st.name)}.png`, blob);
            c.width = 0;
            c.height = 0;
          } else {
            canvases.push(c);
          }
        }
        setProgress({ done: i + 1, total: csvRows.length });
      }
      setOverrideStudent(null);
      if (zip) {
        const blob = await zip.generateAsync({ type: 'blob' });
        triggerBlobDownload(blob, `${sanitizeFilename(project.institutionName)}-admit-cards.zip`);
        flash(`Exported ${csvRows.length} admit cards as ZIP.`);
      } else if (canvases.length > 0) {
        await exportCanvasesToPdf(canvases, `${sanitizeFilename(project.institutionName)}-all-admit-cards.pdf`, 210, 297);
        flash(`Exported ${canvases.length}-page printable A4 PDF.`);
      }
    } catch (err) {
      setOverrideStudent(null);
      flash(err instanceof Error ? err.message : 'Bulk export failed.');
    } finally {
      setProgress(null);
      setBusy(null);
    }
  };

  const renderAdmitCard = (st: StudentInfo, refObj?: React.RefObject<HTMLDivElement | null>) => {
    const qrVal = `${project.institutionName} | ${st.name} | Roll: ${st.rollNo} | Reg: ${st.regNo} | ${st.className}-${st.section}`;
    return (
      <div
        ref={refObj}
        style={{
          width: '740px',
          background: '#ffffff',
          color: '#0f172a',
          border: `2px solid ${project.primaryColor}`,
          borderRadius: '8px',
          padding: '22px',
          fontFamily: '"Inter", system-ui, sans-serif',
          boxShadow: '0 14px 32px -16px rgba(15,23,42,0.22)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between gap-4 pb-3 border-b-2"
          style={{ borderColor: project.primaryColor }}
        >
          <div className="flex items-center gap-3">
            {project.logoUrl ? (
              <img src={project.logoUrl} alt="Logo" className="w-16 h-16 object-contain rounded border border-slate-200 p-1" />
            ) : (
              <div
                className="w-14 h-14 rounded-lg flex items-center justify-center font-black text-white text-lg"
                style={{ background: project.primaryColor }}
              >
                {(project.institutionName || 'SC').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <div className="text-xl font-black tracking-tight" style={{ color: project.primaryColor }}>
                {project.institutionName}
              </div>
              <div className="text-[11px] font-semibold text-slate-600">{project.institutionSubtitle}</div>
              <div className="text-[10.5px] text-slate-500">{project.institutionAddress}</div>
            </div>
          </div>
          {project.showQr && (
            <div className="p-1.5 border border-slate-200 rounded bg-white shrink-0">
              <QrBadge value={qrVal} size={62} />
            </div>
          )}
        </div>

        {/* Title Banner */}
        <div
          className="my-3 py-1.5 px-3 text-center text-white font-extrabold tracking-wider text-sm rounded"
          style={{ background: project.primaryColor }}
        >
          {project.examTitle} — {project.academicYear}
        </div>

        {/* Candidate Details + Photo */}
        <div className="grid grid-cols-[minmax(0,1fr)_135px] gap-4 items-start">
          <table className="w-full text-xs border-collapse">
            <tbody>
              {[
                ['Candidate Name', st.name, 'Roll Number', st.rollNo],
                ['Registration No.', st.regNo, 'Class / Section', `${st.className} — ${st.section}`],
                ["Father's Name", st.fatherName, "Mother's Name", st.motherName],
                ['Date of Birth', st.dob, 'Reporting Time', st.reportingTime],
                ['Exam Center', st.examCenter, '', ''],
              ].map(([l1, v1, l2, v2], idx) => (
                <tr key={idx} className="border-b border-slate-200">
                  <td className="py-1.5 pr-2 font-bold text-slate-500 w-28">{l1}</td>
                  <td className="py-1.5 pr-3 font-bold text-slate-900" colSpan={l2 ? 1 : 3}>
                    {v1 || '—'}
                  </td>
                  {l2 && (
                    <>
                      <td className="py-1.5 pr-2 font-bold text-slate-500 w-28">{l2}</td>
                      <td className="py-1.5 font-extrabold" style={{ color: idx === 0 ? project.accentColor : '#0f172a' }}>
                        {v2 || '—'}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex flex-col items-center gap-2">
            <div className="w-[120px] h-[142px] border-2 border-slate-400 rounded flex items-center justify-center overflow-hidden bg-slate-50">
              {project.photoUrl ? (
                <img src={project.photoUrl} alt="Student" className="w-full h-full object-cover" />
              ) : (
                <span className="text-[10px] font-bold text-slate-400 text-center px-2">Paste Passport Photo</span>
              )}
            </div>
            <div className="w-full border border-slate-300 rounded px-1 py-1 text-center bg-slate-50">
              {project.studentSignUrl && (
                <img src={project.studentSignUrl} alt="Sign" className="h-6 mx-auto object-contain mb-0.5" />
              )}
              <div className="text-[9px] font-bold text-slate-600">Student Signature</div>
            </div>
          </div>
        </div>

        {/* Timetable */}
        <div className="mt-4">
          <div className="text-xs font-extrabold uppercase tracking-wider mb-1.5" style={{ color: project.primaryColor }}>
            Examination Timetable
          </div>
          <table className="w-full text-xs border border-slate-300 border-collapse">
            <thead>
              <tr style={{ background: `${project.primaryColor}14` }}>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left">#</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left">Subject</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left">Date</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left">Time</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left">Room</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-center w-24">Invigilator</th>
              </tr>
            </thead>
            <tbody>
              {project.timetable.map((row, idx) => (
                <tr key={row.id}>
                  <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{idx + 1}</td>
                  <td className="border border-slate-300 px-2.5 py-1.5 font-bold">{row.subject}</td>
                  <td className="border border-slate-300 px-2.5 py-1.5">{row.date}</td>
                  <td className="border border-slate-300 px-2.5 py-1.5">
                    {row.startTime} – {row.endTime}
                  </td>
                  <td className="border border-slate-300 px-2.5 py-1.5">{row.room}</td>
                  <td className="border border-slate-300 px-2.5 py-1.5" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Instructions */}
        <div className={`mt-4 pt-3 border-t border-slate-300 ${project.showBackSide ? 'border-dashed' : ''}`}>
          <div className="text-[11px] font-extrabold uppercase mb-1" style={{ color: project.primaryColor }}>
            Important Instructions for Candidates
          </div>
          <div className="text-[10.5px] whitespace-pre-line leading-relaxed text-slate-700 bg-slate-50 border border-slate-200 rounded p-2.5">
            {project.instructions}
          </div>
        </div>

        {/* Signatures Footer */}
        <div className="mt-6 flex items-end justify-between text-xs pt-2">
          <div className="text-center">
            <div className="w-40 border-b border-slate-500 h-7" />
            <div className="text-[10.5px] font-bold mt-1 text-slate-600">Class Teacher / Coordinator</div>
          </div>
          <div className="text-center">
            {project.principalSignUrl && (
              <img src={project.principalSignUrl} alt="Principal Sign" className="h-9 mx-auto object-contain mb-0.5" />
            )}
            <div className="w-44 border-b border-slate-500" />
            <div className="text-[10.5px] font-bold mt-1 text-slate-600">Principal / Exam Controller</div>
          </div>
        </div>

        <div className="mt-4 pt-2 border-t border-slate-200 text-[9.5px] text-slate-400 text-center">
          Sample printable admit card template generated locally for authorized educational institutions. Verify all details before issue.
        </div>
      </div>
    );
  };

  const leftPanel = (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border">
        {(['student', 'timetable', 'bulk'] as const).map((t) => (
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

      {leftTab === 'student' && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={autoGenerateIds}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-accent text-accent font-bold text-[11px] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Auto-Generate Roll & Reg No.
          </button>
          {(
            [
              ['name', 'Candidate Name'],
              ['rollNo', 'Roll Number'],
              ['regNo', 'Registration Number'],
              ['className', 'Class / Course'],
              ['section', 'Section / Batch'],
              ['fatherName', "Father's Name"],
              ['motherName', "Mother's Name"],
              ['dob', 'Date of Birth'],
              ['examCenter', 'Exam Center'],
              ['reportingTime', 'Reporting Time'],
            ] as [keyof StudentInfo, string][]
          ).map(([k, label]) => (
            <div key={k}>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">{label}</label>
              <input
                type="text"
                value={project.student[k]}
                onChange={(e) => updateStudent(k, e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs"
              />
            </div>
          ))}
        </div>
      )}

      {leftTab === 'timetable' && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={addSubject}
            className="w-full inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-accent text-white font-bold text-[11px] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Subject Row
          </button>
          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
            {project.timetable.map((row) => (
              <div key={row.id} className="p-2 rounded-lg border border-border bg-bg-secondary/30 space-y-1.5">
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    placeholder="Subject"
                    value={row.subject}
                    onChange={(e) => updateSubject(row.id, { subject: e.target.value })}
                    className="flex-1 px-2 py-1 rounded border border-border bg-surface text-xs font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => setProject((p) => ({ ...p, timetable: p.timetable.filter((s) => s.id !== row.id) }))}
                    className="text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <input type="text" placeholder="Date" value={row.date} onChange={(e) => updateSubject(row.id, { date: e.target.value })} className="px-1.5 py-1 rounded border border-border bg-surface text-[11px]" />
                  <input type="text" placeholder="Room" value={row.room} onChange={(e) => updateSubject(row.id, { room: e.target.value })} className="px-1.5 py-1 rounded border border-border bg-surface text-[11px]" />
                  <input type="text" placeholder="Start" value={row.startTime} onChange={(e) => updateSubject(row.id, { startTime: e.target.value })} className="px-1.5 py-1 rounded border border-border bg-surface text-[11px]" />
                  <input type="text" placeholder="End" value={row.endTime} onChange={(e) => updateSubject(row.id, { endTime: e.target.value })} className="px-1.5 py-1 rounded border border-border bg-surface text-[11px]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {leftTab === 'bulk' && (
        <div className="space-y-2.5">
          <div className="flex gap-1.5">
            <label className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-lg border border-dashed border-accent text-accent font-bold text-[11px] cursor-pointer">
              <FileSpreadsheet className="w-3.5 h-3.5" /> Import CSV
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => handleCsvUpload(e.target.files?.[0])} />
            </label>
            <button type="button" onClick={downloadSampleCsv} className="px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-[11px] font-semibold cursor-pointer">
              Sample
            </button>
          </div>
          {csvRows.length > 0 && (
            <>
              <div className="flex items-center justify-between bg-bg-secondary/50 border border-border rounded-lg px-2 py-1.5">
                <button type="button" onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))} className="p-1 cursor-pointer">
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-bold">
                  Student {previewIdx + 1} / {csvRows.length}
                </span>
                <button type="button" onClick={() => setPreviewIdx((i) => Math.min(csvRows.length - 1, i + 1))} className="p-1 cursor-pointer">
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {progress && (
                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-bg-secondary overflow-hidden">
                    <div className="h-full bg-accent transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                  </div>
                  <div className="text-[10px] text-center text-text-muted">
                    Processing {progress.done} / {progress.total}...
                  </div>
                </div>
              )}
              <button type="button" disabled={Boolean(busy)} onClick={() => handleBulkExport('pdf')} className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-accent text-white font-bold text-[11px] cursor-pointer">
                <Download className="w-3.5 h-3.5" /> Print All (Multi-Page PDF)
              </button>
              <button type="button" disabled={Boolean(busy)} onClick={() => handleBulkExport('zip')} className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-accent text-accent font-bold text-[11px] cursor-pointer">
                <Archive className="w-3.5 h-3.5" /> Download All (ZIP)
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );

  const rightPanel = (
    <div className="space-y-3 text-xs">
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
                examTitle: t.title,
              }))
            }
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
              project.templateId === t.id ? 'border-accent bg-accent/10 text-accent' : 'border-border'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <input type="text" placeholder="Institution Name" value={project.institutionName} onChange={(e) => setProject((p) => ({ ...p, institutionName: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-surface text-xs" />
        <input type="text" placeholder="Subtitle / Affiliation" value={project.institutionSubtitle} onChange={(e) => setProject((p) => ({ ...p, institutionSubtitle: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-surface text-xs" />
        <input type="text" placeholder="Address" value={project.institutionAddress} onChange={(e) => setProject((p) => ({ ...p, institutionAddress: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-surface text-xs" />
        <input type="text" placeholder="Exam Title" value={project.examTitle} onChange={(e) => setProject((p) => ({ ...p, examTitle: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-surface text-xs" />
        <input type="text" placeholder="Academic Year" value={project.academicYear} onChange={(e) => setProject((p) => ({ ...p, academicYear: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-surface text-xs" />
      </div>

      <div className="grid grid-cols-2 gap-1.5 border-t border-border pt-2.5">
        <label className="flex items-center justify-center gap-1 py-1.5 rounded border border-dashed border-border cursor-pointer text-[10.5px] font-semibold">
          <Upload className="w-3 h-3" /> Logo
          <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'logoUrl')} />
        </label>
        <label className="flex items-center justify-center gap-1 py-1.5 rounded border border-dashed border-border cursor-pointer text-[10.5px] font-semibold">
          <Upload className="w-3 h-3" /> Photo
          <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'photoUrl')} />
        </label>
        <label className="flex items-center justify-center gap-1 py-1.5 rounded border border-dashed border-border cursor-pointer text-[10.5px] font-semibold">
          <Upload className="w-3 h-3" /> Student Sign
          <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'studentSignUrl')} />
        </label>
        <label className="flex items-center justify-center gap-1 py-1.5 rounded border border-dashed border-border cursor-pointer text-[10.5px] font-semibold">
          <Upload className="w-3 h-3" /> Principal Sign
          <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUpload(e.target.files?.[0], 'principalSignUrl')} />
        </label>
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <label className="block text-[10.5px] font-semibold text-text-secondary">Exam Instructions</label>
        <textarea rows={3} value={project.instructions} onChange={(e) => setProject((p) => ({ ...p, instructions: e.target.value }))} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={project.showQr} onChange={(e) => setProject((p) => ({ ...p, showQr: e.target.checked }))} />
          <span>Show QR verification badge</span>
        </label>
      </div>

      <div className="space-y-1.5 border-t border-border pt-2.5">
        <button type="button" disabled={Boolean(busy)} onClick={() => handleExport('pdf')} className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-accent text-white font-bold text-[11px] cursor-pointer">
          <Download className="w-3.5 h-3.5" /> Download A4 PDF
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" disabled={Boolean(busy)} onClick={() => handleExport('png')} className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-border font-semibold text-[11px] cursor-pointer">
            <Download className="w-3 h-3" /> PNG
          </button>
          <button type="button" disabled={Boolean(busy)} onClick={() => handleExport('jpg')} className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-border font-semibold text-[11px] cursor-pointer">
            <Download className="w-3 h-3" /> JPG
          </button>
        </div>
        <button type="button" disabled={Boolean(busy)} onClick={() => handleExport('print')} className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-border bg-surface font-semibold text-[11px] cursor-pointer">
          <Printer className="w-3.5 h-3.5" /> Print Admit Card
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          <strong>Sample Template Notice:</strong> This tool generates editable admit card templates for authorized schools, colleges, and coaching institutes. Output is not an official government or board credential.
        </span>
      </div>
      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          {notice}
        </div>
      )}

      <StudioShell
        leftTitle="Student & Bulk"
        rightTitle="Template & Export"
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
        statusNote="A4 print layout • Bulk CSV processing runs privately inside your browser."
        centerCanvas={
          <div className="w-full overflow-x-auto flex justify-center py-2">
            <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}>
              {renderAdmitCard(activeStudent, cardRef)}
            </div>
            {overrideStudent && (
              <div style={{ position: 'fixed', left: '-9999px', top: 0 }} aria-hidden="true">
                {renderAdmitCard(overrideStudent, batchRef)}
              </div>
            )}
          </div>
        }
      />
    </div>
  );
}
