import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface ParsedPdf {
  pages: string[];
  sizes: { width: number; height: number }[];
  fontSizes: number[][];
}

function fontSize(transform: unknown): number {
  if (!Array.isArray(transform)) throw new Error("Invalid PDF text transform.");
  const x: unknown = transform[2];
  const y: unknown = transform[3];
  if (typeof x !== "number" || typeof y !== "number") throw new Error("Invalid PDF text scale.");
  return Math.hypot(x, y);
}

export async function parsePdf(bytes: Uint8Array): Promise<ParsedPdf> {
  const task = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const document = await task.promise;
  try {
    const pages: string[] = [];
    const sizes: { width: number; height: number }[] = [];
    const fontSizes: number[][] = [];
    for (const number of Array.from({ length: document.numPages }, (_, index) => index + 1)) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      pages.push(content.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" "));
      fontSizes.push(
        content.items.flatMap((item) =>
          "str" in item && item.str.trim() ? [fontSize(item.transform)] : [],
        ),
      );
      const viewport = page.getViewport({ scale: 1 });
      sizes.push({ width: viewport.width, height: viewport.height });
    }
    return { pages, sizes, fontSizes };
  } finally {
    await task.destroy();
  }
}
