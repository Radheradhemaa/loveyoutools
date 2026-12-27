/**
 * Rule-based Smart Suggestion Engine for Smart File Assistant.
 * Inspects verified file formats, dimensions, transparency, page count, encryption,
 * file size, and multi-file batch homogeneity to rank genuinely useful operations.
 * Zero fake AI claims or impossible conversions.
 */

import {
  SMART_ACTION_REGISTRY,
  type SmartActionEntry,
} from '../data/smartToolRegistry';
import type { DetectedFile, FileCategory } from './fileDetection';

export interface RankedAction extends SmartActionEntry {
  score: number;
  reason?: string;
}

export interface BatchSummary {
  count: number;
  categories: FileCategory[];
  homogeneousCategory: FileCategory | null;
  totalSizeBytes: number;
  description: string;
}

export interface SuggestionGroups {
  recommended: RankedAction[];
  convert: RankedAction[];
  edit: RankedAction[];
  optimize: RankedAction[];
  create: RankedAction[];
  more: RankedAction[];
  batchSummary: BatchSummary | null;
  totalMatches: number;
}

export type SuggestionTab = 'all' | 'recommended' | 'convert' | 'edit' | 'optimize' | 'create' | 'more';

function buildBatchSummary(files: DetectedFile[]): BatchSummary | null {
  if (files.length <= 1) return null;
  const catSet = new Set<FileCategory>(files.map((f) => f.category));
  const categories = Array.from(catSet);
  const homogeneousCategory = categories.length === 1 ? categories[0] : null;
  const totalSizeBytes = files.reduce((acc, f) => acc + f.size, 0);

  let description = `${files.length} mixed files selected`;
  if (homogeneousCategory === 'image') {
    description = `${files.length} images selected — ideal for PDF conversion, batch compression, resize, or print sheets`;
  } else if (homogeneousCategory === 'pdf') {
    description = `${files.length} PDF documents selected — ready to merge, compare, or archive`;
  } else if (homogeneousCategory === 'audio') {
    description = `${files.length} audio tracks selected — ready to merge into one WAV or package as ZIP`;
  } else if (homogeneousCategory === 'video') {
    description = `${files.length} video files selected — ready to package or inspect individually`;
  } else if (homogeneousCategory === 'data') {
    description = `${files.length} data files selected — ready to package or process one by one`;
  } else if (homogeneousCategory === 'document') {
    description = `${files.length} documents selected — ready to archive or open individually`;
  }

  return {
    count: files.length,
    categories,
    homogeneousCategory,
    totalSizeBytes,
    description,
  };
}

function getReasonAndBoost(
  action: SmartActionEntry,
  files: DetectedFile[],
  primary: DetectedFile
): { boost: number; reason?: string } {
  let boost = 0;
  let reason: string | undefined;
  const meta = primary.metadata || {};
  const isMulti = files.length > 1;
  const allSameCat = isMulti && files.every((f) => f.category === primary.category);
  const mb = primary.size / (1024 * 1024);

  // Image smart rules
  if (primary.category === 'image') {
    if (isMulti && allSameCat && action.id === 'img-to-pdf') {
      boost += 40;
      reason = `Combine all ${files.length} images into one PDF`;
    }
    if (isMulti && allSameCat && action.id === 'img-inline-compress') {
      boost += 30;
      reason = `Batch compress ${files.length} images`;
    }
    if (isMulti && allSameCat && action.id === 'img-a4-sheet') {
      boost += 26;
      reason = `Arrange ${files.length} photos onto A4 sheets`;
    }
    if (mb >= 1.0 && action.id === 'img-inline-compress') {
      boost += 24;
      reason = `Large image (${mb.toFixed(1)} MB) — reduce size cleanly`;
    }
    if (primary.format === 'svg' && action.id === 'img-svg-to-png') {
      boost += 35;
      reason = 'Vector SVG ready for high-resolution PNG export';
    }
    if (primary.format === 'png' && meta.hasTransparency && action.id === 'img-convert-webp') {
      boost += 18;
      reason = 'Transparent PNG — WebP keeps alpha at smaller size';
    }
    if (
      meta.width &&
      meta.height &&
      meta.height > meta.width &&
      meta.width >= 300 &&
      action.id === 'img-passport-photo'
    ) {
      boost += 18;
      reason = 'Portrait framing detected';
    }
    if (
      meta.width &&
      meta.height &&
      (meta.width > 2400 || meta.height > 2400) &&
      action.id === 'img-inline-resize'
    ) {
      boost += 18;
      reason = `High resolution (${meta.width}×${meta.height})`;
    }
    if (primary.format === 'jpg' && action.id === 'img-remove-bg') {
      boost += 10;
    }
  }

  // PDF smart rules
  if (primary.category === 'pdf') {
    if (isMulti && allSameCat && action.id === 'pdf-inline-merge') {
      boost += 50;
      reason = `Combine ${files.length} PDFs into one file`;
    }
    if (isMulti && files.length === 2 && allSameCat && action.id === 'pdf-compare') {
      boost += 22;
      reason = 'Two PDFs ready for side-by-side comparison';
    }
    if (mb >= 2.0 && action.id === 'pdf-compress') {
      boost += 28;
      reason = `Large PDF (${mb.toFixed(1)} MB) — ideal to compress`;
    }
    if (meta.pageCount && meta.pageCount > 1 && action.id === 'pdf-inline-split') {
      boost += 18;
      reason = `${meta.pageCount} pages detected — extract only what you need`;
    }
    if (meta.pageCount && meta.pageCount >= 4 && action.id === 'pdf-print-layout') {
      boost += 10;
      reason = `${meta.pageCount} pages — fit multiple pages per sheet`;
    }
    if (meta.hasText === true && action.id === 'pdf-to-word') {
      boost += 20;
      reason = 'Text layer detected — clean Word export';
    }
    if (meta.hasText === false && action.id === 'pdf-inline-to-jpg') {
      boost += 16;
      reason = 'Scanned/image-based PDF detected';
    }
    if (meta.isEncrypted) {
      if (action.id === 'pdf-password' || action.id === 'pdf-compress' || action.id === 'pdf-inline-split') {
        boost -= 40;
      }
      if (action.id === 'pdf-reader') {
        boost += 25;
        reason = 'Password-protected PDF — open reader to unlock';
      }
    }
  }

  // Audio smart rules
  if (primary.category === 'audio') {
    if (isMulti && allSameCat && action.id === 'audio-inline-merge') {
      boost += 40;
      reason = `Merge ${files.length} audio tracks into one WAV`;
    }
    if (meta.durationSec && meta.durationSec > 10 && action.id === 'audio-inline-trim') {
      boost += 15;
      reason = 'Select an exact start and end timestamp';
    }
  }

  // Video smart rules
  if (primary.category === 'video') {
    if (action.id === 'video-inline-thumb') {
      boost += 18;
      reason = 'Grab a high-resolution frame from any timestamp';
    }
  }

  // Data smart rules
  if (primary.format === 'json' && action.id === 'json-inline-format') {
    boost += 20;
    reason = 'Validate syntax and prettify indentation';
  }
  if (primary.format === 'csv' && meta.rowCount && meta.rowCount > 1 && action.id === 'csv-inline-to-json') {
    boost += 15;
    reason = `${meta.rowCount} rows detected`;
  }

  // Archive smart rules
  if (primary.format === 'zip' && action.id === 'zip-inline-extract') {
    boost += 25;
    reason = meta.archiveEntryCount
      ? `${meta.archiveEntryCount} archive entries inspected locally`
      : 'Inspect and safely extract entries';
  }

  // Document smart rules
  if ((primary.format === 'docx' || primary.format === 'doc') && action.id === 'docx-to-pdf') {
    boost += 28;
    reason = 'Preserve layout as a shareable PDF';
  }

  return { boost, reason };
}

