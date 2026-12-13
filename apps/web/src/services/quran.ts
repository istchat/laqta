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
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08E1]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Put each ayah on the timeline.
 *
 * The spoken span comes from the transcription: first phrase start to last
 * phrase end. Boundaries between ayahs are spread by how much text each one
 * carries, then snapped to the nearest pause the transcription heard, so a
 * longer ayah gets more of the recitation and a pause lands where he paused.
 */
export function alignAyahs(ayahs: Ayah[], spans: Timed[]): Timed[] {
  if (!ayahs.length) return []
  if (!spans.length) return []
  const from = spans[0].start
  const to = spans[spans.length - 1].end
  if (!(to > from)) return []

  const weights = ayahs.map((a) => Math.max(1, plain(a.text).replace(/\s/g, '').length))
  const total = weights.reduce((a, b) => a + b, 0)
  const edges = spans.flatMap((s) => [s.start, s.end]).sort((a, b) => a - b)
  const snap = (t: number): number => {
    let best = t
    let bestD = 0.8
    for (const e of edges) {
      const d = Math.abs(e - t)
      if (d < bestD) {
        bestD = d
        best = e
      }
    }
    return best
  }

  const out: Timed[] = []
  let acc = 0
  for (let i = 0; i < ayahs.length; i++) {
    const start = i === 0 ? from : snap(from + (acc / total) * (to - from))
    acc += weights[i]
    const end = i === ayahs.length - 1 ? to : snap(from + (acc / total) * (to - from))
    out.push({ text: ayahs[i].text, start, end: Math.max(end, start + 0.4) })
  }
  return out
}

/** Ayahs for a range, clamped to the surah's own length. */
export async function fetchRange(surah: number, first: number, last: number): Promise<Ayah[]> {
  const all = await fetchSurah(surah)
  const a = Math.max(1, Math.min(first, all.length))
  const b = Math.max(a, Math.min(last, all.length))
  return all.slice(a - 1, b)
}
