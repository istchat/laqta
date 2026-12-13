import type { StockMediaSource } from "@openreel/core";

/**
 * Free still images, searched without a credential. Openverse aggregates CC-licensed
 * images from many providers; Wikimedia Commons is the fallback when Openverse is down,
 * rate-limited or returns nothing usable. Every result carries the provider that answered
 * so the panel can say where an image came from rather than presenting an anonymous grid.
 */

export type StockImageOrigin = "openverse" | "wikimedia";

/**
 * Commercial use is the default, not a preference: the person publishing these images earns from
 * the video they end up in, and a NonCommercial image inside a monetised video is a claim against
 * their channel. "all" is available deliberately, and every item carries its own flags so the panel
 * can say what the licence allows before the image is added.
 */
export type LicenseFilter = "commercial" | "all";

/** NC and SA read off the licence name: "CC BY-NC-SA 2.0", "CC BY-SA 4.0", "CC0", "Public domain". */
export function licenseFlags(license: string): { commercialUse: boolean; shareAlike: boolean } {
  const text = license.toLowerCase();
  const nonCommercial = /(^|[^a-z])nc([^a-z]|$)/.test(text) || /non-?commercial/.test(text);
  const shareAlike = /(^|[^a-z])sa([^a-z]|$)/.test(text) || /share-?alike/.test(text);
  return { commercialUse: !nonCommercial, shareAlike };
}

export interface StockImage {
  id: string;
  title: string;
  thumbnailUrl: string;
  downloadUrl: string;
  width: number;
  height: number;
  origin: StockImageOrigin;
  /** False for a NonCommercial licence: the card must say so before the image is added. */
  commercialUse: boolean;
  /** True for ShareAlike: derivatives must carry the same licence, which the credit states. */
  shareAlike: boolean;
  credit: StockMediaSource;
}

export interface StockImagePage {
  items: StockImage[];
  /** The provider that answered. "wikimedia" means Openverse failed and the fallback did not. */
  origin: StockImageOrigin;
  nextOffset?: number;
  /**
   * Why Openverse was skipped when the fallback answered: it could not be reached, or it had
   * nothing usable. A code rather than a sentence, so the panel can say it in the app's language.
   */
  fallbackReason?: "unreachable" | "empty";
}

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue =>
  value && typeof value === "object" ? (value as RecordValue) : {};
const positive = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const OPENVERSE_PAGE_SIZE = 12;
const COMMONS_PAGE_SIZE = 12;

function httpsUrl(value: unknown, hosts?: readonly string[]): string | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return;
    if (hosts && !hosts.includes(url.hostname)) return;
    return url.href;
  } catch {
    return;
  }
}

function plainText(value: unknown, limit = 200): string {
  if (typeof value !== "string") return "";
  // Detached HTML is never rendered or attached to the application document.
  const doc = new DOMParser().parseFromString(value.slice(0, 20000), "text/html");
  doc.querySelectorAll("script,style,img,iframe,object").forEach((node) => node.remove());
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
}

function openverseCredit(item: RecordValue, title: string): StockMediaSource {
  const license = plainText(item.license, 20);
  const version = plainText(item.license_version, 10);
  const upstream = plainText(item.source, 40);
  return {
    provider: "openverse",
    id: String(item.id ?? ""),
    title,
    creator: upstream ? `${plainText(item.creator) || "Unknown"} (${upstream})` : plainText(item.creator) || "Unknown",
    pageUrl: httpsUrl(item.foreign_landing_url) ?? "",
    license: license ? `CC ${license.toUpperCase()}${version ? ` ${version}` : ""}` : "See the source page",
    licenseUrl: httpsUrl(item.license_url) ?? "",
  };
}

