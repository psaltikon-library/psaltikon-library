import { CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ChantCard from '../components/ChantCard';
import UploadChantModal from '../components/UploadChantModal';
import BookletBuilderModal from '../components/BookletBuilderModal';
import AuthModal from '../components/AuthModal';
import { supabase } from '../lib/supabase';
import { Chant, Page } from '../types';
import { resolveChantsWithDevFallback } from '../utils/chantFallback';
import { getSavedChantIds } from '../utils/savedChants';
import { excludePrivateChants } from '../utils/chantVisibility';
import { TONE_COLORS, TONE_NAMES, toneNumber } from '../utils/tones';
import { neumeForTone } from '../utils/toneNeumes';
import {
  BOOK_COLORS,
  BOOK_DESCRIPTIONS,
  CHURCH_BOOKS,
  ChurchBook,
  DirectoryFolder,
  MENAION_MONTHS,
  SECTIONS_BY_BOOK,
  UNKNOWN_COMPOSER,
  UNSORTED,
  chantsAtPath,
  countByBook,
  foldersAtPath,
  groupByComposer,
  isGreatFeastName,
  levelsForPath,
} from '../utils/churchBooks';

interface ServicesPageProps {
  onViewChant: (id: string) => void;
  onNavigate?: (page: Page) => void;
}

const EASE_OUT = [0.16, 1, 0.3, 1] as const;
const TONE_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8];
const PSALM_COUNT = 150;
const JUMP_STEP = 25;

const chantCount = (n: number) => `${n} ${n === 1 ? 'chant' : 'chants'}`;

const tonesOf = (list: Chant[]) =>
  TONE_NUMBERS.filter((n) => list.some((chant) => toneNumber(chant.tone) === n));

const psalmNumber = (name: string) => Number(name.match(/^Psalm (\d+)$/)?.[1] ?? 0);

/** Which of the eight tones are filed in a folder, as eight small squares. */
const ToneSquares = ({ tones }: { tones: number[] }) => (
  <>
    <span className="services-squares" aria-hidden="true">
      {TONE_NUMBERS.map((n) => (
        <i
          key={n}
          className={tones.includes(n) ? 'is-on' : undefined}
          data-tone={n}
          style={{ '--tone': TONE_COLORS[n - 1] } as CSSProperties}
        />
      ))}
    </span>
    {tones.length > 0 && <span className="services-sr">, tones {tones.join(', ')}</span>}
  </>
);

interface FolderProps {
  name: string;
  label?: string;
  count: number;
  tones?: number[];
  onOpen: (name: string) => void;
}

const FolderRow = ({ name, label = name, count, tones, onOpen }: FolderProps) => (
  <button
    type="button"
    className={`services-row${name === UNSORTED ? ' is-unsorted' : ''}`}
    onClick={() => onOpen(name)}
    disabled={count === 0}
  >
    <span className="services-row__name" title={label}>
      {label}
    </span>
    <span className="services-row__leader" aria-hidden="true" />
    {tones && <ToneSquares tones={tones} />}
    <span className="services-row__count">{count > 0 ? chantCount(count) : ''}</span>
  </button>
);

/** A tone folder wears the chant card's spine, one level up. */
const ToneCard = ({ name, count, onOpen }: FolderProps) => {
  const number = toneNumber(name) as number;
  const neume = neumeForTone(name);
  const variant = name.match(/\(([^)]+)\)/)?.[1]?.trim();

  return (
    <button
      type="button"
      className="services-tone"
      data-tone={number}
      style={
        {
          '--tone': TONE_COLORS[number - 1],
          '--n': neume ? `url(${neume})` : undefined,
        } as CSSProperties
      }
      onClick={() => onOpen(name)}
    >
      <span className="services-tone__spine" aria-hidden="true">
        {neume && <span className="services-tone__neume" />}
      </span>
      <span className="services-tone__main">
        <em className="services-tone__traditional">{variant || TONE_NAMES[number - 1]}</em>
        <span className="services-tone__line">
          <span className="services-tone__name">Tone {number}</span>
          <small>{chantCount(count)}</small>
        </span>
      </span>
    </button>
  );
};

interface Position {
  book: string | null;
  path: string[];
}

