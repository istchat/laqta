import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  Button, Dialog, DialogContent, DialogTitle, Popover, PopoverContent, PopoverTrigger,
  ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Switch, ToggleGroup, ToggleGroupItem, Textarea,
} from "@openreel/ui";
import { SUBTITLE_STYLE_PRESETS } from "@openreel/core";
import { useProjectStore } from "../../../stores/project-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { useUIStore } from "../../../stores/ui-store";
import { WHISPER_MODELS } from "../../../workers/whisper-models";
import { CAPTION_STYLE_PRESETS, WHISPER_LANGUAGES, type AutoCaptionControls } from "../inspector/useAutoCaptions";
import { MobileEditorIcon } from "./MobileEditorIcon";
import "./mobile-tools.css";
import "./mobile-captions.css";
import { useT } from "@openreel/i18n/react";

const styles = [
  { id: "default", label: "Classic", sample: "Aa" },
  { id: "pop-words", label: "Pop", sample: "Aa" },
  { id: "bold", label: "Bold", sample: "AA" },
  { id: "minimal", label: "Minimal", sample: "aa" },
];
export function MobileCaptionSheet({ open, onOpenChange, controls: c, manualEditor, words, onWordsChange }: {
  open: boolean; onOpenChange: (open: boolean) => void; controls: AutoCaptionControls;
  manualEditor: ReactNode; words: number; onWordsChange: (value: number) => void;
}) {
  const t = useT();
  const contentRef = useRef<HTMLDivElement>(null);
  const [sheetTop, setSheetTop] = useState(() => 58 + Math.round(window.innerWidth * 9 / 16));
  useEffect(() => {
    const resize = () => setSheetTop(58 + Math.round(window.innerWidth * 9 / 16));
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const [mode, setMode] = useState("auto");
  const [surah, setSurah] = useState("1");
  const [ayahFrom, setAyahFrom] = useState("1");
  const [ayahTo, setAyahTo] = useState("7");
  const [manualDraft, setManualDraft] = useState("");
  const [addingManual, setAddingManual] = useState(false);
  const [manualError, setManualError] = useState("");
  const manualBusy = useRef(false);
  const android = /Android/i.test(navigator.userAgent);
  const busy = c.workerState === "loading" || c.isTranscribing || c.isAdding || addingManual;
  const language = t(WHISPER_LANGUAGES.find(item => item.code === c.selectedLanguage)?.name ?? c.selectedLanguage);
  const addManual = async () => {
    const text = manualDraft.trim(), store = useProjectStore.getState(), timeline = useTimelineStore.getState();
    if (!text || busy || manualBusy.current || timeline.playbackLockedReason || useUIStore.getState().exportState.isExporting) return;
    manualBusy.current = true; setAddingManual(true); setManualError(""); timeline.pause();
    const time = timeline.playheadPosition;
    store.beginHistoryGroup("Add manual caption"); timeline.lockPlayback("Adding caption");
    try {
      const created = await store.addSubtitle({ id: crypto.randomUUID(), text, startTime: time, endTime: time + 3,
        style: SUBTITLE_STYLE_PRESETS[c.selectedStyle === "pop-words" ? "modern" : c.selectedStyle],
        ...(c.highlightWords ? { animationStyle: "word-by-word" as const } : {}),
      }, { captionSource: "manual", captionMaxWordsPerLine: words });
      if (!created) throw new Error("Could not add the caption. Try again.");
      if (c.referenceTextStyle) useProjectStore.getState().updateTextStyle(created.id, c.referenceTextStyle);
      setManualDraft("");
    } catch (error) { setManualError(error instanceof Error ? error.message : "Could not add the caption."); }
    finally { store.endHistoryGroup(); timeline.unlockPlayback(); manualBusy.current = false; setAddingManual(false); }
  };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent ref={contentRef} hideCloseButton aria-describedby={undefined}
      className="mobile-editor-sheet mobile-caption-sheet" overlayClassName="mobile-caption-scrim"
      data-platform={android ? "android" : "ios"}
      style={{ "--mobile-sheet-top": `min(${sheetTop}px, calc(100dvh - 320px))` } as CSSProperties}
      onOpenAutoFocus={event => { event.preventDefault(); contentRef.current?.focus({ preventScroll: true }); }}>
      <div className="mobile-sheet-grabber" aria-hidden><span/></div>
      <div className="mobile-sheet-heading"><DialogTitle>{t("Captions")}</DialogTitle><Button variant="ghost" onClick={() => onOpenChange(false)} aria-label={t("Close captions")}>{android ? <MobileEditorIcon name="close" size={20}/> : t("Done")}</Button></div>
      <ScrollArea className="mobile-sheet-scroll">
        <div className="mobile-caption-content">
          <ToggleGroup type="single" value={mode} onValueChange={value => { if (value) setMode(value); }} className="mobile-caption-modes" aria-label={t("Caption mode")}>
            <ToggleGroupItem value="auto">{t("Auto")}</ToggleGroupItem><ToggleGroupItem value="manual">{t("Manual")}</ToggleGroupItem>
          </ToggleGroup>
          {mode === "auto" ? <>
            <Popover><PopoverTrigger asChild><Button variant="secondary" className="mobile-caption-language" aria-label={t("Caption language and model options")}><span>{t("Spoken language")}</span><span>{language} ›</span></Button></PopoverTrigger>
              <PopoverContent className="mobile-caption-options" align="center" collisionPadding={16}>
                <label>{t("Spoken language")}<Select value={c.selectedLanguage} onValueChange={c.setSelectedLanguage} disabled={busy}><SelectTrigger aria-label={t("Caption language")}><SelectValue/></SelectTrigger><SelectContent>{WHISPER_LANGUAGES.map(item => <SelectItem key={item.code} value={item.code}>{t(item.name)}</SelectItem>)}</SelectContent></Select></label>
                <label>{t("Local caption model")}<Select value={c.selectedModel} onValueChange={c.handleModelChange} disabled={busy}><SelectTrigger aria-label={t("Local caption model")}><SelectValue/></SelectTrigger><SelectContent>{Object.entries(WHISPER_MODELS).map(([id, model]) => <SelectItem key={id} value={id}>{t(model.label)}</SelectItem>)}</SelectContent></Select></label>
                <p>{c.modelStatus}</p>
                {c.workerState === "idle" && <Button variant="secondary" disabled={busy} onClick={() => void c.handlePrepareModel()}>{t("Download")} {WHISPER_MODELS[c.selectedModel].shortLabel}</Button>}
                <label>{t("Maximum words per caption")}<Select value={String(words)} onValueChange={value => onWordsChange(Number(value))} disabled={busy}><SelectTrigger aria-label={t("Maximum words per caption")}><SelectValue/></SelectTrigger><SelectContent>{Array.from({ length: 10 }, (_, i) => <SelectItem key={i} value={String(i + 2)}>{i + 2}</SelectItem>)}</SelectContent></Select></label>
                <label>{t("All caption styles")}<Select value={c.selectedStyle} onValueChange={c.setSelectedStyle} disabled={busy}><SelectTrigger aria-label={t("Caption style")}><SelectValue/></SelectTrigger><SelectContent>{CAPTION_STYLE_PRESETS.map(id => <SelectItem key={id} value={id}>{id === "pop-words" ? t("Pop") : id === "default" ? t("Classic") : id[0].toUpperCase() + id.slice(1)}</SelectItem>)}</SelectContent></Select></label>
                <p>{t("Models run locally. Downloads are cached in this browser. Filler cleanup changes caption text only.")}</p>
              </PopoverContent>
            </Popover>
            <div className="mobile-caption-styles"><span>{t("Style")}</span><div>{styles.map(style => <Button variant="outline" key={style.id} className={`mobile-caption-style style-${style.id}`} aria-pressed={c.selectedStyle === style.id} disabled={busy} onClick={() => c.setSelectedStyle(style.id)}><span>{style.sample}</span><span>{t(style.label)}</span></Button>)}</div></div>
            <label className="mobile-caption-toggle"><span>{t("Highlight each word as it’s spoken")}</span><Switch checked={c.highlightWords} onCheckedChange={c.setHighlightWords} disabled={busy} aria-label={t("Highlight each word as it’s spoken")}/></label>
            <label className="mobile-caption-toggle" title={t("Remove um and uh from caption text; source audio stays unchanged")}><span>{t("Remove filler words (um, uh)")}</span><Switch checked={c.removeFillers} onCheckedChange={c.setRemoveFillers} disabled={busy} aria-describedby="caption-filler-help" aria-label={t("Remove filler words (um, uh)")}/></label>
            <span id="caption-filler-help" className="sr-only">{t("Changes caption text only. Source audio and caption timing stay unchanged.")}</span>
            {c.segments.length > 0 && <div className="mobile-caption-status" aria-label={t("Quran text")}>
              <p>{t("Take the words from the mushaf, and the timing from the recitation.")}</p>
              <div className="flex items-end gap-2">
                <label className="flex-1"><span className="mb-1 block text-[11px] text-fg-3">{t("Surah")}</span><input aria-label={t("Surah number")} inputMode="numeric" value={surah} onChange={event => setSurah(event.currentTarget.value)} style={{ fontSize: 16 }} className="w-full rounded border border-border bg-bg-2 px-2 py-1"/></label>
                <label className="flex-1"><span className="mb-1 block text-[11px] text-fg-3">{t("From ayah")}</span><input aria-label={t("From ayah")} inputMode="numeric" value={ayahFrom} onChange={event => setAyahFrom(event.currentTarget.value)} style={{ fontSize: 16 }} className="w-full rounded border border-border bg-bg-2 px-2 py-1"/></label>
                <label className="flex-1"><span className="mb-1 block text-[11px] text-fg-3">{t("To ayah")}</span><input aria-label={t("To ayah")} inputMode="numeric" value={ayahTo} onChange={event => setAyahTo(event.currentTarget.value)} style={{ fontSize: 16 }} className="w-full rounded border border-border bg-bg-2 px-2 py-1"/></label>
              </div>
              <Button className="mobile-caption-secondary" disabled={busy} onClick={() => void c.applyQuranVerses({ surah: Number(surah), first: Number(ayahFrom), last: Number(ayahTo) })}>{t("Use the mushaf text")}</Button>
              {c.quranQuality?.suspect && <p role="status" className="text-red-400">{t("Only {confident} of {total} verses matched the recitation. Check the surah and the ayah range.", { confident: String(c.quranQuality.confident), total: String(c.quranQuality.total) })}</p>}
            </div>}
            {c.error && <p role="alert" className="mobile-caption-error">{c.error}</p>}
            {c.languageMismatch && !busy && <div role="status" className="mobile-caption-status"><p>{t("This clip does not sound like Arabic speech. Pick another spoken language, or add the transcript anyway.")}</p><div className="flex gap-2"><Button className="mobile-caption-secondary" onClick={c.dismissLanguageMismatch}>{t("Try another language")}</Button><Button className="mobile-caption-secondary" onClick={c.acceptMismatchedTranscript}>{t("Add anyway")}</Button></div></div>}
            {c.noSpeech && !busy && <div role="status" className="mobile-caption-status"><p>{t("No speech was found in this clip. Try again, or pick another clip from the timeline.")}</p><Button className="mobile-caption-secondary" onClick={() => { c.dismissNoSpeech(); void c.handleTranscribe(); }}>{t("Try again")}</Button></div>}
            {c.segments.length > 0 && <div className="mobile-caption-review" aria-label={t("Generated caption review")}><p>{t("Review captions ·")} {c.sourceName}</p><div>{c.segments.map((segment, i) => <p key={`${segment.startTime}-${i}`}><span>{segment.startTime.toFixed(1)}s</span>{segment.confidence < 1 && <span className="mobile-caption-unsure" title={t("This verse may not match the recitation")} aria-label={t("This verse may not match the recitation")}>؟</span>} {segment.text}</p>)}</div></div>}
            <Button className="mobile-caption-primary" disabled={busy || c.mutationBlocked || Boolean(c.quranQuality?.suspect) || (!c.segments.length && !c.canTranscribe)} onClick={() => void (c.segments.length ? c.handleAddToTimeline() : c.handleTranscribe())}>{c.isAdding ? t("Adding captions…") : c.isTranscribing || c.workerState === "loading" ? t("Generating captions…") : c.segments.length ? t("Add captions to timeline") : t("Generate captions")}</Button>
            {(c.isTranscribing || c.workerState === "loading") && <Button variant="secondary" className="mobile-caption-secondary" onClick={c.cancel}>{t("Cancel")}</Button>}
            {c.progressMessage && <p role="status" className="mobile-caption-status">{c.progressMessage}</p>}
            {!c.canTranscribe && !c.segments.length && !busy && <p className="mobile-caption-status">{t("Select a connected video or audio clip to generate captions.")}</p>}
          </> : <div className="mobile-manual-captions">
            <label>{t("New caption")}<Textarea aria-label={t("Manual caption text")} placeholder={t("Type a caption…")} value={manualDraft} onChange={event => setManualDraft(event.currentTarget.value)} disabled={busy}/></label>
            <Button className="mobile-caption-primary" disabled={!manualDraft.trim() || busy || c.mutationBlocked} onClick={() => void addManual()}>{addingManual ? t("Adding caption…") : t("Add caption at playhead")}</Button>
            {manualError && <p role="alert" className="mobile-caption-error">{manualError}</p>}
            {manualEditor}
          </div>}
        </div>
      </ScrollArea>
    </DialogContent>
  </Dialog>;
}
