/**
 * Quran text, from a text source rather than from speech recognition.
 *
 * The file is quran-json on jsDelivr: one static JSON per surah, Uthmani text
 * with its diacritics, MIT-licensed package, no key and no rate limit. We fetch
 * only the surah the person picked.
 *
 * Whisper is the timing source only. This module places the exact ayah words on
 * the timeline using the pauses it heard, so the caption reads what the file
 * says while the clock follows the recitation.
 */

export interface Ayah {
  id: number
  text: string
}

export interface Timed {
  text: string
  start: number
  end: number
}

const CDN = 'https://cdn.jsdelivr.net/npm/quran-json@3.1.2/dist/chapters'
const cache = new Map<number, Ayah[]>()

export async function fetchSurah(surah: number): Promise<Ayah[]> {
  const hit = cache.get(surah)
  if (hit) return hit
  const res = await fetch(`${CDN}/${surah}.json`)
  if (!res.ok) throw new Error(`quran source failed (${res.status})`)
  const data = await res.json()
  const verses: Ayah[] = (data.verses || []).map((v: { id: number; text: string }) => ({
    id: Number(v.id),
    text: String(v.text || '').trim(),
  }))
  if (!verses.length) throw new Error('quran source empty')
  cache.set(surah, verses)
  return verses
}

/** Drop the diacritics and Quranic marks, so two spellings of a word compare fairly. */
export function plain(text: string): string {
  return text
    // Uthmani writes a bare alef as ٱ (alef wasla); fold it to ا so ٱلله and الله compare.
    .replace(/\u0671/g, '\u0627')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08E1]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Put each ayah on the timeline.
 *
 * Counting segments per verse does not survive a real transcript: the model
 * repeats phrases, so a count-based mapping slides every later verse by one.
 * Instead each verse is matched to a segment by phonetic similarity under a
 * monotonic constraint (a verse can only match at or after the segment the
 * previous verse matched), a segment that resembles an earlier verse is treated
 * as a repeat rather than as that verse arriving twice, and a verse with no
 * confident match is reported as uncertain instead of guessed.
 */
export interface Placed extends Timed {
  /** False when no segment matched this verse well enough to trust the boundary. */
  confident: boolean;
}

const tokens = (text: string): string[] =>
  plain(text).replace(/[^\u0621-\u064A\s]/g, " ").split(/\s+/).filter((word) => word.length > 1);

/** Token overlap with prefix tolerance, so ملك still counts toward مالك. */
function similarity(a: string, b: string): number {
  const at = tokens(a);
  const bt = tokens(b);
  if (!at.length || !bt.length) return 0;
  let hit = 0;
  for (const word of at) {
    if (bt.some((other) => other === word || (word.length >= 3 && (other.startsWith(word) || word.startsWith(other))))) hit++;
  }
  return hit / at.length;
}

const MATCH_FLOOR = 0.34;

export function alignAyahs(ayahs: Ayah[], spans: Timed[]): Placed[] {
  if (!ayahs.length || !spans.length) return [];
  const from = spans[0].start;
  const to = spans[spans.length - 1].end;
  if (!(to > from)) return [];

  // Monotonic match: verse i may only use segments at or after the one verse i-1 used.
  const matched: number[] = [];
  let cursor = 0;
  for (let i = 0; i < ayahs.length; i++) {
    const windowEnd = Math.min(spans.length, cursor + Math.max(3, Math.ceil(spans.length / ayahs.length) + 2));
    let best = -1;
    let bestScore = 0;
    for (let j = cursor; j < windowEnd; j++) {
      let earlier = 0;
      for (let k = 0; k < i; k++) earlier = Math.max(earlier, similarity(ayahs[k].text, spans[j].text));
      // A repeat of an earlier verse is worth less than the verse we are looking for.
      const score = similarity(ayahs[i].text, spans[j].text) - earlier * 0.5;
      if (score > bestScore) { bestScore = score; best = j; }
    }
    if (best >= 0 && bestScore >= MATCH_FLOOR) { matched.push(best); cursor = best + 1; }
    else matched.push(-1);
  }

  // Boundaries: a matched verse starts where its segment starts; an unmatched one
  // is spread between its confident neighbours by how much text it carries.
  const anchors = matched.map((span, verse) => ({ verse, span })).filter((a) => a.span >= 0);
  const starts: number[] = new Array(ayahs.length).fill(0);
  if (!anchors.length) {
    const weights = ayahs.map((a) => Math.max(1, tokens(a.text).length));
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    for (let i = 0; i < ayahs.length; i++) {
      starts[i] = from + (acc / total) * (to - from);
      acc += weights[i];
    }
  } else {
    for (const anchor of anchors) starts[anchor.verse] = spans[anchor.span].start;
    for (let i = 0; i < ayahs.length; i++) {
      if (matched[i] >= 0) continue;
      const prev = [...anchors].reverse().find((a) => a.verse < i);
      const next = anchors.find((a) => a.verse > i);
      const left = prev ? spans[prev.span].start : from;
      const right = next ? spans[next.span].start : to;
      const gapVerses = (next ? next.verse : ayahs.length) - (prev ? prev.verse : -1) - 1;
      const offset = i - (prev ? prev.verse : -1);
      starts[i] = left + ((right - left) * offset) / Math.max(1, gapVerses + 1);
    }
  }

  // A verse starts where its own segment starts. Audio before the first verse
  // (the isti'adha, a pause) is left uncaptioned rather than attributed to it.
  return ayahs.map((ayah, i) => {
    const start = starts[i];
    const end = i === ayahs.length - 1 ? Math.max(to, start + 0.4) : Math.max(starts[i + 1], start + 0.4);
    return { text: ayah.text, start, end, confident: matched[i] >= 0 };
  });
}

/**
 * How much of the chosen range the recitation actually supports. Below half the
 * verses matched, the range is probably not the one being recited: a monotonic
 * matcher will still return an ordered sequence, so this is the guard that stops
 * a confident-looking run of wrong verses.
 */
export function alignmentQuality(placed: Placed[]): { confident: number; total: number; suspect: boolean } {
  const total = placed.length;
  const confident = placed.filter((verse) => verse.confident).length;
  return { confident, total, suspect: total > 0 && confident * 2 < total };
}

/** Ayahs for a range, clamped to the surah's own length. */
export async function fetchRange(surah: number, first: number, last: number): Promise<Ayah[]> {
  const all = await fetchSurah(surah);
  const a = Math.max(1, Math.min(first, all.length));
  const b = Math.max(a, Math.min(last, all.length));
  return all.slice(a - 1, b);
}
