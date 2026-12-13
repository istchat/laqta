import { useT } from "@openreel/i18n/react";

export function isMobileBrowser(device: Pick<Navigator, "userAgent" | "maxTouchPoints"> & {
  userAgentData?: { mobile?: boolean };
}): boolean {
  // iPadOS can request a desktop UA even in portrait. A small browser window
  // alone is never evidence that an editor should lose access to a project.
  return device.userAgentData?.mobile === true ||
    /Android|iPhone|iPad|iPod|Mobile|IEMobile|Opera Mini|Silk\//i.test(device.userAgent) ||
    (/Macintosh/i.test(device.userAgent) && device.maxTouchPoints > 1);
}

export function supportsBrowserEditing(): boolean {
  try {
    return typeof Blob !== "undefined" && typeof File !== "undefined" &&
      typeof URL.createObjectURL === "function" &&
      Boolean(document.createElement("canvas").getContext("2d"));
  } catch {
    return false;
  }
}

export function MobileBlocker({ mobile }: { mobile: boolean }) {
  const t = useT();
  return (
    <main className="fixed inset-0 overflow-y-auto bg-[#101114] text-white">
      <div className="mx-auto flex min-h-full max-w-sm items-center justify-center px-8 py-10">
        <p className="text-center text-sm leading-6 text-[#bbbfc9]">
          {mobile
            ? t("The editor opens on a computer. The phone version is coming.")
            : t("Your browser needs an update.")}
        </p>
      </div>
    </main>
  );
}
