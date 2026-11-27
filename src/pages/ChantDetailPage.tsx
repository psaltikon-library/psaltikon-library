import { CSSProperties, forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Chant } from '../types';
import { Document, Page, pdfjs } from 'react-pdf';
import { supabase } from '../lib/supabase';
import { isChantSaved, saveChant, unsaveChant } from '../utils/savedChants';
import { resolveChantWithDevFallback } from '../utils/chantFallback';
import { isChantPublic, isAdminViewer } from '../utils/chantVisibility';
import { recordChantView } from '../utils/analytics';
import UploadChantModal from '../components/UploadChantModal';
import ChantCard from '../components/ChantCard';
import { relatedChants } from '../utils/relatedChants';
import { ChantPdfRow, loadChantPdfs } from '../utils/chantPdfs';
import { stampHeaderFooter } from '../utils/pdfStamp';
import { downloadBytes } from '../utils/pdfBooklet';
import { TONE_COLORS, TONE_NAMES, toneNumber } from '../utils/tones';
import { neumeForTone } from '../utils/toneNeumes';
import { CHURCH_BOOKS, UNSORTED, levelsForPath } from '../utils/churchBooks';

import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';

// IMPORTANT: configure the PDF.js worker for Vite
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();


function guessFileNameFromUrl(url: string): string {
  try {
    const u = new URL(url, window.location.href);
    const last = u.pathname.split('/').filter(Boolean).pop() || 'document.pdf';
    return last.toLowerCase().endsWith('.pdf') ? last : `${last}.pdf`;
  } catch {
    const last = url.split('/').filter(Boolean).pop() || 'document.pdf';
    return last.toLowerCase().endsWith('.pdf') ? last : `${last}.pdf`;
  }
}

async function downloadUrlAsFile(url: string, filename: string) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.rel = 'noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();

  // give the browser a moment before revoking
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

export async function downloadPdf(file: string | File, downloadName?: string) {
  // Case 1: user uploaded a File
  if (file instanceof File) {
    const blobUrl = URL.createObjectURL(file);

    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = file.name || 'document.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    return;
  }

  // Case 2: file is a URL (local public/ file or remote)
  const filename = downloadName || guessFileNameFromUrl(file);
  await downloadUrlAsFile(file, filename);
}

function resolveChantPdfPath(chant: Chant | null): string {
  const anyChant = chant as any;
  if (!anyChant) return '';

  const direct =
    anyChant.pdfUrl ||
    anyChant.pdfURL ||
    anyChant.pdfPath ||
    anyChant.pdf_path ||
    anyChant.pdf ||
    anyChant.pdfFile ||
    anyChant.pdf_file ||
    anyChant.fileUrl ||
    anyChant.fileURL ||
    anyChant.filePath ||
    anyChant.scorePdf ||
    anyChant.scorePDF ||
    anyChant.sheetPdf ||
    anyChant.sheetPDF ||
    anyChant.musicPdf ||
    anyChant.musicPDF;

  const nested =
    anyChant.assets?.pdf ||
    anyChant.assets?.pdfUrl ||
    anyChant.assets?.pdfURL ||
    anyChant.files?.pdf ||
    anyChant.files?.pdfUrl ||
    anyChant.files?.pdfURL ||
    anyChant.document?.pdf ||
    anyChant.document?.pdfUrl ||
    anyChant.document?.pdfURL ||
    anyChant.file?.pdf ||
    anyChant.file?.url ||
    anyChant.file?.path;

  const fromArray = Array.isArray(anyChant.files)
    ? (anyChant.files.find((f: any) => {
        const url = f?.url || f?.path || f?.href;
        const name = f?.name || f?.filename;
        return (
          (typeof url === 'string' && url.toLowerCase().includes('.pdf')) ||
          (typeof name === 'string' && name.toLowerCase().endsWith('.pdf'))
        );
      })?.url ||
        anyChant.files.find((f: any) => {
          const url = f?.url || f?.path || f?.href;
          const name = f?.name || f?.filename;
          return (
            (typeof url === 'string' && url.toLowerCase().includes('.pdf')) ||
            (typeof name === 'string' && name.toLowerCase().endsWith('.pdf'))
          );
        })?.path ||
        anyChant.files.find((f: any) => {
          const url = f?.url || f?.path || f?.href;
          const name = f?.name || f?.filename;
          return (
            (typeof url === 'string' && url.toLowerCase().includes('.pdf')) ||
            (typeof name === 'string' && name.toLowerCase().endsWith('.pdf'))
          );
        })?.href)
    : undefined;

  const candidate = direct || nested || fromArray || '';
  return typeof candidate === 'string' ? candidate.trim() : '';
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 2.5;

const icon = (d: string, size = 16, strokeWidth = 1.8) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: d }}
  />
);

