import { describe, expect, it } from "vitest";
import { alignAyahs, plain, type Ayah, type Timed } from "./quran";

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
    expect(out[0].start).toBe(SPANS[0].start);
    expect(out[out.length - 1].end).toBe(SPANS[SPANS.length - 1].end);
    for (let i = 0; i < out.length; i++) {
      expect(out[i].end).toBeGreaterThan(out[i].start);
      expect(out[i].end - out[i].start).toBeGreaterThanOrEqual(0.4);
      if (i > 0) expect(out[i].start).toBeGreaterThanOrEqual(out[i - 1].end - 0.001);
      expect(out[i].text).toBe(AYAHS[i].text);
    }
  });

  it("gives a longer ayah more of the recitation than a short one", () => {
    const out = alignAyahs(AYAHS, SPANS);
    const d = (i: number) => out[i].end - out[i].start;
    expect(d(1)).toBeGreaterThan(d(2)); // الحمد لله رب العالمين vs الرحمن الرحيم
    expect(d(6)).toBeGreaterThan(d(2)); // the long last ayah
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
    expect(plain("ٱلۡحَمۡدُ لِلَّهِ")).toBe("ٱلحمد لله");
    expect(plain("  بسم   الله ")).toBe("بسم الله");
  });
});