function parseOpenverseImage(value: unknown): StockImage | undefined {
  const item = record(value);
  const id = typeof item.id === "string" ? item.id : "";
  const title = plainText(item.title) || "Untitled image";
  const downloadUrl = httpsUrl(item.url);
  if (!id || !downloadUrl) return;
  const thumbnailUrl = httpsUrl(item.thumbnail) ?? downloadUrl;
  const credit = openverseCredit(item, title);
  return {
    id: `openverse:${id}`,
    title,
    thumbnailUrl,
    downloadUrl,
    width: positive(item.width),
    height: positive(item.height),
    origin: "openverse",
    ...licenseFlags(credit.license),
    credit,
  };
}

async function searchOpenverse(
  query: string,
  signal: AbortSignal,
  offset: number,
  filter: LicenseFilter = "commercial",
): Promise<StockImagePage> {
  const url = new URL("https://api.openverse.org/v1/images/");
  url.search = new URLSearchParams({
    q: query.trim().slice(0, 200) || "nature",
    page_size: String(OPENVERSE_PAGE_SIZE),
    page: String(Math.floor(Math.max(0, offset) / OPENVERSE_PAGE_SIZE) + 1),
    // Openverse filters by what the licence permits; "commercial" excludes every NC image server-side.
    license_type: filter === "commercial" ? "commercial,modification" : "all",
  }).toString();
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(`Openverse answered ${response.status}`);
  const data = record(await response.json());
  if (!Array.isArray(data.results)) throw new Error("Openverse returned an unreadable response");
  const items = data.results
    .map(parseOpenverseImage)
    .filter((item): item is StockImage => Boolean(item));
  const nextOffset =
    typeof data.page_count === "number" && data.page_count * OPENVERSE_PAGE_SIZE > offset + items.length
      ? offset + OPENVERSE_PAGE_SIZE
      : undefined;
  return { items, origin: "openverse", ...(nextOffset !== undefined ? { nextOffset } : {}) };
}

function commonsCredit(info: RecordValue, title: string, pageUrl: string): StockMediaSource {
  const metadata = record(info.extmetadata);
  const field = (name: string, limit = 200) => plainText(record(metadata[name]).value, limit);
  const license = field("LicenseShortName", 40);
  return {
    provider: "wikimedia-commons",
    id: pageUrl,
    title,
    creator: field("Artist") || "Unknown",
    pageUrl,
    license: license || "See the source page",
    licenseUrl: httpsUrl(field("LicenseUrl", 300)) ?? "",
  };
}

function parseCommonsImage(value: unknown): StockImage | undefined {
  const page = record(value);
  const info = record(Array.isArray(page.imageinfo) ? page.imageinfo[0] : undefined);
  const pageUrl = httpsUrl(info.descriptionurl, ["commons.wikimedia.org"]);
  const downloadUrl = httpsUrl(info.url, ["upload.wikimedia.org"]);
  if (!pageUrl || !downloadUrl) return;
  const rawTitle = plainText(page.title, 300).replace(/^File:/, "");
  const title = rawTitle.replace(/\.[a-z0-9]{2,5}$/i, "") || "Untitled image";
  const credit = commonsCredit(info, title, pageUrl);
  return {
    id: `wikimedia:${pageUrl}`,
    title,
    thumbnailUrl: httpsUrl(info.thumburl, ["upload.wikimedia.org", "thumb.wikimedia.org"]) ?? downloadUrl,
    downloadUrl,
    width: positive(info.width),
    height: positive(info.height),
    origin: "wikimedia",
    ...licenseFlags(credit.license),
    credit,
  };
}

