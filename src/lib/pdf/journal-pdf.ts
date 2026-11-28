import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { JournalEntry } from "@/lib/types";
import type { ExportReflection } from "@/lib/journal-export";

const FONT_DIR = path.join(process.cwd(), "src/app/journal-export/pdf/fonts");
const FILES = {
  serif: "NotoSerif_400Regular.ttf",
  sans: "NotoSans_400Regular.ttf",
  bold: "NotoSans_700Bold.ttf",
  emoji: "NotoEmoji_400Regular.ttf",
  symbols: "NotoSansSymbols2_400Regular.ttf",
} as const;
type Face = keyof typeof FILES;

type Glyphs = { hasGlyphForCodePoint(cp: number): boolean };
const bytes = new Map<Face, Buffer>();
const coverage = new Map<Face, Glyphs>();
function load(face: Face) {
  if (!bytes.has(face)) {
    const b = readFileSync(path.join(FONT_DIR, FILES[face]));
    bytes.set(face, b);
    coverage.set(face, fontkit.create(b) as unknown as Glyphs);
  }
  return { bytes: bytes.get(face)!, glyphs: coverage.get(face)! };
}

// Letter size, 0.75in margins.
const W = 612, H = 792, M = 54, CW = W - 2 * M, BOTTOM = M + 18;
const INK = rgb(0.086, 0.09, 0.1), DIM = rgb(0.33, 0.34, 0.37), GREEN = rgb(0.06, 0.36, 0.27), TINT = rgb(0.955, 0.965, 0.955), RULE = rgb(0.85, 0.85, 0.85);

export type JournalPdfInput = {
  entries: JournalEntry[];
  byEntry: Map<string, ExportReflection[]>;
  reflectionCount: number;
  words: number;
  tzName: string;
  when: (iso: string) => string;
  day: (date: string) => string;
  modeLabel: (key: string | undefined) => string;
  exportedAt: string;
};

