/** What a page says about itself to search engines. */
export type PageFacts = {
  title: string;
  description: string;
  h1: string[];
  h2Count: number;
  wordCount: number;
  canonical: string;
  robots: string;
  language: string;
  images: number;
  imagesWithoutAlt: number;
  schemaTypes: string[];
};

/**
 * Reads the facts from a page. The popup runs this inside the tab with no
 * arguments, where only the function's own source exists, so it must not use
 * anything outside itself.
 */
export function readPage(doc: Document = document): PageFacts {
  const text = (selector: string, attribute: string) =>
    doc.querySelector(selector)?.getAttribute(attribute)?.trim() ?? "";
  const images = [...doc.querySelectorAll("img")];
  const schemaTypes = new Set<string>();
  const collect = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (typeof node !== "object" || node === null) return;
    const entry = node as Record<string, unknown>;
    for (const type of [entry["@type"]].flat()) {
      if (typeof type === "string") schemaTypes.add(type);
    }
    collect(entry["@graph"]);
  };
  for (const script of doc.querySelectorAll(
    'script[type="application/ld+json"]',
  )) {
    try {
      collect(JSON.parse(script.textContent ?? ""));
    } catch {
      // Broken structured data is the page's problem; skip it.
    }
  }
  return {
    title: doc.title.trim(),
    description: text('meta[name="description" i]', "content"),
    h1: [...doc.querySelectorAll("h1")].map(
      (heading) => heading.textContent?.trim() ?? "",
    ),
    h2Count: doc.querySelectorAll("h2").length,
    wordCount: (doc.body?.innerText ?? "").split(/\s+/).filter(Boolean).length,
    canonical: text('link[rel="canonical" i]', "href"),
    robots: text('meta[name="robots" i]', "content"),
    language: doc.documentElement.lang,
    images: images.length,
    imagesWithoutAlt: images.filter(
      (image) => !image.getAttribute("alt")?.trim(),
    ).length,
    schemaTypes: [...schemaTypes],
  };
}
