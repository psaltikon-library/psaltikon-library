export type Page = 'home' | 'library' | 'chant-detail' | 'phonetics' | 'booklets' | 'services' | 'compositions' | 'about' | 'admin' | 'saved-items';

export interface Chant {
  id: string;
  title: string;
  titleGreek?: string;
  tone: string;
  feast: string;
  service: string;
  part: string;
  language: string;
  pdfPath: string;
  hasPhonetics?: boolean;
  phoneticsText?: string;
  composer?: string;
  category?: string;
  /** 'approved' | 'pending' | 'hidden' — see utils/chantVisibility. */
  status?: string | null;
  /** Church book this chant is filed under on the Services directory. */
  book?: string | null;
  /** Psalter ordering. */
  psalm_number?: number | null;
  /** Menaion ordering (ecclesiastical calendar). */
  menaion_month?: string | null;
  menaion_day?: number | null;
  /** The feast or saint a Menaion hymn commemorates. */
  feast_saint?: string | null;
  /** Triodion / Pentecostarion ordering. */
  week_theme?: string | null;
  /** Optional overrides for the PDF header/footer stamp (utils/pdfStamp). */
  pdf_header?: string | null;
  pdf_credit?: string | null;
  pdf_phonetics?: string | null;
}

export interface Booklet {
  id: string;
  user_id: string;
  title: string;
  description?: string | null;
  author_name?: string | null;
  is_public: boolean;
  download_count: number;
  created_at: string;
  updated_at: string;
  /** Derived: number of chants in the booklet (from a count join). */
  chantCount?: number;
  /** Derived: each chant's tone, in booklet order (null when unknown). */
  tones?: Array<string | null>;
  /** Populated when a booklet is loaded together with its chants. */
  chants?: Chant[];
}
