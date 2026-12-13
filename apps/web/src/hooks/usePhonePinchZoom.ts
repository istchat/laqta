import { useEffect, useRef } from "react";
import { useTimelineStore, ZOOM_PRESETS } from "../stores/timeline-store";

/**
 * Two-finger pinch zoom for the phone timeline.
 *
 * Without this, a pinch on the timeline is a browser page zoom: the shell scales
 * under the editor and the whole app looks broken. We handle the gesture here,
 * turn it into timeline zoom around the pinch midpoint, and stop the page from
 * zooming while two fingers are down. One finger keeps scrolling and dragging.
 */
/** The element that holds every track lane, so a scale preview moves the whole lane stack. */
function lanesInside(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const tracks = root.querySelectorAll<HTMLElement>("[data-phone-track]");
  if (!tracks.length) return null;
  const first = tracks[0];
  const last = tracks[tracks.length - 1];
  let node: HTMLElement | null = first.parentElement;
  while (node && node !== root) {
    if (node.contains(last)) return node;
    node = node.parentElement;
  }
  return first.parentElement;
}

function scrollablesInside(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  const found: HTMLElement[] = [];
  root.querySelectorAll<HTMLElement>("*").forEach((node) => {
    const style = getComputedStyle(node);
    const scrollsX = node.scrollWidth > node.clientWidth + 1 && style.overflowX !== "visible";
    const scrollsY = node.scrollHeight > node.clientHeight + 1 && style.overflowY !== "visible";
    if (scrollsX || scrollsY) found.push(node);
  });
  return found;
}

function scrollableInside(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  let best: HTMLElement | null = null;
  let widest = 0;
  root.querySelectorAll<HTMLElement>("*").forEach((node) => {
    if (node.scrollWidth > node.clientWidth + 1 && node.scrollWidth > widest) {
      widest = node.scrollWidth;
      best = node;
    }
  });
  return best;
}

export function usePhonePinchZoom(
  target: React.RefObject<HTMLElement | null>,
  enabled: boolean,
): void {
  const pendingZoomRef = useRef<number | null>(null);
  const pinchRef = useRef<{
    distance: number;
    pixelsPerSecond: number;
    scrollLeft: number;
    midX: number;
    lanes: HTMLElement | null;
    ruler: HTMLElement | null;
    scroller: HTMLElement | null;
    locked: Array<{ el: HTMLElement; overflow: string; left: number; top: number }>;
  } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    // The phone scroller mounts after the editor module loads, so the ref can
    // still be empty on the first effect. Keep looking for it for a moment.
    let element: HTMLElement | null = target.current;
    let retry: number | null = null;
    let attempts = 0;
    const attach = () => {
      element = target.current;
      if (!element && attempts < 120) {
        attempts += 1;
        retry = requestAnimationFrame(attach);
        return;
      }
      if (!element) return;
      element.addEventListener("touchstart", onTouchStart, { passive: true });
      element.addEventListener("touchmove", onTouchMove, { passive: false });
      element.addEventListener("touchend", onTouchEnd, { passive: true });
      element.addEventListener("touchcancel", onTouchEnd, { passive: true });
    };

    const distanceBetween = (touches: TouchList): number => {
      const [a, b] = [touches[0], touches[1]];
      return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      const { pixelsPerSecond } = useTimelineStore.getState();
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const midX =
        (event.touches[0].clientX + event.touches[1].clientX) / 2 - rect.left;
      // Resolve the elements once per gesture: looking them up on every move
      // reads scrollWidth across the tree and forces layout on each touchmove.
      const scroller = scrollableInside(element);
      pinchRef.current = {
        distance: distanceBetween(event.touches),
        pixelsPerSecond,
        scrollLeft: scroller?.scrollLeft ?? 0,
        midX,
        lanes: lanesInside(element),
        ruler: element.querySelector<HTMLElement>(".workspace-time-ruler"),
        scroller,
        locked: scrollablesInside(element).map((node) => ({
          el: node,
          overflow: node.style.overflow,
          left: node.scrollLeft,
          top: node.scrollTop,
        })),
      };
      // The browser starts a native pan before our first touchmove; left alone it
      // scrolls under the gesture, and every scroll re-renders the timeline. That
      // was the 20+ long tasks per pinch.
      pinchRef.current.locked.forEach(({ el }) => { el.style.overflow = "hidden"; });
    };

    const onTouchMove = (event: TouchEvent) => {
      const pinch = pinchRef.current;
      if (!pinch) return;
      if (event.touches.length !== 2) {
        pinchRef.current = null;
        return;
      }
      // Stop the page from zooming or scrolling under the editor.
      event.preventDefault();
      const ratio = distanceBetween(event.touches) / Math.max(1, pinch.distance);
      const next = Math.min(
        ZOOM_PRESETS.MAX,
        Math.max(ZOOM_PRESETS.MIN, pinch.pixelsPerSecond * ratio),
      );
      pendingZoomRef.current = next;
      // Preview only: scale the lane stack and the ruler with CSS. Committing the
      // zoom per frame re-rendered the whole timeline (20 long tasks per gesture
      // at 6x throttle); the store gets the final value once, on release.
      const applied = next / pinch.pixelsPerSecond;
      if (pinch.lanes) {
        pinch.lanes.style.transformOrigin = "left top";
        pinch.lanes.style.willChange = "transform";
        pinch.lanes.style.transform = `scaleX(${applied})`;
      }
      if (pinch.ruler) {
        pinch.ruler.style.transformOrigin = "left top";
        pinch.ruler.style.transform = `scaleX(${applied})`;
      }
      // No scroll write during the gesture: it forces layout of the whole lane
      // stack on every move. The anchor is applied once on release.
      // Keep the moment under the fingers in place: the time at the midpoint
      // before the zoom stays at the midpoint after it.
      const timeAtMid = (pinch.scrollLeft + pinch.midX) / pinch.pixelsPerSecond;
      const scroller = scrollableInside(target.current);
      if (scroller) scroller.scrollLeft = timeAtMid * next - pinch.midX;
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length >= 2) return;
      const pinch = pinchRef.current;
      pinchRef.current = null;
      const pending = pendingZoomRef.current;
      pendingZoomRef.current = null;
      const clearPreview = () => {
        if (pinch?.lanes) { pinch.lanes.style.transform = ""; pinch.lanes.style.willChange = ""; }
        if (pinch?.ruler) pinch.ruler.style.transform = "";
        pinch?.locked.forEach(({ el, overflow, left, top }) => {
          el.style.overflow = overflow;
          el.scrollLeft = left;
          el.scrollTop = top;
        });
      };
      if (pending === null || !pinch || pending === pinch.pixelsPerSecond) {
        clearPreview();
        return;
      }
      const scroller = pinch.scroller;
      const anchor = scroller ? (pinch.scrollLeft + pinch.midX) / pinch.pixelsPerSecond : null;
      useTimelineStore.getState().setZoom(pending);
      // The committed layout lands next frame; drop the preview then so the lane
      // stack does not jump twice.
      requestAnimationFrame(() => {
        clearPreview();
        if (scroller && anchor !== null) scroller.scrollLeft = anchor * pending - pinch.midX;
      });
    };

    attach();
    return () => {
      if (retry !== null) cancelAnimationFrame(retry);

      if (!element) return;
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
      element.removeEventListener("touchend", onTouchEnd);
      element.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [enabled, target]);
}
