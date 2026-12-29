import React, { useState, useEffect, useRef } from 'react';
import { Upload, FileText, Download, Settings, RefreshCw, File as FileIcon, Lock, Unlock, Trash2, Eye, EyeOff, X, AlertCircle } from 'lucide-react';
import { PDFDocument, rgb, degrees } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import JSZip from 'jszip';
import { getDecryptedPdfBytes, checkIsPdfEncrypted, encryptPdf } from '../utils/pdfDecryption';
import {
  buildWordDocxFromEditable,
  cloneEditableDoc,
  computeEditableDocMetrics,
  convertPdfToWordDocx,
  type EditableWordDocument,
  type PdfToWordMode,
  type PdfToWordStats,
} from '../utils/pdfToWord';
import AddImageToPdfTool from '../components/AddImageToPdfTool';
import CompressPdfTool from '../components/CompressPdfTool';
import EditableWordPreview from '../components/EditableWordPreview';
import { consumeHandoffFiles } from '../lib/fileHandoff';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

interface PasswordPromptState {
  pendingFiles: File[];
  encryptedFileName: string;
  encryptedBuffer: ArrayBuffer;
  isAddingMore: boolean;
  autoRetryProcess?: boolean;
}

export default function PdfTools({ toolId }: { toolId: string }) {
  const isPdfToWord = toolId === 'pdf-to-word' || toolId === 'pdf-to-text';
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState<string | null>(null);
  const [outputFiles, setOutputFiles] = useState<{name: string, url: string}[]>([]);
  const [metadata, setMetadata] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [isEncrypted, setIsEncrypted] = useState(false);
  const [isPasswordVerified, setIsPasswordVerified] = useState(false);
  const [documentPassword, setDocumentPassword] = useState('');

  // Password popup modal state for encrypted PDFs
  const [passwordPrompt, setPasswordPrompt] = useState<PasswordPromptState | null>(null);
  const [modalPassword, setModalPassword] = useState('');
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalChecking, setModalChecking] = useState(false);
  const modalPasswordInputRef = useRef<HTMLInputElement>(null);

  // Tool specific states
  const [password, setPassword] = useState('');
  const [watermark, setWatermark] = useState('CONFIDENTIAL');
  const [splitPage, setSplitPage] = useState('1');
  const [rotationAngle, setRotationAngle] = useState('90');

  // Quality & Resolution states for maintaining 100% fidelity
  const [qualityDpi, setQualityDpi] = useState<'300' | '200' | '150'>('300');
  const [imageFitMode, setImageFitMode] = useState<'original' | 'a4'>('original');
  const [pdfToJpgResultType, setPdfToJpgResultType] = useState<'jpg' | 'zip' | null>(null);
  const [pdfToJpgPageCount, setPdfToJpgPageCount] = useState(0);
  const isPdfToJpg = toolId === 'pdf-to-jpg';

  // PDF to Word (.docx) states
  const [wordMode, setWordMode] = useState<PdfToWordMode>('exact');
  const [ocrLanguage, setOcrLanguage] = useState('eng');
  const [wordProgress, setWordProgress] = useState<{ status: string; pct: number } | null>(null);
  const [wordPreview, setWordPreview] = useState<{
    text: string;
    stats: PdfToWordStats;
    editableDoc: EditableWordDocument;
    originalDoc: EditableWordDocument;
    isDirty: boolean;
  } | null>(null);
  const [exportingDocx, setExportingDocx] = useState(false);
  const [wordPopupSignal, setWordPopupSignal] = useState(0);

  useEffect(() => {
    setFiles([]);
    setOutput(null);
    setOutputFiles([]);
    setMetadata(null);
    setError(null);
    setWarning(null);
    setIsEncrypted(false);
    setIsPasswordVerified(false);
    setDocumentPassword('');
    setPasswordPrompt(null);
    setModalPassword('');
    setShowModalPassword(false);
    setModalError(null);
    setModalChecking(false);
    setWordProgress(null);
    setWordPreview(null);
    setPdfToJpgResultType(null);
    setPdfToJpgPageCount(0);
  }, [toolId]);

  useEffect(() => {
    return () => {
      if (output && output.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(output);
        } catch {
          // ignore revoke errors
        }
      }
    };
  }, [output]);

  useEffect(() => {
    if (!passwordPrompt) return;
    const timer = window.setTimeout(() => {
      modalPasswordInputRef.current?.focus();
    }, 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !modalChecking) {
        setPasswordPrompt(null);
        setModalPassword('');
        setModalError(null);
        setShowModalPassword(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [passwordPrompt, modalChecking]);

  const tryOpenPdfWithPassword = async (buffer: ArrayBuffer, pwd?: string): Promise<{ ok: boolean; needsPassword: boolean }> => {
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    try {
      loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buffer.slice(0)),
        password: pwd !== undefined && pwd !== '' ? pwd : undefined,
        cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
        cMapPacked: true,
      });
      const pdfDoc = await loadingTask.promise;
      await pdfDoc.destroy();
      return { ok: true, needsPassword: false };
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : (err?.message || '');
      const isPwdErr = err?.name === 'PasswordException' || msg.toLowerCase().includes('password');
      if (isPwdErr) {
        return { ok: false, needsPassword: true };
      }
      // Fallback check via pdf-decrypt in case PDF.js had a non-password parse issue on an encrypted stream
      try {
        const encrypted = await checkIsPdfEncrypted(buffer);
        if (!encrypted) {
          return { ok: true, needsPassword: false };
        }
        if (pwd !== undefined) {
          await getDecryptedPdfBytes(buffer, pwd);
          return { ok: true, needsPassword: false };
        }
        return { ok: false, needsPassword: true };
      } catch {
        return { ok: false, needsPassword: true };
      }
    } finally {
      try {
        await loadingTask?.destroy();
      } catch {
        // ignore cleanup errors
      }
    }
  };

  const commitSelectedFiles = (selectedFiles: File[], encryptedFlag: boolean, verifiedFlag: boolean, verifiedPassword: string, isAddingMore: boolean) => {
    setIsEncrypted(encryptedFlag);
    setIsPasswordVerified(verifiedFlag);
    setDocumentPassword(verifiedPassword);
    setError(null);
    setOutput(null);
    setOutputFiles([]);
    setWordProgress(null);
    setWordPreview(null);
    setPdfToJpgResultType(null);
    setPdfToJpgPageCount(0);
    setWarning(
      encryptedFlag && !verifiedFlag
        ? 'This PDF is password protected. Please enter the password to unlock and process it.'
        : null
    );

    if (isAddingMore) {
      setFiles(prev => [...prev, ...selectedFiles]);
    } else {
      setFiles([selectedFiles[0]]);
      if (toolId === 'pdf-metadata-viewer') {
        const file = selectedFiles[0];
        setMetadata({
          name: file.name,
          size: (file.size / 1024 / 1024).toFixed(2) + ' MB',
          type: file.type,
          lastModified: new Date(file.lastModified).toLocaleString()
        });
      }
    }
  };

  useEffect(() => {
    if (!toolId) return;
    let active = true;
    consumeHandoffFiles(toolId)
      .then((incoming) => {
        if (!active || !incoming || incoming.length === 0) return;
        const multiTool = ['merge-pdf', 'jpg-to-pdf', 'png-to-pdf'].includes(toolId);
        if (multiTool && incoming.length > 1) {
          setError(null);
          setOutput(null);
          setOutputFiles([]);
          setWarning(null);
          setFiles(incoming);
        } else {
          commitSelectedFiles(incoming, false, false, '', false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [toolId]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    if (!inputEl.files || inputEl.files.length === 0) return;

    const selectedFiles = Array.from(inputEl.files) as File[];
    inputEl.value = '';
    const isAddingMore = ['merge-pdf', 'jpg-to-pdf', 'png-to-pdf'].includes(toolId) && files.length > 0;

    let encryptedFile: File | null = null;
    let encryptedBuffer: ArrayBuffer | null = null;
    let needsPasswordPopup = false;
    let anyEncrypted = false;

    for (const file of selectedFiles) {
      const isPdf = file && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'));
      if (!isPdf) continue;

      try {
        const arrayBuffer = await file.arrayBuffer();
        const flaggedEncrypted = await checkIsPdfEncrypted(arrayBuffer);
        const openCheck = await tryOpenPdfWithPassword(arrayBuffer);

        if (flaggedEncrypted || openCheck.needsPassword) {
          anyEncrypted = true;
          if (openCheck.needsPassword) {
            // Try already-entered password silently if adding another file with same password
            if (documentPassword) {
              const existingCheck = await tryOpenPdfWithPassword(arrayBuffer, documentPassword);
              if (existingCheck.ok) {
                continue;
              }
            }
            encryptedFile = file;
            encryptedBuffer = arrayBuffer;
            needsPasswordPopup = true;
            break;
          }
        }
      } catch {
        // ignore pre-check errors and let normal flow handle it
      }
    }

    if (needsPasswordPopup && encryptedFile && encryptedBuffer) {
      setModalPassword('');
      setModalError(null);
      setShowModalPassword(false);
      setPasswordPrompt({
        pendingFiles: selectedFiles,
        encryptedFileName: encryptedFile.name,
        encryptedBuffer,
        isAddingMore,
      });
      return;
    }

    commitSelectedFiles(selectedFiles, anyEncrypted, anyEncrypted, documentPassword, isAddingMore);
  };

  const handlePasswordModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordPrompt) return;

    const rawPwd = modalPassword;
    const trimmedPwd = rawPwd.trim();
    if (!rawPwd && !trimmedPwd) {
      setModalError('Please enter the PDF password.');
      modalPasswordInputRef.current?.focus();
      return;
    }

    setModalChecking(true);
    setModalError(null);

    try {
      const candidates = rawPwd === trimmedPwd ? [rawPwd] : [rawPwd, trimmedPwd];
      let matchedPassword: string | null = null;

      for (const candidate of candidates) {
        if (!candidate) continue;
        const result = await tryOpenPdfWithPassword(passwordPrompt.encryptedBuffer, candidate);
        if (result.ok) {
          matchedPassword = candidate;
          break;
        }
      }

      if (matchedPassword === null) {
        setModalError('Incorrect password. Please check Caps Lock and try again.');
        modalPasswordInputRef.current?.focus();
        modalPasswordInputRef.current?.select();
        return;
      }

      const currentPrompt = passwordPrompt;
      setPasswordPrompt(null);
      setModalPassword('');
      setModalError(null);
      setShowModalPassword(false);

      if (currentPrompt.autoRetryProcess) {
        setIsEncrypted(true);
        setIsPasswordVerified(true);
        setDocumentPassword(matchedPassword);
        setError(null);
        setWarning(null);
      } else {
        commitSelectedFiles(
          currentPrompt.pendingFiles,
          true,
          true,
          matchedPassword,
          currentPrompt.isAddingMore
        );
      }
    } finally {
      setModalChecking(false);
    }
  };

  const handlePasswordModalCancel = () => {
    if (modalChecking) return;
    setPasswordPrompt(null);
    setModalPassword('');
    setModalError(null);
    setShowModalPassword(false);
  };

  const removeFile = (index: number) => {
    setFiles(prev => {
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) {
        setIsEncrypted(false);
        setIsPasswordVerified(false);
        setDocumentPassword('');
        setWarning(null);
        setError(null);
        setOutput(null);
        setOutputFiles([]);
        setPdfToJpgResultType(null);
        setPdfToJpgPageCount(0);
      }
      return next;
    });
  };

  const processPdf = async () => {
    if (files.length === 0) return;
    setLoading(true);
    setError(null);
    setWarning(null);
    setOutput(null);
    setOutputFiles([]);
    setWordProgress(null);
    setWordPreview(null);
    setPdfToJpgResultType(null);
    setPdfToJpgPageCount(0);

    try {
      // Handle Image to PDF conversions
      // Handle Image to PDF conversions with quality preservation
      if (['jpg-to-pdf', 'png-to-pdf'].includes(toolId)) {
        const pdfDoc = await PDFDocument.create();
        for (const file of files) {
          const imageBytes = await file.arrayBuffer();
          let image;
          if (file.type === 'image/jpeg' || file.name.toLowerCase().endsWith('.jpg') || file.name.toLowerCase().endsWith('.jpeg')) {
            image = await pdfDoc.embedJpg(imageBytes);
          } else if (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')) {
            image = await pdfDoc.embedPng(imageBytes);
          } else {
            throw new Error(`Unsupported image format: ${file.name}`);
          }

          if (imageFitMode === 'a4') {
            // A4 standard points: 595.28 x 841.89
            const a4Width = 595.28;
            const a4Height = 841.89;
            const margin = 24;
            const availWidth = a4Width - margin * 2;
            const availHeight = a4Height - margin * 2;
            const scale = Math.min(availWidth / image.width, availHeight / image.height);
            const drawWidth = image.width * scale;
            const drawHeight = image.height * scale;
            const page = pdfDoc.addPage([a4Width, a4Height]);
            page.drawImage(image, {
              x: (a4Width - drawWidth) / 2,
              y: (a4Height - drawHeight) / 2,
              width: drawWidth,
              height: drawHeight
            });
          } else {
            // 100% Native resolution embedding - zero quality loss
            const page = pdfDoc.addPage([image.width, image.height]);
            page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
          }
        }
        const pdfBytes = await pdfDoc.save();
        setOutput(URL.createObjectURL(new Blob([pdfBytes as BlobPart], { type: 'application/pdf' })));
        setLoading(false);
        return;
      }

      // Handle PDF to Image/Word/ZIP conversions (requires pdfjs)
      if (['pdf-to-jpg', 'pdf-to-png', 'pdf-to-word', 'pdf-to-text', 'pdf-to-zip'].includes(toolId)) {
        const fileBuffer = await files[0].arrayBuffer();
        let pdf: pdfjsLib.PDFDocumentProxy;
        try {
          // Prefer PDF.js native decryption with password so vector text, fonts, and tables stay intact (even on AES-256 PDFs)
          const loadingTask = pdfjsLib.getDocument({
            data: new Uint8Array(fileBuffer.slice(0)),
            password: documentPassword ? documentPassword : undefined,
            cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
            cMapPacked: true,
          });
          pdf = await loadingTask.promise;
        } catch (directErr: any) {
          const msg = typeof directErr === 'string' ? directErr : (directErr?.message || '');
          const isPwdErr = directErr?.name === 'PasswordException' || msg.toLowerCase().includes('password');
          if (isPwdErr) {
            throw directErr;
          }
          const { bytes: decryptedBytes } = await getDecryptedPdfBytes(fileBuffer, documentPassword);
          const loadingTask = pdfjsLib.getDocument({
            data: decryptedBytes,
            cMapUrl: `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/cmaps/`,
            cMapPacked: true,
          });
          pdf = await loadingTask.promise;
        }
        const numPages = pdf.numPages;
        
        if (isPdfToWord) {
          const result = await convertPdfToWordDocx({
            pdfDocument: pdf,
            mode: wordMode,
            ocrLanguage,
            onProgress: (status, pct) => setWordProgress({ status, pct }),
          });
          const clonedOriginal = cloneEditableDoc(result.editableDoc);
          setWordPreview({
            text: result.previewText,
            stats: result.stats,
            editableDoc: result.editableDoc,
            originalDoc: clonedOriginal,
            isDirty: false,
          });
          setWordPopupSignal((s) => s + 1);
          setOutput(URL.createObjectURL(result.blob));
          setLoading(false);
          return;
        }

        // 300 DPI = 4.167 scale, 200 DPI = 2.778 scale, 150 DPI = 2.083 scale
        const renderScale = qualityDpi === '300' ? 4.167 : qualityDpi === '200' ? 2.778 : 2.083;
        const isMobileDevice =
          typeof navigator !== 'undefined' && /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
        const maxPagePixels = isMobileDevice ? 16_000_000 : 32_000_000;
        const getSafeViewport = (page: pdfjsLib.PDFPageProxy) => {
          const baseVp = page.getViewport({ scale: 1 });
          const rawArea = Math.max(1, baseVp.width * baseVp.height * renderScale * renderScale);
          const safeScale =
            rawArea > maxPagePixels ? renderScale * Math.sqrt(maxPagePixels / rawArea) : renderScale;
          return page.getViewport({ scale: safeScale });
        };

        // PDF to JPG: simple single-output flow (no batch preview grid)
        if (isPdfToJpg) {
          const singlePage = numPages === 1;
          const jpgZip = singlePage ? null : new JSZip();
          let singleBlob: Blob | null = null;

          try {
            for (let i = 1; i <= numPages; i++) {
              const page = await pdf.getPage(i);
              const viewport = getSafeViewport(page);
              const canvas = document.createElement('canvas');
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              canvas.height = Math.max(1, Math.round(viewport.height));
              canvas.width = Math.max(1, Math.round(viewport.width));

              if (ctx) {
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
              }

              await page.render({ canvas, canvasContext: ctx!, viewport }).promise;

              const jpgBlob = await new Promise<Blob>((resolve, reject) => {
                canvas.toBlob(
                  (b) => (b ? resolve(b) : reject(new Error(`Failed to export page ${i} as JPG.`))),
                  'image/jpeg',
                  0.98
                );
              });

              // Release canvas memory promptly on multi-page PDFs
              canvas.width = 0;
              canvas.height = 0;
              page.cleanup();

              if (singlePage) {
                singleBlob = jpgBlob;
              } else if (jpgZip) {
                jpgZip.file(`page_${i}.jpg`, jpgBlob);
              }
              if (i < numPages) {
                await new Promise((r) => setTimeout(r, 0));
              }
            }
          } finally {
            await pdf.destroy();
          }

          if (singlePage && singleBlob) {
            setOutput(URL.createObjectURL(singleBlob));
            setPdfToJpgResultType('jpg');
            setPdfToJpgPageCount(1);
          } else if (jpgZip) {
            const zipContent = await jpgZip.generateAsync({ type: 'blob' });
            setOutput(URL.createObjectURL(zipContent));
            setPdfToJpgResultType('zip');
            setPdfToJpgPageCount(numPages);
          }
          setLoading(false);
          return;
        }

        // PDF to PNG / ZIP
        const zip = toolId === 'pdf-to-zip' ? new JSZip() : null;
        const outFiles: {name: string, url: string}[] = [];

        try {
          for (let i = 1; i <= numPages; i++) {
            const page = await pdf.getPage(i);
            const viewport = getSafeViewport(page);
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            canvas.height = Math.max(1, Math.round(viewport.height));
            canvas.width = Math.max(1, Math.round(viewport.width));
            
            if (ctx) {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              // Prefill with white background so transparency doesn't produce black background in JPEG
              if (toolId !== 'pdf-to-png') {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
              }
            }
            
            await page.render({ canvas, canvasContext: ctx!, viewport: viewport }).promise;
            
            const isPng = toolId === 'pdf-to-png';
            const format = isPng ? 'image/png' : 'image/jpeg';
            const ext = isPng ? 'png' : 'jpg';
            // Use 0.98 for high quality JPEG (visually lossless) and PNG is completely lossless
            const dataUrl = canvas.toDataURL(format, isPng ? undefined : 0.98);
            
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
            
            if (zip && dataUrl) {
              const parts = dataUrl.split(',');
              if (parts.length >= 2) {
                const base64Data = parts[1];
                zip.file(`page_${i}.${ext}`, base64Data, { base64: true });
              }
            } else if (dataUrl) {
              outFiles.push({ name: `page_${i}.${ext}`, url: dataUrl });
            }
            if (i < numPages) {
              await new Promise((r) => setTimeout(r, 0));
            }
          }
        } finally {
          await pdf.destroy();
        }
        
        if (zip) {
          const zipContent = await zip.generateAsync({ type: 'blob' });
          setOutput(URL.createObjectURL(zipContent));
        } else {
          setOutputFiles(outFiles);
        }
        setLoading(false);
        return;
      }

      // Handle standard PDF manipulation via pdf-lib (100% Lossless Vector Copy)
      let pdfDoc: PDFDocument;

      if (toolId === 'pdf-merge' || toolId === 'merge-pdf') {
        pdfDoc = await PDFDocument.create();
        for (const file of files) {
          const fileBuffer = await file.arrayBuffer();
          const { bytes: decryptedBytes } = await getDecryptedPdfBytes(fileBuffer, documentPassword);
          const srcDoc = await PDFDocument.load(decryptedBytes);
          const copiedPages = await pdfDoc.copyPages(srcDoc, srcDoc.getPageIndices());
          copiedPages.forEach((page) => pdfDoc.addPage(page));
        }
      } else {
        const fileBuffer = await files[0].arrayBuffer();
        const { bytes: decryptedBytes } = await getDecryptedPdfBytes(fileBuffer, documentPassword);
        pdfDoc = await PDFDocument.load(decryptedBytes);

        // Helper to parse page numbers
        const parsePages = (inputStr: string, maxPages: number) => {
          if (!inputStr || typeof inputStr !== 'string') return new Set<number>();
          const pages = new Set<number>();
          inputStr.split(',').forEach(part => {
            if (!part) return;
            const range = part.trim().split('-');
            if (range.length === 1) {
              const p = parseInt(range[0]) - 1;
              if (!isNaN(p) && p >= 0 && p < maxPages) pages.add(p);
            } else if (range.length === 2) {
              const start = parseInt(range[0]) - 1;
              const end = parseInt(range[1]) - 1;
              if (!isNaN(start) && !isNaN(end)) {
                for (let i = Math.max(0, start); i <= Math.min(end, maxPages - 1); i++) pages.add(i);
              }
            }
          });
          return Array.from(pages).sort((a, b) => a - b);
        };

        const maxPages = pdfDoc.getPageCount();

        switch (toolId) {
          case 'add-watermark-to-pdf': {
            const pages = pdfDoc.getPages();
            for (const page of pages) {
              const { width, height } = page.getSize();
              page.drawText(watermark || 'CONFIDENTIAL', {
                x: width / 2 - 100,
                y: height / 2,
                size: 50,
                color: rgb(0.95, 0.1, 0.1),
                opacity: 0.3,
                rotate: degrees(-45),
              });
            }
            break;
          }
          case 'split-pdf':
          case 'extract-pages-from-pdf': {
            const newPdf = await PDFDocument.create();
            const pagesToExtract = Array.from(parsePages(splitPage, maxPages));
            if (pagesToExtract.length === 0) {
              setError("Invalid page numbers. Please enter valid page numbers separated by commas.");
              setLoading(false);
              return;
            }
            const copiedPages = await newPdf.copyPages(pdfDoc, pagesToExtract);
            copiedPages.forEach((page) => newPdf.addPage(page));
            pdfDoc = newPdf;
            break;
          }
          case 'delete-pdf-pages': {
            const pagesToDelete = Array.from(parsePages(splitPage, maxPages)).sort((a, b) => b - a);
            if (pagesToDelete.length === 0) {
              setError("Invalid page numbers to delete.");
              setLoading(false);
              return;
            }
            pagesToDelete.forEach(p => pdfDoc.removePage(p));
            break;
          }
          case 'reorder-pdf-pages': {
            const newPdf = await PDFDocument.create();
            // Reorder expects exact sequence, e.g., "3,1,2"
            const order = (splitPage || '').split(',').map(p => parseInt(p.trim()) - 1).filter(p => !isNaN(p) && p >= 0 && p < maxPages);
            if (order.length === 0) {
              setError("Invalid page order.");
              setLoading(false);
              return;
            }
            const copiedPages = await newPdf.copyPages(pdfDoc, order);
            copiedPages.forEach((page) => newPdf.addPage(page));
            pdfDoc = newPdf;
            break;
          }
          case 'rotate-pdf-pages': {
            const pages = pdfDoc.getPages();
            const angle = parseInt(rotationAngle) || 90;
            pages.forEach(p => {
              const currentAngle = p.getRotation().angle;
              p.setRotation(degrees(currentAngle + angle));
            });
            break;
          }
          case 'add-text-to-pdf': {
            const pages = pdfDoc.getPages();
            if (pages.length > 0) {
              pages[0].drawText(watermark || 'Sample Text', { // reuse watermark state for text
                x: 50,
                y: pages[0].getHeight() - 50,
                size: 24,
                color: rgb(0, 0, 0),
              });
            }
            break;
          }
          case 'pdf-page-counter': {
            setWarning(`This PDF has ${maxPages} pages.`);
            break;
          }
          case 'add-page-numbers': {
            const pages = pdfDoc.getPages();
            pages.forEach((p, i) => {
              p.drawText(`${i + 1}`, {
                x: p.getWidth() / 2,
                y: 20,
                size: 12,
                color: rgb(0, 0, 0),
              });
            });
            break;
          }
          case 'remove-pdf-metadata': {
            pdfDoc.setTitle('');
            pdfDoc.setAuthor('');
            pdfDoc.setSubject('');
            pdfDoc.setKeywords([]);
            pdfDoc.setProducer('');
            pdfDoc.setCreator('');
            break;
          }
          case 'flatten-pdf': {
            const form = pdfDoc.getForm();
            form.flatten();
            break;
          }
          case 'pdf-password-protect': {
            if (!password || !password.trim()) {
              setError("Please enter a password to protect this PDF document.");
              setLoading(false);
              return;
            }
            break;
          }
        }
      }

      let pdfBytes = await pdfDoc.save({ useObjectStreams: true });
      if (['pdf-password-protect', 'pdf-protect'].includes(toolId) && password && password.trim()) {
        pdfBytes = await encryptPdf(pdfBytes, password.trim());
      }

      const blob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setOutput(url);
    } catch (err: any) {
      const errStr = typeof err === 'string' ? err : (err?.message || '');
      const isPasswordError = err?.name === 'PasswordException' || 
                              errStr.toLowerCase().includes('password');
      if (!isPasswordError) {
        console.error(err);
      }
      if (isPasswordError) {
        setIsEncrypted(true);
        setIsPasswordVerified(false);
        setError(err?.message || "Incorrect password. Please enter the correct password for this PDF.");
        if (files[0]) {
          try {
            const buf = await files[0].arrayBuffer();
            setModalPassword(documentPassword || '');
            setModalError(documentPassword ? 'Incorrect password. Please check and try again.' : null);
            setShowModalPassword(false);
            setPasswordPrompt({
              pendingFiles: files,
              encryptedFileName: files[0].name,
              encryptedBuffer: buf,
              isAddingMore: false,
              autoRetryProcess: true,
            });
          } catch {
            // ignore
          }
        }
      } else {
        setError("Failed to process PDF. " + (errStr || "Please ensure the file is valid."));
      }
    } finally {
      setLoading(false);
    }
  };

  const downloadPdf = async () => {
    let downloadUrl = output;

    if (isPdfToWord && wordPreview?.editableDoc && wordPreview.isDirty) {
      try {
        setExportingDocx(true);
        const rebuilt = await buildWordDocxFromEditable(wordPreview.editableDoc);
        if (output && output.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(output);
          } catch {
            // ignore revoke errors
          }
        }
        downloadUrl = URL.createObjectURL(rebuilt.blob);
        setOutput(downloadUrl);
        setWordPreview((prev) =>
          prev
            ? {
                ...prev,
                text: rebuilt.previewText,
                stats: rebuilt.stats,
                isDirty: false,
              }
            : null
        );
      } catch (err: any) {
        setError('Failed to package edited Word document: ' + (err?.message || 'Unknown error'));
        return;
      } finally {
        setExportingDocx(false);
      }
    }

    if (!downloadUrl) return;
    const a = document.createElement('a');
    a.href = downloadUrl;
    let ext = 'pdf';
    if (isPdfToWord) ext = 'docx';
    if (toolId === 'pdf-to-zip') ext = 'zip';
    if (isPdfToJpg) ext = pdfToJpgResultType === 'zip' ? 'zip' : 'jpg';
    const rawName = files[0]?.name ? files[0].name.replace(/\.pdf$/i, '') : `processed_${toolId}_${Date.now()}`;
    a.download = isPdfToWord
      ? `${rawName}.docx`
      : isPdfToJpg
      ? `${rawName}.${ext}`
      : `processed_${toolId}_${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const downloadAllAsZip = async () => {
    if (outputFiles.length === 0) return;
    const zip = new JSZip();
    outputFiles.forEach(f => {
      if (f.url) {
        const parts = f.url.split(',');
        if (parts.length >= 2) {
          const base64Data = parts[1];
          zip.file(f.name, base64Data, { base64: true });
        }
      }
    });
    const zipContent = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(zipContent);
    const a = document.createElement('a');
    a.href = url;
    a.download = `processed_${toolId}_${Date.now()}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const downloadAllIndividually = async () => {
    for (const f of outputFiles) {
      const a = document.createElement('a');
      a.href = f.url;
      a.download = f.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  };

  const isMultiFileTool = ['merge-pdf', 'jpg-to-pdf', 'png-to-pdf'].includes(toolId);
  const acceptedTypes = toolId === 'jpg-to-pdf' ? 'image/jpeg' : toolId === 'png-to-pdf' ? 'image/png' : 'application/pdf';

  if (['add-image-to-pdf', 'pdf-add-image'].includes(toolId)) {
    return <AddImageToPdfTool />;
  }

  if (toolId === 'compress-pdf') {
    return <CompressPdfTool />;
  }

  return (
    <div className="space-y-3.5 sm:space-y-6">
      {files.length === 0 ? (
        <div className="w-full max-w-lg mx-auto border-2 border-dashed border-border rounded-2xl px-4 py-5 sm:px-6 sm:py-6 text-center bg-bg-secondary/35 hover:border-accent/60 hover:bg-bg-secondary/60 transition-all cursor-pointer relative group">
          <input 
            type="file" 
            accept={acceptedTypes}
            multiple={isMultiFileTool}
            onChange={handleFileChange} 
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center">
            <div className="w-10 h-10 sm:w-11 sm:h-11 bg-accent/10 text-accent rounded-xl mb-2.5 flex items-center justify-center transition-transform group-hover:scale-105">
              <Upload className="w-5 h-5" />
            </div>
            <p className="font-bold text-sm sm:text-base text-text-primary mb-0.5">
              {isMultiFileTool ? 'Select or Drop Files' : 'Select or Drop File'}
            </p>
            <p className="text-text-muted text-xs mb-3">
              Drag & drop here or click to browse
            </p>
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-accent group-hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors">
              <Upload className="w-3.5 h-3.5 shrink-0" />
              {isMultiFileTool ? 'Select Files' : 'Select File'}
            </span>
            <p className="mt-2.5 text-[11px] font-medium text-text-muted">
              Supports: {acceptedTypes === 'image/jpeg' ? 'JPG / JPEG' : acceptedTypes === 'image/png' ? 'PNG' : 'PDF'}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-5">
          {/* Left Controls (Settings) */}
          <div className="bg-surface border border-border rounded-2xl p-3 sm:p-5 flex flex-col gap-3 sm:gap-4 order-2 lg:order-1 shadow-sm">
            <h3 className="font-bold text-base sm:text-lg mb-0.5 flex items-center gap-2">
              <Settings className="w-4 h-4 sm:w-5 sm:h-5 text-accent" /> Settings
            </h3>

            {isEncrypted && !isPasswordVerified && (
              <div className="fg mb-1 p-3.5 rounded-xl border bg-amber-500/10 border-amber-500/25">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="fl flex items-center gap-2 text-amber-600">
                    <Lock className="w-4 h-4" />
                    Document Password
                  </label>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!files[0]) return;
                      const buf = await files[0].arrayBuffer();
                      setModalPassword(documentPassword || '');
                      setModalError(null);
                      setShowModalPassword(false);
                      setPasswordPrompt({
                        pendingFiles: files,
                        encryptedFileName: files[0].name,
                        encryptedBuffer: buf,
                        isAddingMore: false,
                        autoRetryProcess: true,
                      });
                    }}
                    className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                  >
                    Enter in Popup
                  </button>
                </div>
                <input 
                  type="password" 
                  className="fi border-amber-500/50 focus:border-amber-500 focus:ring-amber-500/20" 
                  value={documentPassword || ''} 
                  onChange={e => {
                    setDocumentPassword(e.target.value);
                    setIsPasswordVerified(false);
                  }} 
                  placeholder="Enter PDF password to unlock" 
                />
                <p className="text-xs mt-1.5 text-amber-600">
                  This PDF is encrypted. You must provide the password to process it.
                </p>
              </div>
            )}

            {/* PDF to Word (.docx) Settings */}
            {isPdfToWord && (
              <div className="space-y-4">
                <div className="fg">
                  <label className="fl flex items-center justify-between">
                    <span>Conversion Mode</span>
                    <span className="text-xs text-accent font-semibold">100% Client-Side (No API)</span>
                  </label>
                  <select className="fi font-medium" value={wordMode} onChange={e => setWordMode(e.target.value as PdfToWordMode)}>
                    <option value="exact">Exact PDF As-Is Layout (100% Same View & Positions — Recommended)</option>
                    <option value="smart">Editable Flowing Text, Columns & Tables + Auto OCR</option>
                    <option value="ocr">Deep OCR Text Extraction (Scanned PDFs)</option>
                  </select>
                  <p className="text-[11px] text-text-muted mt-1.5">
                    Preserves every page edge-to-edge exactly as shown in the PDF (Aadhaar/ID cards, Hindi/English fonts, tables, QR codes, seals, and colors) with zero text shifting. Edit any text, logo, image, or signature in the popup window before downloading .docx.
                  </p>
                </div>

                {wordMode !== 'exact' && (
                  <div className="fg">
                    <label className="fl">OCR Language (for Scanned / Non-Unicode Pages)</label>
                    <select className="fi font-medium" value={ocrLanguage} onChange={e => setOcrLanguage(e.target.value)}>
                      <option value="eng">English</option>
                      <option value="eng+hin">English + Hindi (हिन्दी)</option>
                      <option value="hin">Hindi (हिन्दी)</option>
                      <option value="spa">Spanish (Español)</option>
                      <option value="fra">French (Français)</option>
                      <option value="deu">German (Deutsch)</option>
                      <option value="ara">Arabic (العربية)</option>
                      <option value="chi_sim">Chinese Simplified</option>
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* DPI & Resolution Settings for PDF to Image/Zip */}
            {['pdf-to-jpg', 'pdf-to-png', 'pdf-to-zip'].includes(toolId) && (
              <div className="fg">
                <label className="fl flex items-center justify-between">
                  <span>Rendering Quality / DPI</span>
                  <span className="text-xs text-accent font-semibold">Crystal Clear</span>
                </label>
                <select
                  className="fi font-medium"
                  value={qualityDpi}
                  onChange={e => {
                    setQualityDpi(e.target.value as '300' | '200' | '150');
                    if (isPdfToJpg) {
                      setOutput(null);
                      setPdfToJpgResultType(null);
                      setPdfToJpgPageCount(0);
                    }
                  }}
                >
                  <option value="300">300 DPI Ultra HD (Recommended for Crisp Text, Signatures & Print)</option>
                  <option value="200">200 DPI High Quality (Sharp & Balanced)</option>
                  <option value="150">150 DPI Standard (Faster Export)</option>
                </select>
                <p className="text-[11px] text-text-muted mt-1.5">
                  High-DPI rendering uses anti-aliased font rendering to keep small print and diagrams razor sharp.
                </p>
              </div>
            )}

            {/* Layout Settings for Image to PDF */}
            {['jpg-to-pdf', 'png-to-pdf'].includes(toolId) && (
              <div className="fg">
                <label className="fl">Page Layout</label>
                <select className="fi font-medium" value={imageFitMode} onChange={e => setImageFitMode(e.target.value as any)}>
                  <option value="original">Original Image Dimensions (100% Native Pixel Resolution)</option>
                  <option value="a4">Standard A4 Document (Proportionally Scaled with Margins)</option>
                </select>
                <p className="text-[11px] text-text-muted mt-1.5">
                  Embeds the source image bytes directly into the PDF document with zero compression loss.
                </p>
              </div>
            )}

            {['pdf-password-protect', 'pdf-protect'].includes(toolId) && (
              <div className="fg">
                <label className="fl">Password</label>
                <input type="password" className="fi" value={password || ''} onChange={e => setPassword(e.target.value)} placeholder="Enter password to secure PDF" />
              </div>
            )}

            {['add-watermark-to-pdf', 'pdf-watermark', 'add-text-to-pdf', 'pdf-add-text'].includes(toolId) && (
              <div className="fg">
                <label className="fl">Text to Add</label>
                <input type="text" className="fi" value={watermark || ''} onChange={e => setWatermark(e.target.value)} />
              </div>
            )}

            {['split-pdf', 'pdf-split', 'extract-pages-from-pdf', 'pdf-extract', 'delete-pdf-pages', 'pdf-delete-pages'].includes(toolId) && (
              <div className="fg">
                <label className="fl">Pages (e.g., 1, 3-5)</label>
                <input type="text" className="fi" value={splitPage || ''} onChange={e => setSplitPage(e.target.value)} placeholder="1, 3-5" />
              </div>
            )}

            {['reorder-pdf-pages', 'pdf-reorder'].includes(toolId) && (
              <div className="fg">
                <label className="fl">New Page Order (e.g., 3, 1, 2)</label>
                <input type="text" className="fi" value={splitPage || ''} onChange={e => setSplitPage(e.target.value)} placeholder="3, 1, 2" />
              </div>
            )}

            {['rotate-pdf-pages', 'pdf-rotate'].includes(toolId) && (
              <div className="fg">
                <label className="fl">Rotation Angle (Degrees)</label>
                <select className="fi" value={rotationAngle || '90'} onChange={e => setRotationAngle(e.target.value)}>
                  <option value="90">90° Clockwise</option>
                  <option value="180">180°</option>
                  <option value="270">90° Counter-Clockwise</option>
                </select>
              </div>
            )}

            {toolId === 'pdf-metadata-viewer' && metadata && (
              <div className="space-y-2 text-sm">
                {Object.entries(metadata).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-border pb-1">
                    <span className="text-text-muted capitalize">{k.replace(/([A-Z])/g, ' $1').trim()}</span>
                    <span className="font-medium text-text-primary">{v as string}</span>
                  </div>
                ))}
              </div>
            )}

            {toolId !== 'pdf-metadata-viewer' && toolId !== 'pdf-reader-online' && (
              isPdfToJpg && output ? (
                <button onClick={downloadPdf} className="btn bp w-full mt-2 gap-2 cursor-pointer">
                  <Download className="w-4 h-4" />
                  {pdfToJpgResultType === 'zip'
                    ? `Download JPG (${pdfToJpgPageCount} Pages ZIP)`
                    : 'Download JPG'}
                </button>
              ) : (
                <button onClick={processPdf} disabled={loading || (isMultiFileTool && files.length < 1)} className="btn bp w-full mt-2 gap-2 cursor-pointer">
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Settings className="w-4 h-4" />}
                  {isPdfToWord
                    ? (loading ? 'Converting to Word...' : 'Convert to Word (.docx)')
                    : isPdfToJpg
                    ? (loading ? 'Converting to JPG...' : 'Process PDF')
                    : 'Process PDF'}
                </button>
              )
            )}
            {isMultiFileTool && files.length < 1 && (
              <p className="text-xs text-red-500 mt-2 text-center">Please select at least 1 file.</p>
            )}
            {toolId === 'pdf-metadata-viewer' && (
              <p className="text-xs text-text-muted mt-2 text-center">Metadata is automatically extracted when you select a file.</p>
            )}
            {toolId === 'pdf-reader-online' && (
              <p className="text-xs text-text-muted mt-2 text-center">The PDF is displayed in the reader on the right.</p>
            )}
          </div>

          {/* Right Preview */}
          <div className="bg-surface border border-border rounded-xl p-2 sm:p-3 flex flex-col gap-2 sm:gap-3 order-1 lg:order-2 shadow-sm min-h-0">
            {error && (
              <div className="bg-red-500/10 text-red-500 p-3 sm:p-4 rounded-lg text-xs sm:text-sm">
                {error}
              </div>
            )}
            {warning && (
              <div className="bg-yellow-500/10 text-yellow-600 p-3 sm:p-4 rounded-lg text-xs sm:text-sm">
                {warning}
              </div>
            )}
            <div className="bg-bg-secondary rounded-[14px] p-3.5 sm:p-6 space-y-2.5 sm:space-y-4">
              <h3 className="font-bold text-sm sm:text-lg flex items-center gap-2">
                <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-accent" /> Selected Files
              </h3>
              <div className="space-y-2">
                {files.map((file, i) => (
                  <div key={i} className="flex items-center justify-between bg-surface p-2 sm:p-3 rounded-lg border border-border gap-2">
                    <div className="flex items-center gap-2 sm:gap-3 overflow-hidden min-w-0">
                      <FileIcon className="w-4 h-4 sm:w-5 sm:h-5 text-text-muted shrink-0" />
                      <span className="font-medium text-xs sm:text-sm truncate">{file.name}</span>
                      <span className="text-[11px] sm:text-xs text-text-muted shrink-0">({(file.size / 1024 / 1024).toFixed(2)} MB)</span>
                    </div>
                    <button onClick={() => removeFile(i)} className="text-red-500 hover:bg-red-500/10 p-1 sm:p-1.5 rounded-md transition-colors shrink-0">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              
              {isMultiFileTool && (
                <div className="relative mt-4">
                  <input 
                    type="file" 
                    accept={acceptedTypes}
                    multiple
                    onChange={handleFileChange} 
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  <button className="btn bs w-full border-dashed">Add More Files</button>
                </div>
              )}
            </div>
            
            {toolId === 'pdf-reader-online' && files.length > 0 && (
              <div className="mt-2 p-3 rounded-lg border border-border bg-bg-secondary/40 text-xs text-text-secondary">
                PDF Reader Online opens documents directly in the canvas-based viewer.
              </div>
            )}

            {isPdfToWord && loading && wordProgress && (
              <div className="bg-surface border border-border rounded-[14px] p-5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-text-primary">{wordProgress.status}</span>
                  <span className="text-accent">{wordProgress.pct}%</span>
                </div>
                <div className="w-full h-2 bg-bg-secondary rounded-full overflow-hidden">
                  <div
                    className="h-full bg-accent transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(4, wordProgress.pct))}%` }}
                  />
                </div>
              </div>
            )}

            {isPdfToWord && wordPreview && !loading && (
              <EditableWordPreview
                editableDoc={wordPreview.editableDoc}
                stats={wordPreview.stats}
                isDirty={wordPreview.isDirty}
                openPopupSignal={wordPopupSignal}
                onDownload={downloadPdf}
                onStartOver={() => {
                  setFiles([]);
                  setOutput(null);
                  setOutputFiles([]);
                  setError(null);
                  setWarning(null);
                  setIsEncrypted(false);
                  setIsPasswordVerified(false);
                  setDocumentPassword('');
                  setWordProgress(null);
                  setWordPreview(null);
                }}
                isDownloading={exportingDocx}
                onChange={(nextDoc) => {
                  const metrics = computeEditableDocMetrics(nextDoc);
                  setWordPreview((prev) =>
                    prev
                      ? {
                          ...prev,
                          editableDoc: nextDoc,
                          text: metrics.previewText,
                          stats: metrics.stats,
                          isDirty: true,
                        }
                      : null
                  );
                }}
                onReset={() => {
                  setWordPreview((prev) => {
                    if (!prev) return null;
                    const restored = cloneEditableDoc(prev.originalDoc);
                    const metrics = computeEditableDocMetrics(restored);
                    return {
                      ...prev,
                      editableDoc: restored,
                      text: metrics.previewText,
                      stats: metrics.stats,
                      isDirty: true,
                    };
                  });
                }}
              />
            )}

            {!isPdfToJpg && outputFiles.length > 0 && (
              <div className="bg-surface border border-border rounded-[14px] p-3.5 sm:p-6 space-y-3 sm:space-y-4">
                <h4 className="font-bold text-base sm:text-lg">Extracted Pages</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
                  {outputFiles.map((f, i) => (
                    <div key={i} className="border border-border rounded-lg p-2 sm:p-3 text-center flex flex-col items-center justify-between">
                      {f.url.startsWith('data:image') ? (
                        <img src={f.url} alt={f.name} loading="lazy" className="max-h-24 sm:max-h-32 object-contain mb-2 sm:mb-3 rounded" />
                      ) : (
                        <FileIcon className="w-10 h-10 sm:w-12 sm:h-12 text-text-muted mb-2 sm:mb-3" />
                      )}
                      <a href={f.url} download={f.name} className="text-xs sm:text-sm text-accent hover:underline font-medium truncate max-w-full">Download {f.name}</a>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-4 mt-auto">
              <button onClick={() => { setFiles([]); setOutput(null); setOutputFiles([]); setError(null); setWarning(null); setIsEncrypted(false); setIsPasswordVerified(false); setDocumentPassword(''); setWordProgress(null); setWordPreview(null); setPdfToJpgResultType(null); setPdfToJpgPageCount(0); }} className="btn bs flex-1">
                Start Over
              </button>
              {output && !isPdfToJpg && (
                <button onClick={downloadPdf} disabled={exportingDocx} className="btn bp flex-1 gap-2">
                  {exportingDocx ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  {isPdfToWord
                    ? exportingDocx
                      ? 'Saving Edits to .docx...'
                      : wordPreview?.isDirty
                      ? 'Download Edited Word (.docx)'
                      : 'Download Editable Word (.docx)'
                    : 'Download Result'}
                </button>
              )}
              {!isPdfToJpg && outputFiles.length > 0 && (
                <>
                  <button onClick={downloadAllIndividually} className="btn bp flex-1 gap-2">
                    <Download className="w-4 h-4" /> Download {outputFiles.length === 1 ? (toolId === 'pdf-to-png' ? 'PNG' : 'JPG') : (toolId === 'pdf-to-png' ? 'PNGs' : 'JPGs')}
                  </button>
                  <button onClick={downloadAllAsZip} className="btn bs flex-1 gap-2">
                    <Download className="w-4 h-4" /> Download All as ZIP
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Password Input Popup Modal for Encrypted PDFs */}
      {passwordPrompt && (
        <div
          className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-password-modal-title"
          onClick={handlePasswordModalCancel}
        >
          <div
            className="bg-surface border border-border rounded-2xl shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 id="pdf-password-modal-title" className="text-base sm:text-lg font-bold text-text-primary leading-tight">
                    Password Required
                  </h3>
                  <p className="text-xs text-text-muted mt-0.5">
                    This PDF is encrypted. Enter its password to unlock it.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handlePasswordModalCancel}
                disabled={modalChecking}
                aria-label="Close password popup"
                className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-bg-secondary transition-colors shrink-0 disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-bg-secondary border border-border text-xs text-text-secondary min-w-0">
              <FileIcon className="w-4 h-4 text-accent shrink-0" />
              <span className="font-medium truncate">{passwordPrompt.encryptedFileName}</span>
            </div>

            <form onSubmit={handlePasswordModalSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="encrypted-pdf-password-input" className="fl block mb-1.5">
                  PDF Password
                </label>
                <div className="relative">
                  <input
                    id="encrypted-pdf-password-input"
                    ref={modalPasswordInputRef}
                    type={showModalPassword ? 'text' : 'password'}
                    value={modalPassword}
                    onChange={(e) => {
                      setModalPassword(e.target.value);
                      if (modalError) setModalError(null);
                    }}
                    placeholder="Enter document password"
                    autoComplete="off"
                    className={`fi w-full pr-10 ${modalError ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''}`}
                    disabled={modalChecking}
                  />
                  <button
                    type="button"
                    onClick={() => setShowModalPassword(prev => !prev)}
                    aria-label={showModalPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-text-muted hover:text-text-primary transition-colors"
                  >
                    {showModalPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {modalError && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-600 dark:text-red-400 text-xs font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handlePasswordModalCancel}
                  disabled={modalChecking}
                  className="btn bs px-4 py-2 text-xs sm:text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={modalChecking}
                  className="btn bp px-5 py-2 text-xs sm:text-sm gap-1.5"
                >
                  {modalChecking ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
                  {modalChecking ? 'Unlocking...' : 'Unlock PDF'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