export async function buildJournalPdf(d: JournalPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle("Reflection — complete journal");
  doc.setCreator("The Standard");
  const fonts = new Map<Face, PDFFont>();
  async function font(face: Face) {
    if (!fonts.has(face)) fonts.set(face, await doc.embedFont(load(face).bytes, { subset: false }));
    return fonts.get(face)!;
  }
  // Fallback chain: the run's own face, then symbols, then emoji, then sans.
  const chain: Record<Face, Face[]> = {
    serif: ["serif", "sans", "symbols", "emoji"],
    sans: ["sans", "symbols", "emoji", "serif"],
    bold: ["bold", "sans", "symbols", "emoji"],
    emoji: ["emoji", "symbols", "sans"],
    symbols: ["symbols", "emoji", "sans"],
  };
  function faceFor(base: Face, cp: number): Face {
    for (const f of chain[base]) if (load(f).glyphs.hasGlyphForCodePoint(cp)) return f;
    return base;
  }
  // Split text into runs of the same face; invisible joiners/selectors are dropped.
  function runs(text: string, base: Face) {
    const out: { face: Face; text: string }[] = [];
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      if (cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0xfeff || cp === 0x00ad || (cp < 0x20 && cp !== 0x09)) continue;
      const c = cp === 0x09 ? "    " : ch;
      const f = faceFor(base, cp);
      const last = out[out.length - 1];
      if (last && last.face === f) last.text += c; else out.push({ face: f, text: c });
    }
    return out;
  }
  // Character widths are cached per face, so wrapping long entries stays fast.
  const faceCache = new Map<string, Face>();
  const widthCache = new Map<string, number>();
  async function charWidth(ch: string, base: Face) {
    const k = base + ch;
    let w = widthCache.get(k);
    if (w === undefined) {
      let f = faceCache.get(k);
      if (!f) { f = faceFor(base, ch.codePointAt(0)!); faceCache.set(k, f); }
      w = ch === "\t" ? (await font(f)).widthOfTextAtSize("    ", 1) : (await font(f)).widthOfTextAtSize(ch, 1);
      widthCache.set(k, w);
    }
    return w;
  }
  async function width(text: string, base: Face, size: number) {
    let w = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      if (cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0xfeff || cp === 0x00ad || (cp < 0x20 && cp !== 0x09)) continue;
      w += await charWidth(ch, base);
    }
    return w * size;
  }
  // Wrap one paragraph to a width; words longer than a line are broken by character.
  async function wrap(text: string, base: Face, size: number, max: number): Promise<string[]> {
    if (!text) return [""];
    const lines: string[] = [];
    let line = "", lw = 0, gap = "", gw = 0;
    const place = async (tok: string, tw: number) => {
      if (tw <= max) { line = tok; lw = tw; return; }
      let piece = "", pw = 0;
      for (const ch of tok) {
        const cw = await width(ch, base, size);
        if (pw + cw > max && piece) { lines.push(piece); piece = ""; pw = 0; }
        piece += ch; pw += cw;
      }
      line = piece; lw = pw;
    };
    for (const tok of text.match(/\s+|\S+/g) ?? []) {
      const tw = await width(tok, base, size);
      if (/^\s+$/.test(tok)) {
        if (line) { gap += tok; gw += tw; } else { line = tok; lw = Math.min(tw, max / 2); } // keep leading indent
        continue;
      }
      if (!line.trim()) { const lead = line, lwv = lw; await place(tok, tw); if (lead && line === tok) { line = lead + tok; lw = lwv + tw; } gap = ""; gw = 0; continue; }
      if (lw + gw + tw <= max) { line += gap + tok; lw += gw + tw; gap = ""; gw = 0; continue; }
      lines.push(line); gap = ""; gw = 0;
      await place(tok, tw);
    }
    lines.push(line);
    return lines;
  }

  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const newPage = () => { page = doc.addPage([W, H]); y = H - M; };
  const need = (h: number) => { if (y - h < BOTTOM) newPage(); };
  async function drawLine(text: string, x: number, base: Face, size: number, color: RGB) {
    let cx = x;
    for (const r of runs(text, base)) {
      const f = await font(r.face);
      page.drawText(r.text, { x: cx, y, size, font: f, color });
      cx += f.widthOfTextAtSize(r.text, size);
    }
  }
  /** Writes text (keeping its line breaks), flowing across pages. */
  async function para(text: string, o: { face: Face; size: number; color?: RGB; lead?: number; indent?: number; max?: number; after?: number; box?: boolean }) {
    const lead = o.lead ?? o.size * 1.55, x = M + (o.indent ?? 0), max = o.max ?? CW - (o.indent ?? 0);
    for (const p of text.replace(/\r\n?/g, "\n").split("\n")) {
      for (const l of await wrap(p, o.face, o.size, max)) {
        need(lead);
        if (o.box) {
          page.drawRectangle({ x: M, y: y - lead, width: CW, height: lead, color: TINT });
          page.drawRectangle({ x: M, y: y - lead, width: 2.5, height: lead, color: GREEN });
        }
        y -= o.size;
        if (l) await drawLine(l, x, o.face, o.size, o.color ?? INK);
        y -= lead - o.size;
      }
    }
    y -= o.after ?? 0;
  }

  // Cover
  y -= 10;
  await para("THE STANDARD", { face: "sans", size: 9, color: DIM, after: 4 });
  await para("Reflection — complete journal", { face: "serif", size: 26, lead: 34, after: 10 });
  const n = d.entries.length;
  const summary = [
    `${n} ${n === 1 ? "entry" : "entries"} · ${d.words.toLocaleString("en-US")} words · ${d.reflectionCount} Claude ${d.reflectionCount === 1 ? "reflection" : "reflections"}`,
    n ? `From ${d.day(d.entries[0].entry_date)} to ${d.day(d.entries[n - 1].entry_date)}` : "There are no entries yet.",
    `Exported ${d.exportedAt}`,
    `All times are ${d.tzName}`,
  ].join("\n");
  await para(summary, { face: "sans", size: 10.5, color: DIM });

  for (const [i, e] of d.entries.entries()) {
    newPage();
    await para(`Entry ${i + 1} of ${n}`, { face: "sans", size: 9, color: DIM, after: 2 });
    await para(e.title || d.day(e.entry_date), { face: "serif", size: 20, lead: 26, after: 4 });
    const meta = [
      `Entry date: ${d.day(e.entry_date)}`,
      `Written: ${d.when(e.created_at)}`,
      ...(e.updated_at !== e.created_at ? [`Last edited: ${d.when(e.updated_at)}`] : []),
      `Mode: ${d.modeLabel(e.guided_mode)} · Mood: ${e.mood ? `${e.mood}/5` : "—"} · Energy: ${e.energy ? `${e.energy}/5` : "—"}`,
      `Tags: ${e.tags.length ? e.tags.join(", ") : "—"} · ${e.input_method === "voice" ? "Partly dictated" : "Typed"} · AI analysis: ${e.ai_analysis_allowed ? "allowed" : "excluded"}`,
    ].join("\n");
    await para(meta, { face: "sans", size: 9.5, color: DIM, after: 6 });
    need(10);
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: RULE });
    y -= 14;
    await para(e.body, { face: "serif", size: 11.5, lead: 18.5, after: 6 });
    for (const r of d.byEntry.get(e.id) ?? []) {
      y -= 10;
      need(60);
      const qs = Array.isArray(r.questions) ? (r.questions as unknown[]).map((q, k) => `${k + 1}. ${String(q)}`) : [];
      await para(`REFLECTION WRITTEN BY CLAUDE · ${d.when(r.created_at)}${r.model ? ` · ${r.model}` : ""}`, { face: "bold", size: 8, color: DIM, indent: 12, max: CW - 24, lead: 16, box: true });
      await para(r.reflection, { face: "serif", size: 10.5, lead: 16, indent: 12, max: CW - 24, box: true });
      if (qs.length) await para(qs.join("\n"), { face: "sans", size: 10, lead: 15.5, indent: 12, max: CW - 24, box: true });
    }
  }

  // Footer with page numbers.
  const pages = doc.getPages();
  const sans = await font("sans");
  pages.forEach((p, k) => {
    const label = `The Standard · Reflection · page ${k + 1} of ${pages.length}`;
    p.drawText(label, { x: W - M - sans.widthOfTextAtSize(label, 8), y: M - 22, size: 8, font: sans, color: DIM });
  });
  return doc.save();
}
