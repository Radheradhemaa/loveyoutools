import { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Document, Packer, Paragraph, TextRun, AlignmentType } from 'docx';
import {
  Download,
  Copy,
  Check,
  Printer,
  AlertTriangle,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { sanitizeFilename, triggerBlobDownload } from './studio-shared/exportEngine';

type AffidavitType =
  | 'name-correction'
  | 'name-change'
  | 'dob'
  | 'address'
  | 'single-status'
  | 'lost-document'
  | 'education-correction'
  | 'gap-certificate'
  | 'relationship'
  | 'self-declaration'
  | 'custom';

type DraftLang = 'en' | 'hi';

interface AffidavitForm {
  type: AffidavitType;
  lang: DraftLang;
  state: string;
  city: string;
  fullName: string;
  relationLabel: string;
  parentOrSpouse: string;
  age: string;
  occupation: string;
  address: string;
  date: string;
  detailA: string;
  detailB: string;
  reason: string;
  docName: string;
}

const AFFIDAVIT_TYPES: { id: AffidavitType; label: string; aLabel: string; bLabel: string; reasonLabel: string }[] = [
  { id: 'name-correction', label: 'Name Correction', aLabel: 'Incorrect / Variation Name', bLabel: 'Correct Name', reasonLabel: 'Document / Record Name' },
  { id: 'name-change', label: 'Name Change', aLabel: 'Old Full Name', bLabel: 'New Full Name', reasonLabel: 'Reason for Name Change' },
  { id: 'dob', label: 'Date of Birth Declaration', aLabel: 'Incorrect / Recorded DOB', bLabel: 'Correct Date of Birth', reasonLabel: 'Supporting Document' },
  { id: 'address', label: 'Address Proof Declaration', aLabel: 'Current Residential Address', bLabel: 'Duration of Stay', reasonLabel: 'Purpose of Affidavit' },
  { id: 'single-status', label: 'Single / Unmarried Status', aLabel: 'Passport / ID Reference', bLabel: 'Purpose (Marriage / Visa)', reasonLabel: 'Additional Note' },
  { id: 'lost-document', label: 'Lost Document Affidavit', aLabel: 'Lost Document Number', bLabel: 'Date / Place Lost', reasonLabel: 'Police / FIR Ref. (if any)' },
  { id: 'education-correction', label: 'Educational Certificate Correction', aLabel: 'Board / University & Year', bLabel: 'Correction Required', reasonLabel: 'Correct Details' },
  { id: 'gap-certificate', label: 'Gap Certificate Draft', aLabel: 'Gap Period (From – To)', bLabel: 'Previous Qualification', reasonLabel: 'Activity During Gap' },
  { id: 'relationship', label: 'Relationship Affidavit', aLabel: 'Related Person Full Name', bLabel: 'Relationship (e.g., Mother)', reasonLabel: 'Purpose of Declaration' },
  { id: 'self-declaration', label: 'General Self-Declaration', aLabel: 'Declaration Subject', bLabel: 'Key Fact / Statement', reasonLabel: 'Purpose' },
  { id: 'custom', label: 'Custom Affidavit Draft', aLabel: 'Custom Heading', bLabel: 'Statement 1', reasonLabel: 'Statement 2' },
];

const INDIAN_STATES = [
  'Maharashtra', 'Delhi', 'Karnataka', 'Gujarat', 'Uttar Pradesh',
  'Tamil Nadu', 'Telangana', 'West Bengal', 'Rajasthan', 'Madhya Pradesh',
  'Kerala', 'Punjab', 'Haryana', 'Bihar', 'Odisha', 'Other State / UT',
];

const INITIAL_FORM: AffidavitForm = {
  type: 'name-correction',
  lang: 'en',
  state: 'Maharashtra',
  city: 'Pune',
  fullName: 'Aarav Suresh Mehta',
  relationLabel: 'S/o',
  parentOrSpouse: 'Suresh Mehta',
  age: '28',
  occupation: 'Private Employee',
  address: '204, MG Road, Pune, Maharashtra - 411001',
  date: new Date().toISOString().slice(0, 10),
  detailA: 'Aarav S. Meheta',
  detailB: 'Aarav Suresh Mehta',
  reason: 'Educational mark sheet and banking records',
  docName: 'Original Degree Certificate',
};

function generateDraftText(f: AffidavitForm): string {
  const isHi = f.lang === 'hi';
  const name = f.fullName || '[FULL NAME]';
  const parent = f.parentOrSpouse || '[FATHER/MOTHER/SPOUSE NAME]';
  const city = f.city || '[CITY]';
  const state = f.state || '[STATE]';
  const age = f.age || '[AGE]';
  const occ = f.occupation || '[OCCUPATION]';
  const addr = f.address || '[FULL ADDRESS]';
  const date = f.date || '[DATE]';

  if (isHi) {
    const titleMap: Record<AffidavitType, string> = {
      'name-correction': 'नाम सुधार हेतु शपथ-पत्र (प्रारूप)',
      'name-change': 'नाम परिवर्तन हेतु शपथ-पत्र (प्रारूप)',
      dob: 'जन्म तिथि घोषणा शपथ-पत्र (प्रारूप)',
      address: 'पता घोषणा शपथ-पत्र (प्रारूप)',
      'single-status': 'अविवाहित स्थिति शपथ-पत्र (प्रारूप)',
      'lost-document': 'खोए हुए दस्तावेज़ हेतु शपथ-पत्र (प्रारूप)',
      'education-correction': 'शैक्षणिक दस्तावेज़ सुधार शपथ-पत्र (प्रारूप)',
      'gap-certificate': 'शैक्षणिक अंतराल (गैप) शपथ-पत्र (प्रारूप)',
      relationship: 'संबंध घोषणा शपथ-पत्र (प्रारूप)',
      'self-declaration': 'स्व-घोषणा पत्र (प्रारूप)',
      custom: f.detailA || 'शपथ-पत्र (प्रारूप)',
    };

    return [
      titleMap[f.type],
      `स्थान: ${city}, ${state}`,
      '',
      `मैं, ${name}, (${f.relationLabel} ${parent}), आयु लगभग ${age} वर्ष, व्यवसाय: ${occ}, निवासी: ${addr}, सत्यनिष्ठापूर्वक यह शपथ और घोषणा करता/करती हूँ कि:`,
      '',
      `1. मैं इस शपथ-पत्र में उल्लिखित तथ्यों से भली-भाँति परिचित हूँ।`,
      `2. यह शपथ-पत्र "${f.detailA || '[विवरण A]'}" तथा "${f.detailB || '[विवरण B]'}" से संबंधित है।`,
      `3. अतिरिक्त विवरण / उद्देश्य: ${f.reason || '[उद्देश्य / विवरण]'}.`,
      `4. मेरे सर्वोत्तम ज्ञान और विश्वास के अनुसार उपरोक्त सभी कथन सत्य एवं सही हैं और इसमें कोई भी महत्वपूर्ण तथ्य छुपाया नहीं गया है।`,
      '',
      `सत्यापन:`,
      `दिनांक: ${date}   स्थान: ${city}, ${state}`,
      `मैं उपरोक्त शपथकर्ता एतद्द्वारा सत्यापित करता/करती हूँ कि इस शपथ-पत्र की विषय-वस्तु मेरे सर्वोत्तम ज्ञान और विश्वास के अनुसार सत्य है।`,
      '',
      `शपथकर्ता के हस्ताक्षर: ________________________`,
      `नाम: ${name}`,
      '',
      `नोट: यह केवल संपादन योग्य नमूना प्रारूप (sample draft) है। स्टाम्प पेपर मूल्य और नोटरी प्रक्रिया राज्य के नियमों के अनुसार भिन्न होती है।`,
    ].join('\n');
  }

  const headerMap: Record<AffidavitType, string> = {
    'name-correction': 'AFFIDAVIT FOR NAME CORRECTION (SAMPLE DRAFT)',
    'name-change': 'AFFIDAVIT FOR CHANGE OF NAME (SAMPLE DRAFT)',
    dob: 'AFFIDAVIT FOR DATE OF BIRTH DECLARATION (SAMPLE DRAFT)',
    address: 'AFFIDAVIT FOR ADDRESS DECLARATION (SAMPLE DRAFT)',
    'single-status': 'AFFIDAVIT FOR SINGLE / UNMARRIED STATUS (SAMPLE DRAFT)',
    'lost-document': 'AFFIDAVIT FOR LOST DOCUMENT (SAMPLE DRAFT)',
    'education-correction': 'AFFIDAVIT FOR EDUCATIONAL RECORD CORRECTION (SAMPLE DRAFT)',
    'gap-certificate': 'AFFIDAVIT FOR EDUCATION GAP CERTIFICATE (SAMPLE DRAFT)',
    relationship: 'AFFIDAVIT FOR RELATIONSHIP DECLARATION (SAMPLE DRAFT)',
    'self-declaration': 'SELF-DECLARATION AFFIDAVIT (SAMPLE DRAFT)',
    custom: (f.detailA || 'CUSTOM AFFIDAVIT DRAFT').toUpperCase(),
  };

  const bodyLines: string[] = [];
  switch (f.type) {
    case 'name-correction':
      bodyLines.push(
        `2. That in certain records (${f.reason}), my name has been inadvertently recorded as "${f.detailA}".`,
        `3. That my true and correct legal name is "${f.detailB}", and both "${f.detailA}" and "${f.detailB}" refer to one and the same person, i.e., myself.`,
        `4. That this affidavit is executed to clarify and correct my name in the concerned records.`
      );
      break;
    case 'name-change':
      bodyLines.push(
        `2. That hitherto I was known as "${f.detailA}".`,
        `3. That I have voluntarily decided to change my name to "${f.detailB}" for the reason: ${f.reason}.`,
        `4. That henceforth I shall be known, addressed, and recognized as "${f.detailB}" for all official and personal purposes.`
      );
      break;
    case 'dob':
      bodyLines.push(
        `2. That my date of birth has been mistakenly noted as "${f.detailA}" in certain documents.`,
        `3. That my true and correct date of birth is "${f.detailB}" as supported by ${f.reason}.`
      );
      break;
    case 'address':
      bodyLines.push(
        `2. That I have been residing at "${f.detailA}" for a period of ${f.detailB}.`,
        `3. That this declaration is being submitted for ${f.reason}.`
      );
      break;
    case 'single-status':
      bodyLines.push(
        `2. That I am currently unmarried / single as on the date of this declaration (ID Ref: ${f.detailA}).`,
        `3. That this declaration is issued for the purpose of ${f.detailB}. ${f.reason ? `Note: ${f.reason}` : ''}`
      );
      break;
    case 'lost-document':
      bodyLines.push(
        `2. That I was the lawful holder of "${f.docName}" bearing number/details "${f.detailA}".`,
        `3. That the said document was lost/misplaced on/at "${f.detailB}" despite diligent search.`,
        `4. That police/reference details (if applicable): ${f.reason || 'Not applicable / Pending'}. If found in future, I undertake to surrender the original copy.`
      );
      break;
    case 'education-correction':
      bodyLines.push(
        `2. That I appeared under ${f.detailA}.`,
        `3. That there is a clerical error requiring correction: ${f.detailB}.`,
        `4. That the correct details should read as: ${f.reason}.`
      );
      break;
    case 'gap-certificate':
      bodyLines.push(
        `2. That I completed "${f.detailB}" and had an academic gap during the period "${f.detailA}".`,
        `3. That during this gap period I was engaged in: ${f.reason}, and I was not involved in any unlawful activity.`
      );
      break;
    case 'relationship':
      bodyLines.push(
        `2. That "${f.detailA}" is related to me as my ${f.detailB}.`,
        `3. That this affidavit is executed for ${f.reason}.`
      );
      break;
    default:
      bodyLines.push(
        `2. ${f.detailB || '[Insert factual declaration statement here.]'}`,
        `3. ${f.reason || '[Insert supporting context or purpose here.]'}`
      );
  }

  return [
    headerMap[f.type],
    `BEFORE THE EXECUTIVE MAGISTRATE / NOTARY PUBLIC, ${city.toUpperCase()}, ${state.toUpperCase()}`,
    '',
    `I, ${name}, ${f.relationLabel} ${parent}, aged about ${age} years, occupation ${occ}, residing at ${addr}, do hereby solemnly affirm and declare on oath as under:`,
    '',
    `1. That I am a citizen of India and competent to swear this affidavit.`,
    ...bodyLines,
    `${bodyLines.length + 2}. That the statements made above are true and correct to the best of my knowledge and belief, and nothing material has been concealed therefrom.`,
    '',
    'VERIFICATION',
    `Verified at ${city}, ${state} on this ${date} that the contents of this affidavit are true and correct to the best of my knowledge and belief.`,
    '',
    'DEPONENT',
    'Signature: ________________________',
    `Name: ${name}`,
    '',
    '---',
    'Disclaimer: Editable sample draft for personal preparation only. Not notarized or legally certified. Verify stamp paper value and wording with a qualified advocate or notary public in your state.',
  ].join('\n');
}

const STORAGE_KEY = 'lyt_affidavit_draft_v1';

export default function AffidavitDraftMaker() {
  const [form, setForm] = useState<AffidavitForm>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) return { ...INITIAL_FORM, ...JSON.parse(saved) };
    } catch {
      // Ignore error
    }
    return INITIAL_FORM;
  });

  const [draftText, setDraftText] = useState<string>(() => generateDraftText(form));
  const [manualEdited, setManualEdited] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(form));
    } catch {
      // Ignore storage error
    }
    if (!manualEdited) {
      setDraftText(generateDraftText(form));
    }
  }, [form, manualEdited]);

  const activeMeta = AFFIDAVIT_TYPES.find((t) => t.id === form.type) || AFFIDAVIT_TYPES[0];

  const update = <K extends keyof AffidavitForm>(k: K, v: AffidavitForm[K]) => {
    setForm((p) => ({ ...p, [k]: v }));
  };

  const regenerate = () => {
    setManualEdited(false);
    setDraftText(generateDraftText(form));
    setNotice('Draft regenerated from form fields.');
    window.setTimeout(() => setNotice(null), 2200);
  };

  const copyDraft = async () => {
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore error
    }
  };

  const fileBase = sanitizeFilename(`${form.type}-${form.fullName}`, 'affidavit-draft');

  const exportPdf = () => {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    pdf.setFont('times', 'normal');
    pdf.setFontSize(11.5);
    const lines = pdf.splitTextToSize(draftText, 174);
    let y = 24;
    const pageH = 297;
    lines.forEach((line: string) => {
      if (y > pageH - 22) {
        pdf.addPage('a4', 'portrait');
        y = 22;
      }
      pdf.text(line, 18, y);
      y += 6.4;
    });
    pdf.save(`${fileBase}.pdf`);
  };

  const exportDocx = async () => {
    const paragraphs = draftText.split(/\r?\n/).map((line, i) => {
      const isHeading = i === 0 || line === 'VERIFICATION' || line === 'DEPONENT';
      return new Paragraph({
        alignment: i <= 1 ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: 140, line: 320 },
        children: [
          new TextRun({
            text: line,
            bold: isHeading,
            size: i === 0 ? 28 : 23,
            font: 'Times New Roman',
          }),
        ],
      });
    });
    const doc = new Document({
      sections: [{ properties: {}, children: paragraphs }],
    });
    const blob = await Packer.toBlob(doc);
    triggerBlobDownload(blob, `${fileBase}.docx`);
  };

  const printDraft = () => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      window.print();
      return;
    }
    const safe = draftText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>');
    doc.open();
    doc.write(`<!doctype html><html><head><title>Affidavit Draft</title>
      <style>@page{size:A4;margin:22mm;}body{font-family:Georgia,serif;font-size:12pt;line-height:1.7;color:#111;}</style>
      </head><body>${safe}</body></html>`);
    doc.close();
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    window.setTimeout(() => iframe.remove(), 1200);
  };

  return (
    <div className="space-y-3">
      {/* Mandatory Prominent Legal Disclaimer */}
      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
        <div className="leading-relaxed">
          <strong>Legal Disclaimer — Sample Draft Only:</strong> This generator produces an editable sample draft for preparation and reference. It is <strong>not</strong> legal advice, notarization, or a certified affidavit. Applicable stamp paper value and attestation rules vary by Indian state — always review the final wording with a qualified advocate or notary public before execution.
        </div>
      </div>

      {notice && (
        <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-4 items-start">
        {/* Left: Guided Form */}
        <section className="bg-surface border border-border rounded-xl p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">
              Affidavit Details
            </h2>
            <div className="inline-flex rounded-lg border border-border overflow-hidden">
              {(['en', 'hi'] as DraftLang[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => update('lang', l)}
                  className={`px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    form.lang === l ? 'bg-accent text-white' : 'bg-bg-secondary/40 text-text-secondary'
                  }`}
                >
                  {l === 'en' ? 'English' : 'हिन्दी'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-text-secondary mb-1">Affidavit Type (11 Drafts)</label>
            <select
              value={form.type}
              onChange={(e) => {
                setManualEdited(false);
                update('type', e.target.value as AffidavitType);
              }}
              className="w-full px-2.5 py-2 rounded-lg border border-border bg-bg-secondary/40 text-xs font-semibold"
            >
              {AFFIDAVIT_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">State</label>
              <select
                value={form.state}
                onChange={(e) => update('state', e.target.value)}
                className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs"
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">City / Place</label>
              <input type="text" value={form.city} onChange={(e) => update('city', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
            </div>
          </div>

          <div>
            <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Deponent Full Name</label>
            <input type="text" value={form.fullName} onChange={(e) => update('fullName', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
          </div>

          <div className="grid grid-cols-[80px_minmax(0,1fr)] gap-2">
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Relation</label>
              <select value={form.relationLabel} onChange={(e) => update('relationLabel', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs">
                <option value="S/o">S/o</option>
                <option value="D/o">D/o</option>
                <option value="W/o">W/o</option>
                <option value="C/o">C/o</option>
              </select>
            </div>
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Parent / Spouse Name</label>
              <input type="text" value={form.parentOrSpouse} onChange={(e) => update('parentOrSpouse', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Age (Years)</label>
              <input type="text" value={form.age} onChange={(e) => update('age', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
            </div>
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Date</label>
              <input type="date" value={form.date} onChange={(e) => update('date', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
            </div>
          </div>

          <div>
            <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Occupation</label>
            <input type="text" value={form.occupation} onChange={(e) => update('occupation', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
          </div>

          <div>
            <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Residential Address</label>
            <textarea rows={2} value={form.address} onChange={(e) => update('address', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
          </div>

          <div className="border-t border-border pt-2.5 space-y-2">
            {form.type === 'lost-document' && (
              <div>
                <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">Lost Document Name</label>
                <input type="text" value={form.docName} onChange={(e) => update('docName', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
              </div>
            )}
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">{activeMeta.aLabel}</label>
              <input type="text" value={form.detailA} onChange={(e) => update('detailA', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
            </div>
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">{activeMeta.bLabel}</label>
              <input type="text" value={form.detailB} onChange={(e) => update('detailB', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
            </div>
            <div>
              <label className="block text-[10.5px] font-semibold text-text-secondary mb-0.5">{activeMeta.reasonLabel}</label>
              <textarea rows={2} value={form.reason} onChange={(e) => update('reason', e.target.value)} className="w-full px-2 py-1.5 rounded border border-border bg-bg-secondary/40 text-xs" />
            </div>
          </div>

          <button
            type="button"
            onClick={regenerate}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-accent text-accent font-bold text-xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh Draft from Fields
          </button>
        </section>

        {/* Right: Editable Paper Preview & Exports */}
        <section className="bg-surface border border-border rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
            <div>
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-text-secondary">
                Editable A4 Draft Preview
              </h2>
              <p className="text-[11px] text-text-muted">
                You can edit any sentence directly inside the draft box below before exporting.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={copyDraft} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-xs font-bold cursor-pointer">
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button type="button" onClick={exportDocx} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 cursor-pointer">
                <FileText className="w-3.5 h-3.5" /> DOCX
              </button>
              <button type="button" onClick={exportPdf} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-bold hover:opacity-95 cursor-pointer">
                <Download className="w-3.5 h-3.5" /> A4 PDF
              </button>
              <button type="button" onClick={printDraft} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-xs font-bold cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
            </div>
          </div>

          <div className="bg-slate-100 dark:bg-slate-900/40 rounded-xl p-3 sm:p-5 border border-border">
            <textarea
              value={draftText}
              onChange={(e) => {
                setManualEdited(true);
                setDraftText(e.target.value);
              }}
              rows={24}
              aria-label="Editable affidavit draft"
              className="w-full max-w-[760px] mx-auto block bg-white text-slate-900 p-6 sm:p-8 rounded-md shadow-md border border-slate-200 font-serif text-[14px] leading-[1.75] outline-none focus:ring-2 focus:ring-accent/30"
            />
          </div>
          {form.lang === 'hi' && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              Tip: For best Devanagari font rendering in Hindi, prefer <strong>DOCX</strong> or <strong>Print → Save as PDF</strong> in your browser.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
