import React, { useState, useRef, useEffect } from 'react';
import { ImageIcon, Download, Settings, RefreshCw, Trash2, CheckCircle2, ZoomIn, ZoomOut } from 'lucide-react';
import JSZip from 'jszip';
import ToolLayout from '../components/tool-system/ToolLayout';
import Toolbar from '../components/tool-system/Toolbar';

interface ProcessedImage {
  file: File;
  preview: string;
  output: string | null;
  outputBlob?: Blob | null;
  outputMime?: string;
  outputBytes?: number;
  outputWidth?: number;
  outputHeight?: number;
  outputSignature?: string;
  metadata?: any;
}

const formatFileKB = (bytes: number): string => {
  const kb = bytes / 1024;
  if (kb < 10) return `${kb.toFixed(2)} KB`;
  if (kb < 100) return `${kb.toFixed(1)} KB`;
  return `${Math.round(kb * 10) / 10} KB`;
};

const mimeToExt = (mime: string): string => {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/gif') return 'gif';
  return 'jpg';
};

const canvasToBlobAsync = (
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): Promise<Blob | null> =>
  new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });

const padJpegToExactBytes = async (blob: Blob, targetBytes: number): Promise<Blob> => {
  if (blob.size >= targetBytes) return blob;

  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  let eoiPos = -1;
  for (let i = bytes.length - 2; i >= 0; i--) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
      eoiPos = i;
      break;
    }
  }

  if (eoiPos === -1) return blob;

  const newBytes = new Uint8Array(targetBytes);
  newBytes.set(bytes.slice(0, eoiPos));

  let currentPos = eoiPos;
  let remainingPadding = targetBytes - eoiPos - 2; // reserve 2 bytes for final EOI

  // Insert valid JPEG COM (0xFF 0xFE) segments, each capped under 65535 bytes
  while (remainingPadding >= 4) {
    const segmentLen = Math.min(remainingPadding, 65535);
    const payloadLen = segmentLen - 4;
    const lenField = segmentLen - 2;

    newBytes[currentPos++] = 0xff;
    newBytes[currentPos++] = 0xfe;
    newBytes[currentPos++] = (lenField >> 8) & 0xff;
    newBytes[currentPos++] = lenField & 0xff;

    for (let i = 0; i < payloadLen; i++) {
      newBytes[currentPos++] = 0x00;
    }
    remainingPadding -= segmentLen;
  }

  while (currentPos < targetBytes - 2) {
    newBytes[currentPos++] = 0x00;
  }

  newBytes[currentPos++] = 0xff;
  newBytes[currentPos++] = 0xd9;

  return new Blob([newBytes], { type: 'image/jpeg' });
};

const encodeResizedCanvas = async (
  sourceCanvas: HTMLCanvasElement,
  targetKB: number,
  defaultMime: string,
  searchIterations = 14
): Promise<{ blob: Blob | null; mime: string; width: number; height: number }> => {
  if (!(targetKB > 0)) {
    const blob = await canvasToBlobAsync(sourceCanvas, defaultMime, 0.92);
    return {
      blob,
      mime: blob?.type || defaultMime,
      width: sourceCanvas.width,
      height: sourceCanvas.height,
    };
  }

  const targetBytes = Math.max(1024, Math.floor(targetKB * 1024));

  const binarySearchJpeg = async (canvas: HTMLCanvasElement) => {
    let bestBlob: Blob | null = null;
    let smallestBlob: Blob | null = null;
    let low = 0.01;
    let high = 0.99;

    for (let i = 0; i < searchIterations; i++) {
      const mid = (low + high) / 2;
      const probe = await canvasToBlobAsync(canvas, 'image/jpeg', mid);
      if (!probe) break;
      if (!smallestBlob || probe.size < smallestBlob.size) {
        smallestBlob = probe;
      }
      if (probe.size <= targetBytes) {
        bestBlob = probe;
        low = mid;
      } else {
        high = mid;
      }
    }

    if (!bestBlob) {
      const minProbe = await canvasToBlobAsync(canvas, 'image/jpeg', 0.01);
      if (minProbe && minProbe.size <= targetBytes) {
        bestBlob = minProbe;
      } else if (minProbe && (!smallestBlob || minProbe.size < smallestBlob.size)) {
        smallestBlob = minProbe;
      }
    }

    return { bestBlob, smallestBlob };
  };

  let workCanvas = sourceCanvas;
  let { bestBlob, smallestBlob } = await binarySearchJpeg(workCanvas);

  // If minimum JPEG quality still exceeds targetKB, progressively downscale while keeping aspect ratio
  let attempts = 0;
  while (!bestBlob && smallestBlob && smallestBlob.size > targetBytes && attempts < 6) {
    attempts++;
    const scale = Math.max(0.15, Math.min(0.92, Math.sqrt(targetBytes / smallestBlob.size) * 0.9));
    const nextW = Math.max(16, Math.round(workCanvas.width * scale));
    const nextH = Math.max(16, Math.round(workCanvas.height * scale));
    if (nextW === workCanvas.width && nextH === workCanvas.height) break;

    const scaled = document.createElement('canvas');
    scaled.width = nextW;
    scaled.height = nextH;
    const sCtx = scaled.getContext('2d');
    if (!sCtx) break;
    sCtx.fillStyle = '#ffffff';
    sCtx.fillRect(0, 0, nextW, nextH);
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.drawImage(workCanvas, 0, 0, nextW, nextH);

    workCanvas = scaled;
    const res = await binarySearchJpeg(workCanvas);
    bestBlob = res.bestBlob;
    smallestBlob = res.smallestBlob;
  }

  let finalBlob = bestBlob || smallestBlob;
  if (finalBlob && finalBlob.size < targetBytes) {
    finalBlob = await padJpegToExactBytes(finalBlob, targetBytes);
  }

  return {
    blob: finalBlob,
    mime: 'image/jpeg',
    width: workCanvas.width,
    height: workCanvas.height,
  };
};

