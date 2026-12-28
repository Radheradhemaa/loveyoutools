import React, { useState, useRef, useCallback, useEffect } from 'react';
import ReactCrop, { Crop, PixelCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { Download, Settings, RefreshCw, Crop as CropIcon, CheckCircle2, AlertCircle, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import ToolLayout from '../components/tool-system/ToolLayout';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';

interface ProcessedImage {
  file: File;
  preview: string;
  output: string | null;
}

export default function ImageCropper() {
  const [images, setImages] = useState<ProcessedImage[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const imgRef = useRef<HTMLImageElement>(null);
  const [crop, setCrop] = useState<Crop>({
    unit: '%',
    width: 50,
    height: 50,
    x: 25,
    y: 25
  });
  const [completedCrop, setCompletedCrop] = useState<PixelCrop | null>(null);
  const [loading, setLoading] = useState(false);
  const [aspect, setAspect] = useState<number | undefined>(undefined);
  const [zoom, setZoom] = useState(1);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const handleFiles = (files: File[]) => {
    if (files.length > 0) {
      const file = files[0];
      setImages(prev => {
        prev.forEach(img => {
          if (img.preview.startsWith('blob:')) URL.revokeObjectURL(img.preview);
        });
        return [{
          file,
          preview: URL.createObjectURL(file),
          output: null
        }];
      });
      setCurrentIndex(0);
    }
  };

  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    imgRef.current = e.currentTarget;
  };

  const generateCropDataUrl = (image: HTMLImageElement, crop: PixelCrop): string | null => {
    const canvas = document.createElement('canvas');
    const scaleX = image.naturalWidth / image.width;
    const scaleY = image.naturalHeight / image.height;
    
    const targetWidth = crop.width * scaleX;
    const targetHeight = crop.height * scaleY;
    
    if (targetWidth <= 0 || targetHeight <= 0) return null;
    
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');

    if (!ctx) return null;

    ctx.drawImage(
      image,
      crop.x * scaleX,
      crop.y * scaleY,
      crop.width * scaleX,
      crop.height * scaleY,
      0,
      0,
      targetWidth,
      targetHeight
    );

    return canvas.toDataURL('image/jpeg', 0.95);
  };

  const processCrop = useCallback(() => {
    if (!completedCrop || !imgRef.current || images.length === 0) return;
    setLoading(true);

    try {
      const dataUrl = generateCropDataUrl(imgRef.current, completedCrop);
      if (!dataUrl) {
        setLoading(false);
        return;
      }
      
      setImages(prev => {
        const updated = [...prev];
        updated[currentIndex].output = dataUrl;
        return updated;
      });
      
      const nextUncropped = images.findIndex((img, idx) => idx > currentIndex && !img.output);
      if (nextUncropped !== -1) {
        setCurrentIndex(nextUncropped);
      }
    } catch (err) {
      console.error("Error cropping image:", err);
    } finally {
      setLoading(false);
    }
  }, [completedCrop, images, currentIndex]);

  const dataURLtoBlob = (dataurl: string) => {
    const arr = dataurl.split(',');
    const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
  };

  const downloadAll = async () => {
    const finalImages = [...images];
    if (finalImages.length === 0) return;

    const target = finalImages[0];
    if (!target.output && completedCrop && imgRef.current) {
      const dataUrl = generateCropDataUrl(imgRef.current, completedCrop);
      if (dataUrl) {
        target.output = dataUrl;
        setImages(finalImages);
      }
    }

    if (!target.output) return;
    const blob = dataURLtoBlob(target.output);
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `cropped_${target.file.name}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  };

  const currentImage = images[0];
  const processedCount = currentImage?.output ? 1 : 0;

  const faqs = [
    {
      q: "How do I crop an image?",
      a: "Upload your image, drag the corners of the crop box to select the desired area, choose an aspect ratio if needed, and download your cropped image."
    },
    {
      q: "What aspect ratios are supported?",
      a: "We support common aspect ratios like 1:1 (Square), 16:9 (Landscape), 4:3, and 9:16 (Portrait). You can also use 'Freeform' to crop to any custom dimension."
    },
    {
      q: "Is my image private?",
      a: "Yes. All cropping happens locally inside your browser and your image is never uploaded to any server."
    }
  ];

  return (
    <ToolLayout
      title="Image Cropper"
      description="Crop images instantly with precision and standard aspect ratios."
      toolId="image-cropper"
      acceptedFileTypes={['image/*']}
      multiple={false}
      faq={faqs}
      onDownload={downloadAll}
    >
      {({ file, state, onComplete, onReset }) => {
        useEffect(() => {
          if (!file) {
            setImages([]);
            return;
          }
          setImages(prev => {
            if (prev.length > 0) return prev;
            const initialFiles = Array.isArray(file) ? file : [file];
            return initialFiles.map(f => ({
              file: f,
              preview: URL.createObjectURL(f),
              output: null
            }));
          });
          setCurrentIndex(0);
        }, [file]);

        if (images.length === 0) return null;

        return (
          <div className="w-full min-h-full lg:h-full flex flex-col lg:flex-row lg:overflow-hidden bg-bg-primary">
            {/* Left Preview Section */}
            <main className="flex-1 bg-[#f5f5f5] flex flex-col overflow-hidden relative min-h-[260px] lg:min-h-0">
              <div className="px-2 py-1 bg-surface border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-semibold text-text-secondary truncate max-w-[200px]" title={currentImage?.file.name}>
                  {currentImage?.file.name}
                </span>
                <div className="flex items-center gap-2">
                  <PreviewZoomBar zoom={zoom} onZoomChange={setZoom} min={0.1} max={5} step={0.25} />
                  <label className="px-2 py-1 rounded-md border border-border bg-bg-secondary hover:bg-border text-[11px] font-semibold text-text-primary inline-flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3 h-3 text-accent" /> Change
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        if (e.target.files) handleFiles(Array.from(e.target.files));
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Main Working Area */}
              <div className="flex-1 min-h-0 relative overflow-auto flex items-start justify-center p-2">
                {currentImage && (
                  <div className="w-full flex items-start justify-center min-h-0">
                    {currentImage.output ? (
                      <div 
                        className="relative flex items-start justify-center w-full transition-transform duration-200 origin-top"
                        style={{ transform: `scale(${zoom})` }}
                      >
                        <img 
                          src={currentImage.output} 
                          alt="Cropped" 
                          style={{ 
                            maxHeight: '70vh', 
                            maxWidth: '100%'
                          }}
                          className="shadow-2xl rounded-xl border border-border" 
                        />
                        <button 
                          onClick={() => {
                            setImages(prev => {
                              const updated = [...prev];
                              updated[currentIndex].output = null;
                              return updated;
                            });
                          }}
                          className="absolute top-4 right-4 btn bs px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-xl bg-surface/90 backdrop-blur-md border border-border hover:scale-105 transition-transform"
                        >
                          Recrop Image
                        </button>
                      </div>
                    ) : (
                      <div className="w-full flex items-start justify-center p-1">
                        <div 
                          className="transition-transform duration-200 origin-top flex items-start justify-center"
                          style={{ transform: `scale(${zoom})` }}
                        >
                          <ReactCrop
                            crop={crop}
                            onChange={(c) => setCrop(c)}
                            onComplete={(c) => setCompletedCrop(c)}
                            aspect={aspect}
                            className="shadow-lg rounded-sm"
                          >
                            <img 
                              ref={imgRef} 
                              src={currentImage.preview} 
                              onLoad={onLoad} 
                              alt="Crop target" 
                              style={{ 
                                maxHeight: '62vh', 
                                maxWidth: '100%'
                              }}
                              className="block w-auto h-auto" 
                            />
                          </ReactCrop>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                
                {/* Navigation Hint */}
                {!currentImage?.output && (
                  <div className="mt-2 text-[11px] font-medium text-text-muted flex items-center gap-1.5 bg-surface/90 px-3 py-1 rounded-full border border-border pointer-events-none">
                    <AlertCircle className="w-3.5 h-3.5 text-accent" /> Drag corners to adjust crop
                  </div>
                )}
              </div>
            </main>

            {/* Right Settings Panel */}
            <aside className="w-full lg:w-1/4 shrink-0 bg-surface border-t lg:border-t-0 lg:border-l border-border flex flex-col shadow-sm lg:overflow-hidden h-auto lg:h-full lg:max-h-full min-h-0">
              <div className="p-3 pb-8 space-y-3 overflow-y-auto custom-scrollbar flex-1 min-h-0">
                <div className="space-y-4">
                  <h3 className="font-black text-[10px] uppercase tracking-widest flex items-center gap-2 text-text-muted">
                    <Settings className="w-4 h-4 text-accent" /> Crop Settings
                  </h3>
                  <div className="space-y-3">
                    <label className="text-[10px] uppercase tracking-wider font-bold text-text-muted opacity-70">Aspect Ratio</label>
                    <select 
                      className="fi text-sm py-2.5 rounded-xl border-border bg-bg-secondary text-text-primary" 
                      value={aspect || ''} 
                      onChange={e => setAspect(e.target.value ? Number(e.target.value) : undefined)}
                    >
                      <option value="">Freeform</option>
                      <option value={1}>1:1 (Square)</option>
                      <option value={16/9}>16:9 (Landscape)</option>
                      <option value={4/3}>4:3</option>
                      <option value={9/16}>9:16 (Portrait)</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-4 pt-6 border-t border-border/50">
                  <div className="flex items-center justify-between">
                    <h3 className="font-black text-[10px] uppercase tracking-widest flex items-center gap-2 text-text-muted">
                      <RefreshCw className="w-4 h-4 text-accent" /> Zoom & Adjust
                    </h3>
                    <div className="flex items-center gap-2">
                      <button 
                        onClick={() => setZoom(Math.max(0.1, Number((zoom - 0.1).toFixed(2))))}
                        className="p-1.5 rounded-lg bg-bg-secondary hover:bg-border text-text-muted transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="text-[10px] font-black w-10 text-center text-text-primary">{Math.round(zoom * 100)}%</span>
                      <button 
                        onClick={() => setZoom(Math.min(5, Number((zoom + 0.1).toFixed(2))))}
                        className="p-1.5 rounded-lg bg-bg-secondary hover:bg-border text-text-muted transition-colors"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <input 
                    type="range" 
                    min="0.1" 
                    max="5" 
                    step="0.05" 
                    value={zoom} 
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="w-full accent-accent h-1.5"
                  />
                </div>

                <div className="pt-3 border-t border-border/50 flex flex-col gap-2">
                  <button
                    onClick={processCrop}
                    disabled={loading || !completedCrop?.width || !!currentImage?.output}
                    className="btn bp w-full py-2 rounded-lg gap-1.5 text-xs font-semibold"
                  >
                    {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CropIcon className="w-4 h-4" />}
                    {currentImage?.output ? 'Cropped' : 'Crop Image'}
                  </button>
                  {processedCount > 0 && (
                    <button 
                      onClick={async () => { 
                        await downloadAll(); 
                        onComplete(); 
                      }} 
                      className="btn bp w-full py-2 rounded-lg gap-1.5 text-xs font-semibold"
                    >
                      <Download className="w-4 h-4" />
                      Download Cropped
                    </button>
                  )}
                </div>
              </div>
            </aside>
          </div>
        );
      }}
    </ToolLayout>
  );
}
