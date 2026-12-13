import { describe, expect, it } from "vitest";
import { alignAyahs, alignmentQuality, plain, type Ayah, type Timed } from "./quran";

// The spans the fast model produced for the 51.9s Al-Fatiha recitation, verbatim
// from the phone review pane on 6535bd7.
const SPANS: Timed[] = [
  { text: "192] أعوه بالله من الشيطان الرودي", start: 7.0, end: 12.6 },
  { text: "بسم الله الروح من الروح من", start: 13.3, end: 18.4 },
  { text: "192] الحمد لله رب العالم", start: 19.1, end: 24.0 },
  { text: "بسم الله الروح من", start: 24.7, end: 28.6 },
  { text: "بسم الله الروح من بسم الله الروح من ملك يومدين", start: 29.3, end: 33.4 },
  { text: "إيئا كان عبود وإيئا كان استعين", start: 34.0, end: 40.1 },
  { text: "إيهدنا الصراق المستطين", start: 40.7, end: 45.6 },
  { text: "صراق الذين أن عمت عليهم ويرنا وضوب عليهم ولمضال", start: 46.2, end: 51.4 },
];

const AYAHS: Ayah[] = [
  { id: 1, text: "بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ" },
  { id: 2, text: "ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ" },
  { id: 3, text: "ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ" },
  { id: 4, text: "مَٰلِكِ يَوۡمِ ٱلدِّينِ" },
  { id: 5, text: "إِيَّاكَ نَعۡبُدُ وَإِيَّاكَ نَسۡتَعِينُ" },
  { id: 6, text: "ٱهۡدِنَا ٱلصِّرَٰطَ ٱلۡمُسۡتَقِيمَ" },
  { id: 7, text: "صِرَٰطَ ٱلَّذِينَ أَنۡعَمۡتَ عَلَيۡهِمۡ غَيۡرِ ٱلۡمَغۡضُوبِ عَلَيۡهِمۡ وَلَا ٱلضَّآلِّينَ" },
];

describe("alignAyahs", () => {
  it("places every ayah inside the spoken span, in order, with no cuts", () => {
    const out = alignAyahs(AYAHS, SPANS);
    expect(out).toHaveLength(AYAHS.length);
    // The first verse starts where its own segment starts, not at the top of the file.
    expect(out[0].start).toBe(SPANS[1].start);
    expect(out[out.length - 1].end).toBe(SPANS[SPANS.length - 1].end);
    for (let i = 0; i < out.length; i++) {
      expect(out[i].end).toBeGreaterThan(out[i].start);
      expect(out[i].end - out[i].start).toBeGreaterThanOrEqual(0.4);
      if (i > 0) expect(out[i].start).toBeGreaterThanOrEqual(out[i - 1].end - 0.001);
      expect(out[i].text).toBe(AYAHS[i].text);
    }
  });

  it("keeps matched verses in transcript order", () => {
    const out = alignAyahs(AYAHS, SPANS);
    const starts = out.map((a) => a.start);
    for (let i = 1; i < starts.length; i++) expect(starts[i]).toBeGreaterThanOrEqual(starts[i - 1]);
  });

  it("snaps boundaries to a pause the transcription heard", () => {
    const edges = new Set(SPANS.flatMap((s) => [s.start, s.end]).map((t) => t.toFixed(2)));
    const out = alignAyahs(AYAHS, SPANS);
    const interior = out.slice(1).map((a) => a.start.toFixed(2));
    expect(interior.some((t) => edges.has(t))).toBe(true);
  });

  it("returns nothing without spans or ayahs", () => {
    expect(alignAyahs(AYAHS, [])).toEqual([]);
    expect(alignAyahs([], SPANS)).toEqual([]);
  });
});

describe("plain", () => {
  it("drops diacritics so two spellings compare", () => {
    expect(plain("ٱلۡحَمۡدُ لِلَّهِ")).toBe("الحمد لله"); // alef wasla folded
    expect(plain("  بسم   الله ")).toBe("بسم الله");
  });
});

describe("alignAyahs with a repeating transcript", () => {
  it("does not slide the verse order when the model repeats a phrase", () => {
    const out = alignAyahs(AYAHS, SPANS);
    // Verse 1 is the basmala and must land on the first basmala segment (13.3s),
    // not on the repeat at 24.7s.
    expect(out[0].start).toBe(SPANS[1].start);
    expect(out[0].confident).toBe(true);
    // Verse 2 is الحمد لله رب العالمين, heard at 19.1s.
    expect(out[1].start).toBe(SPANS[2].start);
    expect(out[1].confident).toBe(true);
    // The repeat at 24.7s must not be taken as verse 1 again: no verse starts there
    // except a verse that legitimately follows.
    expect(out.filter((a) => a.start === SPANS[3].start && a.confident).length).toBeLessThanOrEqual(1);
  });

  it("flags a verse it could not match instead of guessing silently", () => {
    const out = alignAyahs(AYAHS, SPANS);
    const unsure = out.filter((a) => !a.confident);
    expect(unsure.length).toBeGreaterThan(0);
    // and the flag never lands on the ayah the transcript clearly contains
    expect(out[1].confident).toBe(true);
  });

  it("keeps the verses contiguous so no cut opens between them", () => {
    const out = alignAyahs(AYAHS, SPANS);
    for (let i = 1; i < out.length; i++) expect(out[i].start).toBeCloseTo(out[i - 1].end, 5);
    expect(out[0].start).toBe(SPANS[1].start);
    expect(out[out.length - 1].end).toBe(SPANS[SPANS.length - 1].end);
  });
});

describe("alignmentQuality", () => {
  it("calls a range suspect when fewer than half the verses matched", () => {
    const out = alignAyahs(AYAHS, SPANS);
    const q = alignmentQuality(out);
    // 4 of 7 confident on the real transcript: exactly at the boundary, not suspect.
    expect(q).toEqual({ confident: 4, total: 7, suspect: false });
    // Wrong surah for this recitation: nothing matches, so every verse is suspect.
    const wrong = alignAyahs(
      [
        { id: 1, text: "قُلۡ هُوَ ٱللَّهُ أَحَدٌ" },
        { id: 2, text: "ٱللَّهُ ٱلصَّمَدُ" },
        { id: 3, text: "لَمۡ يَلِدۡ وَلَمۡ يُولَدۡ" },
        { id: 4, text: "وَلَمۡ يَكُن لَّهُۥ كُفُوًا أَحَدٌ" },
      ],
      SPANS,
    );
    expect(alignmentQuality(wrong).suspect).toBe(true);
  });
});
