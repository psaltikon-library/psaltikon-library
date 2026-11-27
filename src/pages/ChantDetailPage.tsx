import { motion } from 'framer-motion';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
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

function PdfToolbar({
  page,
  numPages,
  canPrev,
  canNext,
  scale,
  minScale,
  maxScale,
  downloading,
  onPrev,
  onNext,
  onZoomOut,
  onZoomIn,
  onDownload,
  openUrl,
  variant,
}: {
  page: number;
  numPages: number;
  canPrev: boolean;
  canNext: boolean;
  scale: number;
  minScale: number;
  maxScale: number;
  downloading: boolean;
  onPrev: () => void;
  onNext: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onDownload: () => void;
  openUrl?: string;
  variant?: 'card' | 'header';
}) {
  const isHeader = variant === 'header';
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  };
  return (
    <div className={isHeader ? 'pdf-toolbar pdf-toolbar--header' : 'pdf-toolbar'}>
      <div className="pdf-toolbar-left">
        <button type="button" onClick={stop(onPrev)} disabled={!canPrev}>
          Prev
        </button>
        <span>
          Page <b>{page}</b> / <b>{numPages || '—'}</b>
        </span>
        <button type="button" onClick={stop(onNext)} disabled={!canNext}>
          Next
        </button>
      </div>
      <div className="pdf-toolbar-right">
        <button type="button" onClick={stop(onZoomOut)} disabled={scale <= minScale}>
          –
        </button>
        <span style={{ minWidth: 70, textAlign: 'center' }}>
          <b>{Math.round(scale * 100)}%</b>
        </span>
        <button type="button" onClick={stop(onZoomIn)} disabled={scale >= maxScale}>
          +
        </button>
        <button type="button" className="pdf-toolbar-download" onClick={stop(onDownload)} disabled={downloading}>
          {downloading ? 'Downloading…' : 'Download'}
        </button>
        {openUrl ? (
          <a href={openUrl} target="_blank" rel="noreferrer">
            Open
          </a>
        ) : null}
      </div>
    </div>
  );
}

