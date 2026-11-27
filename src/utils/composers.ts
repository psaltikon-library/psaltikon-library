import { supabase } from './../lib/supabase';
import { isChantPublic } from './chantVisibility';

/**
 * The composer suggestion list is dynamic: it's simply every distinct composer
 * already saved on a chant. Typing a new name and saving a chant makes that name
 * available the next time someone uploads.
 */
async function loadDistinct(column: 'composer' | 'feast_saint'): Promise<string[]> {
  const { data, error } = await supabase.from('chants').select(`${column}, status`);
  if (error || !data) return [];

  const unique = new Set<string>();
  (data as unknown as Array<Record<string, string | null>>).forEach((row) => {
    if (!isChantPublic(row)) return;
    const raw = row[column];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (value) unique.add(value);
  });

  return Array.from(unique).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
}

export const loadComposers = () => loadDistinct('composer');

/** Feasts and saints already named on Menaion chants, offered the same way. */
export const loadFeastSaints = () => loadDistinct('feast_saint');
