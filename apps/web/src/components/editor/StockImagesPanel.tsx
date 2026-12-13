import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, Button, Input } from "@openreel/ui";
import { ExternalLink, Search } from "lucide-react";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import { useTimelineStore } from "../../stores/timeline-store";
import {
  downloadStockImage,
  searchStockImages,
  type LicenseFilter,
  type StockImage,
  type StockImageOrigin,
} from "../../services/stock-images";
import { useT } from "@openreel/i18n/react";

const ORIGIN_LABELS: Record<StockImageOrigin, string> = {
  openverse: "Openverse",
  wikimedia: "Wikimedia Commons",
};

/**
 * Free still images with no credential: Openverse first, Wikimedia Commons as the fallback.
 * Every card names the provider that answered, and a failed search says so instead of
 * rendering as an empty grid.
 */
export function StockImagesPanel() {
  const t = useT();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<StockImage[]>([]);
  const [fallbackReason, setFallbackReason] = useState<"" | "unreachable" | "empty">("");
  const [nextOffset, setNextOffset] = useState<number>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [licenseFilter, setLicenseFilter] = useState<LicenseFilter>("commercial");
  const searchedQuery = useRef("nature");
  const searchRequest = useRef<AbortController | null>(null);
  const importRequest = useRef<AbortController | null>(null);
  const exporting = useUIStore((state) => state.exportState.isExporting);
  const lockedReason = useTimelineStore((state) => state.playbackLockedReason);

  const runSearch = useCallback(async (term: string, offset = 0, append = false) => {
    searchRequest.current?.abort();
    const request = new AbortController();
    searchRequest.current = request;
    searchedQuery.current = term;
    setLoading(true);
    setError("");
    if (!append) {
      setResults([]);
      setNextOffset(undefined);
      setFallbackReason("");
    }
    try {
      const page = await searchStockImages(term, request.signal, offset, "openverse", licenseFilter);
      if (searchRequest.current !== request || request.signal.aborted) return;
      setFallbackReason(page.fallbackReason ?? "");
      setResults((previous) =>
        append ? [...previous, ...page.items.filter((item) => !previous.some((old) => old.id === item.id))] : page.items,
      );
      setNextOffset(page.nextOffset);
    } catch (cause) {
      if (searchRequest.current === request && !request.signal.aborted)
        setError(cause instanceof Error ? cause.message : "Could not search images. Try again.");
    } finally {
      if (searchRequest.current === request) setLoading(false);
    }
  }, [licenseFilter]);

  useEffect(() => {
    void runSearch("nature");
    return () => {
      searchRequest.current?.abort();
      searchRequest.current = null;
      importRequest.current?.abort();
      importRequest.current = null;
    };
  }, [runSearch]);

  const addImage = async (item: StockImage) => {
    if (importRequest.current || useUIStore.getState().exportState.isExporting || useTimelineStore.getState().playbackLockedReason)
      return;
    const owner = useProjectStore.getState();
    const request = new AbortController();
    importRequest.current = request;
    const owns = () =>
      importRequest.current === request &&
      !request.signal.aborted &&
      useProjectStore.getState().project.id === owner.project.id &&
      useProjectStore.getState().actionExecutor === owner.actionExecutor &&
      !useUIStore.getState().exportState.isExporting &&
      !useTimelineStore.getState().playbackLockedReason;
    setBusy(item.id);
    setError("");
    setStatus(t("Preparing the image…"));
    try {
      const existing = owner.project.mediaLibrary.items.find(
        (media) => media.metadata.stockSource?.id === item.credit.id && media.type === "image" && !media.isPlaceholder && !media.isPending,
      );
      let mediaId = existing?.id;
      if (!mediaId) {
        const file = await downloadStockImage(item, request.signal);
        if (!owns()) return;
        setStatus(t("Importing the image…"));
        const result = await owner.importMedia(file, (stage) => { if (owns()) setStatus(stage); }, { stockSource: item.credit }, { signal: request.signal, isCurrent: owns });
        if (!owns()) return;
        if (!result.success || !result.actionId)
          throw new Error(result.error?.message || "Could not import the image. Try again.");
        mediaId = result.actionId;
      }
      if (!owns()) return;
      const placement = await useProjectStore.getState().addClipToNewTrack(mediaId);
      if (!owns()) return;
      if (!placement.success)
        throw new Error(placement.error?.message || "The image is in Project media. Add it to the timeline when the editor is ready.");
      setStatus(t("Added {name} to the timeline.", { name: item.title }));
    } catch (cause) {
      if (owns()) setError(cause instanceof Error ? cause.message : "Could not import the image. Try again.");
    } finally {
      if (importRequest.current === request) {
        importRequest.current = null;
        setBusy(null);
      }
    }
  };

  return (
    <div className="stock-images-panel flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-2.5 pb-3">
      <form
        className="flex"
        onSubmit={(event) => {
          event.preventDefault();
          void runSearch(query);
        }}
      >
        <div className="workspace-search min-w-0 flex-1">
          <Search />
          <Input
            aria-label={t("Search stock images")}
            placeholder={t("Search free images")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </form>
      <div className="flex items-center gap-1.5" role="group" aria-label={t("Licence")}>
        <Button size="sm" variant={licenseFilter === "commercial" ? "secondary" : "ghost"} aria-pressed={licenseFilter === "commercial"} onClick={() => setLicenseFilter("commercial")}>
          {t("Commercial use only")}
        </Button>
        <Button size="sm" variant={licenseFilter === "all" ? "secondary" : "ghost"} aria-pressed={licenseFilter === "all"} onClick={() => setLicenseFilter("all")}>
          {t("All licences")}
        </Button>
      </div>
      <p className="text-[11px] text-fg-muted">
        {t("Free images from Openverse and Wikimedia Commons. Check each licence and credit.")}
      </p>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
          <Button variant="ghost" size="sm" onClick={() => void runSearch(searchedQuery.current)}>
            {t("Retry search")}
          </Button>
        </Alert>
      )}
      {!error && fallbackReason && (
        <p role="status" className="text-[11px] text-fg-2">
          {fallbackReason === "empty"
            ? t("Openverse found nothing for this search, so these come from Wikimedia Commons.")
            : t("Openverse is not answering right now, so these come from Wikimedia Commons.")}
        </p>
      )}
      {status && (
        <p role="status" className="text-[11px] text-fg-2">
          {status}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {results.map((item) => (
          <article key={item.id} className="overflow-hidden rounded-md border border-border bg-bg-2">
            <div className="relative aspect-video bg-black">
              {/* crossOrigin: the app is served with Cross-Origin-Embedder-Policy: require-corp, so a
                  cross-origin <img> without CORS is blocked and every thumbnail stays blank.
                  onError: a thumbnail that still cannot load leaves the card's title and licence
                  visible rather than a broken-image glyph, which reads as the result being unusable. */}
              <img
                src={item.thumbnailUrl}
                alt={item.title}
                loading="lazy"
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
                onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
              />
            </div>
            <div className="space-y-1 p-2">
              <p className="line-clamp-2 text-[11px] font-medium">{item.title}</p>
              <p className="text-[10px] text-fg-muted">
                {ORIGIN_LABELS[item.origin]} · {item.credit.license}
              </p>
              {!item.commercialUse && (
                <p className="text-[10px] font-medium text-status-error">{t("Not allowed for commercial use")}</p>
              )}
              {item.shareAlike && (
                <p className="text-[10px] text-fg-2">{t("Share-alike: derivatives must carry the same licence")}</p>
              )}
              <div className="flex items-center gap-1">
                <Button size="sm" variant="secondary" disabled={busy !== null || exporting || Boolean(lockedReason)} onClick={() => void addImage(item)}>
                  {busy === item.id ? t("Adding…") : t("Add")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => window.open(item.credit.pageUrl, "_blank", "noopener,noreferrer")} aria-label={t("Open the source page for {name}", { name: item.title })}>
                  <ExternalLink size={13} />
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {loading && (
        <p role="status" className="text-[11px] text-fg-muted">
          {t("Searching images…")}
        </p>
      )}
      {!loading && !error && !results.length && (
        <p className="text-[11px] text-fg-muted">{t("No images found. Try another search.")}</p>
      )}
      {nextOffset !== undefined && (
        <Button size="sm" variant="secondary" disabled={loading} onClick={() => void runSearch(searchedQuery.current, nextOffset, true)}>
          {t("Load more images")}
        </Button>
      )}
    </div>
  );
}
