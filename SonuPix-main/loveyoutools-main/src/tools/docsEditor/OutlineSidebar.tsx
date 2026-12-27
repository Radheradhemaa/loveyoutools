import { useState } from 'react';
import {
  FilePlus2,
  Trash2,
  Copy,
  List,
  FolderOpen,
  Sparkles,
  CheckSquare,
  Code2,
  Quote,
  SeparatorHorizontal,
  Columns,
  Clock,
  PenTool,
  X,
} from 'lucide-react';
import { type OutlineItem } from './sanitize';
import { type SavedDocument } from './types';

interface OutlineSidebarProps {
  docs: SavedDocument[];
  activeDocId: string;
  outline: OutlineItem[];
  onSwitchDoc: (id: string) => void;
  onNewDoc: () => void;
  onDuplicateDoc: (id: string) => void;
  onDeleteDoc: (id: string) => void;
  onJumpToHeading: (index: number) => void;
  onInsertBlock: (html: string) => void;
  onOpenSignature: () => void;
  onClose: () => void;
}

export default function OutlineSidebar({
  docs,
  activeDocId,
  outline,
  onSwitchDoc,
  onNewDoc,
  onDuplicateDoc,
  onDeleteDoc,
  onJumpToHeading,
  onInsertBlock,
  onOpenSignature,
  onClose,
}: OutlineSidebarProps) {
  const [tab, setTab] = useState<'outline' | 'docs' | 'blocks'>('docs');

  const quickBlocks = [
    {
      label: 'Info Callout',
      icon: Sparkles,
      html: `<blockquote style="border-left:4px solid #2563eb;background:#eff6ff;padding:10px 14px;border-radius:0 6px 6px 0;color:#1e3a8a;margin:10px 0;"><strong>Note:</strong> Highlight important information or takeaways here.</blockquote><p><br></p>`,
    },
    {
      label: 'Warning Box',
      icon: Quote,
      html: `<blockquote style="border-left:4px solid #d97706;background:#fffbeb;padding:10px 14px;border-radius:0 6px 6px 0;color:#92400e;margin:10px 0;"><strong>Important:</strong> Double-check deadlines and requirements before submission.</blockquote><p><br></p>`,
    },
    {
      label: '2-Column Box',
      icon: Columns,
      html: `<table style="width:100%;border-collapse:collapse;margin:10px 0;"><tbody><tr><td style="width:50%;border:1px solid #e2e8f0;padding:10px;vertical-align:top;"><strong>Column 1</strong><br>Enter details here...</td><td style="width:50%;border:1px solid #e2e8f0;padding:10px;vertical-align:top;"><strong>Column 2</strong><br>Enter details here...</td></tr></tbody></table><p><br></p>`,
    },
    {
      label: 'Checklist',
      icon: CheckSquare,
      html: `<ul><li>&#9744; First task item</li><li>&#9744; Second task item</li><li>&#9744; Third task item</li></ul><p><br></p>`,
    },
    {
      label: 'Code Block',
      icon: Code2,
      html: `<pre style="background:#f8fafc;border:1px solid #cbd5e1;padding:10px 12px;border-radius:6px;font-family:'Courier New',monospace;font-size:9.5pt;">// Write or paste code here\nconsole.log("Hello, Docs Editor!");</pre><p><br></p>`,
    },
    {
      label: 'Page Break',
      icon: SeparatorHorizontal,
      html: `<hr class="doc-page-break" data-page-break="true" /><p><br></p>`,
    },
    {
      label: "Today's Date",
      icon: Clock,
      html: `<span>${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</span>`,
    },
  ];

  return (
    <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-border bg-bg-secondary/40 flex flex-col max-h-[340px] lg:max-h-[820px]">
      <div className="flex items-center justify-between px-2 py-2 border-b border-border bg-surface/80">
        <div className="flex gap-1">
          {[
            { id: 'docs', label: 'Docs', icon: FolderOpen },
            { id: 'outline', label: 'Outline', icon: List },
            { id: 'blocks', label: 'Blocks', icon: Sparkles },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors ${
                  tab === t.id ? 'bg-accent text-white' : 'text-text-secondary hover:bg-bg-secondary'
                }`}
              >
                <Icon className="w-3 h-3" /> {t.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-bg-secondary"
          aria-label="Hide sidebar"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs">
        {tab === 'docs' && (
          <>
            <button
              type="button"
              onClick={onNewDoc}
              className="w-full py-2 px-3 rounded-xl bg-accent/10 hover:bg-accent/20 text-accent font-bold flex items-center justify-center gap-1.5 border border-accent/25 transition-colors"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> New Document
            </button>
            <div className="space-y-1.5">
              {docs.map((d) => {
                const active = d.id === activeDocId;
                return (
                  <div
                    key={d.id}
                    onClick={() => onSwitchDoc(d.id)}
                    className={`group p-2.5 rounded-xl border cursor-pointer transition-colors ${
                      active
                        ? 'bg-surface border-accent shadow-xs'
                        : 'bg-surface/50 border-border hover:border-accent/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <p className={`font-bold truncate ${active ? 'text-accent' : 'text-text-primary'}`}>
                        {d.title || 'Untitled Document'}
                      </p>
                      <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDuplicateDoc(d.id);
                          }}
                          className="p-1 rounded hover:bg-bg-secondary"
                          title="Duplicate"
                          aria-label="Duplicate document"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        {docs.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteDoc(d.id);
                            }}
                            className="p-1 rounded hover:bg-red-50 hover:text-red-500"
                            title="Delete"
                            aria-label="Delete document"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[10px] text-text-muted mt-0.5">
                      {d.wordCount} words &bull; {new Date(d.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {tab === 'outline' && (
          <>
            {outline.length === 0 ? (
              <div className="text-center py-6 px-2 text-text-muted">
                Add headings (H1–H3) to build a clickable Table of Contents automatically.
              </div>
            ) : (
              <div className="space-y-1">
                {outline.map((item) => (
                  <button
                    key={`${item.index}-${item.text}`}
                    type="button"
                    onClick={() => onJumpToHeading(item.index)}
                    className="w-full text-left py-1.5 px-2 rounded-lg hover:bg-surface border border-transparent hover:border-border truncate transition-colors"
                    style={{ paddingLeft: `${Math.min(4, item.level - 1) * 12 + 8}px` }}
                    title={item.text}
                  >
                    <span className="text-[10px] font-mono text-text-muted mr-1.5">H{item.level}</span>
                    <span className={item.level === 1 ? 'font-bold text-text-primary' : 'font-medium text-text-secondary'}>
                      {item.text}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'blocks' && (
          <div className="space-y-1.5">
            {quickBlocks.map((b) => {
              const Icon = b.icon;
              return (
                <button
                  key={b.label}
                  type="button"
                  onClick={() => onInsertBlock(b.html)}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-surface border border-border hover:border-accent text-left font-semibold transition-colors"
                >
                  <Icon className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>{b.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onOpenSignature}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-surface border border-border hover:border-accent text-left font-semibold transition-colors"
            >
              <PenTool className="w-3.5 h-3.5 text-accent shrink-0" />
              <span>Draw Signature</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