const drawImageToCanvas = (
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  fillWhiteBg: boolean
): HTMLCanvasElement => {
  const safeW = Math.max(1, Math.round(targetW));
  const safeH = Math.max(1, Math.round(targetH));
  const out = document.createElement('canvas');
  out.width = safeW;
  out.height = safeH;
  const ctx = out.getContext('2d');
  if (ctx) {
    if (fillWhiteBg) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, safeW, safeH);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, safeW, safeH);
  }
  return out;
};

const PAN_ZOOM_MIN = 0.1;
const PAN_ZOOM_MAX = 5;

const clampPanZoom = (v: number) =>
  Math.round(Math.max(PAN_ZOOM_MIN, Math.min(PAN_ZOOM_MAX, v)) * 100) / 100;

function PanZoomImage({ src, alt, className, style }: { src: string; alt: string; className?: string; style?: React.CSSProperties }) {
  const [scale, setScale] = useState(1);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const targetScrollRef = useRef<{ left: number; top: number } | null>(null);
  const pinchRef = useRef<{ startDist: number; startScale: number } | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const updateSize = () => {
      setViewportSize({
        w: Math.max(0, el.clientWidth - 24),
        h: Math.max(0, el.clientHeight - 24),
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitSize = (() => {
    if (naturalSize.w <= 0 || naturalSize.h <= 0 || viewportSize.w <= 0 || viewportSize.h <= 0) {
      return null;
    }
    const fitScale = Math.min(viewportSize.w / naturalSize.w, viewportSize.h / naturalSize.h);
    return {
      w: Math.max(1, naturalSize.w * fitScale),
      h: Math.max(1, naturalSize.h * fitScale),
    };
  })();

  const scaledW = fitSize ? Math.max(12, Math.round(fitSize.w * scale)) : 0;
  const scaledH = fitSize ? Math.max(12, Math.round(fitSize.h * scale)) : 0;

  const changeScale = (updater: (s: number) => number) => {
    setScale((oldScale) => {
      const newScale = clampPanZoom(updater(oldScale));
      if (Math.abs(oldScale - newScale) < 0.001) return oldScale;

      const container = scrollRef.current;
      if (container) {
        const containerWidth = container.clientWidth;
        const containerHeight = container.clientHeight;
        const centerX = container.scrollLeft + containerWidth / 2;
        const centerY = container.scrollTop + containerHeight / 2;
        const ratio = newScale / Math.max(0.01, oldScale);

        targetScrollRef.current = {
          left: Math.max(0, centerX * ratio - containerWidth / 2),
          top: Math.max(0, centerY * ratio - containerHeight / 2),
        };
      }
      return newScale;
    });
  };

  useEffect(() => {
    if (targetScrollRef.current && scrollRef.current) {
      scrollRef.current.scrollLeft = targetScrollRef.current.left;
      scrollRef.current.scrollTop = targetScrollRef.current.top;
      targetScrollRef.current = null;
    }
  }, [scale]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        changeScale((s) => {
          const step = s <= 0.5 ? 0.1 : 0.25;
          return s + (e.deltaY < 0 ? step : -step);
        });
      }
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { startDist: Math.hypot(dx, dy), startScale: scale };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current && pinchRef.current.startDist > 0) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const next = pinchRef.current.startScale * (dist / pinchRef.current.startDist);
      changeScale(() => next);
    }
  };

  const handleTouchEnd = () => {
    pinchRef.current = null;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!scrollRef.current || scale <= 1) return;
    setIsDragging(true);
    setDragStart({
      x: e.clientX,
      y: e.clientY,
      scrollLeft: scrollRef.current.scrollLeft,
      scrollTop: scrollRef.current.scrollTop,
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !scrollRef.current) return;
    e.preventDefault();
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    scrollRef.current.scrollLeft = dragStart.scrollLeft - dx;
    scrollRef.current.scrollTop = dragStart.scrollTop - dy;
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleZoomOut = () => {
    changeScale((s) => s - (s <= 0.5 ? 0.1 : 0.25));
  };

  const handleZoomIn = () => {
    changeScale((s) => s + (s < 0.5 ? 0.1 : 0.25));
  };

  const handleReset = () => {
    setScale(1);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }
  };

  return (
    <div className="relative w-full h-full overflow-hidden flex flex-col bg-transparent" ref={containerRef}>
      <div className="flex items-center justify-center gap-1.5 px-2.5 py-1 bg-surface border-b border-border shrink-0 z-20">
        <button
          type="button"
          onClick={handleZoomOut}
          disabled={scale <= PAN_ZOOM_MIN + 0.001}
          className="w-6 h-6 flex items-center justify-center rounded-md border border-border bg-bg-secondary hover:bg-bg-primary text-text-primary disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed"
          title="Zoom Out (min 10%)"
          aria-label="Zoom out"
        >
          <ZoomOut className="w-3 h-3" />
        </button>
        <div className="flex items-center gap-1.5 px-0.5">
          <span className="text-[11px] font-mono font-bold text-text-primary w-10 text-center tabular-nums">
            {Math.round(scale * 100)}%
          </span>
          <input
            type="range"
            min={PAN_ZOOM_MIN}
            max={PAN_ZOOM_MAX}
            step={0.05}
            value={scale}
            onChange={(e) => changeScale(() => Number(e.target.value))}
            aria-label="Preview zoom level"
            className="hidden sm:block w-20 h-1.5 accent-accent cursor-pointer"
          />
        </div>
        <button
          type="button"
          onClick={handleZoomIn}
          disabled={scale >= PAN_ZOOM_MAX - 0.001}
          className="w-6 h-6 flex items-center justify-center rounded-md border border-border bg-bg-secondary hover:bg-bg-primary text-text-primary disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed"
          title="Zoom In (max 500%)"
          aria-label="Zoom in"
        >
          <ZoomIn className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={handleReset}
          disabled={Math.abs(scale - 1) < 0.001}
          className="ml-0.5 px-2 h-6 flex items-center justify-center rounded-md border border-border bg-bg-secondary hover:bg-bg-primary text-[10px] font-semibold text-text-secondary disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed"
          title="Fit to screen (100%)"
        >
          Fit
        </button>
      </div>
      <div
        ref={scrollRef}
        className={`w-full flex-1 min-h-0 overflow-auto flex p-3 ${
          scale > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="m-auto shrink-0 flex items-center justify-center"
          style={
            fitSize
              ? { width: `${scaledW}px`, height: `${scaledH}px` }
              : { width: '100%', height: '100%' }
          }
        >
          <img
            src={src}
            alt={alt}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
              }
            }}
            className={className}
            style={{
              ...style,
              width: fitSize ? '100%' : 'auto',
              height: fitSize ? '100%' : 'auto',
              maxWidth: fitSize ? 'none' : '100%',
              maxHeight: fitSize ? 'none' : '100%',
              objectFit: 'contain',
            }}
            draggable={false}
          />
        </div>
      </div>
    </div>
  );
}

export default function ImageTools({ toolId }: { toolId: string }) {
  const [images, setImages] = useState<ProcessedImage[]>([]);
  const imagesRef = useRef<ProcessedImage[]>([]);
  const [loading, setLoading] = useState(false);
  
  // Keep ref in sync
  useEffect(() => {
    imagesRef.current = images;
  }, [images]);
  const initialFilesProcessed = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Tool specific states
  const [width, setWidth] = useState(800);
  const [height, setHeight] = useState(600);
  const [unit, setUnit] = useState<'px' | 'in' | 'cm'>('px');
  const [dpi, setDpi] = useState(300);
  const [targetKB, setTargetKB] = useState(0);
  const [format, setFormat] = useState('image/jpeg');
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [filter, setFilter] = useState('none');
  const [filterMode, setFilterMode] = useState<'preset' | 'custom'>('preset');
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [sepia, setSepia] = useState(0);
  const [blur, setBlur] = useState(0);
  const [hueRotate, setHueRotate] = useState(0);
  const [invert, setInvert] = useState(0);
  const [grayscale, setGrayscale] = useState(0);
  const [watermarkText, setWatermarkText] = useState('Watermark');
  const [liveSizeBytes, setLiveSizeBytes] = useState<number | null>(null);
  const [liveDims, setLiveDims] = useState<{ width: number; height: number } | null>(null);
  const [liveMime, setLiveMime] = useState<string>('image/jpeg');
  const [isCalculatingLive, setIsCalculatingLive] = useState(false);

  const computedFilter = filterMode === 'preset' ? filter : `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) sepia(${sepia}%) blur(${blur}px) hue-rotate(${hueRotate}deg) invert(${invert}%) grayscale(${grayscale}%)`;
  const resizerSignature = `${unit}|${dpi}|${width}|${height}|${targetKB}`;

  const computeTargetPixels = (imgW: number, imgH: number) => {
    const convertToPx = (val: number, from: 'px' | 'in' | 'cm') => {
      if (from === 'px') return val;
      if (from === 'in') return val * dpi;
      if (from === 'cm') return (val / 2.54) * dpi;
      return val;
    };
    const w = Math.max(1, Math.round(convertToPx(width, unit) || imgW));
    const h = Math.max(1, Math.round(convertToPx(height, unit) || imgH));
    return { w, h };
  };

  useEffect(() => {
    // Reset state when tool changes
    setImages(prev => {
      prev.forEach(img => {
        if (img.output && img.output.startsWith('blob:')) URL.revokeObjectURL(img.output);
        if (img.preview && img.preview.startsWith('blob:')) URL.revokeObjectURL(img.preview);
      });
      return [];
    });
    setLiveSizeBytes(null);
    setLiveDims(null);
  }, [toolId]);

  // Live KB calculation for Image Resizer (displayed right above the photo preview)
  useEffect(() => {
    if (toolId !== 'image-resizer' || images.length === 0) {
      setLiveSizeBytes(null);
      setLiveDims(null);
      setIsCalculatingLive(false);
      return;
    }

    let cancelled = false;
    const activeImg = images[0];
    setIsCalculatingLive(true);

    const timer = setTimeout(() => {
      const img = new Image();
      img.onload = async () => {
        if (cancelled) return;
        try {
          const { w, h } = computeTargetPixels(img.width, img.height);
          const defaultMime = activeImg.file.type || 'image/jpeg';
          const useJpeg = targetKB > 0 || defaultMime === 'image/jpeg';
          const workCanvas = drawImageToCanvas(img, w, h, useJpeg);
          const result = await encodeResizedCanvas(workCanvas, targetKB, defaultMime, 10);
          if (cancelled) return;
          if (result.blob) {
            setLiveSizeBytes(result.blob.size);
            setLiveDims({ width: result.width, height: result.height });
            setLiveMime(result.mime);
          }
        } catch (err) {
          console.error('Live KB calculation failed:', err);
        } finally {
          if (!cancelled) setIsCalculatingLive(false);
        }
      };
      img.onerror = () => {
        if (!cancelled) setIsCalculatingLive(false);
      };
      img.src = activeImg.preview;
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [toolId, images[0]?.preview, images[0]?.file?.type, width, height, unit, dpi, targetKB]);

  const handleFiles = (files: File | File[], replace = false) => {
    const selectedFiles = Array.isArray(files) ? files : [files];
    if (selectedFiles.length > 0) {
      const newImages: ProcessedImage[] = [];
      
      selectedFiles.forEach((file: File) => {
        // Check if file already exists in state
        const isDuplicate = !replace && images.some(img => 
          img.file.name === file.name && 
          img.file.size === file.size && 
          img.file.lastModified === file.lastModified
        );
        
        if (isDuplicate) return;

        const url = URL.createObjectURL(file);
        const imgObj: ProcessedImage = {
          file,
          preview: url,
          output: null
        };

        // Extract basic metadata if needed
        if (toolId === 'image-metadata-viewer') {
          imgObj.metadata = {
            name: file.name,
            size: (file.size / 1024).toFixed(2) + ' KB',
            type: file.type,
            lastModified: new Date(file.lastModified).toLocaleString()
          };
          
          const img = new Image();
          img.onload = () => {
            setImages(prev => {
              const updated = [...prev];
              const target = updated.find(i => i.preview === url);
              if (target && target.metadata) {
                target.metadata.width = img.width + 'px';
                target.metadata.height = img.height + 'px';
                target.metadata.aspectRatio = (img.width / img.height).toFixed(2);
              }
              return updated;
            });
          };
          img.src = url;
        }

        newImages.push(imgObj);
      });

      if (newImages.length > 0) {
        setImages(prev => replace ? newImages : [...prev, ...newImages]);
      }
    }
  };

  const removeImage = (index: number) => {
    setImages(prev => {
      const target = prev[index];
      if (target) {
        if (target.preview.startsWith('blob:')) URL.revokeObjectURL(target.preview);
        if (target.output && target.output.startsWith('blob:')) URL.revokeObjectURL(target.output);
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  const getCurrentSignature = () => {
    if (toolId === 'image-resizer') return resizerSignature;
    if (toolId === 'image-converter') return format;
    if (toolId === 'image-rotator-flipper') return `${rotation}|${flipH}|${flipV}`;
    if (toolId === 'photo-filters') return computedFilter;
    if (toolId === 'watermark-adder') return watermarkText;
    return 'default';
  };

  const processImages = async () => {
    const currentImages = imagesRef.current;
    if (currentImages.length === 0 || !canvasRef.current) return;
    setLoading(true);

    const signature = getCurrentSignature();
    const updatedImages = currentImages.map(item => ({ ...item }));

    for (let i = 0; i < updatedImages.length; i++) {
      const imgData = updatedImages[i];
      if (imgData.output && imgData.outputBlob && imgData.outputSignature === signature) {
        continue;
      }

      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = async () => {
          try {
            const canvas = canvasRef.current!;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve();
              return;
            }

            let targetW = img.width;
            let targetH = img.height;

            if (toolId === 'image-resizer') {
              const px = computeTargetPixels(img.width, img.height);
              targetW = px.w;
              targetH = px.h;
            }

            // Handle rotation swapping dimensions
            if (toolId === 'image-rotator-flipper' && (rotation === 90 || rotation === 270)) {
              canvas.width = targetH;
              canvas.height = targetW;
            } else {
              canvas.width = targetW;
              canvas.height = targetH;
            }

            const defaultMime = toolId === 'image-converter' ? format : imgData.file.type || 'image/jpeg';
            const fillWhite = (toolId === 'image-resizer' && targetKB > 0) || defaultMime === 'image/jpeg';

            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (fillWhite) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            }

            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';

            if (toolId === 'image-rotator-flipper') {
              ctx.translate(canvas.width / 2, canvas.height / 2);
              ctx.rotate((rotation * Math.PI) / 180);
              ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
              ctx.drawImage(img, -targetW / 2, -targetH / 2, targetW, targetH);
            } else {
              if (toolId === 'photo-filters') {
                ctx.filter = computedFilter;
              }
              ctx.drawImage(img, 0, 0, targetW, targetH);
            }

            ctx.restore();

            if (toolId === 'watermark-adder') {
              ctx.font = `${Math.max(20, targetW / 20)}px Arial`;
              ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';

              ctx.translate(targetW / 2, targetH / 2);
              ctx.rotate(-Math.PI / 4);
              ctx.fillText(watermarkText, 0, 0);
              ctx.translate(-targetW / 2, -targetH / 2);
            }

            let outBlob: Blob | null = null;
            let outMime = defaultMime;
            let outW = canvas.width;
            let outH = canvas.height;

            if (toolId === 'image-resizer') {
              const encoded = await encodeResizedCanvas(canvas, targetKB, defaultMime, 14);
              outBlob = encoded.blob;
              outMime = encoded.mime;
              outW = encoded.width;
              outH = encoded.height;
            } else {
              outBlob = await canvasToBlobAsync(canvas, defaultMime, 0.92);
              outMime = outBlob?.type || defaultMime;
            }

            if (outBlob) {
              if (imgData.output && imgData.output.startsWith('blob:')) {
                URL.revokeObjectURL(imgData.output);
              }
              const outUrl = URL.createObjectURL(outBlob);
              updatedImages[i] = {
                ...imgData,
                output: outUrl,
                outputBlob: outBlob,
                outputMime: outMime,
                outputBytes: outBlob.size,
                outputWidth: outW,
                outputHeight: outH,
                outputSignature: signature,
              };
            }
          } catch (err) {
            console.error("Error processing image:", err);
          } finally {
            resolve();
          }
        };
        img.onerror = () => {
          console.error("Failed to load image for processing");
          resolve();
        };
        img.src = imgData.preview;
      });
    }

    imagesRef.current = updatedImages;
    setImages(updatedImages);
    if (toolId === 'image-resizer' && updatedImages[0]?.outputBytes) {
      setLiveSizeBytes(updatedImages[0].outputBytes);
      setLiveDims({
        width: updatedImages[0].outputWidth || 0,
        height: updatedImages[0].outputHeight || 0,
      });
      setLiveMime(updatedImages[0].outputMime || 'image/jpeg');
    }
    setLoading(false);
  };

  const downloadAll = async () => {
    const currentImages = imagesRef.current;
    const processedImages = currentImages.filter(img => img.outputBlob || img.output);
    if (processedImages.length === 0) {
      console.warn("No processed images to download");
      return;
    }

    if (processedImages.length === 1) {
      const target = processedImages[0];
      const blob = target.outputBlob || (await (await fetch(target.output!)).blob());
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      const mime = target.outputMime || blob.type || (toolId === 'image-converter' ? format : target.file.type || 'image/jpeg');
      const ext = mimeToExt(mime);
      const baseName = (target.file.name || 'image').replace(/\.[^/.]+$/, '') || 'image';
      const kbSuffix = toolId === 'image-resizer' && targetKB > 0 ? `_${Math.round(blob.size / 1024)}KB` : '';
      a.download = `processed_${baseName}${kbSuffix}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      return;
    }

    const zip = new JSZip();

    for (let i = 0; i < processedImages.length; i++) {
      const img = processedImages[i];
      const blob = img.outputBlob || (await (await fetch(img.output!)).blob());
      const mime = img.outputMime || blob.type || (toolId === 'image-converter' ? format : img.file.type || 'image/jpeg');
      const ext = mimeToExt(mime);
      const baseName = (img.file.name || 'image').replace(/\.[^/.]+$/, '') || 'image';
      const kbSuffix = toolId === 'image-resizer' && targetKB > 0 ? `_${Math.round(blob.size / 1024)}KB` : '';
      zip.file(`processed_${i + 1}_${baseName}${kbSuffix}.${ext}`, blob);
    }

    const content = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(content);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'processed_images.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const currentSignature = getCurrentSignature();
  const allProcessed =
    images.length > 0 &&
    images.every(img => img.output && img.outputBlob && img.outputSignature === currentSignature);

  const getToolTitle = () => {
    switch (toolId) {
      case 'image-resizer': return 'Image Resizer';
      case 'image-converter': return 'Image Converter';
      case 'image-rotator-flipper': return 'Rotate & Flip Image';
      case 'photo-filters': return 'Photo Filters';
      case 'watermark-adder': return 'Add Watermark';
      case 'image-metadata-viewer': return 'Image Metadata Viewer';
      default: return 'Image Tools';
    }
  };

  const getToolDescription = () => {
    switch (toolId) {
      case 'image-resizer': return 'Resize images to exact dimensions or target file size.';
      case 'image-converter': return 'Convert images between JPG, PNG, and WebP formats.';
      case 'image-rotator-flipper': return 'Rotate images by 90 degrees or flip them horizontally/vertically.';
      case 'photo-filters': return 'Apply various filters like grayscale, sepia, and blur to your photos.';
      case 'watermark-adder': return 'Add a custom text watermark to your images.';
      case 'image-metadata-viewer': return 'View EXIF data and other metadata hidden in your image files.';
      default: return 'Process and edit your images.';
    }
  };

  return (
    <ToolLayout
      title={getToolTitle()}
      description={getToolDescription()}
      toolId={toolId}
      acceptedFileTypes={['image/*']}
      multiple={false}
      onDownload={downloadAll}
      renderToolbar={({ fileName, onBack, onComplete }) => (
        <Toolbar 
          fileName={fileName} 
          onBack={onBack}
          onComplete={async () => {
             setLoading(true);
             try {
                await processImages();
                onComplete();
             } catch(err) {
                console.error(err);
             } finally {
                setLoading(false);
             }
          }}
        />
      )}
    >
      {({ file, onComplete, onReset }) => {
        useEffect(() => {
          if (!file) {
            setImages([]);
            initialFilesProcessed.current = false;
            return;
          }
          if (file && !initialFilesProcessed.current) {
            handleFiles(file, true);
            initialFilesProcessed.current = true;
          }
        }, [file]);

        if (images.length === 0) return null;

        return (
          <div className="max-w-[1280px] mx-auto w-full p-2 sm:p-2.5 flex flex-col gap-2.5 lg:h-full min-h-0 lg:overflow-hidden">
            <canvas ref={canvasRef} className="hidden" />
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
              {/* Right Controls (Scrollable Sidebar) */}
              <aside className="bg-surface border border-border rounded-xl flex flex-col shadow-sm order-2 lg:order-2 overflow-y-auto custom-scrollbar pb-6 min-h-0 lg:h-full lg:max-h-full">
                <div className="p-3 space-y-2.5">
                  <h3 className="font-bold text-sm flex items-center gap-1.5">
                    <Settings className="w-4 h-4 text-accent" /> Settings
                  </h3>

                  {toolId === 'image-resizer' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-text-primary">Units</label>
                        <div className="flex bg-bg-secondary rounded-lg p-0.5">
                          {['px', 'in', 'cm'].map(u => (
                            <button
                              key={u}
                              onClick={() => setUnit(u as any)}
                              className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all cursor-pointer ${unit === u ? 'bg-accent text-white shadow-sm' : 'text-text-muted hover:text-text-primary'}`}
                            >
                              {u.toUpperCase()}
                            </button>
                          ))}
                        </div>
                      </div>

                      {unit !== 'px' && (
                        <div className="fg">
                          <label className="fl">DPI (Resolution)</label>
                          <input type="number" className="fi py-1.5 text-sm" value={dpi} onChange={e => setDpi(Number(e.target.value))} />
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="fg">
                          <label className="fl">Width ({unit})</label>
                          <input type="number" className="fi py-1.5 text-sm" value={width || ''} onChange={e => setWidth(Number(e.target.value))} />
                        </div>
                        <div className="fg">
                          <label className="fl">Height ({unit})</label>
                          <input type="number" className="fi py-1.5 text-sm" value={height || ''} onChange={e => setHeight(Number(e.target.value))} />
                        </div>
                      </div>

                      <div className="fg">
                        <label className="fl">Target File Size (KB)</label>
                        <div className="relative">
                          <input 
                            type="number" 
                            min={0}
                            className="fi pr-11 py-1.5 text-sm" 
                            placeholder="Optional"
                            value={targetKB || ''} 
                            onChange={e => setTargetKB(Math.max(0, Number(e.target.value)))} 
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-text-muted">KB</span>
                        </div>
                        <p className="text-[10px] text-text-muted mt-1 leading-snug">Leave 0 for no limit. Exports exact KB as JPG for all image types.</p>
                      </div>
                    </div>
                  )}

                  {toolId === 'image-converter' && (
                    <div className="fg">
                      <label className="fl">Convert To</label>
                      <select className="fi" value={format} onChange={e => setFormat(e.target.value)}>
                        <option value="image/jpeg">JPG</option>
                        <option value="image/png">PNG</option>
                        <option value="image/webp">WebP</option>
                      </select>
                    </div>
                  )}

                  {toolId === 'image-rotator-flipper' && (
                    <div className="space-y-4">
                      <div className="fg">
                        <label className="fl">Rotation</label>
                        <div className="flex gap-2">
                          {[0, 90, 180, 270].map(deg => (
                            <button key={deg} onClick={() => setRotation(deg)} className={`flex-1 py-2 rounded-md text-sm font-medium transition-colors ${rotation === deg ? 'bg-accent text-white' : 'bg-bg-secondary text-text-secondary hover:bg-border'}`}>
                              {deg}°
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex gap-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={flipH} onChange={e => setFlipH(e.target.checked)} className="rounded text-accent focus:ring-accent" />
                          <span className="text-sm font-medium">Flip Horizontal</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={flipV} onChange={e => setFlipV(e.target.checked)} className="rounded text-accent focus:ring-accent" />
                          <span className="text-sm font-medium">Flip Vertical</span>
                        </label>
                      </div>
                    </div>
                  )}

                  {toolId === 'photo-filters' && (
                    <div className="space-y-4">
                      <div className="flex bg-slate-100 p-1 rounded-xl">
                        <button onClick={() => setFilterMode('preset')} className={`flex-1 py-1.5 text-sm font-bold rounded-lg transition-all ${filterMode === 'preset' ? 'bg-white shadow text-orange-500' : 'text-slate-500 hover:text-slate-700'}`}>Presets</button>
                        <button onClick={() => setFilterMode('custom')} className={`flex-1 py-1.5 text-sm font-bold rounded-lg transition-all ${filterMode === 'custom' ? 'bg-white shadow text-orange-500' : 'text-slate-500 hover:text-slate-700'}`}>Custom Setup</button>
                      </div>

                      {filterMode === 'preset' ? (
                        <div className="fg">
                          <label className="fl">Select Preset</label>
                          <select className="fi" value={filter} onChange={e => setFilter(e.target.value)}>
                            <option value="none">Normal / Original</option>
                            <option value="grayscale(100%)">Classic Grayscale</option>
                            <option value="sepia(100%)">Vintage Sepia</option>
                            <option value="invert(100%)">Invert Colors</option>
                            <option value="blur(4px)">Soft Blur</option>
                            <option value="brightness(150%) saturate(120%)">Bright & Vibrant</option>
                            <option value="contrast(150%) saturate(110%)">High Contrast</option>
                            <option value="hue-rotate(90deg)">Alien Colors (90°)</option>
                            <option value="sepia(50%) hue-rotate(-30deg) saturate(140%)">Autumn Warmth</option>
                            <option value="grayscale(100%) contrast(150%)">Noir (B&W High Contrast)</option>
                            <option value="brightness(110%) saturate(150%) hue-rotate(10deg)">Summer Glow</option>
                            <option value="grayscale(100%) sepia(80%) hue-rotate(180deg) blur(1px)">Eerie Dream</option>
                          </select>
                        </div>
                      ) : (
                        <div className="space-y-3 mt-4">
                          <div className="fg">
                            <label className="fl flex justify-between"><span>Brightness</span><span>{brightness}%</span></label>
                            <input type="range" min="0" max="200" value={brightness} onChange={e => setBrightness(Number(e.target.value))} className="w-full accent-orange-500 outline-none" />
                          </div>
                          <div className="fg">
                            <label className="fl flex justify-between"><span>Contrast</span><span>{contrast}%</span></label>
                            <input type="range" min="0" max="200" value={contrast} onChange={e => setContrast(Number(e.target.value))} className="w-full accent-orange-500 outline-none" />
                          </div>
                          <div className="fg">
                            <label className="fl flex justify-between"><span>Saturation</span><span>{saturation}%</span></label>
                            <input type="range" min="0" max="300" value={saturation} onChange={e => setSaturation(Number(e.target.value))} className="w-full accent-orange-500 outline-none" />
                          </div>
                          <div className="fg">
                            <label className="fl flex justify-between"><span>Blur</span><span>{blur}px</span></label>
                            <input type="range" min="0" max="20" step="0.5" value={blur} onChange={e => setBlur(Number(e.target.value))} className="w-full accent-orange-500 outline-none" />
                          </div>
                          <div className="fg">
                            <label className="fl flex justify-between"><span>Hue Rotate</span><span>{hueRotate}°</span></label>
                            <input type="range" min="0" max="360" value={hueRotate} onChange={e => setHueRotate(Number(e.target.value))} className="w-full accent-orange-500 outline-none" />
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div className="fg">
                              <label className="fl flex justify-between"><span>Sepia</span><span>{sepia}%</span></label>
                              <input type="range" min="0" max="100" value={sepia} onChange={e => setSepia(Number(e.target.value))} className="w-full accent-orange-500 outline-none" />
                            </div>
                            <div className="fg">
                              <label className="fl flex justify-between"><span>Grayscale</span><span>{grayscale}%</span></label>
                              <input type="range" min="0" max="100" value={grayscale} onChange={e => setGrayscale(Number(e.target.value))} className="w-full accent-orange-500 outline-none" />
                            </div>
                          </div>
                          <div className="fg">
                            <label className="fl flex justify-between"><span>Invert</span><span>{invert}%</span></label>
                            <input type="range" min="0" max="100" value={invert} onChange={e => setInvert(Number(e.target.value))} className="w-full accent-orange-500 outline-none" />
                          </div>
                          <button onClick={() => {
                            setBrightness(100); setContrast(100); setSaturation(100); setBlur(0); setHueRotate(0); setSepia(0); setGrayscale(0); setInvert(0);
                          }} className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-lg transition-colors mt-2">
                            Reset Adjustments
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {toolId === 'watermark-adder' && (
                    <div className="fg">
                      <label className="fl">Watermark Text</label>
                      <input type="text" className="fi" value={watermarkText} onChange={e => setWatermarkText(e.target.value)} />
                    </div>
                  )}

                  {toolId !== 'image-metadata-viewer' && (
                    <div className="flex flex-col gap-3 mt-6">
                      <button 
                        onClick={async () => { 
                          setLoading(true);
                          try {
                            await processImages(); 
                            onComplete(); 
                          } catch (error) {
                            console.error("Processing failed:", error);
                          } finally {
                            setLoading(false);
                          }
                        }} 
                        disabled={loading || images.length === 0} 
                        className="btn bp w-full gap-2"
                      >
                        {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                        {loading ? 'Processing...' : allProcessed ? 'Reprocess Image' : 'Process Image'}
                      </button>
                      <button onClick={() => { setImages([]); initialFilesProcessed.current = false; onReset(); }} className="btn bs2 w-full">
                        Clear
                      </button>
                    </div>
                  )}

                  {allProcessed && toolId !== 'image-metadata-viewer' && (
                    <div className="bg-success/10 border border-success/20 rounded-xl p-3.5 text-center animate-in fade-in slide-in-from-bottom-4 mt-3">
                      <h4 className="text-success font-bold text-sm mb-3">Processing Successful!</h4>
                      <button onClick={downloadAll} className="btn bg w-full gap-2">
                        <Download className="w-4 h-4" /> Download Image
                      </button>
                    </div>
                  )}
                </div>
              </aside>

              {/* Left Preview (Pinned) */}
              <main className="bg-surface border border-border rounded-xl flex flex-col shadow-sm order-1 lg:order-1 overflow-hidden min-h-[260px] lg:min-h-0 lg:h-full relative p-2 gap-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <h3 className="font-bold text-xs sm:text-sm flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-accent" /> Preview
                    </h3>
                    {toolId === 'image-resizer' && (
                      <div
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 tabular-nums transition-all ${
                          isCalculatingLive
                            ? 'bg-amber-50 border-amber-300 text-amber-800 animate-pulse'
                            : 'bg-emerald-50 border-emerald-400 text-emerald-800'
                        }`}
                        aria-live="polite"
                      >
                        <span className="uppercase text-[9px] font-extrabold opacity-75">
                          {isCalculatingLive ? 'Sizing' : 'Live'}
                        </span>
                        <span className="font-black">
                          {liveSizeBytes !== null ? formatFileKB(liveSizeBytes) : '...'}
                        </span>
                        {targetKB > 0 && !isCalculatingLive && (
                          <span className="text-[10px] font-bold opacity-80">
                            / {targetKB} KB
                          </span>
                        )}
                        {liveDims && liveDims.width > 0 && (
                          <span className="hidden sm:inline text-[10px] font-semibold text-emerald-700/80 border-l border-emerald-300/70 pl-1.5">
                            {liveDims.width}×{liveDims.height}px · {mimeToExt(liveMime).toUpperCase()}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <label className="text-xs sm:text-sm text-accent hover:underline cursor-pointer font-semibold py-1 px-2.5 bg-accent/10 rounded-lg shrink-0">
                    Change Image
                    <input 
                      type="file" 
                      accept="image/*" 
                      multiple={false}
                      onClick={(e) => { (e.target as HTMLInputElement).value = '' }}
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                           handleFiles([e.target.files[0]], true);
                        }
                      }} 
                      className="hidden" 
                    />
                  </label>
                </div>

                {toolId === 'image-metadata-viewer' ? (
                  <div className="space-y-2.5 max-h-[55vh] lg:max-h-[75vh] overflow-y-auto pr-1.5">
                    {images.map((img, idx) => (
                      <div key={idx} className="bg-surface border border-border rounded-lg p-4 relative group">
                        <button 
                          onClick={() => removeImage(idx)}
                          className="absolute top-2 right-2 bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <div className="flex gap-4">
                          <img src={img.preview} alt={img.file.name} className="w-24 h-24 object-cover rounded-md border border-border" />
                          <div className="flex-1 space-y-1 text-sm">
                            {img.metadata && Object.entries(img.metadata).map(([k, v]) => (
                              <div key={k} className="flex justify-between border-b border-border pb-1">
                                <span className="text-text-muted capitalize">{k.replace(/([A-Z])/g, ' $1').trim()}</span>
                                <span className="font-medium text-text-primary">{v as string}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className={`gap-2.5 flex-1 min-h-0 overflow-y-auto pr-1 ${images.length === 1 || toolId === 'photo-filters' ? 'flex flex-col h-full min-h-[240px]' : 'grid grid-cols-1 sm:grid-cols-2 content-start'}`}>
                    {images.map((img, idx) => (
                      <div key={idx} className={`relative group rounded-xl overflow-hidden border border-border bg-surface flex flex-col ${images.length === 1 || toolId === 'photo-filters' ? 'flex-1 min-h-[240px]' : 'aspect-[4/3]'}`}>
                        <div 
                          className="flex-1 min-h-0 relative flex flex-col bg-repeat overflow-hidden group"
                          style={{
                            backgroundImage: "url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyMCIgaGVpZ2h0PSIyMCI+CiAgPHJlY3Qgd2lkdGg9IjIwIiBoZWlnaHQ9IjIwIiBmaWxsPSIjZmZmIi8+CiAgPHJlY3Qgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiBmaWxsPSIjZjNmNGY2Ii8+CiAgPHJlY3QgeD0iMTAiIHk9IjEwIiB3aWR0aD0iMTAiIGhlaWdodD0iMTAiIGZpbGw9IiNmM2Y0ZjYiLz4KPC9zdmc+')",
                            backgroundPosition: '0 0, 10px 10px'
                          }}
                        >
                           <PanZoomImage 
                            src={toolId === 'photo-filters' ? img.preview : (img.output || img.preview)} 
                            alt={img.file.name} 
                            className={`pointer-events-none ${images.length === 1 || toolId === 'photo-filters' ? 'drop-shadow-lg rounded-md border border-border' : 'drop-shadow-sm'}`} 
                            style={{ filter: toolId === 'photo-filters' ? computedFilter : 'none', transformOrigin: 'center' }} 
                          />
                          <button 
                            onClick={() => removeImage(idx)}
                            className="absolute top-3 right-3 bg-red-500/90 text-white p-2 rounded-full opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 shadow-xl z-30"
                          >
                            <Trash2 className="w-5 h-5" />
                          </button>
                        </div>
                        <div className="bg-bg-secondary px-2.5 py-2 text-xs font-medium border-t border-border flex justify-between items-center gap-2 z-10">
                          <p className="truncate text-text-primary" title={img.file.name}>{img.file.name}</p>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {img.outputBytes !== undefined && (
                              <span className="text-[10px] font-bold text-success tabular-nums">
                                {formatFileKB(img.outputBytes)}
                              </span>
                            )}
                            {img.output && <CheckCircle2 className="w-4 h-4 text-success flex-shrink-0" />}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </main>
            </div>
          </div>
        );
      }}
    </ToolLayout>
  );
}