function PdfErrorBanner({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div className="pdf-error-banner">
      <b>PDF Error:</b> {error}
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
    if (!wrapRef.current) return;

    const el = wrapRef.current;

    const setNow = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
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

  // account for the 12px left/right padding in .pdf-doc-page-wrap
  const availableWidth = Math.max(0, wrapWidth - 24);
  // Always provide a concrete width so react-pdf updates reliably.
  const baseWidth = availableWidth > 0 ? availableWidth : 900;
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

      root.scrollTo({ top: Math.max(0, top - 8), behavior: 'smooth' });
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
    <div className="pdf-doc" ref={scrollRef}>
      <Document
        key={fileKey}
        file={file}
        onLoadSuccess={({ numPages: loaded }) => {
          setNumPages(loaded);
          onLoaded(loaded);
        }}
        onLoadError={(e) => onError((e as any)?.message ?? 'Failed to load PDF')}
        loading={<div style={{ padding: 16 }}>Loading PDF…</div>}
        error={<div style={{ padding: 16 }}>Could not display PDF.</div>}
        noData={<div style={{ padding: 16 }}>No PDF selected.</div>}
      >
        <div className="pdf-doc-page-wrap" ref={wrapRef}>
          <div className="pdf-doc-scroll">
            {Array.from({ length: numPages || 0 }, (_, i) => {
              const p = i + 1;
              return (
                <div
                  key={`${p}-${pageWidth}`}
                  className="pdf-doc-page"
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
                    loading={<div style={{ padding: 16 }}>Rendering page…</div>}
                  />
                </div>
              );
            })}
          </div>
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


  const pdfCanPrev = pdfPage > 1;
  const pdfCanNext = pdfNumPages > 0 && pdfPage < pdfNumPages;

  async function handlePdfToolbarDownload() {
    if (!hasPdf) return;
    try {
      setPdfDownloading(true);
      setPdfError(null);
      await downloadActivePdf();
    } catch (e: any) {
      setPdfError(e?.message ?? 'Failed to download PDF');
    } finally {
      setPdfDownloading(false);
    }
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

  if (isLoadingChant) {
    return (
      <div className="detail-page">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          style={{ textAlign: 'center', padding: '4rem' }}
        >
          <div style={{ fontSize: '4rem', marginBottom: '1rem', opacity: 0.3 }}>⏳</div>
          <h2>Loading chant...</h2>
          <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem' }}>
            Pulling chant details from the library database.
          </p>
        </motion.div>
      </div>
    );
  }

  if (!hasChant) {
    return (
      <div className="detail-page">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          style={{ textAlign: 'center', padding: '4rem' }}
        >
          <div style={{ fontSize: '4rem', marginBottom: '1rem', opacity: 0.3 }}>📜</div>
          <h2>Chant not found</h2>
          <p style={{ color: 'var(--text-muted)', marginTop: '0.5rem' }}>
            {chantError || 'The requested chant could not be found.'}
          </p>
          <motion.button
            className="btn btn-primary"
            style={{ marginTop: '2rem' }}
            onClick={onBack}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            ← Back to {backLabel}
          </motion.button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="detail-page">
      {/* Breadcrumb */}
      <motion.div
        className="detail-breadcrumb"
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.4 }}
      >
        <motion.a
          onClick={onBack}
          style={{ cursor: 'pointer' }}
          whileHover={{ color: 'var(--burgundy)' }}
        >
          {backLabel}
        </motion.a>
        <span>/</span>
        <span>{chant.part}</span>
        <span>/</span>
        <span style={{ color: 'var(--text-primary)' }}>{chant.title}</span>
      </motion.div>

      {/* Header */}
      <motion.div
        className="detail-header"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.1 }}
      >
        <motion.h1
          className="detail-title"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          {chant.title}
        </motion.h1>

        {chant.titleGreek && (
          <motion.p
            style={{
              fontFamily: 'var(--font-accent)',
              fontSize: '1.5rem',
              color: 'var(--text-muted)',
              fontStyle: 'italic',
              marginBottom: '1.5rem',
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 }}
          >
            {chant.titleGreek}
          </motion.p>
        )}

        <motion.div
          className="detail-meta"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 }}
        >
          <motion.span
            className="badge badge-burgundy"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', delay: 0.5 }}
          >
            {chant.tone}
          </motion.span>
          <motion.span
            className="badge badge-gold"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', delay: 0.55 }}
          >
            {chant.service}
          </motion.span>
          <motion.span
            className="badge badge-purple"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', delay: 0.6 }}
          >
            {chant.part}
          </motion.span>
          <motion.span
            className="badge badge-blue"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', delay: 0.65 }}
          >
            {chant.language}
          </motion.span>
          <motion.span
            className="badge badge-outline"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', delay: 0.7 }}
          >
            {chant.feast}
          </motion.span>
        </motion.div>

        <motion.div
          className="detail-actions"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.6 }}
        >
          {/* Download button #1 (header) */}
          <motion.button
            className="btn btn-primary"
            whileHover={{ scale: 1.05, y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => void handleDownloadPdf()}
            disabled={!hasPdf}
          >
            Download PDF
          </motion.button>

          <motion.button
            className="btn btn-secondary"
            whileHover={{ scale: 1.05, y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={handleSaveChant}
            disabled={isSaving}
          >
            {isSaving ? 'Saving...' : isSaved ? '★ Saved' : '☆ Save'}
          </motion.button>

          <motion.button
            className="btn btn-secondary"
            whileHover={{ scale: 1.05, y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onNavigate?.('booklets')}
          >
            + Add to Booklet
          </motion.button>

          {isAdmin && (
            <motion.button
              className="btn btn-secondary"
              whileHover={{ scale: 1.05, y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setEditOpen(true)}
            >
              ✎ Edit Chant
            </motion.button>
          )}

          <motion.button
            className="btn btn-ghost"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.98 }}
            onClick={onBack}
          >
            ← Back
          </motion.button>
        </motion.div>
      </motion.div>

      {/* PDF Viewer */}
      <motion.div
        className="pdf-viewer"
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.4 }}
      >
        <div className="pdf-viewer-header pdf-viewer-header--with-toolbar">
          <span className="pdf-viewer-title">
            📄 {activeEntry?.label || `${chantTitle}.pdf`}
          </span>
          {hasPdf ? (
            <div className="pdf-viewer-header-toolbar-wrap">
              <PdfToolbar
                page={pdfPage}
                numPages={pdfNumPages}
                canPrev={pdfCanPrev}
                canNext={pdfCanNext}
                scale={pdfScale}
                minScale={0.5}
                maxScale={2.5}
                downloading={pdfDownloading}
                onPrev={() => goToPdfPage(pdfPage - 1)}
                onNext={() => goToPdfPage(pdfPage + 1)}
                onZoomOut={() => setPdfScale((s) => Math.max(0.5, +(s - 0.1).toFixed(2)))}
                onZoomIn={() => setPdfScale((s) => Math.min(2.5, +(s + 0.1).toFixed(2)))}
                onDownload={handlePdfToolbarDownload}
                openUrl={pdfOpenUrl || (pdfStampFailed ? pdfSource : undefined)}
                variant="header"
              />
            </div>
          ) : null}
        </div>

        {pdfEntries.length > 1 && (
          <div className="pdf-file-tabs" role="tablist" aria-label="Chant PDFs">
            {pdfEntries.map((entry, index) => (
              <button
                key={`${entry.path}-${index}`}
                type="button"
                role="tab"
                aria-selected={index === selectedPdfIndex}
                className={`pdf-file-tab${index === selectedPdfIndex ? ' is-active' : ''}`}
                onClick={() => setSelectedPdfIndex(index)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        )}

        {/* Viewer inside pdf-viewer-content */}
        <div className="pdf-viewer-content pdf-viewer-content--padded">
          {hasPdf ? (
            <>
              <PdfErrorBanner error={pdfError} />
              {documentFile ? (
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
                <div style={{ padding: 16, color: 'var(--text-muted)' }}>Loading PDF…</div>
              )}
            </>
          ) : (
            <div
              style={{
                padding: '2rem',
                textAlign: 'center',
                color: 'var(--text-muted)',
              }}
            >
              No PDF is linked to this chant yet.
            </div>
          )}
        </div>
      </motion.div>

      {/* Related Chants — similar tags and same-book chants, see utils/relatedChants */}
      {related.length > 0 && (
        <motion.div
          style={{ marginTop: '4rem' }}
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
        >
          <h3 style={{ marginBottom: '1.5rem' }}>Related Chants</h3>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
              gap: '1.5rem',
            }}
          >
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
        </motion.div>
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
