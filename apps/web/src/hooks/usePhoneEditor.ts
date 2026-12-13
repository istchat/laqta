import { isMobileBrowser } from "../components/MobileBlocker";
import { useEffect, useSyncExternalStore } from "react";

const PHONE_QUERY = "(max-width: 600px) and (hover: none) and (pointer: coarse)";
const subscribe = (change: () => void) => {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

/**
 * Marks the document as a phone app while phone mode is on, so global CSS can
 * stop the page itself zooming (a pinch that scales the whole shell reads as
 * broken). Removed for the desktop layout, where browser zoom is normal.
 */
export function usePhoneDocumentFlag(): boolean {
  const phone = usePhoneEditor();
  useEffect(() => {
    const root = document.documentElement;
    if (phone) root.dataset.phone = "true";
    else delete root.dataset.phone;
    return () => { delete root.dataset.phone; };
  }, [phone]);
  return phone;
}

export function usePhoneEditor(): boolean {
  const compact = useSyncExternalStore(subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false);
  // A resized desktop browser (including touch laptops) must stay in the
  // desktop workspace. Mobile browsers are redirected at the entry point.
  return compact && window.openreel?.platform !== "desktop" && isMobileBrowser(navigator);
}