const savedPosition = (): Position | undefined => window.history.state?.services;

const savePosition = (position: Position) =>
  window.history.replaceState({ ...window.history.state, services: position }, '');

const ServicesPage = ({ onViewChant, onNavigate }: ServicesPageProps) => {
  const [chants, setChants] = useState<Chant[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savedChantIds, setSavedChantIds] = useState<string[]>([]);

  // Directory position: the book being browsed and the folders opened inside it.
  // It is kept on this history entry, so coming back from a chant lands here again.
  const [book, setBook] = useState<string | null>(() => savedPosition()?.book ?? null);
  const [path, setPath] = useState<string[]>(() => savedPosition()?.path ?? []);

  // Long lists (the Psalter) and the narrow breadcrumb.
  const [psalmQuery, setPsalmQuery] = useState('');
  const [showAllPsalms, setShowAllPsalms] = useState(false);
  const [crumbsOpen, setCrumbsOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // Editing (admins) and booklet building, mirroring the library page.
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [editingChant, setEditingChant] = useState<Chant | null>(null);
  const [bookletChantIds, setBookletChantIds] = useState<string[]>([]);
  const [bookletModalOpen, setBookletModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');

  useEffect(() => {
    const loadChants = async () => {
      setIsLoading(true);
      setLoadError('');

      const { data, error } = await supabase
        .from('chants')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        setChants(resolveChantsWithDevFallback(null));
        setLoadError(import.meta.env.DEV ? '' : error.message || 'Failed to load chants.');
        setIsLoading(false);
        return;
      }

      setChants(excludePrivateChants(resolveChantsWithDevFallback(data as Chant[] | null)));
      setIsLoading(false);
    };

    void loadChants();
  }, [reload]);

  useEffect(() => {
    const loadSaved = async () => setSavedChantIds(await getSavedChantIds());
    void loadSaved();
  }, []);

  const handleEditChant = (chantId: string) => {
    setEditingChant(chants.find((chant) => chant.id === chantId) || null);
    setUploadModalOpen(true);
  };

  const handleSavedChant = (savedChant: Chant) => {
    setChants((current) =>
      current.some((chant) => chant.id === savedChant.id)
        ? current.map((chant) => (chant.id === savedChant.id ? savedChant : chant))
        : [savedChant, ...current]
    );
  };

  const toggleBookletChant = (chantId: string) => {
    setBookletChantIds((current) =>
      current.includes(chantId)
        ? current.filter((id) => id !== chantId)
        : [...current, chantId]
    );
  };

  useEffect(() => savePosition({ book, path }), [book, path]);

  const openChant = (id: string) => {
    savePosition({ book, path });
    onViewChant(id);
  };

  // After moving in the directory, start at the top with the new heading focused.
  useEffect(() => {
    if (!moved.current) return;
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    headingRef.current?.focus({ preventScroll: true });
  }, [book, path]);

  const goTo = (nextBook: string | null, nextPath: string[]) => {
    moved.current = true;
    setBook(nextBook);
    setPath(nextPath);
    setPsalmQuery('');
    setShowAllPsalms(false);
    setCrumbsOpen(false);
  };

  const openFolder = (name: string) => goTo(book, [...path, name]);

  const bookCounts = useMemo(() => countByBook(chants), [chants]);
  const levels = book ? levelsForPath(book, path) : [];
  const level = levels[path.length];
  const folders = useMemo(
    () => (book ? foldersAtPath(chants, book, path) : []),
    [chants, book, path]
  );

  // The chants themselves: past the last level, or at an optional one with no folders.
  const atLeaf = book !== null && (!level || (!!level.optional && folders.length === 0));

  const chantsHere = useMemo(
    () => (book ? chantsAtPath(chants, book, path) : []),
    [chants, book, path]
  );

  const composerGroups = useMemo(
    () => (atLeaf ? groupByComposer(chantsHere) : []),
    [atLeaf, chantsHere]
  );

  /** Menaion days are stored as bare numbers; name them with their month. */
  const segmentName = (segment: string, depth: number) =>
    book === 'Menaion' && depth === 1 && /^\d+$/.test(segment) && path[0] !== UNSORTED
      ? `${path[0]} ${segment}`
      : segment;

  const crumbs = book ? ['Services', book, ...path.map(segmentName)] : ['Services'];
  const goToCrumb = (index: number) =>
    index === 0 ? goTo(null, []) : goTo(book, path.slice(0, index - 1));

  const isToneLevel = level?.label === 'Tone';
  const insideTone = path.some((_, depth) => levels[depth]?.label === 'Tone');
  const showSquares = !isToneLevel && !insideTone;

  const tonesInFolder = (name: string) =>
    tonesOf(chantsAtPath(chants, book as string, [...path, name]));

  const folderRow = (folder: DirectoryFolder) => (
    <FolderRow
      key={folder.name}
      name={folder.name}
      label={segmentName(folder.name, path.length)}
      count={folder.count}
      tones={showSquares && folder.count > 0 ? tonesInFolder(folder.name) : undefined}
      onOpen={openFolder}
    />
  );

  /** Members of a closed set (tones, months, weeks) with nothing filed yet. */
  const notFiled = (() => {
    if (!book || !level || folders.length === 0) return null;
    const present = new Set(folders.map((folder) => folder.name));
    if (level.label === 'Tone') {
      const filed = new Set(folders.map((folder) => toneNumber(folder.name)));
      return { word: 'tones', names: TONE_NUMBERS.filter((n) => !filed.has(n)).map((n) => `Tone ${n}`) };
    }
    if (level.label === 'Month') {
      return { word: 'months', names: MENAION_MONTHS.filter((month) => !present.has(month)) };
    }
    if (level.label === 'Week') {
      return { word: 'weeks', names: (SECTIONS_BY_BOOK[book] || []).filter((week) => !present.has(week)) };
    }
    return null;
  })();

  const renderPsalter = () => {
    const filed = new Map(folders.map((folder) => [psalmNumber(folder.name), folder]));
    const query = psalmQuery.trim();
    const all: DirectoryFolder[] = showAllPsalms
      ? [
          ...Array.from(
            { length: PSALM_COUNT },
            (_, i) => filed.get(i + 1) || { name: `Psalm ${i + 1}`, count: 0 }
          ),
          ...folders.filter((folder) => {
            const n = psalmNumber(folder.name);
            return n < 1 || n > PSALM_COUNT;
          }),
        ]
      : folders;
    const shown = query
      ? all.filter((folder) => String(psalmNumber(folder.name)).startsWith(query))
      : all;
    const grouped = showAllPsalms && !query;
    const starts = Array.from({ length: PSALM_COUNT / JUMP_STEP }, (_, i) => i * JUMP_STEP + 1);

    return (
      <>
        <div className="services-tools">
          <label>
            Go to psalm
            <input
              type="search"
              inputMode="numeric"
              placeholder="Number"
              value={psalmQuery}
              onChange={(event) => setPsalmQuery(event.target.value)}
            />
          </label>
          {grouped && (
            <span className="services-jump">
              Jump to
              {starts.map((start) => (
                <button
                  key={start}
                  type="button"
                  onClick={() =>
                    document.getElementById(`psalms-${start}`)?.scrollIntoView({ block: 'start' })
                  }
                >
                  {start}&ndash;{start + JUMP_STEP - 1}
                </button>
              ))}
            </span>
          )}
          <button
            type="button"
            className="services-toggle"
            onClick={() => setShowAllPsalms((current) => !current)}
          >
            {showAllPsalms ? 'Show only those with chants' : `Show all ${PSALM_COUNT}`}
          </button>
        </div>

        {shown.length === 0 ? (
          <p className="services-note">No psalms match.</p>
        ) : grouped ? (
          <>
            {starts.map((start) => (
              <section key={start}>
                <h2 className="services-group" id={`psalms-${start}`}>
                  Psalms {start}&ndash;{start + JUMP_STEP - 1}
                </h2>
                <div className="services-folders">
                  {all.slice(start - 1, start + JUMP_STEP - 1).map(folderRow)}
                </div>
              </section>
            ))}
            {all.length > PSALM_COUNT && (
              <div className="services-folders">{all.slice(PSALM_COUNT).map(folderRow)}</div>
            )}
          </>
        ) : (
          <div className="services-folders">{shown.map(folderRow)}</div>
        )}
      </>
    );
  };

  const renderFolders = () => {
    if (book === 'Psalter' && path.length === 0) return renderPsalter();

    if (isToneLevel) {
      const tones = folders.filter((folder) => toneNumber(folder.name));
      const others = folders.filter((folder) => !toneNumber(folder.name));
      return (
        <>
          <div className="services-tones">
            {tones.map((folder) => (
              <ToneCard key={folder.name} name={folder.name} count={folder.count} onOpen={openFolder} />
            ))}
          </div>
          {others.length > 0 && <div className="services-folders">{others.map(folderRow)}</div>}
        </>
      );
    }

    if (level?.label === 'Feast or day') {
      const groups = [
        { title: 'Great feasts', list: folders.filter((folder) => isGreatFeastName(folder.name)) },
        { title: 'Days of the month', list: folders.filter((folder) => !isGreatFeastName(folder.name)) },
      ];
      return groups
        .filter((group) => group.list.length > 0)
        .map((group) => (
          <section key={group.title}>
            <h2 className="services-group">{group.title}</h2>
            <div className="services-folders">{group.list.map(folderRow)}</div>
          </section>
        ));
    }

    return <div className="services-folders">{folders.map(folderRow)}</div>;
  };

  const subtitle = () => {
    if (!book) {
      const filed = CHURCH_BOOKS.reduce((sum, name) => sum + (bookCounts[name] || 0), 0);
      return `${chantCount(filed)} in ${CHURCH_BOOKS.length} church books`;
    }
    if (atLeaf) {
      return `${chantCount(chantsHere.length)} by ${composerGroups.length} ${
        composerGroups.length === 1 ? 'composer' : 'composers'
      }`;
    }
    const summary = `${chantCount(chantsHere.length)} in ${folders.length} ${
      folders.length === 1 ? 'folder' : 'folders'
    }`;
    if (path.length > 0) return summary;
    return `${summary}. Filed by ${levels.map((item) => item.label.toLowerCase()).join(', then ')}.`;
  };

  const ready = !isLoading && !loadError;
  const title = book ? crumbs[crumbs.length - 1] : 'Services';
  const parentName = crumbs.length > 2 ? crumbs[crumbs.length - 2] : 'all books';
  const cloth = book ? ({ '--cloth': BOOK_COLORS[book as ChurchBook] } as CSSProperties) : undefined;
  const collapseCrumbs = crumbs.length >= 4 && !crumbsOpen;

  return (
    <div className={`services-page${book ? ' is-in-book' : ''}`}>
      {book && (
        <div className="services-bookbar" style={cloth}>
          <div className="services-bookbar__inner">
            <span className="services-bookbar__name">{book}</span>
            <button type="button" className="services-back" onClick={() => goToCrumb(crumbs.length - 2)}>
              Back to {parentName}
            </button>
          </div>
        </div>
      )}

      <header className="services-head">
        {book && (
          <nav className={`services-crumbs${collapseCrumbs ? ' is-collapsible' : ''}`} aria-label="Breadcrumb">
            <ol>
              {crumbs.map((crumb, index) => {
                const last = index === crumbs.length - 1;
                const middle = index >= 1 && index <= crumbs.length - 3;
                return (
                  <li key={`${crumb}-${index}`} className={middle ? 'is-middle' : undefined}>
                    {last ? (
                      <span aria-current="page">{crumb}</span>
                    ) : (
                      <button type="button" onClick={() => goToCrumb(index)}>
                        {crumb}
                      </button>
                    )}
                    {index === 0 && collapseCrumbs && (
                      <button
                        type="button"
                        className="services-crumbs__more"
                        aria-label="Show the full path"
                        onClick={() => setCrumbsOpen(true)}
                      >
                        &hellip;
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
        )}
        <h1 className="services-title" ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        {ready && <p className="services-sub">{subtitle()}</p>}
      </header>

      {isLoading ? (
        <>
          <p className="services-note" role="status">
            Loading the church books&hellip;
          </p>
          <div className="services-shelf" aria-hidden="true">
            {CHURCH_BOOKS.map((name) => (
              <div key={name} className="services-vol is-ghost" />
            ))}
          </div>
        </>
      ) : loadError ? (
        <div className="services-state" role="alert">
          <h2>The church books could not be loaded</h2>
          <p>{loadError}</p>
          <button type="button" className="services-back" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </div>
      ) : !book ? (
        <>
          <div className="services-shelf">
            {CHURCH_BOOKS.map((name) => (
              <button
                key={name}
                type="button"
                className="services-vol"
                style={{ '--cloth': BOOK_COLORS[name] } as CSSProperties}
                onClick={() => goTo(name, [])}
              >
                <span className="services-vol__edge" aria-hidden="true" />
                <span className="services-vol__page">
                  <span className="services-vol__title">{name}</span>
                  <span className="services-vol__desc">{BOOK_DESCRIPTIONS[name]}</span>
                  <span className="services-vol__foot">
                    <span>{chantCount(bookCounts[name] || 0)}</span>
                    <ToneSquares tones={tonesOf(chantsAtPath(chants, name, []))} />
                  </span>
                </span>
              </button>
            ))}
          </div>
          <p className="services-footnote">
            The squares show which of the eight tones are filed in each book. Triodion violet and
            Pentecostarion gold follow the church year.
          </p>
        </>
      ) : chantsHere.length === 0 ? (
        <div className="services-state">
          <p>
            Nothing filed here yet. Set a chant&rsquo;s book to {book} in the chant editor and it will
            appear in this directory.
          </p>
        </div>
      ) : atLeaf ? (
        composerGroups.map((group) => (
          <section
            className={`services-composer${group.composer === UNKNOWN_COMPOSER ? ' is-unknown' : ''}`}
            key={group.composer}
          >
            <header className="services-composer__head">
              <h2>{group.composer}</h2>
              <span>{chantCount(group.chants.length)}</span>
            </header>
            <div className="chants-grid">
              {group.chants.map((chant, index) => (
                <ChantCard
                  key={chant.id}
                  chant={chant}
                  onView={openChant}
                  onEdit={handleEditChant}
                  isSaved={savedChantIds.includes(chant.id)}
                  showSaveButton
                  onToggleBooklet={toggleBookletChant}
                  isInBooklet={bookletChantIds.includes(chant.id)}
                  index={index}
                />
              ))}
            </div>
          </section>
        ))
      ) : (
        <>
          {showSquares && book !== 'Psalter' && (
            <p className="services-caption">Coloured squares show which tones are filed in each folder</p>
          )}
          {renderFolders()}
          {notFiled && notFiled.names.length > 0 && (
            <details className="services-unfiled" key={path.join('/')}>
              <summary>
                {notFiled.names.length} {notFiled.word} not yet filed
              </summary>
              <p>{notFiled.names.join(', ')}.</p>
            </details>
          )}
        </>
      )}

      <AnimatePresence>
        {bookletChantIds.length > 0 && (
          <motion.div
            className="services-booklet-bar"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.25, ease: EASE_OUT }}
          >
            <span className="services-booklet-count">
              {bookletChantIds.length} {bookletChantIds.length === 1 ? 'chant' : 'chants'} selected
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setBookletModalOpen(true)}
            >
              Open Booklet Builder
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setBookletChantIds([])}
            >
              Clear
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <UploadChantModal
        open={uploadModalOpen}
        initialChant={editingChant}
        onClose={() => {
          setUploadModalOpen(false);
          setEditingChant(null);
        }}
        onSaved={handleSavedChant}
      />

      <BookletBuilderModal
        open={bookletModalOpen}
        onClose={() => setBookletModalOpen(false)}
        selectedChants={bookletChantIds
          .map((id) => chants.find((chant) => chant.id === id))
          .filter((chant): chant is Chant => !!chant)}
        onRemoveChant={(id) =>
          setBookletChantIds((current) => current.filter((chantId) => chantId !== id))
        }
        onClearSelection={() => setBookletChantIds([])}
        onNavigate={onNavigate}
        onRequestLogin={() => {
          setAuthMode('login');
          setAuthModalOpen(true);
        }}
      />

      <AuthModal
        open={authModalOpen}
        mode={authMode}
        onClose={() => setAuthModalOpen(false)}
        onSwitchMode={setAuthMode}
      />
    </div>
  );
};

export default ServicesPage;
