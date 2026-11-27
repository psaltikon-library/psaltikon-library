import { CSSProperties } from 'react';
import { Booklet } from '../types';
import { toneColor } from '../utils/tones';

const UNKNOWN_TONE = '#C9C3B8';

/**
 * A booklet's binding edge: one band per chant, in order, in that chant's tone
 * colour. It shows at a glance what the booklet holds.
 */
export function BookletEdge({ tones }: { tones: Array<string | null> }) {
  if (tones.length === 0) return <span className="booklet-entry__edge is-empty" aria-hidden="true" />;
  return (
    <span className="booklet-entry__edge" aria-hidden="true">
      {tones.map((tone, index) => (
        <i key={index} style={{ '--t': toneColor(tone) || UNKNOWN_TONE } as CSSProperties} />
      ))}
    </span>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function updatedOn(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

const DownloadIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </svg>
);

interface BookletCardProps {
  booklet: Booklet;
  variant: 'mine' | 'shared';
  downloading?: boolean;
  onDownload: (booklet: Booklet) => void;
  onEdit?: (booklet: Booklet) => void;
  onToggleVisibility?: (booklet: Booklet) => void;
}

export default function BookletCard({
  booklet,
  variant,
  downloading,
  onDownload,
  onEdit,
  onToggleVisibility,
}: BookletCardProps) {
  const tones = booklet.tones ?? [];
  const total = booklet.chantCount ?? tones.length;
  const mine = variant === 'mine';
  const updated = updatedOn(booklet.updated_at);

  return (
    <article className="booklet-entry">
      <BookletEdge tones={tones} />
      <div className="booklet-entry__page">
        <h3 className="booklet-entry__title">
          {mine && onEdit ? (
            <button type="button" className="booklet-entry__open" title={booklet.title} onClick={() => onEdit(booklet)}>
              {booklet.title}
            </button>
          ) : (
            <span title={booklet.title}>{booklet.title}</span>
          )}
        </h3>
        <p className="booklet-entry__desc">{booklet.description}</p>
        <p className="booklet-entry__meta">
          {mine ? (
            <>
              {count(total, 'chant', 'chants')} &middot;{' '}
              <span className="booklet-entry__vis">
                {booklet.is_public ? 'Shared' : 'Private'} &middot;{' '}
                <button type="button" onClick={() => onToggleVisibility?.(booklet)}>
                  {booklet.is_public ? 'Make private' : 'Share'}
                </button>
              </span>
              {updated && <> &middot; Updated {updated}</>}
            </>
          ) : (
            <>
              By {booklet.author_name || 'a chanter'} &middot; {count(total, 'chant', 'chants')} &middot;{' '}
              {count(booklet.download_count, 'download', 'downloads')}
            </>
          )}
        </p>
        <footer className="booklet-entry__actions">
          <button
            type="button"
            className="booklet-entry__act"
            onClick={() => onDownload(booklet)}
            disabled={downloading || total === 0}
          >
            <DownloadIcon />
            {downloading ? 'Building the PDF…' : 'Download PDF'}
          </button>
          {mine && onEdit && (
            <button type="button" className="booklet-entry__act" onClick={() => onEdit(booklet)}>
              Edit
            </button>
          )}
        </footer>
      </div>
    </article>
  );
}
