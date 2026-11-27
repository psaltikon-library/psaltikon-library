-- Menaion: the feast or saint a hymn commemorates, e.g. "Saint John Chrysostom".
--
--   Menaion : Month -> Feast or day -> Feast or saint
--
-- Separate from chants.feast, which is a general filter value and is not specific
-- enough to name a folder.

alter table public.chants add column if not exists feast_saint text;
alter table public.chant_submissions add column if not exists feast_saint text;

notify pgrst, 'reload schema';