const ICONS = {
  back: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  star: '<polygon points="12 3 14.9 9 21.5 9.8 16.6 14.3 17.9 21 12 17.7 6.1 21 7.4 14.3 2.5 9.8 9.1 9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  tick: '<polyline points="4 12 10 18 20 6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  prev: '<path d="m15 18-6-6 6-6"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  full: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  exitFull: '<path d="M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5"/>',
};

/**
 * Several versions of one chant usually share a title and differ after the
 * last " - " (the composer, or "Phonetics"). Show only what differs.
 */
function versionLabels(labels: string[]): string[] {
  if (labels.length < 2 || !labels.every((label) => label.includes(' - '))) return labels;
  const split = labels.map((label) => {
    const at = label.lastIndexOf(' - ');
    return [label.slice(0, at), label.slice(at + 3)];
  });
  return split.every(([prefix]) => prefix === split[0][0]) ? split.map(([, rest]) => rest) : labels;
}

function ViewerTools({
  fileName,
  page,
  numPages,
  scale,
  isFullscreen,
  openUrl,
  onPage,
  onScale,
  onFullscreen,
}: {
  fileName: string;
  page: number;
  numPages: number;
  scale: number;
  isFullscreen: boolean;
  openUrl?: string;
  onPage: (page: number) => void;
  /** Takes an updater, so quick repeated clicks each count. */
  onScale: (update: (scale: number) => number) => void;
  onFullscreen: () => void;
}) {
  const [draft, setDraft] = useState(String(page));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(String(page));
  }, [page, editing]);

  const commit = () => {
    setEditing(false);
    const target = parseInt(draft, 10);
    if (Number.isFinite(target)) onPage(target);
    else setDraft(String(page));
  };

  const zoom = (delta: number) =>
    onScale((current) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, +(current + delta).toFixed(2))));

  return (
    <div className="chant-viewer__tools">
      <span className="chant-viewer__name">{fileName}</span>

      <span className="chant-viewer__group">
        <button
          type="button"
          className="chant-viewer__icon"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
          title="Previous page"
        >
          {icon(ICONS.prev, 18)}
        </button>
        <input
          className="chant-viewer__page"
          inputMode="numeric"
          aria-label="Page"
          value={draft}
          onFocus={() => setEditing(true)}
          onChange={(event) => setDraft(event.target.value.replace(/\D/g, ''))}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        <span className="chant-viewer__of">of {numPages || '–'}</span>
        <button
          type="button"
          className="chant-viewer__icon"
          onClick={() => onPage(page + 1)}
          disabled={!numPages || page >= numPages}
          aria-label="Next page"
          title="Next page"
        >
          {icon(ICONS.next, 18)}
        </button>
      </span>

      <span className="chant-viewer__group chant-viewer__group--end">
        <button
          type="button"
          className="chant-viewer__icon"
          onClick={() => zoom(-0.1)}
          disabled={scale <= MIN_SCALE}
          aria-label="Zoom out"
          title="Zoom out"
        >
          {icon(ICONS.minus)}
        </button>
        <span className="chant-viewer__zoom">{Math.round(scale * 100)}%</span>
        <button
          type="button"
          className="chant-viewer__icon"
          onClick={() => zoom(0.1)}
          disabled={scale >= MAX_SCALE}
          aria-label="Zoom in"
          title="Zoom in"
        >
          {icon(ICONS.plus)}
        </button>
        <button
          type="button"
          className="chant-viewer__icon chant-viewer__wide-only"
          onClick={() => onScale(() => 1)}
          aria-label="Fit to width"
          title="Fit to width"
        >
          {icon(ICONS.fit)}
        </button>
        <span className="chant-viewer__sep chant-viewer__wide-only" aria-hidden="true" />
        {openUrl && (
          <a
            className="chant-viewer__icon chant-viewer__wide-only"
            href={openUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Open in a new tab"
            title="Open in a new tab"
          >
            {icon(ICONS.open)}
          </a>
        )}
        <button
          type="button"
          className="chant-viewer__icon"
          onClick={onFullscreen}
          aria-label={isFullscreen ? 'Leave full screen' : 'Full screen'}
          title={isFullscreen ? 'Leave full screen' : 'Full screen'}
        >
          {icon(isFullscreen ? ICONS.exitFull : ICONS.full)}
        </button>
      </span>
    </div>
  );
}

