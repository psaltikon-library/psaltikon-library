import { CSSProperties, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Booklet, Chant } from '../types';
import { createBooklet, updateBooklet } from '../utils/booklets';
import { toneColor, toneNumber } from '../utils/tones';

interface BookletEditorModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  booklet?: Booklet | null;
  chants: Chant[];
  /** Chants to start a new booklet with, e.g. the ones gathered while browsing. */
  initialChantIds?: string[];
  onClose: () => void;
  onSaved: (bookletId: string) => void;
  /** Offered in edit mode only. */
  onDelete?: (booklet: Booklet) => void;
}

const swatch = (tone?: string | null) =>
  ({ '--t': toneColor(tone) || '#C9C3B8' }) as CSSProperties;

const describe = (chant: Chant) => {
  const tone = toneNumber(chant.tone);
  return [tone ? `Tone ${tone}` : chant.tone, chant.feast && chant.feast !== 'Menaion' ? chant.feast : '']
    .filter(Boolean)
    .join(' · ');
};

const iconProps = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

const XIcon = () => (
  <svg {...iconProps}>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);
const UpIcon = () => (
  <svg {...iconProps}>
    <path d="m18 15-6-6-6 6" />
  </svg>
);
const DownIcon = () => (
  <svg {...iconProps}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

export default function BookletEditorModal({
  open,
  mode,
  booklet,
  chants,
  initialChantIds,
  onClose,
  onSaved,
  onDelete,
}: BookletEditorModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  // Pool of every chant we might reference (library + any already on the booklet).
  const chantMap = useMemo(() => {
    const map = new Map<string, Chant>();
    chants.forEach((c) => map.set(c.id, c));
    booklet?.chants?.forEach((c) => {
      if (!map.has(c.id)) map.set(c.id, c);
    });
    return map;
  }, [chants, booklet]);

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && booklet) {
      setTitle(booklet.title);
      setDescription(booklet.description || '');
      setIsPublic(booklet.is_public);
      setSelectedIds((booklet.chants || []).map((c) => c.id));
    } else {
      setTitle('');
      setDescription('');
      setIsPublic(false);
      setSelectedIds(initialChantIds ?? []);
    }
    setSearch('');
    setError('');
    setIsSaving(false);
    // initialChantIds is read once when the editor opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, booklet]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const selectedChants = selectedIds
    .map((id) => chantMap.get(id))
    .filter((c): c is Chant => Boolean(c));

  const availableChants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return chants
      .filter((c) => !selectedIds.includes(c.id))
      .filter((c) => {
        if (!q) return true;
        return [c.title, c.titleGreek, c.tone, c.feast, c.service, c.language]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(q));
      })
      .slice(0, 40);
  }, [chants, selectedIds, search]);

  const addChant = (id: string) => setSelectedIds((ids) => [...ids, id]);
  const removeChant = (id: string) => setSelectedIds((ids) => ids.filter((x) => x !== id));
  const move = (index: number, delta: number) => {
    setSelectedIds((ids) => {
      const next = [...ids];
      const target = index + delta;
      if (target < 0 || target >= next.length) return ids;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleSave = async () => {
    if (!title.trim()) {
      setError('Please give your booklet a title.');
      return;
    }
    setIsSaving(true);
    setError('');
    try {
      const input = {
        title,
        description,
        isPublic,
        chantIds: selectedIds,
      };
      const id =
        mode === 'edit' && booklet
          ? (await updateBooklet(booklet.id, input), booklet.id)
          : await createBooklet(input);
      onSaved(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save booklet.');
      setIsSaving(false);
    }
  };

  const editing = mode === 'edit' && booklet;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="booklet-editor"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button type="button" className="booklet-editor__scrim" onClick={onClose} aria-label="Close" tabIndex={-1} />

          <div
            className="booklet-editor__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="booklet-editor-title"
          >
            <div className="booklet-editor__head">
              <h2 id="booklet-editor-title">{editing ? 'Edit booklet' : 'New booklet'}</h2>
              <button type="button" className="booklet-editor__icon" onClick={onClose} aria-label="Close">
                <XIcon />
              </button>
            </div>

            <div className="booklet-editor__body">
              <div className="booklet-editor__pane">
                <label className="booklet-editor__field">
                  <span>Title</span>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Nativity Vigil"
                    maxLength={120}
                    autoFocus={!editing}
                  />
                </label>

                <label className="booklet-editor__field">
                  <span>Description</span>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="A short note about this booklet (optional)"
                    rows={2}
                    maxLength={280}
                  />
                </label>

                <div className="booklet-editor__visibility" role="radiogroup" aria-label="Who can see it">
                  <label>
                    <input type="radio" name="booklet-visibility" checked={!isPublic} onChange={() => setIsPublic(false)} />
                    <span>
                      <b>Private</b>
                      Only you can see it.
                    </span>
                  </label>
                  <label>
                    <input type="radio" name="booklet-visibility" checked={isPublic} onChange={() => setIsPublic(true)} />
                    <span>
                      <b>Shared</b>
                      Other chanters can find and download it.
                    </span>
                  </label>
                </div>

                <p className="booklet-editor__listhead">
                  <span>In this booklet, in order</span>
                  <span>
                    {selectedChants.length} {selectedChants.length === 1 ? 'chant' : 'chants'}
                  </span>
                </p>
                {selectedChants.length === 0 ? (
                  <p className="booklet-editor__empty">No chants yet. Add some from the list.</p>
                ) : (
                  <ol className="booklet-editor__order">
                    {selectedChants.map((chant, index) => (
                      <li key={chant.id} style={swatch(chant.tone)}>
                        <span className="booklet-editor__n">{index + 1}</span>
                        <i aria-hidden="true" />
                        <span className="booklet-editor__t" title={chant.title}>
                          {chant.title}
                        </span>
                        <span className="booklet-editor__ctl">
                          <button
                            type="button"
                            className="booklet-editor__icon"
                            onClick={() => move(index, -1)}
                            disabled={index === 0}
                            aria-label={`Move ${chant.title} up`}
                          >
                            <UpIcon />
                          </button>
                          <button
                            type="button"
                            className="booklet-editor__icon"
                            onClick={() => move(index, 1)}
                            disabled={index === selectedChants.length - 1}
                            aria-label={`Move ${chant.title} down`}
                          >
                            <DownIcon />
                          </button>
                          <button
                            type="button"
                            className="booklet-editor__icon"
                            onClick={() => removeChant(chant.id)}
                            aria-label={`Remove ${chant.title}`}
                          >
                            <XIcon />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <div className="booklet-editor__pane booklet-editor__pane--add">
                <p className="booklet-editor__listhead">
                  <span>Add chants</span>
                </p>
                <input
                  className="booklet-editor__search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by title, tone or feast"
                  aria-label="Search chants to add"
                />
                {availableChants.length === 0 ? (
                  <p className="booklet-editor__empty">No matching chants.</p>
                ) : (
                  <ul className="booklet-editor__available">
                    {availableChants.map((chant) => (
                      <li key={chant.id}>
                        <button type="button" style={swatch(chant.tone)} onClick={() => addChant(chant.id)}>
                          <i aria-hidden="true" />
                          <span>
                            <span className="booklet-editor__t">{chant.title}</span>
                            <span className="booklet-editor__m">{describe(chant)}</span>
                          </span>
                          <span className="booklet-editor__add">Add</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {error && (
              <p className="booklet-editor__error" role="alert">
                {error}
              </p>
            )}

            <div className="booklet-editor__foot">
              {editing && onDelete && (
                <button
                  type="button"
                  className="booklet-editor__delete"
                  onClick={() => onDelete(booklet)}
                  disabled={isSaving}
                >
                  Delete booklet
                </button>
              )}
              <button type="button" className="booklet-editor__cancel" onClick={onClose} disabled={isSaving}>
                Cancel
              </button>
              <button type="button" className="booklet-editor__save" onClick={handleSave} disabled={isSaving}>
                {isSaving ? 'Saving…' : editing ? 'Save changes' : 'Create booklet'}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
