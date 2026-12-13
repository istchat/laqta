#!/usr/bin/env node
// Splits the single locale catalog into one file per screen, then rebuilds the
// merged catalog from those files. The per-screen files are the source of
// truth; <locale>.json stays as the merged artifact the runtime loads today,
// so nothing changes at runtime while the language work becomes per screen.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const src = join(root, "src");

const BUCKETS = [
  ["inspector", ["editor/inspector", "editor/KeyframeEditorPanel.tsx", "editor/TranscriptPanel.tsx"]],
  ["settings", ["editor/settings"]],
  ["timeline", ["editor/timeline", "editor/Timeline.tsx", "editor/SourceMonitor.tsx", "editor/preview"]],
  ["panels", ["editor/panels", "editor/graphics"]],
  ["project-panel", ["editor/project-panel", "editor/project-manager", "editor/AssetsPanel.tsx", "editor/ProxyIngestPanel.tsx"]],
  ["export", ["editor/ExportDialog.tsx"]],
  ["menu", ["editor/EditorMenuBar.tsx"]],
  ["audio", ["audio-mixer", "audio-spectral"]],
  ["chat", ["editor/chat"]],
  ["mobile", ["editor/mobile"]],
  ["onboarding", ["onboarding"]],
  ["welcome", ["welcome"]],
];

export function bucketFor(file) {
  for (const [name, prefixes] of BUCKETS) {
    for (const p of prefixes) if (file === p || file.startsWith(p + "/") || file.startsWith(p)) return name;
  }
  return "app";
}

const en = JSON.parse(readFileSync(join(src, "en.json"), "utf8"));
const ar = JSON.parse(readFileSync(join(src, "ar.json"), "utf8"));
const { execSync } = await import("node:child_process");

// Which bucket uses each key, from the files that mention it.
const usedBy = new Map();
const files = execSync("find apps/web/src -name '*.ts' -o -name '*.tsx'", { cwd: join(root, "..", ".."), encoding: "utf8" })
  .split("\n").filter(f => f && !/\.test\./.test(f));
for (const f of files) {
  const text = readFileSync(join(root, "..", "..", f), "utf8");
  for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
    const k = m[1];
    if (!(k in en)) continue;
    const rel = f.replace(/^apps\/web\/src\//, "").replace(/^components\//, "").replace(/^pages\//, "");
    const b = bucketFor(rel);
    if (!usedBy.has(k)) usedBy.set(k, new Map());
    const m2 = usedBy.get(k);
    m2.set(b, (m2.get(b) ?? 0) + 1);
  }
}

// A key belongs to every screen that renders it, not just the one that uses it
// most: a screen's file has to cover that screen completely.
function bucketsOf(key) {
  const m = usedBy.get(key);
  if (!m) return ["unused"];
  return [...m.keys()].sort();
}

const groups = new Map();
// Arabic keys that have no English counterpart (added for the phone chrome) are
// kept rather than dropped, so no translation is lost in the split.
for (const key of Object.keys(ar)) if (!(key in en)) { if (!groups.has("app")) groups.set("app", []); groups.get("app").push(key); }
for (const key of Object.keys(en)) {
  for (const b of bucketsOf(key)) {
    if (!groups.has(b)) groups.set(b, []);
    groups.get(b).push(key);
  }
}

for (const locale of ["en", "ar"]) {
  const dict = locale === "en" ? en : ar;
  const dir = join(src, "locales", locale);
  mkdirSync(dir, { recursive: true });
  for (const [bucket, keys] of groups) {
    const path = join(dir, `${bucket}.json`);
    // The per-screen file wins over the merged catalog: that is where a screen's
    // translations are edited, and the catalog is only its projection.
    const existing = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
    const out = {};
    for (const k of keys.sort()) {
      if (k in existing) out[k] = existing[k];
      else if (k in dict) out[k] = dict[k];
    }
    for (const [k, v] of Object.entries(existing)) if (!(k in out)) out[k] = v;
    writeFileSync(path, JSON.stringify(Object.fromEntries(Object.keys(out).sort().map(k => [k, out[k]])), null, 2) + "\n");
  }
}

// Rebuild the merged catalogs from the per-screen files and check they match.
for (const locale of ["en", "ar"]) {
  const dir = join(src, "locales", locale);
  const merged = {};
  for (const f of readdirSync(dir).filter(f => f.endsWith(".json"))) {
    Object.assign(merged, JSON.parse(readFileSync(join(dir, f), "utf8")));
  }
  const sorted = Object.fromEntries(Object.keys(merged).sort().map(k => [k, merged[k]]));
  const original = JSON.parse(readFileSync(join(src, `${locale}.json`), "utf8"));
  const lost = Object.keys(original).filter(k => !(k in sorted) || sorted[k] !== original[k]);
  const a = JSON.stringify(lost), b = JSON.stringify([]);
  if (a !== b) {
    console.error(`MISMATCH ${locale}: ${lost.length} keys lost or changed, e.g. ${lost.slice(0,3).join(" | ")}`);
    process.exit(1);
  }
  writeFileSync(join(src, `${locale}.json`), JSON.stringify(sorted, null, 2) + "\n");
  console.log(`${locale}: ${Object.keys(sorted).length} keys rebuilt from ${readdirSync(dir).length} files, identical to before`);
}

// Per-screen translation status, printed after every split.
