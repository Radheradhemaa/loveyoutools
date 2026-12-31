import React, { useState, useCallback, useEffect, useRef } from 'react';
import ReactCrop, { type Crop, centerCrop, makeAspectCrop, PixelCrop, PercentCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { Download, RefreshCw, Settings, CheckCircle2, AlertCircle, Image as ImageIcon, Type, Maximize2, FileImage, Lock, Unlock, ZoomIn, ZoomOut } from 'lucide-react';
import ToolLayout from '../components/tool-system/ToolLayout';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';
import { usePinchZoom } from '../lib/usePinchZoom';

export default function PhotoSignResizer() {
  const [image, setImage] = useState<string | null>(null);
  const [crop, setCrop] = useState<Crop>();
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
  const [percentCrop, setPercentCrop] = useState<PercentCrop>();
  const [targetWidth, setTargetWidth] = useState(300);
  const [targetHeight, setTargetHeight] = useState(400);
  const [unit, setUnit] = useState<'px' | 'in' | 'cm'>('px');
  const [dpi, setDpi] = useState(300);
  const [targetKB, setTargetKB] = useState(50);
  const [loading, setLoading] = useState(false);
  const [estimatedSize, setEstimatedSize] = useState<number | null>(null);
  const [result, setResult] = useState<{ url: string; previewUrl: string; size: number; width: number; height: number } | null>(null);
  const [fileName, setFileName] = useState('photo');
  const [originalFileName, setOriginalFileName] = useState('');
  const [lockAspect, setLockAspect] = useState(true);
  const [zoom, setZoom] = useState(0.5);
  const [imgDimensions, setImgDimensions] = useState<{ naturalWidth: number; naturalHeight: number; width: number; height: number } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const cropViewportRef = useRef<HTMLDivElement>(null);

  usePinchZoom(cropViewportRef, {
    zoom,
    onZoomChange: setZoom,
    min: 0.1,
    max: 5,
    resetValue: 0.5,
    doubleTapZoom: 1.5,
  });

  // Cleanup result URL on unmount or change
  useEffect(() => {
    return () => {
      if (result?.url && result.url.startsWith('blob:')) {
        URL.revokeObjectURL(result.url);
      }
    };
  }, [result]);

  // Live size estimation
  useEffect(() => {
    if (!image || !percentCrop || !imgDimensions) return;
    
    const timer = setTimeout(async () => {
      const { w, h } = getTargetPx();
      
      // Calculate natural pixels from percentage crop
      const naturalCrop = {
        x: (percentCrop.x * imgDimensions.naturalWidth) / 100,
        y: (percentCrop.y * imgDimensions.naturalHeight) / 100,
        width: (percentCrop.width * imgDimensions.naturalWidth) / 100,
        height: (percentCrop.height * imgDimensions.naturalHeight) / 100,
        unit: 'px' as const
      };

      const res = await getCroppedImg(image, naturalCrop, w, h, targetKB, 1, 1, true);
      if (res) {
        setEstimatedSize(res.size);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [image, percentCrop, targetWidth, targetHeight, targetKB, dpi, unit, imgDimensions]);

  const onImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    
    const initialZoom = 0.5;
    setZoom(initialZoom);

    setImgDimensions({ width: naturalWidth, height: naturalHeight, naturalWidth, naturalHeight });
    
    const aspect = targetWidth / targetHeight;
    const imageAspect = naturalWidth / naturalHeight;
    
    let cropPercentWidth = 90;
    let cropPercentHeight = 90;
    
    if (imageAspect > aspect) {
      cropPercentWidth = (90 * aspect) / imageAspect;
    } else {
      cropPercentHeight = (90 * imageAspect) / aspect;
    }

    const initialCropPercent: PercentCrop = {
      unit: '%',
      width: cropPercentWidth,
      height: cropPercentHeight,
      x: (100 - cropPercentWidth) / 2,
      y: (100 - cropPercentHeight) / 2
    };

    setCrop(initialCropPercent);
    setPercentCrop(initialCropPercent);
    
    setCompletedCrop({
      unit: 'px',
      x: (initialCropPercent.x * naturalWidth) / 100,
      y: (initialCropPercent.y * naturalHeight) / 100,
      width: (initialCropPercent.width * naturalWidth) / 100,
      height: (initialCropPercent.height * naturalHeight) / 100
    });
  };

  const handleFiles = (files: File[]) => {
    if (files && files.length > 0) {
      const file = files[0];
      if (!file) return;
      
      const nameParts = (file.name || 'image.jpg').split('.');
      setOriginalFileName(nameParts.length > 1 ? nameParts.slice(0, -1).join('.') : nameParts[0]);
      const reader = new FileReader();
      reader.addEventListener('load', () => setImage(reader.result as string));
      reader.readAsDataURL(file);
      setResult(null);
      
      if (file.name.toLowerCase().includes('sign')) setFileName('sign');
      else setFileName('photo');
    }
  };

  const setPreset = (w: number, h: number, kb: number, name: string) => {
    setTargetWidth(w);
    setTargetHeight(h);
    setTargetKB(kb);
    setFileName(name);
    setResult(null);
    
    if (imgDimensions) {
      const aspect = w / h;
      const imageAspect = imgDimensions.naturalWidth / imgDimensions.naturalHeight;
      
      let cropPercentWidth = 90;
      let cropPercentHeight = 90;
      
      if (imageAspect > aspect) {
        cropPercentWidth = (90 * aspect) / imageAspect;
      } else {
        cropPercentHeight = (90 * imageAspect) / aspect;
      }

      const newCropPercent: PercentCrop = {
        unit: '%',
        width: cropPercentWidth,
        height: cropPercentHeight,
        x: (100 - cropPercentWidth) / 2,
        y: (100 - cropPercentHeight) / 2
      };

      setCrop(newCropPercent);
      setPercentCrop(newCropPercent);
    }
  };

  const createImage = (url: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.addEventListener('load', () => resolve(image));
      image.addEventListener('error', (error) => reject(error));
      image.src = url;
    });

  const getDataUrlSize = (dataUrl: string) => {
    if (!dataUrl || typeof dataUrl !== 'string') return 0;
    const parts = dataUrl.split(',');
    if (parts.length < 2) return 0;
    const base64String = parts[1];
    if (!base64String) return 0;
    const padding = (base64String.endsWith('==') ? 2 : (base64String.endsWith('=') ? 1 : 0));
    return (base64String.length * 0.75) - padding;
  };

  const getCroppedImg = async (
    imageSrc: string,
    pixelCrop: PixelCrop,
    targetW: number,
    targetH: number,
    targetKB: number,
    scaleX: number,
    scaleY: number,
    isFast: boolean = false
  ) => {
    const image = await createImage(imageSrc);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (!ctx) return null;

    canvas.width = targetW;
    canvas.height = targetH;

    ctx.drawImage(
      image,
      pixelCrop.x * scaleX,
      pixelCrop.y * scaleY,
      pixelCrop.width * scaleX,
      pixelCrop.height * scaleY,
      0,
      0,
      targetW,
      targetH
    );

    // Iterative compression to reach target KB
    let quality = 0.92;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    let size = getDataUrlSize(dataUrl) / 1024;

    // Binary search for the best quality to hit targetKB
    let min = 0.01;
    let max = 1.0;
    
    const iterations = isFast ? 6 : 10;

    for (let i = 0; i < iterations; i++) {
      quality = (min + max) / 2;
      await new Promise<void>((r) => setTimeout(r, 0));
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      size = getDataUrlSize(dataUrl) / 1024;

      if (size > targetKB) {
        max = quality;
      } else {
        min = quality;
      }
    }

    // Use the highest quality that is still <= targetKB
    await new Promise<void>((r) => setTimeout(r, 0));
    dataUrl = canvas.toDataURL('image/jpeg', min);
    
    if (isFast) {
      const finalSize = getDataUrlSize(dataUrl) / 1024;
      return { 
        url: dataUrl, 
        previewUrl: dataUrl,
        size: Number(finalSize.toFixed(2)), 
        width: targetW, 
        height: targetH 
      };
    }

    // For final download, use Blobs for better reliability
    const targetBytes = Math.floor(targetKB * 1024);
    let blob = await new Promise<Blob>((resolve) => canvas.toBlob(b => resolve(b!), 'image/jpeg', min));
    const currentBytes = blob.size;
    
    if (currentBytes < targetBytes) {
      const arrayBuffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);

      // Find the last EOI marker (FF D9)
      let eoiPos = -1;
      for (let i = bytes.length - 2; i >= 0; i--) {
        if (bytes[i] === 0xFF && bytes[i + 1] === 0xD9) {
          eoiPos = i;
          break;
        }
      }

      if (eoiPos !== -1) {
        const newBytes = new Uint8Array(targetBytes);
        // Copy everything up to the EOI
        newBytes.set(bytes.slice(0, eoiPos));
        
        let currentPos = eoiPos;
        let remainingPadding = targetBytes - eoiPos - 2; // -2 for the final EOI

        // Add padding using COM segments (FF FE)
        while (remainingPadding >= 4) {
          const segmentLen = Math.min(remainingPadding, 65535);
          const payloadLen = segmentLen - 4; // 2 for marker, 2 for length field
          
          newBytes[currentPos++] = 0xFF;
          newBytes[currentPos++] = 0xFE;
          newBytes[currentPos++] = ((segmentLen - 2) >> 8) & 0xFF; // Length field value
          newBytes[currentPos++] = (segmentLen - 2) & 0xFF;
          
          // Fill payload with zeros
          for (let i = 0; i < payloadLen; i++) {
            newBytes[currentPos++] = 0;
          }
          remainingPadding -= segmentLen;
        }

        // Fill any tiny remaining gap with zeros before EOI
        while (currentPos < targetBytes - 2) {
          newBytes[currentPos++] = 0;
        }

        // Add final EOI
        newBytes[currentPos++] = 0xFF;
        newBytes[currentPos++] = 0xD9;
        
        blob = new Blob([newBytes], { type: 'image/jpeg' });
      }
    }

    const finalUrl = URL.createObjectURL(blob);
    return { 
      url: finalUrl, 
      previewUrl: dataUrl,
      size: Number((blob.size / 1024).toFixed(2)), 
      width: targetW, 
      height: targetH 
    };
  };

  const convertValue = (val: number, from: 'px' | 'in' | 'cm', to: 'px' | 'in' | 'cm') => {
    if (from === to) return val;
    
    // Convert to pixels first
    let px = val;
    if (from === 'in') px = val * dpi;
    if (from === 'cm') px = (val / 2.54) * dpi;
    
    // Convert from pixels to target
    if (to === 'px') return Math.round(px);
    if (to === 'in') return Number((px / dpi).toFixed(2));
    if (to === 'cm') return Number(((px / dpi) * 2.54).toFixed(2));
    return px;
  };

  const handleUnitChange = (newUnit: 'px' | 'in' | 'cm') => {
    setTargetWidth(convertValue(targetWidth, unit, newUnit));
    setTargetHeight(convertValue(targetHeight, unit, newUnit));
    setUnit(newUnit);
  };

  const getTargetPx = () => {
    return {
      w: convertValue(targetWidth, unit, 'px'),
      h: convertValue(targetHeight, unit, 'px')
    };
  };

  const handleDownload = async (onComplete?: () => void, skipDownload = false) => {
    if (loading) return;

    if (!image || !percentCrop || !imgDimensions) return;

    const { w, h } = getTargetPx();
    if (w <= 0 || h <= 0) {
      alert("Invalid target dimensions. Please ensure width and height are greater than zero.");
      return;
    }

    setLoading(true);
    try {
      // Calculate natural pixels from percentage crop
      const naturalCrop = {
        x: (percentCrop.x * imgDimensions.naturalWidth) / 100,
        y: (percentCrop.y * imgDimensions.naturalHeight) / 100,
        width: (percentCrop.width * imgDimensions.naturalWidth) / 100,
        height: (percentCrop.height * imgDimensions.naturalHeight) / 100,
        unit: 'px' as const
      };

      if (naturalCrop.width <= 0 || naturalCrop.height <= 0) {
        alert("Invalid crop area. Please select a valid area of the image to crop.");
        setLoading(false);
        return;
      }

      const res = await getCroppedImg(
        image,
        naturalCrop,
        w,
        h,
        targetKB,
        1,
        1,
        false // High precision for final download
      );
      if (res) {
        setResult(res);
        if (!skipDownload) {
          const link = document.createElement('a');
          const finalKB = res.size.toFixed(0);
          link.download = `${originalFileName || fileName}_${res.width}x${res.height}_${finalKB}KB.jpg`;
          link.href = res.url;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }
        if (onComplete) onComplete();
      } else {
        alert("Failed to process the image. Please try again.");
      }
    } catch (e: any) {
      console.error(e);
      alert("An error occurred during image processing: " + (e.message || "Unknown error"));
    } finally {
      setLoading(false);
    }
  };

  const faqs = [
    {
      q: "What is Photo & Signature Resizer?",
      a: "It's a specialized tool designed primarily for Indian government job applications (SSC, UPSC, Banking, etc.) that require photos and signatures in specific dimensions and file sizes (e.g., 50KB for photo, 20KB for signature)."
    },
    {
      q: "How does the target size (KB) work?",
      a: "The tool uses an advanced iterative compression algorithm. It adjusts the JPEG quality automatically until the file size is as close as possible to your target KB without exceeding it."
    },
    {
      q: "Is my photo secure?",
      a: "Yes, 100%. All processing, including cropping and compression, happens entirely within your browser. Your photos are never uploaded to any server."
    },
    {
      q: "What are the standard sizes for SSC/UPSC?",
      a: "Typically, SSC requires a photo of 3.5cm x 4.5cm (approx 300x400px) under 50KB, and a signature of 4.0cm x 2.0cm (approx 140x60px) under 20KB. Our presets are configured for these common requirements."
    }
  ];

  return (
    <ToolLayout
      title="Photo & Signature Resizer"
      description="Resize photos and signatures to exact dimensions and KB size for government forms."
      toolId="photo-sign-resizer"
      acceptedFileTypes={['image/*']}
      multiple={false}
      faq={faqs}
      onDownload={() => {
        if (result) {
          const link = document.createElement('a');
          const finalKB = result.size.toFixed(0);
          link.download = `resized_${result.width}x${result.height}_${finalKB}KB.jpg`;
          link.href = result.url;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        } else {
          handleDownload();
        }
      }}
      renderAfter={({ onReset }) => (
        <div className="max-w-2xl mx-auto space-y-3">
          <div className="bg-surface border border-border rounded-2xl p-3 sm:p-4 shadow-sm text-center">
            <div className="w-12 h-12 bg-success/10 text-success rounded-full flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-text-primary mb-1">Processing Complete!</h2>
            <p className="text-xs text-text-muted mb-3">Your resized image is ready to download.</p>
            
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 mb-5">
              {result ? (
                <a 
                  href={result.url}
                  download={`${originalFileName || fileName}_${result.width}x${result.height}_${result.size.toFixed(0)}KB.jpg`}
                  className="btn bp px-5 py-2 rounded-xl text-sm font-bold shadow-md shadow-accent/20 w-full sm:w-auto flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download Again
                </a>
              ) : (
                <button 
                  onClick={() => handleDownload()}
                  disabled={loading}
                  className="btn bp px-5 py-2 rounded-xl text-sm font-bold shadow-md shadow-accent/20 w-full sm:w-auto flex items-center justify-center gap-2"
                >
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  {loading ? 'Processing...' : 'Download Again'}
                </button>
              )}
              <button 
                onClick={onReset}
                className="btn bs px-5 py-2 rounded-xl text-sm font-bold w-full sm:w-auto"
              >
                <RefreshCw className="w-4 h-4 mr-1.5" /> Resize Another
              </button>
            </div>

            {loading || !result ? (
              <div className="bg-bg-secondary rounded-xl p-6 border border-border/50 flex flex-col items-center justify-center gap-2.5 min-h-[180px]">
                <RefreshCw className="w-7 h-7 animate-spin text-accent" />
                <p className="text-xs font-bold text-text-muted uppercase tracking-widest">Generating Actual Result...</p>
              </div>
            ) : (
              <div className="bg-bg-secondary rounded-xl p-3 sm:p-4 border border-border/50 text-left animate-in fade-in zoom-in-95 duration-300">
                <h3 className="text-xs font-bold text-text-primary mb-3 flex items-center gap-1.5">
                  <FileImage className="w-3.5 h-3.5 text-accent" /> Actual Processed Result
                </h3>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="bg-surface rounded-lg p-2.5 border border-border/50">
                        <div className="text-[9px] font-bold text-text-muted uppercase tracking-wider mb-0.5">Final Size</div>
                        <div className="text-base font-black text-text-primary tabular-nums">
                          {result.size.toFixed(2)} <span className="text-[10px] font-bold text-text-muted">KB</span>
                        </div>
                      </div>
                      <div className="bg-surface rounded-lg p-2.5 border border-border/50">
                        <div className="text-[9px] font-bold text-text-muted uppercase tracking-wider mb-0.5">Dimensions</div>
                        <div className="text-base font-black text-text-primary tabular-nums">
                          {result.width}×{result.height} <span className="text-[10px] font-bold text-text-muted">px</span>
                        </div>
                      </div>
                    </div>
                    <div className="bg-surface rounded-lg p-2.5 border border-border/50">
                      <div className="text-[9px] font-bold text-text-muted uppercase tracking-wider mb-0.5">Print Size (@{dpi} DPI)</div>
                      <div className="text-xs font-bold text-text-primary tabular-nums">
                        {Number((result.width / dpi).toFixed(2))}" × {Number((result.height / dpi).toFixed(2))}"
                      </div>
                    </div>
                    <div className="bg-accent/10 rounded-lg p-2.5 border border-accent/20">
                      <p className="text-[11px] text-accent font-medium leading-snug">
                        Actual downloaded preview optimized to target {targetKB} KB.
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-center bg-surface rounded-lg p-2.5 border border-border/50 min-h-[160px] relative overflow-hidden">
                    <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'radial-gradient(#000 1px, transparent 0)', backgroundSize: '16px 16px' }} />
                    
                    <div className="relative group/result z-10 w-full h-full flex items-center justify-center">
                      <img 
                        src={result.previewUrl || result.url} 
                        alt="Result preview" 
                        className="w-full h-full max-h-[260px] object-contain rounded shadow-lg border border-border bg-white" 
                        style={{ imageRendering: 'auto' }}
                      />
                      <div className="absolute bottom-1 right-1 bg-accent text-white text-[9px] font-black px-1.5 py-0.5 rounded shadow uppercase tracking-tighter">
                        Actual
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    >
      {({ file, state, onComplete, onReset }) => {
        useEffect(() => {
          if (!file) {
            setImage(null);
            setResult(null);
            setOriginalFileName('');
            setLoading(false);
            return;
          }
          const fileArray = Array.isArray(file) ? file : [file];
          if (fileArray.length > 0) {
            handleFiles(fileArray);
          }
        }, [file]);

        if (!image) return null;

        return (
          <div className="w-full min-h-0 lg:h-full flex flex-col lg:flex-row lg:overflow-hidden bg-bg-primary">
            {/* Left Workspace (Compact Preview) */}
            <main className="flex-1 bg-[#f5f5f5] flex flex-col order-1 lg:overflow-hidden relative min-h-[240px] lg:min-h-0">
              <div className="px-2 py-1 bg-surface border-b border-border flex flex-wrap items-center justify-between gap-1.5 shrink-0 z-10">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="bg-bg-secondary text-text-primary px-2 py-0.5 rounded-md text-[11px] font-semibold flex items-center gap-1 border border-border tabular-nums">
                    <Maximize2 className="w-3 h-3 text-text-muted" /> {targetWidth}×{targetHeight} {unit}
                  </div>
                  {estimatedSize !== null && (
                    <div className="bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-md text-[11px] font-semibold flex items-center gap-1 border border-emerald-300 tabular-nums">
                      <FileImage className="w-3 h-3 text-emerald-600" /> Live: {estimatedSize.toFixed(2)} KB
                    </div>
                  )}
                </div>
                <PreviewZoomBar zoom={zoom} onZoomChange={setZoom} min={0.1} max={5} step={0.25} resetValue={0.5} />
              </div>
              <div
                ref={cropViewportRef}
                className="flex-1 w-full min-h-0 overflow-auto p-1.5 sm:p-2"
                style={{ touchAction: 'pan-x pan-y pinch-zoom', WebkitOverflowScrolling: 'touch' }}
              >
                <div className="flex items-start justify-center w-full">
                  <ReactCrop
                    crop={crop}
                    onChange={(c, pc) => {
                      setCrop(pc);
                      setPercentCrop(pc);
                    }}
                    onComplete={(c, pc) => {
                      setCompletedCrop(c);
                      setPercentCrop(pc);
                    }}
                    aspect={lockAspect ? targetWidth / targetHeight : undefined}
                    className="shadow-md rounded-sm bg-white"
                    style={{ zoom: zoom }}
                  >
                    <img
                      ref={imgRef}
                      src={image}
                      alt="Crop source"
                      onLoad={onImageLoad}
                      className="max-w-full max-h-[38dvh] lg:max-h-[62vh] block"
                      style={{ 
                        imageRendering: zoom > 1 ? 'pixelated' : 'auto',
                      }}
                    />
                  </ReactCrop>
                </div>
              </div>
            </main>

            {/* Right Sidebar (Compact Settings) */}
            <aside className="w-full lg:w-[272px] xl:w-[288px] shrink-0 bg-surface border-t lg:border-t-0 lg:border-l border-border flex flex-col shadow-sm order-2 lg:overflow-hidden h-auto lg:h-full lg:max-h-full min-h-0">
                <div className="p-2.5 pb-8 space-y-2.5 overflow-y-auto custom-scrollbar flex-1 min-h-0">
                  <div className="space-y-1.5">
                    <h3 className="font-bold text-xs uppercase tracking-wide flex items-center gap-1.5 text-text-primary">
                      <Settings className="w-3.5 h-3.5 text-accent" /> Presets
                    </h3>
                    <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                      <button
                        onClick={() => setPreset(300, 400, 50, 'photo')}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left cursor-pointer ${targetWidth === 300 ? 'bg-accent text-white shadow-sm' : 'bg-bg-secondary hover:bg-bg-secondary/80 text-text-secondary'}`}
                      >
                        Photo (300×400, 50KB)
                      </button>
                      <button
                        onClick={() => setPreset(140, 60, 20, 'sign')}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all text-left cursor-pointer ${targetWidth === 140 ? 'bg-accent text-white shadow-sm' : 'bg-bg-secondary hover:bg-bg-secondary/80 text-text-secondary'}`}
                      >
                        Sign (140×60, 20KB)
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2.5 border-t border-border/50">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-xs uppercase tracking-wide flex items-center gap-1.5 text-text-primary">
                        <Settings className="w-3.5 h-3.5 text-accent" /> Dimensions
                      </h3>
                      <select 
                        value={unit} 
                        onChange={(e) => handleUnitChange(e.target.value as any)}
                        className="text-[11px] font-bold bg-bg-secondary border border-border rounded-md px-1.5 py-0.5 outline-none"
                      >
                        <option value="px">PX</option>
                        <option value="in">IN</option>
                        <option value="cm">CM</option>
                      </select>
                    </div>

                    {unit !== 'px' && (
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-bold text-text-muted">DPI</label>
                        <input 
                          type="number" 
                          className="fi text-xs py-1.5" 
                          value={dpi} 
                          onChange={e => { setDpi(Number(e.target.value)); setResult(null); }} 
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-bold text-text-muted">Width ({unit})</label>
                        <input 
                          type="number" 
                          className="fi text-xs py-1.5" 
                          value={targetWidth || ''} 
                          onChange={e => { setTargetWidth(Number(e.target.value)); setResult(null); }} 
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-bold text-text-muted">Height ({unit})</label>
                        <input 
                          type="number" 
                          className="fi text-xs py-1.5" 
                          value={targetHeight || ''} 
                          onChange={e => { setTargetHeight(Number(e.target.value)); setResult(null); }} 
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] uppercase tracking-wider font-bold text-text-muted block">Target Size (KB)</label>
                      <input 
                        type="number" 
                        className="fi text-xs py-1.5" 
                        value={targetKB || ''} 
                        onChange={e => { setTargetKB(Number(e.target.value)); setResult(null); }} 
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-2.5 border-t border-border/50">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-xs uppercase tracking-wide flex items-center gap-1.5 text-text-primary">
                        <Maximize2 className="w-3.5 h-3.5 text-accent" /> Adjust Crop
                      </h3>
                      <div className="flex items-center gap-1">
                        <button 
                          onClick={() => setZoom(Math.max(0.1, zoom - 0.1))}
                          className="p-1 rounded-md bg-bg-secondary hover:bg-border text-text-muted transition-colors cursor-pointer"
                          title="Zoom Out"
                        >
                          <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <button 
                          onClick={() => setZoom(Math.min(5, zoom + 0.1))}
                          className="p-1 rounded-md bg-bg-secondary hover:bg-border text-text-muted transition-colors cursor-pointer"
                          title="Zoom In"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        <button 
                          onClick={() => setZoom(0.5)}
                          className="p-1 rounded-md bg-bg-secondary hover:bg-border text-text-muted transition-colors cursor-pointer"
                          title="Reset Zoom to 50%"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button 
                          onClick={() => setLockAspect(!lockAspect)}
                          className={`p-1 rounded-md transition-colors cursor-pointer ${lockAspect ? 'bg-accent/10 text-accent' : 'bg-bg-secondary text-text-muted'}`}
                          title={lockAspect ? "Unlock Aspect Ratio" : "Lock Aspect Ratio"}
                        >
                          {lockAspect ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] font-bold text-text-muted uppercase tracking-wider">
                        <span>Zoom</span>
                        <span className="tabular-nums">{Math.round(zoom * 100)}%</span>
                      </div>
                      <input 
                        type="range" 
                        min="0.1" 
                        max="5" 
                        step="0.05" 
                        value={zoom} 
                        onChange={(e) => setZoom(Number(e.target.value))}
                        className="w-full accent-accent h-1.5 cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="bg-accent/5 border border-accent/10 rounded-lg p-2 flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                    <p className="text-[10px] text-text-secondary leading-snug">
                      Use a clear photo; compression adjusts automatically to your exact KB target.
                    </p>
                  </div>

                  <div className="pt-2 border-t border-border/50 space-y-1.5">
                    <button
                      onClick={() => handleDownload(onComplete)}
                      disabled={loading}
                      className="w-full btn bp py-2 px-4 text-xs sm:text-sm font-bold shadow-md shadow-accent/20 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {loading ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-white" />
                          <span>Finish & Download</span>
                        </>
                      )}
                    </button>
                    <p className="text-[9px] text-center text-text-muted font-bold uppercase tracking-wider tabular-nums">
                      Target: <span className="text-accent">{targetKB} KB</span> · {targetWidth}×{targetHeight}{unit}
                    </p>
                  </div>
                </div>
              </aside>
          </div>
        );
      }}
    </ToolLayout>
  );
}
