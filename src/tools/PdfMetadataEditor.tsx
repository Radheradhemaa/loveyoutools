import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { checkIsPdfEncrypted, encryptPdf, getDecryptedPdfBytes } from '../utils/pdfDecryption';

interface CustomField {
  id: string;
  key: string;
  value: string;
}

const STANDARD_KEYS = new Set([
  'Title',
  'Author',
  'Subject',
  'Keywords',
  'Creator',
  'Producer',
  'CreationDate',
  'ModDate',
  'Trapped',
]);

function toLocalDateTimeInput(d?: Date): string {
  if (!d || Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export default function PdfMetadataEditor() {
  const [file, setFile] = useState<File | null>(null);
  const [pdfBuffer, setPdfBuffer] = useState<ArrayBuffer | null>(null);
  const [docPassword, setDocPassword] = useState('');
  const [isEncryptedSource, setIsEncryptedSource] = useState(false);

  // Password prompt modal
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pendingBuffer, setPendingBuffer] = useState<ArrayBuffer | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [modalPwd, setModalPwd] = useState('');
  const [showModalPwd, setShowModalPwd] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  // Standard PDF Metadata Fields
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [subject, setSubject] = useState('');
  const [keywords, setKeywords] = useState('');
  const [creator, setCreator] = useState('');
  const [producer, setProducer] = useState('');
  const [creationDate, setCreationDate] = useState('');
  const [modDate, setModDate] = useState('');
  const [customFields, setCustomFields] = useState<CustomField[]>([]);

  // Optional output password protection
  const [protectOutput, setProtectOutput] = useState(false);
  const [outputPassword, setOutputPassword] = useState('');
  const [showOutputPwd, setShowOutputPwd] = useState(false);

  // Document info stats
  const [pageCount, setPageCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const savedUrlRef = useRef<string | null>(null);
  savedUrlRef.current = savedUrl;

  useEffect(() => {
    return () => {
      if (savedUrlRef.current) URL.revokeObjectURL(savedUrlRef.current);
    };
  }, []);

  const loadMetadataFromBuffer = async (targetFile: File, buf: ArrayBuffer, pwd?: string) => {
    setLoading(true);
    setError(null);
    if (savedUrlRef.current) {
      URL.revokeObjectURL(savedUrlRef.current);
      setSavedUrl(null);
    }

    try {
      const { bytes, wasEncrypted, workingPassword } = await getDecryptedPdfBytes(buf, pwd);
      const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false });

      setFile(targetFile);
      setPdfBuffer(buf);
      setIsEncryptedSource(wasEncrypted);
      if (workingPassword !== undefined) setDocPassword(workingPassword);

      setPageCount(pdfDoc.getPageCount());
      setTitle(pdfDoc.getTitle() ?? '');
      setAuthor(pdfDoc.getAuthor() ?? '');
      setSubject(pdfDoc.getSubject() ?? '');
      setKeywords(pdfDoc.getKeywords() ?? '');
      setCreator(pdfDoc.getCreator() ?? '');
      setProducer(pdfDoc.getProducer() ?? '');
      setCreationDate(toLocalDateTimeInput(pdfDoc.getCreationDate()));
      setModDate(toLocalDateTimeInput(pdfDoc.getModificationDate()));

      // Extract custom Info dictionary keys
      const infoDict = pdfDoc.context.lookupMaybe(pdfDoc.context.trailerInfo.Info, PDFDict);
      const custom: CustomField[] = [];
      if (infoDict) {
        infoDict.entries().forEach(([nameKey, valObj]) => {
          const cleanKey = nameKey.decodeText();
          if (STANDARD_KEYS.has(cleanKey)) return;
          if (valObj instanceof PDFString || valObj instanceof PDFHexString) {
            custom.push({
              id: `${cleanKey}_${Math.random().toString(36).slice(2, 7)}`,
              key: cleanKey,
              value: valObj.decodeText(),
            });
          }
        });
      }
      setCustomFields(custom);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read PDF metadata.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectedFile = async (picked: File | undefined | null) => {
    if (!picked) return;
    if (!picked.name.toLowerCase().endsWith('.pdf') && picked.type !== 'application/pdf') {
      setError('Please select a valid PDF file.');
      return;
    }

    setError(null);
    const buf = await picked.arrayBuffer();
    const encrypted = await checkIsPdfEncrypted(buf).catch(() => false);
    if (encrypted) {
      setPendingFile(picked);
      setPendingBuffer(buf);
      setModalPwd('');
      setModalError(null);
      setShowPwdModal(true);
      return;
    }

    await loadMetadataFromBuffer(picked, buf);
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFile || !pendingBuffer) return;
    if (!modalPwd.trim()) {
      setModalError('Please enter the PDF password.');
      return;
    }
    setUnlocking(true);
    setModalError(null);
    try {
      await getDecryptedPdfBytes(pendingBuffer, modalPwd);
      setShowPwdModal(false);
      await loadMetadataFromBuffer(pendingFile, pendingBuffer, modalPwd);
      setPendingFile(null);
      setPendingBuffer(null);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  const stripAllMetadata = () => {
    setTitle('');
    setAuthor('');
    setSubject('');
    setKeywords('');
    setCreator('');
    setProducer('');
    setCreationDate('');
    setModDate('');
    setCustomFields([]);
  };

  const addCustomField = () => {
    setCustomFields((prev) => [
      ...prev,
      { id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, key: '', value: '' },
    ]);
  };

  const handleSavePdf = async () => {
    if (!file || !pdfBuffer) return;
    if (protectOutput && !outputPassword.trim()) {
      setError('Please enter an output password or disable Password Protection.');
      return;
    }

    setSaving(true);
    setError(null);
    if (savedUrlRef.current) {
      URL.revokeObjectURL(savedUrlRef.current);
      setSavedUrl(null);
    }

    try {
      const { bytes } = await getDecryptedPdfBytes(pdfBuffer, docPassword);
      const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false });

      pdfDoc.setTitle(title);
      pdfDoc.setAuthor(author);
      pdfDoc.setSubject(subject);
      const kwList = keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      pdfDoc.setKeywords(kwList);
      pdfDoc.setCreator(creator);
      pdfDoc.setProducer(producer);

      if (creationDate) {
        const d = new Date(creationDate);
        if (!Number.isNaN(d.getTime())) pdfDoc.setCreationDate(d);
      }
      if (modDate) {
        const d = new Date(modDate);
        if (!Number.isNaN(d.getTime())) pdfDoc.setModificationDate(d);
      }

      // Sync custom fields into PDF Info Dictionary
      const infoDict = pdfDoc.context.lookupMaybe(pdfDoc.context.trailerInfo.Info, PDFDict);
      if (infoDict) {
        infoDict.entries().forEach(([nameKey]) => {
          const clean = nameKey.decodeText();
          if (!STANDARD_KEYS.has(clean)) {
            infoDict.delete(nameKey);
          }
        });
        customFields.forEach((cf) => {
          const k = cf.key.trim();
          if (k && !STANDARD_KEYS.has(k)) {
            infoDict.set(PDFName.of(k), PDFString.of(cf.value));
          }
        });
      }

      let outBytes = await pdfDoc.save();
      if (protectOutput && outputPassword.trim()) {
        outBytes = await encryptPdf(outBytes, outputPassword.trim());
      }

      const buf = new ArrayBuffer(outBytes.byteLength);
      new Uint8Array(buf).set(outBytes);
      const blob = new Blob([buf], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setSavedUrl(url);

      const a = document.createElement('a');
      a.href = url;
      a.download = `${file.name.replace(/\.pdf$/i, '')}-metadata-updated.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save updated PDF metadata.');
    } finally {
      setSaving(false);
    }
  };

  const resetAll = () => {
    if (savedUrlRef.current) URL.revokeObjectURL(savedUrlRef.current);
    setSavedUrl(null);
    setFile(null);
    setPdfBuffer(null);
    setDocPassword('');
    setIsEncryptedSource(false);
    setError(null);
    stripAllMetadata();
    setProtectOutput(false);
    setOutputPassword('');
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {!file ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void handleSelectedFile(e.dataTransfer.files?.[0]);
          }}
          className={`w-full max-w-lg mx-auto border-2 border-dashed rounded-2xl px-5 py-7 text-center transition-all cursor-pointer relative group ${
            isDragging
              ? 'border-accent bg-accent/10'
              : 'border-border bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60'
          }`}
        >
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={(e) => {
              void handleSelectedFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            aria-label="Upload PDF to edit metadata"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-11 h-11 bg-accent/10 text-accent rounded-xl mb-3 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Tag className="w-5 h-5" />
            </div>
            <p className="font-bold text-base text-text-primary mb-1">
              Select or Drop a PDF File
            </p>
            <p className="text-text-muted text-xs mb-3.5">
              Edit Title, Author, Subject, Keywords, Dates & Custom Properties — or wipe all metadata cleanly
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-4 h-4" /> Select PDF
            </span>
          </div>
          {error && (
            <div className="mt-3 flex items-start gap-2 bg-red-500/10 border border-red-500/25 text-red-500 p-2.5 rounded-xl text-xs text-left">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-2xl p-4 sm:p-6 space-y-5 shadow-sm">
          {/* Header summary bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm sm:text-base truncate">{file.name}</p>
                <p className="text-xs text-text-muted">
                  {pageCount} {pageCount === 1 ? 'page' : 'pages'} •{' '}
                  {(file.size / 1024).toFixed(0)} KB
                  {isEncryptedSource ? ' • Unlocked' : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={stripAllMetadata}
                className="btn bs px-3 py-1.5 text-xs gap-1.5 text-amber-600"
              >
                <Eraser className="w-3.5 h-3.5" /> Strip All Fields
              </button>
              <button type="button" onClick={resetAll} className="btn bs px-3 py-1.5 text-xs">
                Start Over
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 text-red-500 p-3 rounded-xl text-xs sm:text-sm">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm font-medium text-text-secondary">
              <RefreshCw className="w-4 h-4 animate-spin text-accent" /> Reading PDF metadata...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="fg">
                  <label className="fl">Document Title</label>
                  <input
                    type="text"
                    className="fi"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Annual Financial Report 2026"
                  />
                </div>
                <div className="fg">
                  <label className="fl">Author</label>
                  <input
                    type="text"
                    className="fi"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="e.g., Jane Doe"
                  />
                </div>
                <div className="fg">
                  <label className="fl">Subject / Description</label>
                  <input
                    type="text"
                    className="fi"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Short document summary or topic"
                  />
                </div>
                <div className="fg">
                  <label className="fl">Keywords (comma-separated)</label>
                  <input
                    type="text"
                    className="fi"
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    placeholder="invoice, finance, 2026"
                  />
                </div>
                <div className="fg">
                  <label className="fl">Creator Application</label>
                  <input
                    type="text"
                    className="fi"
                    value={creator}
                    onChange={(e) => setCreator(e.target.value)}
                    placeholder="e.g., Microsoft Word"
                  />
                </div>
                <div className="fg">
                  <label className="fl">PDF Producer</label>
                  <input
                    type="text"
                    className="fi"
                    value={producer}
                    onChange={(e) => setProducer(e.target.value)}
                    placeholder="e.g., LoveYouTools PDF Engine"
                  />
                </div>
                <div className="fg">
                  <div className="flex items-center justify-between">
                    <label className="fl">Creation Date</label>
                    <button
                      type="button"
                      onClick={() => setCreationDate(toLocalDateTimeInput(new Date()))}
                      className="text-[11px] font-semibold text-accent hover:underline"
                    >
                      Set Now
                    </button>
                  </div>
                  <input
                    type="datetime-local"
                    className="fi"
                    value={creationDate}
                    onChange={(e) => setCreationDate(e.target.value)}
                  />
                </div>
                <div className="fg">
                  <div className="flex items-center justify-between">
                    <label className="fl">Modified Date</label>
                    <button
                      type="button"
                      onClick={() => setModDate(toLocalDateTimeInput(new Date()))}
                      className="text-[11px] font-semibold text-accent hover:underline"
                    >
                      Set Now
                    </button>
                  </div>
                  <input
                    type="datetime-local"
                    className="fi"
                    value={modDate}
                    onChange={(e) => setModDate(e.target.value)}
                  />
                </div>
              </div>

              {/* Custom Properties */}
              <div className="rounded-xl border border-border bg-bg-secondary/40 p-3.5 sm:p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-xs sm:text-sm">Custom PDF Info Properties</h4>
                    <p className="text-[11px] text-text-muted">
                      Add or edit custom key-value attributes inside the PDF Info dictionary
                    </p>
                  </div>
                  <button type="button" onClick={addCustomField} className="btn bs px-3 py-1.5 text-xs gap-1">
                    <Plus className="w-3.5 h-3.5" /> Add Property
                  </button>
                </div>

                {customFields.length > 0 && (
                  <div className="space-y-2">
                    {customFields.map((cf) => (
                      <div key={cf.id} className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          className="fi sm:w-1/3 text-xs"
                          placeholder="Key (e.g., Department)"
                          value={cf.key}
                          onChange={(e) =>
                            setCustomFields((prev) =>
                              prev.map((item) =>
                                item.id === cf.id ? { ...item, key: e.target.value } : item
                              )
                            )
                          }
                        />
                        <input
                          type="text"
                          className="fi flex-1 text-xs"
                          placeholder="Value"
                          value={cf.value}
                          onChange={(e) =>
                            setCustomFields((prev) =>
                              prev.map((item) =>
                                item.id === cf.id ? { ...item, value: e.target.value } : item
                              )
                            )
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCustomFields((prev) => prev.filter((item) => item.id !== cf.id))
                          }
                          aria-label="Delete custom field"
                          className="btn bs px-2.5 text-red-500 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional Password Protection */}
              <div className="rounded-xl border border-border bg-bg-secondary/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={protectOutput}
                    onChange={(e) => setProtectOutput(e.target.checked)}
                    className="accent-accent w-4 h-4"
                  />
                  <Lock className="w-4 h-4 text-accent" />
                  <span className="text-xs sm:text-sm font-semibold">
                    Password Protect Updated PDF
                  </span>
                </label>

                {protectOutput && (
                  <div className="relative flex-1 max-w-xs">
                    <input
                      type={showOutputPwd ? 'text' : 'password'}
                      className="fi w-full pr-9 text-xs"
                      value={outputPassword}
                      onChange={(e) => setOutputPassword(e.target.value)}
                      placeholder="Enter output PDF password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOutputPwd((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted"
                    >
                      {showOutputPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              {savedUrl && (
                <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 p-3 rounded-xl text-xs font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Metadata updated and PDF downloaded! Click below to re-download anytime.</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleSavePdf()}
                disabled={saving}
                className="btn bp w-full gap-2"
              >
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                {saving ? 'Saving Metadata to PDF...' : 'Save & Download Updated PDF'}
              </button>
            </>
          )}
        </div>
      )}

      {/* Password Unlock Modal */}
      {showPwdModal && (
        <div
          className="fixed inset-0 z-[130] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !unlocking && setShowPwdModal(false)}
        >
          <div
            className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-amber-600" />
                <h3 className="font-bold text-base">Encrypted PDF Password</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                className="p-1 text-text-muted hover:text-text-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleUnlockSubmit(e)} className="space-y-3">
              <div className="relative">
                <input
                  type={showModalPwd ? 'text' : 'password'}
                  value={modalPwd}
                  onChange={(e) => setModalPwd(e.target.value)}
                  placeholder="Enter PDF password"
                  className="fi w-full pr-10"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowModalPwd((p) => !p)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted"
                >
                  {showModalPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {modalError && <p className="text-xs text-red-500">{modalError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="btn bs px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button type="submit" disabled={unlocking} className="btn bp px-4 py-2 text-xs gap-1.5">
                  {unlocking ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
                  Unlock PDF
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