type PdfDocumentRendererHandle = {
  scrollToPage: (page: number) => void;
};

const PdfDocumentRenderer = forwardRef(function PdfDocumentRenderer(
  {
    file,
    fileKey,
    scale,
    onLoaded,
    onError,
    onVisiblePageChange,
  }: {
    file: string | File | { data: Uint8Array };
    fileKey: string;
    scale: number;
    onLoaded: (numPages: number) => void;
    onError: (message: string) => void;
    onVisiblePageChange: (page: number) => void;
  },
  ref: React.ForwardedRef<PdfDocumentRendererHandle>
) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const [wrapWidth, setWrapWidth] = useState<number>(0);
  const [numPages, setNumPages] = useState<number>(0);

  const pageWrapRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    if (!scrollRef.current) return;

    const el = scrollRef.current;

    const setNow = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 0) setWrapWidth(w);
    };

    // IMPORTANT: set initial width immediately
    setNow();

    const ro = new ResizeObserver(() => setNow());
    ro.observe(el);

    window.addEventListener('resize', setNow);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', setNow);
    };
  }, []);

  // 100% means the page fits the well (less its 24px padding each side), capped so
  // a wide screen does not blow the page up. Always a concrete width for react-pdf.
  // The well's padding is 24px a side, 12px on a phone-sized well (see .chant-viewer__sheets).
  const availableWidth = Math.max(0, wrapWidth - (wrapWidth < 560 ? 24 : 48));
  const baseWidth = availableWidth > 0 ? Math.min(availableWidth, 900) : 900;
  const pageWidth = Math.floor(baseWidth * scale);

  function internalScrollToPage(target: number) {
    const t = Math.max(1, Math.min(numPages || 1, target));
    const el = pageWrapRefs.current[t - 1];
    const root = scrollRef.current;
    if (!el) return;

    // Scroll only inside the PDF container (root), not the whole window.
    if (root) {
      const rootRect = root.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const top = elRect.top - rootRect.top + root.scrollTop;

      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      root.scrollTo({ top: Math.max(0, top - 16), behavior: reduce ? 'auto' : 'smooth' });
      return;
    }

    // If there is no scroll root, do nothing (avoid scrolling the whole page)
    return;
  }

  useImperativeHandle(ref, () => ({
    scrollToPage: internalScrollToPage,
  }));

  // Track the most visible page while scrolling: the current page is the one
  // under the container's vertical center. Plain scroll events (rAF-throttled)
  // never fight the user's scroll position, so scrolling stays fluid.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    if (!numPages) return;

    let raf = 0;

    const pickVisiblePage = () => {
      const rootRect = root.getBoundingClientRect();
      const centerY = rootRect.top + rootRect.height / 2;

      let best = 1;
      let bestDist = Infinity;
      pageWrapRefs.current.forEach((el, i) => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        const dist =
          centerY < r.top ? r.top - centerY : centerY > r.bottom ? centerY - r.bottom : 0;
        if (dist < bestDist) {
          bestDist = dist;
          best = i + 1;
        }
      });
      onVisiblePageChange(best);
    };

    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(pickVisiblePage);
    };

    root.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      root.removeEventListener('scroll', onScroll);
    };
  }, [numPages, onVisiblePageChange]);

  return (
    <div className="chant-viewer__well" ref={scrollRef}>
      <Document
        key={fileKey}
        file={file}
        onLoadSuccess={({ numPages: loaded }) => {
          setNumPages(loaded);
          onLoaded(loaded);
        }}
        onLoadError={(e) => onError((e as any)?.message ?? 'Failed to load PDF')}
        loading={<p className="chant-viewer__message">Loading the score&hellip;</p>}
        error={<p className="chant-viewer__message">The score could not be shown.</p>}
        noData={<p className="chant-viewer__message">No score selected.</p>}
      >
        <div className="chant-viewer__sheets" ref={wrapRef}>
            {Array.from({ length: numPages || 0 }, (_, i) => {
              const p = i + 1;
              return (
                <div
                  key={`${p}-${pageWidth}`}
                  className="chant-viewer__sheet"
                  data-page-number={p}
                  ref={(el) => {
                    pageWrapRefs.current[i] = el;
                  }}
                >
                  <Page
                    key={`${p}-${pageWidth}`}
                    pageNumber={p}
                    width={pageWidth}
                    renderTextLayer={true}
                    renderAnnotationLayer={true}
                    loading={<div className="chant-viewer__sheet-loading" style={{ width: pageWidth }} />}
                  />
                </div>
              );
            })}
        </div>
      </Document>
    </div>
  );
});

