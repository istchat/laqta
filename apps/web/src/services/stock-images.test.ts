import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadStockImage, licenseFlags, searchStockImages, stockImageCreditText } from "./stock-images";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const openverseResult = (id = "abc", over: Record<string, unknown> = {}) => ({
  id,
  title: "Mosque at dusk",
  url: "https://live.staticflickr.com/1/mosque_b.jpg",
  thumbnail: "https://live.staticflickr.com/1/mosque_s.jpg",
  width: 1024,
  height: 683,
  license: "by-sa",
  license_version: "4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  creator: "A Photographer",
  foreign_landing_url: "https://www.flickr.com/photos/x/1",
  source: "flickr",
  ...over,
});

const commonsPage = (title = "File:Mosque.jpg") => ({
  query: {
    pages: [
      {
        pageid: 1,
        index: 1,
        title,
        imageinfo: [
          {
            url: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Mosque.jpg",
            thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Mosque.jpg/480px-Mosque.jpg",
            descriptionurl: "https://commons.wikimedia.org/wiki/File:Mosque.jpg",
            width: 4000,
            height: 3000,
            extmetadata: {
              Artist: { value: "<a href='#'>A Commons Author</a>" },
              LicenseShortName: { value: "CC BY-SA 4.0" },
              LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0/" },
            },
          },
        ],
      },
    ],
  },
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("image search without a credential", () => {
  it("reads Openverse and keeps the provider that answered", async () => {
    const fetchMock = vi.fn(async () => json({ results: [openverseResult()], page_count: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    const page = await searchStockImages("mosque", new AbortController().signal);
    expect(page.origin).toBe("openverse");
    expect(page.fallbackReason).toBeUndefined();
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: "openverse:abc",
      origin: "openverse",
      downloadUrl: "https://live.staticflickr.com/1/mosque_b.jpg",
      commercialUse: true,
      shareAlike: true,
      credit: { provider: "openverse", license: "CC BY-SA 4.0", creator: "A Photographer (flickr)" },
    });
    const firstCall = fetchMock.mock.calls[0] as unknown as [URL];
    expect(String(firstCall[0])).toContain("api.openverse.org");
    expect(String(firstCall[0])).toContain("license_type=commercial");
  });

  it("falls back to Wikimedia Commons when Openverse fails, and says why", async () => {
    const fetchMock = vi.fn(async (url: URL | string) =>
      String(url).includes("openverse") ? json({ detail: "nope" }, 503) : json(commonsPage()),
    );
    vi.stubGlobal("fetch", fetchMock);
    const page = await searchStockImages("mosque", new AbortController().signal);
    expect(page.origin).toBe("wikimedia");
    expect(page.fallbackReason).toBe("unreachable");
    expect(page.items[0]).toMatchObject({
      origin: "wikimedia",
      title: "Mosque",
      credit: { provider: "wikimedia-commons", creator: "A Commons Author", license: "CC BY-SA 4.0" },
    });
  });

  it("falls back when Openverse answers with nothing usable", async () => {
    const fetchMock = vi.fn(async (url: URL | string) =>
      String(url).includes("openverse") ? json({ results: [] }) : json(commonsPage()),
    );
    vi.stubGlobal("fetch", fetchMock);
    const page = await searchStockImages("mosque", new AbortController().signal);
    expect(page.origin).toBe("wikimedia");
    expect(page.fallbackReason).toBe("empty");
  });

  it("reports both sources failing instead of returning an empty page", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    await expect(searchStockImages("mosque", new AbortController().signal)).rejects.toThrow(
      /Image search is unavailable right now: Openverse and Wikimedia Commons both failed/,
    );
  });

  it("rejects an image URL that is not plain https", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ results: [openverseResult("bad", { url: "http://insecure.example/x.jpg" })] })),
    );
    const page = await searchStockImages("mosque", new AbortController().signal);
    expect(page.items).toHaveLength(0);
  });
});

describe("licence gate", () => {
  const nc = (id = "nc1") => openverseResult(id, { license: "by-nc-sa", license_version: "2.0", title: "NC photo" });
  const cc0 = (id = "cc0") => openverseResult(id, { license: "cc0", license_version: "1.0", title: "CC0 photo" });

  it("reads NC and SA off the licence name", () => {
    expect(licenseFlags("CC BY-NC-SA 2.0")).toEqual({ commercialUse: false, shareAlike: true });
    expect(licenseFlags("CC BY-SA 4.0")).toEqual({ commercialUse: true, shareAlike: true });
    expect(licenseFlags("CC0")).toEqual({ commercialUse: true, shareAlike: false });
    expect(licenseFlags("Public domain")).toEqual({ commercialUse: true, shareAlike: false });
  });

  it("drops NonCommercial images from the default search", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ results: [nc(), cc0()], page_count: 1 })));
    const page = await searchStockImages("mosque", new AbortController().signal);
    expect(page.items.map((item) => item.title)).toEqual(["CC0 photo"]);
    expect(page.items.every((item) => item.commercialUse)).toBe(true);
  });

  it("keeps NonCommercial images only when all licences are asked for, and flags them", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ results: [nc(), cc0()], page_count: 1 })));
    const page = await searchStockImages("mosque", new AbortController().signal, 0, "openverse", "all");
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({ commercialUse: false, shareAlike: true });
  });

  it("states the obligation in the credit that travels onto the media item", () => {
    const item = { id: "openverse:nc1", title: "NC photo", thumbnailUrl: "https://x.test/t.jpg", downloadUrl: "https://x.test/i.jpg", width: 1, height: 1, origin: "openverse" as const, commercialUse: false, shareAlike: true, credit: { provider: "openverse" as const, id: "nc1", title: "NC photo", creator: "A", pageUrl: "https://x.test/1", license: "CC BY-NC-SA 2.0" } };
    const text = stockImageCreditText(item);
    expect(text).toContain("NOT FOR COMMERCIAL USE");
    expect(text).toContain("SHARE-ALIKE");
  });
});

describe("image download", () => {
  const item = {
    id: "openverse:abc",
    title: "Mosque at dusk",
    thumbnailUrl: "https://live.staticflickr.com/1/mosque_s.jpg",
    downloadUrl: "https://live.staticflickr.com/1/mosque_b.jpg",
    width: 1024,
    height: 683,
    origin: "openverse" as const,
    commercialUse: true,
    shareAlike: false,
    credit: { provider: "openverse" as const, id: "abc", title: "Mosque at dusk", creator: "A", pageUrl: "https://x.test/1", license: "CC BY 4.0" },
  };

  it("refuses a response that is not an image", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>blocked</html>", { status: 200, headers: { "Content-Type": "text/html" } })),
    );
    await expect(downloadStockImage(item, new AbortController().signal)).rejects.toThrow(
      "The image source did not return an image.",
    );
  });

  it("names the file from the title and keeps the image type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "Content-Type": "image/jpeg" } })),
    );
    const file = await downloadStockImage(item, new AbortController().signal);
    expect(file.name).toBe("Mosque at dusk.jpg");
    expect(file.type).toBe("image/jpeg");
  });
});