async function searchCommons(
  query: string,
  signal: AbortSignal,
  offset: number,
): Promise<StockImagePage> {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    origin: "*",
    maxlag: "5",
    generator: "search",
    gsrsearch: `${query.trim().slice(0, 200) || "nature"} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: String(COMMONS_PAGE_SIZE),
    gsroffset: String(Math.max(0, Math.floor(offset))),
    prop: "imageinfo",
    iiprop: "url|size|extmetadata",
    iiurlwidth: "480",
  }).toString();
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(`Wikimedia Commons answered ${response.status}`);
  const data = record(await response.json());
  if (data.error) throw new Error("Wikimedia Commons reported an error");
  const pages = record(data.query).pages;
  const sorted = [...(Array.isArray(pages) ? pages : [])].sort(
    (a, b) => positive(record(a).index) - positive(record(b).index),
  );
  const nextOffset = record(data.continue).gsroffset;
  return {
    items: sorted.map(parseCommonsImage).filter((item): item is StockImage => Boolean(item)),
    origin: "wikimedia",
    ...(typeof nextOffset === "number" && nextOffset > offset ? { nextOffset } : {}),
  };
}

/**
 * Openverse first, Wikimedia Commons as the fallback. A failure from the preferred provider is
 * reported in `fallbackReason` instead of being hidden, and both failing throws one message that
 * names both sources so the panel can say image search is unavailable rather than show an empty grid.
 */
export async function searchStockImages(
  query: string,
  signal: AbortSignal,
  offset = 0,
  preferred: StockImageOrigin = "openverse",
  filter: LicenseFilter = "commercial",
): Promise<StockImagePage> {
  const allowed = (page: StockImagePage): StockImagePage => ({
    ...page,
    items: filter === "commercial" ? page.items.filter((item) => item.commercialUse) : page.items,
  });
  if (preferred === "wikimedia") return allowed(await searchCommons(query, signal, offset));
  try {
    const page = allowed(await searchOpenverse(query, signal, offset, filter));
    if (page.items.length > 0) return page;
    return { ...allowed(await searchCommons(query, signal, offset)), fallbackReason: "empty" };
  } catch (cause) {
    if (signal.aborted) throw cause;
    try {
      return { ...allowed(await searchCommons(query, signal, offset)), fallbackReason: "unreachable" };
    } catch (fallbackCause) {
      if (signal.aborted) throw fallbackCause;
      throw new Error(
        "Image search is unavailable right now: Openverse and Wikimedia Commons both failed. Video search and the rest of the editor still work.",
      );
    }
  }
}

/** Downloads are bounded, abortable, and must come back as an image; never import an HTML error page. */
export async function downloadStockImage(
  item: StockImage,
  signal: AbortSignal,
): Promise<File> {
  const url = httpsUrl(item.downloadUrl);
  if (!url) throw new Error("This image source is unavailable.");
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(`Could not download the image (${response.status}). Try again.`);
  const mime = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!mime.startsWith("image/")) {
    await response.body?.cancel();
    throw new Error("The image source did not return an image.");
  }
  const total = Number(response.headers.get("Content-Length")) || undefined;
  if (total && total > MAX_IMAGE_BYTES) {
    await response.body?.cancel();
    throw new Error("This image exceeds the 40 MB limit. Choose another one.");
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error("The image download was empty. Try again.");
  if (blob.size > MAX_IMAGE_BYTES) throw new Error("This image exceeds the 40 MB limit. Choose another one.");
  const extension = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/gif" ? "gif" : "jpg";
  const basename =
    item.title.replace(/[\p{Cc}/\\:*?"<>|]/gu, "_").trim().slice(0, 140) || "image";
  return new File([blob], `${basename}.${extension}`, { type: mime });
}

/** The credit line kept on the imported media item, so the licence travels with the picture. */
export function stockImageCreditText(item: StockImage): string {
  const { credit } = item;
  const obligations = [
    item.commercialUse ? "" : "NOT FOR COMMERCIAL USE",
    item.shareAlike ? "SHARE-ALIKE: derivatives must carry the same licence" : "",
  ].filter(Boolean);
  return `${credit.title} — ${credit.creator}\n${credit.pageUrl}\n${credit.license}${credit.licenseUrl ? ` · ${credit.licenseUrl}` : ""}${obligations.length ? `\n${obligations.join(" · ")}` : ""}`;
}