interface ChantDetailPageProps {
  chantId: string | null;
  onBack: () => void;
  /** Name of the page onBack returns to. */
  backLabel?: string;
  onNavigate?: (page: import('../types').Page) => void;
  onViewChant?: (chantId: string) => void;
  bookletChantIds?: string[];
  onToggleBookletChant?: (chant: Chant) => void;
}

const ChantDetailPage = ({
  chantId,
  onBack,
  backLabel = 'Library',
  onNavigate,
  onViewChant,
  bookletChantIds = [],
  onToggleBookletChant,
}: ChantDetailPageProps) => {
  const [chant, setChant] = useState<Chant | null>(null);
  const [chantPool, setChantPool] = useState<Chant[]>([]);
  const [isLoadingChant, setIsLoadingChant] = useState(true);
  const [chantError, setChantError] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  useEffect(() => {
    setIsAdmin(localStorage.getItem('psaltikon_admin_authed') === 'true');
  }, []);

  useEffect(() => {
    let active = true;
    void supabase
      .from('chants')
      .select('*')
      .then(({ data }) => {
        if (active && data) setChantPool(data as Chant[]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const loadChant = async () => {
      if (!chantId) {
        setChant(null);
        setChantError('No chant was selected.');
        setIsLoadingChant(false);
        return;
      }

      setIsLoadingChant(true);
      setChantError('');

      const { data, error } = await supabase
        .from('chants')
        .select('*')
        .eq('id', chantId)
        .maybeSingle();

      if (error) {
        const fallbackChant = resolveChantWithDevFallback(null, chantId);

        if (fallbackChant) {
          setChant(fallbackChant);
          setIsLoadingChant(false);
          return;
        }

        setChant(null);
        setChantError(error.message || 'Failed to load chant.');
        setIsLoadingChant(false);
        return;
      }

      if (!data) {
        const fallbackChant = resolveChantWithDevFallback(null, chantId);

        if (fallbackChant) {
          setChant(fallbackChant);
          setIsLoadingChant(false);
          return;
        }

        setChant(null);
        setChantError('The requested chant could not be found.');
        setIsLoadingChant(false);
        return;
      }

      const loadedChant = resolveChantWithDevFallback([data as Chant], chantId);

      // Only approved chants are public, so even a direct link to a pending or
      // hidden chant reads as missing for everyone but an admin.
      if (!isChantPublic(loadedChant) && !isAdminViewer()) {
        setChant(null);
        setChantError('The requested chant could not be found.');
        setIsLoadingChant(false);
        return;
      }

      setChant(loadedChant);
      setIsLoadingChant(false);

      void recordChantView(chantId);

      // Check if chant is saved
      try {
        const saved = await isChantSaved(chantId);
        setIsSaved(saved);
      } catch (error) {
        setIsSaved(false);
      }
    };

    void loadChant();
  }, [chantId]);

  const handleSaveChant = async () => {
    setIsSaving(true);

    try {
      if (isSaved) {
        await unsaveChant(chantId || '');
        setIsSaved(false);
      } else {
        await saveChant(chantId || '');
        setIsSaved(true);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save chant.';
      alert(message);
    } finally {
      setIsSaving(false);
    }
  };

  const chantTitle = chant?.title || 'Chant';
  const hasChant = !!chant;

  const primaryPdfPath = resolveChantPdfPath(chant);

  // A chant can have several PDFs. Fall back to the chant's own pdf_path when
  // the chant_pdfs table is unavailable or has no rows for this chant.
  const [chantPdfs, setChantPdfs] = useState<ChantPdfRow[]>([]);
  const [selectedPdfIndex, setSelectedPdfIndex] = useState(0);

  useEffect(() => {
    if (!chantId) {
      setChantPdfs([]);
      return;
    }

    let isActive = true;
    setSelectedPdfIndex(0);

    const load = async () => {
      try {
        const rows = await loadChantPdfs(chantId);
        if (isActive) setChantPdfs(rows);
      } catch {
        if (isActive) setChantPdfs([]);
      }
    };

    void load();

    return () => {
      isActive = false;
    };
  }, [chantId]);

  const pdfEntries: Array<{ path: string; label: string }> =
    chantPdfs.length > 0
      ? chantPdfs.map((row, index) => ({
          path: row.pdf_path,
          // Backfilled rows have no label, and their storage filename carries a
          // UUID prefix — fall back to the chant title rather than showing that.
          label:
            row.label ||
            (chantPdfs.length === 1 ? `${chantTitle}.pdf` : `${chantTitle} — PDF ${index + 1}`),
        }))
      : primaryPdfPath
        ? [{ path: primaryPdfPath, label: `${chantTitle}.pdf` }]
        : [];

  const activeEntry = pdfEntries[selectedPdfIndex] || pdfEntries[0] || null;
  const pdfPath = activeEntry?.path || '';

  const [pdfSource, setPdfSource] = useState('');

  useEffect(() => {
    let isActive = true;

    const resolvePdfSource = async () => {
      if (!pdfPath) {
        if (isActive) setPdfSource('');
        return;
      }

      if (
        /^https?:\/\//i.test(pdfPath) ||
        pdfPath.startsWith('blob:') ||
        pdfPath.startsWith('data:')
      ) {
        if (isActive) setPdfSource(pdfPath);
        return;
      }

      if (pdfPath.startsWith('/')) {
        if (isActive) {
          setPdfSource(`${import.meta.env.BASE_URL}${pdfPath.replace(/^\//, '')}`);
        }
        return;
      }

      if (pdfPath.toLowerCase().includes('.pdf')) {
        const { data } = supabase.storage.from('chant-pdfs').getPublicUrl(pdfPath);
        if (isActive) {
          setPdfSource(data?.publicUrl || '');
        }
        return;
      }

      if (isActive) setPdfSource('');
    };

    void resolvePdfSource();

    return () => {
      isActive = false;
    };
  }, [pdfPath]);

  const hasPdf = !!pdfSource;

  // Stamp a header (book/service + title) and footer (source credit + Orthodox
  // Heritage copyright/contact) onto the active PDF, then show and download that
  // stamped copy. Falls back to the raw URL if fetching/stamping fails.
  const [pdfData, setPdfData] = useState<Uint8Array | null>(null);
  const [pdfStampFailed, setPdfStampFailed] = useState(false);

  useEffect(() => {
    let isActive = true;
    setPdfData(null);
    setPdfStampFailed(false);

    if (!pdfSource || !chant) return;

    (async () => {
      try {
        const res = await fetch(pdfSource);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const stamped = await stampHeaderFooter(buf, chant);
        if (isActive) setPdfData(stamped);
      } catch {
        // Couldn't fetch/stamp (e.g. blocked request) — show the original PDF.
        if (isActive) setPdfStampFailed(true);
      }
    })();

    return () => {
      isActive = false;
    };
  }, [pdfSource, chant]);

  // Hand react-pdf a fresh copy so it can transfer the buffer to its worker
  // without neutering the bytes we keep for the download button.
  const documentFile = useMemo<string | { data: Uint8Array } | null>(() => {
    if (pdfData) return { data: pdfData.slice() };
    if (pdfStampFailed && pdfSource) return pdfSource;
    return null;
  }, [pdfData, pdfStampFailed, pdfSource]);

  // "Open" launches a new tab, which needs a URL rather than raw bytes — build
  // one from the stamped copy so the header/footer still show there. Falls
  // back to the original file's URL only if stamping failed.
  const [pdfOpenUrl, setPdfOpenUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!pdfData) {
      setPdfOpenUrl(null);
      return;
    }
    const blob = new Blob([pdfData.slice() as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    setPdfOpenUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pdfData]);

  const downloadActivePdf = async () => {
    const name = `${chantTitle}.pdf`;
    if (pdfData) {
      downloadBytes(pdfData, name);
      return;
    }
    await downloadPdf(pdfSource, name);
  };

  // PDF viewer state (so toolbar can live in the viewer header)
  const [pdfNumPages, setPdfNumPages] = useState<number>(0);
  const [pdfPage, setPdfPage] = useState<number>(1);
  const [pdfScale, setPdfScale] = useState<number>(1.0);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfDownloading, setPdfDownloading] = useState(false);

  const pdfFileKey = pdfSource || 'no-pdf';

  const pdfRendererRef = useRef<PdfDocumentRendererHandle | null>(null);
  const pdfNavLockRef = useRef(false);

  // Save state
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [detailsOpen, setDetailsOpen] = useState(false);
  const viewerRef = useRef<HTMLElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const sync = () => setIsFullscreen(document.fullscreenElement === viewerRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void viewerRef.current?.requestFullscreen?.();
  };

  function goToPdfPage(target: number) {
    const t = Math.max(1, Math.min(pdfNumPages || 1, target));
    pdfNavLockRef.current = true;
    setPdfPage(t);
    pdfRendererRef.current?.scrollToPage(t);

    // release the lock shortly after the programmatic scroll begins
    window.setTimeout(() => {
      pdfNavLockRef.current = false;
    }, 350);
  }


  function handlePdfLoaded(loadedPages: number) {
    setPdfNumPages(loadedPages);
    setPdfPage(1);
    setPdfError(null);
  }

  function handlePdfDocError(message: string) {
    setPdfError(message);
  }

  const handleDownloadPdf = async () => {
    if (!hasPdf) {
      alert('No PDF is linked to this chant yet.');
      return;
    }
    try {
      setPdfDownloading(true);
      setPdfError(null);
      await downloadActivePdf();
    } catch (e: any) {
      alert(e?.message ?? 'Failed to download PDF');
      setPdfError(e?.message ?? 'Failed to download PDF');
    } finally {
      setPdfDownloading(false);
    }
  };

  const related = useMemo(
    () => (chant ? relatedChants(chant, chantPool) : []),
    [chant, chantPool]
  );

  const backLink = (
    <button type="button" className="chant-page__back" onClick={onBack}>
      {icon(ICONS.back)}
      Back to {backLabel}
    </button>
  );

  if (!isLoadingChant && !hasChant) {
    return (
      <div className="chant-page">
        <div className="chant-page__state">
          <h1>This chant could not be found</h1>
          <p>
            {chantError && chantError !== 'The requested chant could not be found.'
              ? chantError
              : 'It may have been removed, or the link is incomplete.'}
          </p>
          {backLink}
        </div>
      </div>
    );
  }

  const tone = toneNumber(chant?.tone);
  const neume = neumeForTone(chant?.tone);
  const toneVariant = chant?.tone?.match(/\(([^)]+)\)/)?.[1]?.trim();
  const toneStyle = {
    '--tone': tone ? TONE_COLORS[tone - 1] : '#7E796F',
    '--n': neume ? `url(${neume})` : undefined,
  } as CSSProperties;

  // Where the Services directory files this chant, e.g. "Menaion / November / November 15".
  const filedIn = (() => {
    const book = chant?.book?.trim() || '';
    if (!chant || !(CHURCH_BOOKS as readonly string[]).includes(book)) return '';
    const path: string[] = [];
    for (;;) {
      const level = levelsForPath(book, path)[path.length];
      if (!level) break;
      const value = level.valueOf(chant);
      if (value === UNSORTED) break;
      path.push(value);
    }
    const shown = path.map((value, depth) =>
      book === 'Menaion' && depth === 1 && /^\d+$/.test(value) ? `${path[0]} ${value}` : value
    );
    return [book, ...shown].join(' / ');
  })();

  const facts = chant
    ? [
        ['Part', chant.part],
        ['Service', chant.service],
        ['Feast', chant.feast && chant.feast !== 'Menaion' ? chant.feast : ''],
        ['Language', chant.language],
        ['Composer', chant.composer],
        ['Filed in Services', filedIn],
      ].filter(([, value]) => typeof value === 'string' && value.trim())
    : [];

  const inBooklet = !!chant && bookletChantIds.includes(chant.id);
  const labels = versionLabels(pdfEntries.map((entry) => entry.label));

  return (
    <div className="chant-page" style={toneStyle} data-tone={tone ?? 'none'}>
      <header className="chant-page__head">
        {backLink}

        <div className="chant-page__titleline">
          {isLoadingChant || !chant ? (
            <>
              <span className="chant-page__skeleton" style={{ width: 52, height: 52 }} />
              <span className="chant-page__skeleton" style={{ width: '55%', height: 44 }} />
            </>
          ) : (
            <>
              <span className="chant-page__tone" aria-hidden="true">
                {neume && <i />}
              </span>
              <div className="chant-page__titletext">
                {tone ? (
                  <p className="chant-page__rubric">
                    <b>Tone {tone}</b>
                    <em>{toneVariant || TONE_NAMES[tone - 1]}</em>
                  </p>
                ) : chant.tone ? (
                  <p className="chant-page__rubric">
                    <b>{chant.tone}</b>
                  </p>
                ) : null}
                <h1 className="chant-page__title">{chant.title}</h1>
              </div>
            </>
          )}
        </div>

        <div className="chant-page__actions">
          <button
            type="button"
            className="chant-page__download"
            onClick={() => void handleDownloadPdf()}
            disabled={!hasPdf || pdfDownloading}
          >
            {icon(ICONS.download)}
            {pdfDownloading ? 'Downloading…' : 'Download PDF'}
          </button>
          <button
            type="button"
            className="chant-page__act"
            onClick={handleSaveChant}
            disabled={isSaving || !chant}
            aria-pressed={isSaved}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill={isSaved ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
              dangerouslySetInnerHTML={{ __html: ICONS.star }}
            />
            {isSaved ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            className="chant-page__act"
            disabled={!chant}
            aria-pressed={onToggleBookletChant ? inBooklet : undefined}
            onClick={() => {
              if (!chant) return;
              if (onToggleBookletChant) onToggleBookletChant(chant);
              else onNavigate?.('booklets');
            }}
          >
            {inBooklet ? icon(ICONS.tick, 14, 2.4) : icon(ICONS.plus, 14, 2)}
            {inBooklet ? 'In booklet' : 'Add to booklet'}
          </button>
          {(facts.length > 0 || isAdmin) && (
            <button
              type="button"
              className="chant-page__more"
              aria-expanded={detailsOpen}
              aria-controls="chant-details"
              onClick={() => setDetailsOpen((open) => !open)}
            >
              {detailsOpen ? 'Fewer details' : 'More details'}
              {icon(ICONS.chevron)}
            </button>
          )}
        </div>

        <div
          className={`chant-page__details${detailsOpen ? ' is-open' : ''}`}
          id="chant-details"
          inert={!detailsOpen}
        >
          <div>
            {facts.length > 0 && (
              <dl className="chant-page__facts">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {isAdmin && (
              <div className="chant-page__admin">
                Admin
                <button type="button" onClick={() => setEditOpen(true)}>
                  Edit chant
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <section className="chant-viewer" ref={viewerRef} aria-label="Score">
        {pdfEntries.length > 1 && (
          <div className="chant-viewer__tabs" role="tablist" aria-label="Versions">
            {pdfEntries.map((entry, index) => (
              <button
                key={`${entry.path}-${index}`}
                type="button"
                role="tab"
                aria-selected={index === selectedPdfIndex}
                className="chant-viewer__tab"
                title={entry.label}
                onClick={() => setSelectedPdfIndex(index)}
              >
                {labels[index]}
              </button>
            ))}
          </div>
        )}

        <ViewerTools
          fileName={activeEntry?.label || (chant ? `${chantTitle}.pdf` : '')}
          page={pdfPage}
          numPages={pdfNumPages}
          scale={pdfScale}
          isFullscreen={isFullscreen}
          openUrl={pdfOpenUrl || (pdfStampFailed ? pdfSource : undefined)}
          onPage={goToPdfPage}
          onScale={setPdfScale}
          onFullscreen={toggleFullscreen}
        />

        {pdfError && <p className="chant-viewer__error">{pdfError}</p>}

        {hasPdf && documentFile ? (
          <PdfDocumentRenderer
            ref={pdfRendererRef}
            file={documentFile}
            fileKey={pdfFileKey}
            scale={pdfScale}
            onLoaded={handlePdfLoaded}
            onError={handlePdfDocError}
            onVisiblePageChange={(p) => {
              if (pdfNavLockRef.current) return;
              setPdfPage(p);
            }}
          />
        ) : (
          <div className="chant-viewer__well">
            <p className="chant-viewer__message">
              {isLoadingChant || hasPdf ? 'Loading the score…' : 'No score is linked to this chant yet.'}
            </p>
          </div>
        )}
      </section>

      {related.length > 0 && (
        <section className="chant-page__related" aria-labelledby="related-chants">
          <h2 id="related-chants">
            Related chants <small>{related.length} {related.length === 1 ? 'chant' : 'chants'}</small>
          </h2>
          <div className="chants-grid">
            {related.map((relatedChant, index) => (
              <ChantCard
                key={relatedChant.id}
                chant={relatedChant}
                index={index}
                showSaveButton={false}
                onView={(id) => onViewChant?.(id)}
                isInBooklet={bookletChantIds.includes(relatedChant.id)}
                onToggleBooklet={
                  onToggleBookletChant ? () => onToggleBookletChant(relatedChant) : undefined
                }
              />
            ))}
          </div>
        </section>
      )}

      <UploadChantModal
        open={editOpen}
        initialChant={chant}
        onClose={() => setEditOpen(false)}
        onSaved={(updated) => {
          setChant(updated as Chant);
          setEditOpen(false);
        }}
      />
    </div>
  );
};

export default ChantDetailPage;
