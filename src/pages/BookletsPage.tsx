import { CSSProperties, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { Booklet, Chant, Page } from '../types';
import BookletCard, { BookletEdge } from '../components/BookletCard';
import BookletEditorModal from '../components/BookletEditorModal';
import AuthModal from '../components/AuthModal';
import { resolveChantsWithDevFallback } from '../utils/chantFallback';
import { excludePrivateChants } from '../utils/chantVisibility';
import { toneColor } from '../utils/tones';
import {
  deleteBooklet,
  getBookletWithChants,
  listMyBooklets,
  listPopularBooklets,
  recordBookletDownload,
  setBookletVisibility,
} from '../utils/booklets';
import { buildBookletPdf, downloadBytes } from '../utils/pdfBooklet';

interface BookletsPageProps {
  /** Chants gathered with "Add to booklet" while browsing, not yet saved. */
  gathered?: Chant[];
  onClearGathered?: () => void;
  onNavigate?: (page: Page) => void;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const PlusIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

// An illustration for the empty page: five chants, five tones. Not a real booklet.
const EXAMPLE_TONES = ['Tone 8', 'Tone 1', 'Tone 5', 'Tone 7', 'Tone 5'];

const BookletsPage = ({ gathered = [], onClearGathered, onNavigate }: BookletsPageProps) => {
  const [isAuthed, setIsAuthed] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');

  const [myBooklets, setMyBooklets] = useState<Booklet[]>([]);
  const [sharedBooklets, setSharedBooklets] = useState<Booklet[]>([]);
  const [chants, setChants] = useState<Chant[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [loadingShared, setLoadingShared] = useState(true);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('create');
  const [editingBooklet, setEditingBooklet] = useState<Booklet | null>(null);
  const [startWith, setStartWith] = useState<string[]>([]);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const showToast = (kind: 'success' | 'error', message: string) => {
    setToast({ kind, message });
    window.setTimeout(() => setToast(null), 6000);
  };

  const loadChants = async () => {
    const { data, error } = await supabase
      .from('chants')
      .select('*')
      .order('created_at', { ascending: false });
    setChants(excludePrivateChants(resolveChantsWithDevFallback(error ? null : (data as Chant[] | null))));
  };

  const loadMine = async () => {
    setLoadingMine(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    setIsAuthed(Boolean(user));
    setAuthChecked(true);
    setMyBooklets(user ? await listMyBooklets() : []);
    setLoadingMine(false);
  };

  const loadShared = async () => {
    setLoadingShared(true);
    setSharedBooklets(await listPopularBooklets(8));
    setLoadingShared(false);
  };

  useEffect(() => {
    void loadChants();
    void loadMine();
    void loadShared();
  }, []);

  const openLogin = () => {
    setAuthMode('login');
    setAuthOpen(true);
  };

  const openCreate = (chantIds: string[] = []) => {
    setEditorMode('create');
    setEditingBooklet(null);
    setStartWith(chantIds);
    setEditorOpen(true);
  };

  const openEdit = async (booklet: Booklet) => {
    const full = await getBookletWithChants(booklet.id);
    setEditorMode('edit');
    setEditingBooklet(full ?? booklet);
    setStartWith([]);
    setEditorOpen(true);
  };

  const handleSaved = async () => {
    const fromGathered = editorMode === 'create' && startWith.length > 0;
    setEditorOpen(false);
    if (fromGathered) onClearGathered?.();
    await loadMine();
    await loadShared();
    showToast('success', editorMode === 'create' ? 'Booklet created.' : 'Booklet saved.');
  };

  const handleDelete = async (booklet: Booklet) => {
    if (!window.confirm(`Delete “${booklet.title}”? This cannot be undone.`)) return;
    try {
      await deleteBooklet(booklet.id);
      setEditorOpen(false);
      setMyBooklets((list) => list.filter((b) => b.id !== booklet.id));
      showToast('success', 'Booklet deleted.');
      await loadShared();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'The booklet could not be deleted.');
    }
  };

  const handleToggleVisibility = async (booklet: Booklet) => {
    const next = !booklet.is_public;
    setMyBooklets((list) => list.map((b) => (b.id === booklet.id ? { ...b, is_public: next } : b)));
    try {
      await setBookletVisibility(booklet.id, next);
      showToast('success', next ? 'Booklet shared.' : 'Booklet is private again.');
      await loadShared();
    } catch (err) {
      setMyBooklets((list) =>
        list.map((b) => (b.id === booklet.id ? { ...b, is_public: booklet.is_public } : b))
      );
      showToast('error', err instanceof Error ? err.message : 'Who can see it could not be changed.');
    }
  };

  const handleDownload = async (booklet: Booklet) => {
    setDownloadingId(booklet.id);
    try {
      const full = booklet.chants ? booklet : await getBookletWithChants(booklet.id);
      const bookletChants = full?.chants ?? [];
      if (bookletChants.length === 0) {
        showToast('error', 'This booklet has no chants to put in the PDF.');
        return;
      }
      const { bytes, included, skipped } = await buildBookletPdf(
        booklet.title,
        booklet.author_name || 'Anonymous',
        bookletChants
      );
      if (included === 0) {
        showToast('error', 'None of the chant PDFs could be loaded.');
        return;
      }
      downloadBytes(bytes, booklet.title);
      void recordBookletDownload(booklet.id);
      showToast(
        'success',
        skipped.length > 0
          ? `Downloaded ${count(included, 'chant', 'chants')}. Left out ${skipped.length} with no PDF.`
          : `Downloaded the booklet (${count(included, 'chant', 'chants')}).`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'The booklet PDF could not be built.');
    } finally {
      setDownloadingId(null);
    }
  };

  // Everything gathered must be offered to the editor, including chants only an
  // admin can see (they are listed in the Library for admins but not loaded here).
  const editorChants = [...chants, ...gathered.filter((g) => !chants.some((c) => c.id === g.id))];

  const steps = (
    <ol className="booklets-how">
      <li>
        <b>1</b>
        <h3>Gather chants</h3>
        <p>Press &ldquo;Add to booklet&rdquo; on any chant, from the Library, Services or a chant page.</p>
      </li>
      <li>
        <b>2</b>
        <h3>Put them in order</h3>
        <p>Name the booklet and arrange the chants as the service runs.</p>
      </li>
      <li>
        <b>3</b>
        <h3>Download one PDF</h3>
        <p>A cover page, then every chant. Keep it private or share it with other chanters.</p>
      </li>
    </ol>
  );

  const example = (
    <figure className="booklets-example" aria-hidden="true">
      <div className="booklet-entry">
        <BookletEdge tones={EXAMPLE_TONES} />
        <div className="booklet-entry__page">
          <h3 className="booklet-entry__title">
            <span>Dormition Fast: Paraklesis</span>
          </h3>
          <p className="booklet-entry__desc">The Small Paraklesis with the Dormition apolytikion.</p>
          <p className="booklet-entry__meta">5 chants</p>
          <div className="booklet-entry__actions" />
        </div>
      </div>
      <figcaption>For example. The edge shows each chant&rsquo;s tone, in order.</figcaption>
    </figure>
  );

  const intro = (cta: React.ReactNode) => (
    <div className="booklets-intro">
      <div>
        {steps}
        <div className="booklets-cta">{cta}</div>
      </div>
      {example}
    </div>
  );

  return (
    <>
      <AnimatePresence>
        {toast && (
          <motion.div
            className={`booklets-toast booklets-toast--${toast.kind}`}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
          >
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="booklets-page">
        <header className="booklets-head">
          <div>
            <h1 className="booklets-title">Booklets</h1>
            <p className="booklets-lede">
              Gather chants for a service and download them as one PDF, with a cover page.
            </p>
          </div>
          {isAuthed && (
            <button type="button" className="booklets-button" onClick={() => openCreate()}>
              <PlusIcon />
              New booklet
            </button>
          )}
        </header>

        {gathered.length > 0 && (
          <section className="booklets-section" aria-labelledby="booklets-gathered">
            <div className="booklets-gathered">
              <BookletEdge tones={gathered.map((chant) => chant.tone)} />
              <div className="booklets-gathered__body">
                <h2 id="booklets-gathered">Chants you are gathering</h2>
                <p>
                  {count(gathered.length, 'chant', 'chants')}, not saved yet.{' '}
                  {isAuthed
                    ? 'Put them in order and give the booklet a name.'
                    : 'Log in to keep them as a booklet.'}
                </p>
                <ol>
                  {gathered.map((chant) => (
                    <li key={chant.id} style={{ '--t': toneColor(chant.tone) || '#C9C3B8' } as CSSProperties}>
                      <i aria-hidden="true" />
                      <span>{chant.title}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="booklets-gathered__side">
                {isAuthed ? (
                  <button
                    type="button"
                    className="booklets-button"
                    onClick={() => openCreate(gathered.map((chant) => chant.id))}
                  >
                    Make a booklet
                  </button>
                ) : (
                  <button type="button" className="booklets-button" onClick={openLogin}>
                    Log in
                  </button>
                )}
                <button type="button" className="booklets-link" onClick={onClearGathered}>
                  Clear
                </button>
              </div>
            </div>
          </section>
        )}

        <section className="booklets-section" aria-labelledby="booklets-mine">
          <div className="booklets-sechead">
            <h2 id="booklets-mine">{isAuthed ? 'Your booklets' : 'How a booklet comes together'}</h2>
            {isAuthed && myBooklets.length > 0 && <small>{count(myBooklets.length, 'booklet', 'booklets')}</small>}
          </div>

          {!authChecked || loadingMine ? (
            <p className="booklets-note" role="status">
              Loading your booklets&hellip;
            </p>
          ) : !isAuthed ? (
            intro(
              <>
                <button type="button" className="booklets-button" onClick={openLogin}>
                  Log in to start
                </button>
                <span>Free. An account keeps your booklets, so you can come back to them.</span>
              </>
            )
          ) : myBooklets.length === 0 ? (
            intro(
              <>
                <button type="button" className="booklets-button" onClick={() => openCreate()}>
                  <PlusIcon />
                  Start a booklet
                </button>
                <button type="button" className="booklets-link" onClick={() => onNavigate?.('library')}>
                  Browse the library
                </button>
              </>
            )
          ) : (
            <div className="booklets-grid">
              {myBooklets.map((booklet) => (
                <BookletCard
                  key={booklet.id}
                  booklet={booklet}
                  variant="mine"
                  downloading={downloadingId === booklet.id}
                  onDownload={handleDownload}
                  onEdit={openEdit}
                  onToggleVisibility={handleToggleVisibility}
                />
              ))}
            </div>
          )}
        </section>

        <section className="booklets-section" aria-labelledby="booklets-shared">
          <div className="booklets-sechead">
            <h2 id="booklets-shared">Shared by other chanters</h2>
            {sharedBooklets.length > 1 && <small>Most downloaded first</small>}
          </div>

          {loadingShared ? (
            <p className="booklets-note" role="status">
              Loading shared booklets&hellip;
            </p>
          ) : sharedBooklets.length === 0 ? (
            <p className="booklets-note">
              No one has shared a booklet yet. When you share one, it appears here for other chanters to download.
            </p>
          ) : (
            <div className="booklets-grid">
              {sharedBooklets.map((booklet) => (
                <BookletCard
                  key={booklet.id}
                  booklet={booklet}
                  variant="shared"
                  downloading={downloadingId === booklet.id}
                  onDownload={handleDownload}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      <BookletEditorModal
        open={editorOpen}
        mode={editorMode}
        booklet={editingBooklet}
        chants={editorChants}
        initialChantIds={startWith}
        onClose={() => setEditorOpen(false)}
        onSaved={handleSaved}
        onDelete={handleDelete}
      />

      <AuthModal open={authOpen} mode={authMode} onClose={() => setAuthOpen(false)} onSwitchMode={setAuthMode} />
    </>
  );
};

export default BookletsPage;
