import React, { useState, useRef, useEffect } from 'react';
import { Upload, Droplet, Copy, CheckCircle2 } from 'lucide-react';
import ToolLayout from '../components/tool-system/ToolLayout';
import PreviewZoomBar from '../components/tool-system/PreviewZoomBar';

interface ProcessedImage {
  file: File;
  preview: string;
}

export default function ImageColorPicker() {
  const [images, setImages] = useState<ProcessedImage[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [color, setColor] = useState<string | null>(null);
  const [rgb, setRgb] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(1);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const handleFiles = (files: File[]) => {
    if (files.length > 0) {
      const file = files[0];
      setImages(prev => {
        prev.forEach(img => {
          if (img.preview.startsWith('blob:')) URL.revokeObjectURL(img.preview);
        });
        return [{
          file,
          preview: URL.createObjectURL(file)
        }];
      });
      setCurrentIndex(0);
      setColor(null);
      setRgb(null);
    }
  };

  const handleImageLoad = () => {
    if (imgRef.current && canvasRef.current) {
      const img = imgRef.current;
      const canvas = canvasRef.current;
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, img.width, img.height);
      }
    }
  };

  const handlePickColor = (clientX: number, clientY: number) => {
    if (!canvasRef.current || !imgRef.current) return;
    
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = imgRef.current.getBoundingClientRect();
    
    // Calculate scale between displayed size and actual image size
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;

    try {
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      const hex = `#${pixel[0].toString(16).padStart(2, '0')}${pixel[1].toString(16).padStart(2, '0')}${pixel[2].toString(16).padStart(2, '0')}`.toUpperCase();
      const rgbStr = `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`;
      setColor(hex);
      setRgb(rgbStr);
    } catch (err) {
      // Ignore cross-origin canvas errors if any
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLImageElement>) => {
    handlePickColor(e.clientX, e.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLImageElement>) => {
    if (e.touches.length > 0) {
      handlePickColor(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const currentImage = images[0];

  const faqs = [
    {
      q: "How do I pick a color from an image?",
      a: "Upload your image, then simply hover your mouse (or drag your finger on mobile) over the image. The color under your cursor will be displayed in the panel. Click the image to copy the HEX code."
    },
    {
      q: "Is my image private?",
      a: "Yes. Color extraction runs locally inside your browser and your image is never uploaded to a server."
    },
    {
      q: "What color formats are supported?",
      a: "We provide both HEX (e.g., #FF0000) and RGB (e.g., rgb(255, 0, 0)) formats. You can copy either format with a single click."
    }
  ];

  return (
    <ToolLayout
      title="Image Color Picker"
      description="Extract precise colors from any image. Hover to pick, click to copy HEX and RGB codes instantly."
      toolId="image-color-picker"
      acceptedFileTypes={['image/*']}
      multiple={false}
      faq={faqs}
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
              preview: URL.createObjectURL(f)
            }));
          });
          setCurrentIndex(0);
        }, [file]);

        if (images.length === 0) return null;

        return (
          <div className="max-w-[1200px] mx-auto w-full p-2 sm:p-3 flex flex-col gap-3 lg:h-full">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 lg:h-full lg:overflow-hidden">
              {/* Right Settings Panel (Scrollable) */}
              <aside className="lg:col-span-4 xl:col-span-3 bg-surface border border-border rounded-xl flex flex-col shadow-sm order-2 lg:order-2 lg:overflow-hidden min-h-0 h-auto lg:h-full lg:max-h-full">
                <div className="p-3 pb-8 space-y-3 overflow-y-auto custom-scrollbar flex-1 min-h-0">
                  <div className="space-y-4">
                    <h3 className="font-bold text-sm flex items-center gap-1.5 text-text-primary">
                      <Droplet className="w-4 h-4 text-accent" /> Picked Color
                    </h3>

                    {color ? (
                      <div className="space-y-3">
                        <div 
                          className="w-20 h-20 mx-auto rounded-full shadow-md border-4 border-white"
                          style={{ backgroundColor: color }}
                        ></div>
                        
                        <div className="space-y-3">
                          <button 
                            onClick={() => copyToClipboard(color)}
                            className="w-full flex items-center justify-between p-3 bg-bg-secondary rounded-lg hover:bg-border transition-colors group"
                          >
                            <span className="font-mono font-medium">{color}</span>
                            {copied ? <CheckCircle2 className="w-4 h-4 text-success" /> : <Copy className="w-4 h-4 text-text-muted group-hover:text-text-primary" />}
                          </button>
                          
                          <button 
                            onClick={() => rgb && copyToClipboard(rgb)}
                            className="w-full flex items-center justify-between p-3 bg-bg-secondary rounded-lg hover:bg-border transition-colors group"
                          >
                            <span className="font-mono font-medium">{rgb}</span>
                            {copied ? <CheckCircle2 className="w-4 h-4 text-success" /> : <Copy className="w-4 h-4 text-text-muted group-hover:text-text-primary" />}
                          </button>
                        </div>
                        <p className="text-sm text-text-muted mt-4 text-center">Hover over the image to pick a color, click the image to copy HEX.</p>
                      </div>
                    ) : (
                      <div className="py-6 text-text-muted text-center border-2 border-dashed border-border rounded-xl">
                        Hover over the image to pick a color
                      </div>
                    )}
                  </div>
                </div>
                <div className="p-4 border-t border-border/50 bg-bg-secondary/30">
                  <button onClick={onReset} className="btn bs w-full py-3">
                    Clear All
                  </button>
                </div>
              </aside>

              {/* Right Preview */}
              {/* Left Preview Area */}
              <main className="lg:col-span-8 xl:col-span-9 bg-surface border border-border rounded-xl flex flex-col shadow-sm order-1 lg:order-1 overflow-hidden min-h-[240px] lg:min-h-0 h-auto lg:h-full relative p-2 gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-bg-secondary/50 px-2 py-1 rounded-lg border border-border shrink-0">
                  <span className="text-xs font-semibold text-text-secondary truncate max-w-[200px]" title={currentImage?.file.name}>
                    {currentImage?.file.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <PreviewZoomBar zoom={previewZoom} onZoomChange={setPreviewZoom} />
                    <label className="px-2 py-1 rounded-md border border-border bg-surface hover:bg-bg-secondary text-[11px] font-semibold text-text-primary inline-flex items-center gap-1 cursor-pointer">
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
                <div className="flex-1 min-h-0 relative bg-bg-secondary/30 rounded-lg overflow-auto border border-border flex items-start justify-center p-2">
                  {currentImage && (
                    <div className="w-full flex items-start justify-center cursor-crosshair touch-none">
                      <img 
                        ref={imgRef}
                        src={currentImage.preview} 
                        alt="Preview" 
                        onLoad={handleImageLoad}
                        onMouseMove={handleMouseMove}
                        onTouchMove={handleTouchMove}
                        onTouchStart={handleTouchMove}
                        onClick={() => color && copyToClipboard(color)}
                        style={{
                          transform: `scale(${previewZoom})`,
                          transformOrigin: 'top center',
                        }}
                        className="max-w-full max-h-[65vh] object-contain shadow-sm rounded-lg transition-transform duration-150" 
                      />
                      <canvas ref={canvasRef} className="hidden" />
                    </div>
                  )}
                </div>
              </main>
            </div>
          </div>
        );
      }}
    </ToolLayout>
  );
}
