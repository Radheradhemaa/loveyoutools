import { useOutletContext } from 'react-router-dom';
import { Image as ImageIcon, FileText, ArrowLeft, ShieldCheck, Zap, Smartphone } from 'lucide-react';
import { tools } from '../data/tools';
import SEO from '../components/SEO';
import type { LayoutOutletContext } from '../components/Layout';

export default function Home() {
  const { openSidebar, openSidebarCategory } = useOutletContext<LayoutOutletContext>();

  const imageCount = tools.filter((t) => t.c === 'image').length;
  const pdfCount = tools.filter((t) => t.c === 'pdf').length;
  const pageTitle = 'SonuPix – Image, PDF & QR Studio App';
  const pageDescription = `Fast, private browser-based studio with ${imageCount} Image tools (including QR Code Generator) and ${pdfCount} PDF tools. Select a tool from the menu to get started.`;

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 sm:px-6 py-10 sm:py-16">
      <SEO
        title={pageTitle}
        description={pageDescription}
        keywords="SonuPix, image tools studio, pdf tools, ai photo enhancer, qr code generator, passport photo maker, merge pdf, edit pdf"
        url="https://www.sonupix.com/"
      />

      <div className="max-w-lg w-full text-center space-y-6">
        <div className="w-16 h-16 rounded-2xl bg-white border border-border shadow-sm flex items-center justify-center mx-auto p-2">
          <img
            src="/pwa-icons/icon-512.png"
            alt="SonuPix camera logo"
            width={48}
            height={48}
            className="w-full h-full object-contain select-none"
          />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-text-primary">
            SonuPix Tools Studio
          </h1>
          <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
            Pick any tool from <strong className="text-text-primary font-semibold">Image Tools</strong> (including QR Code Generator) or <strong className="text-text-primary font-semibold">PDF Tools</strong> on the left to get started.
          </p>
        </div>

        {/* Desktop directional hint */}
        <div className="hidden lg:inline-flex items-center gap-2 text-xs font-semibold text-accent">
          <ArrowLeft className="w-4 h-4" />
          <span>{imageCount} Image Tools · {pdfCount} PDF Tools ready</span>
        </div>

        {/* Mobile trigger button + Category shortcuts */}
        <div className="space-y-3">
          <div className="lg:hidden">
            <button
              type="button"
              onClick={openSidebar}
              className="btn bp gap-2 h-11 px-5 text-sm cursor-pointer"
            >
              <ImageIcon className="w-4 h-4" />
              <span>Open Tools ({tools.length})</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 max-w-sm mx-auto">
            <button
              type="button"
              onClick={() => openSidebarCategory('image')}
              className="group flex flex-col items-center gap-2 p-4 rounded-xl bg-surface border border-border hover:border-accent/60 hover:bg-accent/5 transition-colors cursor-pointer"
            >
              <div className="w-10 h-10 rounded-lg bg-accent/10 text-accent flex items-center justify-center group-hover:scale-105 transition-transform">
                <ImageIcon className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-text-primary">Image Tools</div>
                <div className="text-xs font-medium text-text-muted">{imageCount} tools · QR included</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openSidebarCategory('pdf')}
              className="group flex flex-col items-center gap-2 p-4 rounded-xl bg-surface border border-border hover:border-amber-500/60 hover:bg-amber-500/5 transition-colors cursor-pointer"
            >
              <div className="w-10 h-10 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center group-hover:scale-105 transition-transform">
                <FileText className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-text-primary">PDF Tools</div>
                <div className="text-xs font-medium text-text-muted">{pdfCount} tools</div>
              </div>
            </button>
          </div>
        </div>

        {/* Clean plain-text metadata */}
        <div className="pt-6 border-t border-border grid grid-cols-3 gap-3 text-xs text-text-muted">
          <div className="flex flex-col items-center gap-1.5">
            <Zap className="w-4 h-4 text-accent" />
            <span className="font-medium text-text-secondary">Fast</span>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-accent" />
            <span className="font-medium text-text-secondary">Private</span>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-accent" />
            <span className="font-medium text-text-secondary">App Ready</span>
          </div>
        </div>
      </div>
    </div>
  );
}
