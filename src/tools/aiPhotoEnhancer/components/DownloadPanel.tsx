import React, { useState } from 'react';
import { Download, FileImage, Loader2, RotateCcw } from 'lucide-react';
import type { ProcessingResult, UploadedPhotoMeta } from '../types';
import { downloadOriginalFile, encodeEnhancedBlob, triggerBlobDownload } from '../services/imageExporter';
import { formatBytes } from '../utils/imageValidation';

interface DownloadPanelProps {
  photo: UploadedPhotoMeta;
  result: ProcessingResult;
  jpgQuality: number;
  onJpgQualityChange: (q: number) => void;
  onResetAll: () => void;
}

export default function DownloadPanel({
  photo,
  result,
  jpgQuality,
  onJpgQualityChange,
  onResetAll,
}: DownloadPanelProps) {
  const [busyFormat, setBusyFormat] = useState<'jpeg' | 'png' | null>(null);
  const [lastExport, setLastExport] = useState<{
    blob: Blob;
    filename: string;
    bytes: number;
    width: number;
    height: number;
    format: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const handleDownload = async (format: 'jpeg' | 'png') => {
    setBusyFormat(format);
    setExportError(null);
    try {
      const encoded = await encodeEnhancedBlob(result.enhancedCanvas, {
        format,
        quality: jpgQuality,
        expectedWidth: result.outputWidth,
        expectedHeight: result.outputHeight,
        originalFileName: photo.name,
      });
      triggerBlobDownload(encoded.blob, encoded.filename);
      setLastExport({
        blob: encoded.blob,
        filename: encoded.filename,
        bytes: encoded.blob.size,
        width: encoded.width,
        height: encoded.height,
        format: format === 'jpeg' ? 'JPG' : 'PNG',
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Ready to download</h3>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            Exact resolution: {result.outputWidth} × {result.outputHeight} px
            <span aria-hidden="true" className="mx-1.5">·</span>
            {result.activeBackend === 'webgpu' ? 'WebGPU' : 'WebAssembly'}
            <span aria-hidden="true" className="mx-1.5">·</span>
            {(result.elapsedMs / 1000).toFixed(1)}s
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <label htmlFor="jpg-quality-range" className="whitespace-nowrap">
            JPG quality
          </label>
          <input
            id="jpg-quality-range"
            type="range"
            min={75}
            max={100}
            value={Math.round(jpgQuality * 100)}
            onChange={(e) => onJpgQualityChange(Number(e.target.value) / 100)}
            className="w-20 accent-[#e8501a]"
          />
          <span className="font-mono tabular-nums font-semibold text-slate-900 w-9 text-right">
            {Math.round(jpgQuality * 100)}%
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={busyFormat !== null}
          onClick={() => void handleDownload('jpeg')}
          className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#e8501a] hover:bg-[#c94015] text-white text-sm font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8501a]"
        >
          {busyFormat === 'jpeg' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          Download Enhanced JPG
        </button>

        <button
          type="button"
          disabled={busyFormat !== null}
          onClick={() => void handleDownload('png')}
          className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
        >
          {busyFormat === 'png' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <FileImage className="w-4 h-4" />
          )}
          Download Enhanced PNG
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          {lastExport && (
            <button
              type="button"
              onClick={() => triggerBlobDownload(lastExport.blob, lastExport.filename)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download Again ({lastExport.format} · {formatBytes(lastExport.bytes)})
            </button>
          )}
          <button
            type="button"
            onClick={() => downloadOriginalFile(photo.file)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            Download Original
          </button>
        </div>

        <button
          type="button"
          onClick={onResetAll}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Start over
        </button>
      </div>

      {result.modelsUsed.length > 0 && (
        <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
          Models executed locally: {result.modelsUsed.join(' · ')}
        </p>
      )}

      {exportError && (
        <p role="alert" className="text-xs text-red-700">
          {exportError}
        </p>
      )}
    </div>
  );
}