export function getSuggestionsForFiles(
  selectedFiles: DetectedFile[],
  searchQuery = ''
): SuggestionGroups {
  const empty: SuggestionGroups = {
    recommended: [],
    convert: [],
    edit: [],
    optimize: [],
    create: [],
    more: [],
    batchSummary: null,
    totalMatches: 0,
  };

  if (selectedFiles.length === 0) return empty;

  const validFiles = selectedFiles.filter((f) => f.supported && f.format !== 'unknown');
  if (validFiles.length === 0) return empty;

  const primary = validFiles[0];
  const isMulti = validFiles.length > 1;
  const query = searchQuery.trim().toLowerCase();
  const batchSummary = buildBatchSummary(validFiles);

  const matched: RankedAction[] = [];

  for (const action of SMART_ACTION_REGISTRY) {
    // Enforce minimum file count for batch-only actions (e.g., merge PDF, merge audio, create ZIP)
    if (action.minFiles && validFiles.length < action.minFiles) {
      continue;
    }

    // For single file: must match detected format
    // For multiple files:
    //   - if action supports multiple, match either ALL files (for merge/batch) or at least primary when homogeneous
    //   - if action is single-only, allow it only if user has 1 file (avoids confusing mixed actions)
    if (isMulti) {
      if (!action.supportsMultiple) continue;
      if (action.id === 'any-inline-zip') {
        // ZIP accepts any supported files
      } else {
        const allMatch = validFiles.every((f) => action.formats.includes(f.format));
        if (!allMatch) continue;
      }
    } else {
      if (!action.formats.includes(primary.format)) continue;
    }

    // Live search query filter
    if (query) {
      const haystack = `${action.label} ${action.description} ${action.keywords.join(' ')} ${action.section}`.toLowerCase();
      if (!haystack.includes(query)) continue;
    }

    const { boost, reason } = getReasonAndBoost(action, validFiles, primary);
    matched.push({
      ...action,
      score: action.baseScore + boost,
      reason,
    });
  }

  matched.sort((a, b) => b.score - a.score);

  const recommended = matched
    .filter((a) => a.section !== 'more' && a.score >= 70)
    .slice(0, 4);

  const convert = matched.filter((a) => a.section === 'convert');
  const edit = matched.filter((a) => a.section === 'edit');
  const optimize = matched.filter((a) => a.section === 'optimize');
  const create = matched.filter((a) => a.section === 'create');
  const more = matched.filter((a) => a.section === 'more');

  return {
    recommended,
    convert,
    edit,
    optimize,
    create,
    more,
    batchSummary,
    totalMatches: matched.length,
  };
}
