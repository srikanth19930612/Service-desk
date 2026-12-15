// Builds a PDF of each guide in docs/guides: pdf/admin-guide.pdf, pdf/operations-guide.pdf and
// pdf/user-sops.pdf. Each guide is its main Markdown file followed by the Markdown files it links to
// in its own folder, in link order. Uses the Chromium that the browser tests already install; reads
// only the Markdown subset described in docs/guides/README.md (no raw HTML).
//   npx tsx docs/guides/tools/build-pdf.ts            (all guides)
//   npx tsx docs/guides/tools/build-pdf.ts admin      (one guide)
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = path.resolve("docs/guides");
const GUIDES = [
  { key: "admin", main: "admin/admin-guide.md", pdf: "admin-guide.pdf" },
  { key: "operations", main: "operations/operations-guide.md", pdf: "operations-guide.pdf" },
  { key: "user-sops", main: "user-sops/README.md", pdf: "user-sops.pdf" },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Inline Markdown: code spans first (kept literal), then images, links, bold and italic. */
function inline(text: string, fileDir: string): string {
  const codes: string[] = [];
  let s = text.replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(`<code>${esc(c)}</code>`) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt: string, src: string) => `<img src="${src}" alt="${alt}">`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
    if (/\.(webm|mp4)$/i.test(href)) return `<span class="cliplink">${label} <span class="file">(clip file: ${fileDir}/${href})</span></span>`;
    if (/^https?:/i.test(href)) return `<a href="${href}">${label}</a>`;
    if (/\.md(#.*)?$/i.test(href)) {
      const anchor = href.includes("#") ? href.slice(href.indexOf("#")) : `#file-${slug(path.basename(href.split("#")[0], ".md"))}`;
      return `<a href="${anchor}">${label}</a>`;
    }
    return `<a href="${href}">${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => codes[Number(i)]);
}

type Heading = { level: number; text: string; id: string };

/** Block Markdown to HTML. Image paths are made relative to the guide's root folder. */
function render(md: string, fileDir: string, headings: Heading[]): string {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  const fix = (html: string) => html.replace(/<img src="(?!https?:|\/)([^"]+)"/g, (_, src: string) => `<img src="${fileDir}/${src}"`);
  let i = 0;
  const isBlockStart = (l: string) => /^(#{1,4} |\s*```|> ?|\s*([-*]|\d+\.) |\|)/.test(l) || /^-{3,}\s*$/.test(l) || l.trim() === "";
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") { i++; continue; }
    const h = /^(#{1,4}) (.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      const text = inline(h[2].trim(), fileDir);
      const id = `${slug(fileDir)}-${slug(h[2])}`;
      headings.push({ level, text, id });
      out.push(`<h${level} id="${id}">${text}</h${level}>`);
      i++;
      continue;
    }
    if (/^\s*```/.test(line)) {
      const pad = /^(\s*)/.exec(line)![1].length;
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++].slice(pad));
      i++;
      out.push(`<pre><code>${esc(body.join("\n"))}</code></pre>`);
      continue;
    }
    if (/^-{3,}\s*$/.test(line)) { out.push("<hr>"); i++; continue; }
    if (line.startsWith(">")) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) body.push(lines[i++].replace(/^> ?/, ""));
      const kind = /^\*\*(Note|Tip|Important|Warning):\*\*/i.exec(body[0] ?? "")?.[1]?.toLowerCase() ?? "note";
      out.push(`<blockquote class="${kind}">${render(body.join("\n"), fileDir, [])}</blockquote>`);
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        i++;
      }
      const [head, , ...body] = rows;
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c, fileDir)}</th>`).join("")}</tr></thead><tbody>` +
          body.map((r) => `<tr>${r.map((c) => `<td>${inline(c, fileDir)}</td>`).join("")}</tr>`).join("") +
          "</tbody></table>",
      );
      continue;
    }
    if (/^\s*([-*]|\d+\.) /.test(line)) {
      // A list with nesting by indentation (2 spaces a level); continuation lines join their item.
      const items: { indent: number; ordered: boolean; text: string; extra: string }[] = [];
      const inList = (l: string) => /^\s*([-*]|\d+\.) /.test(l) || (/^\s{2,}\S/.test(l) && items.length > 0);
      // A blank line followed by an indented line keeps the list going (a code block or a note under a step).
      while (i < lines.length && (inList(lines[i]) || (lines[i].trim() === "" && items.length > 0 && /^\s{2,}\S/.test(lines[i + 1] ?? "")))) {
        if (lines[i].trim() === "") { i++; continue; }
        if (/^\s+```/.test(lines[i])) {
          const pad = /^(\s*)/.exec(lines[i])![1].length;
          const body: string[] = [];
          i++;
          while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++].slice(pad));
          i++;
          items[items.length - 1].extra += `<pre><code>${esc(body.join("\n"))}</code></pre>`;
          continue;
        }
        const m = /^(\s*)([-*]|\d+\.) (.*)$/.exec(lines[i]);
        if (m) items.push({ indent: m[1].length, ordered: /\d/.test(m[2]), text: m[3], extra: "" });
        else if (/^\s+>/.test(lines[i])) items[items.length - 1].extra += `<blockquote class="note"><p>${inline(lines[i].trim().replace(/^> ?/, ""), fileDir)}</p></blockquote>`;
        else if (/^\s+!\[/.test(lines[i])) items[items.length - 1].extra += `<p>${inline(lines[i].trim(), fileDir)}</p>`;
        else items[items.length - 1].text += " " + lines[i].trim();
        i++;
      }
      const build = (start: number, indent: number): [string, number] => {
        const ordered = items[start].ordered;
        let html = ordered ? "<ol>" : "<ul>";
        let k = start;
        while (k < items.length && items[k].indent >= indent) {
          if (items[k].indent > indent) {
            const [sub, next] = build(k, items[k].indent);
            html = html.replace(/<\/li>$/, `${sub}</li>`);
            k = next;
            continue;
          }
          html += `<li>${inline(items[k].text, fileDir)}${items[k].extra}</li>`;
          k++;
        }
        return [html + (ordered ? "</ol>" : "</ul>"), k];
      };
      out.push(build(0, items[0].indent)[0]);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && (para.length === 0 || !isBlockStart(lines[i]))) para.push(lines[i++]);
    const p = inline(para.join(" "), fileDir);
    const img = /^<img src="([^"]+)" alt="([^"]*)">$/.exec(p.trim());
    if (img) {
      const clip = /^clip:/i.test(img[2]);
      out.push(`<figure class="${clip ? "clip" : "shot"}">${p}<figcaption>${clip ? "▶ " : ""}${img[2]}</figcaption></figure>`);
    } else out.push(`<p>${p}</p>`);
  }
  return fix(out.join("\n"));
}

/** The guide's main file, then the files in its folder it links to, in order, each once. */
function guideFiles(main: string): string[] {
  const files = [main];
  const dir = path.dirname(main);
  const text = readFileSync(path.join(ROOT, main), "utf8");
  for (const m of text.matchAll(/\]\(([^)#\s]+\.md)(#[^)]*)?\)/g)) {
    const rel = path.posix.normalize(path.posix.join(dir, m[1]));
    if (rel.startsWith(dir + "/") && !files.includes(rel) && existsSync(path.join(ROOT, rel))) files.push(rel);
  }
  return files;
}

const CSS = `
@page { size: A4; margin: 18mm 16mm 20mm; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", system-ui, -apple-system, Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: #1d2433; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }
.cover .brand { color: #e11d48; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; font-size: 11pt; }
.cover h1 { font-size: 30pt; margin: 6mm 0 4mm; border: 0; }
.cover .sub { color: #5b6475; font-size: 12pt; }
nav.toc { page-break-after: always; }
nav.toc h2 { border: 0; }
nav.toc ol { list-style: none; padding-left: 0; }
nav.toc li.l3 { padding-left: 6mm; font-size: 9.5pt; }
nav.toc a { color: #1d2433; text-decoration: none; }
section.file { page-break-before: always; }
section.file:first-of-type { page-break-before: auto; }
h1 { font-size: 20pt; border-bottom: 2px solid #e11d48; padding-bottom: 2mm; }
h2 { font-size: 15pt; margin-top: 8mm; border-bottom: 1px solid #e3e6ec; padding-bottom: 1mm; page-break-after: avoid; }
h3 { font-size: 12.5pt; margin-top: 6mm; page-break-after: avoid; }
h4 { font-size: 11pt; page-break-after: avoid; }
code { font-family: Consolas, "Cascadia Mono", monospace; font-size: 9pt; background: #f2f4f7; padding: 0 1mm; border-radius: 2px; }
pre { background: #f2f4f7; padding: 3mm; border-radius: 3px; white-space: pre-wrap; word-break: break-word; page-break-inside: avoid; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; width: 100%; margin: 3mm 0; font-size: 9.5pt; page-break-inside: auto; }
th, td { border: 1px solid #d7dbe3; padding: 1.5mm 2mm; text-align: left; vertical-align: top; }
th { background: #f6f7f9; }
tr { page-break-inside: avoid; }
img { max-width: 100%; max-height: 120mm; }
figure { margin: 4mm 0; page-break-inside: avoid; text-align: center; }
figure img { max-width: 100%; max-height: 120mm; border: 1px solid #d7dbe3; border-radius: 3px; }
figcaption { font-size: 8.5pt; color: #5b6475; margin-top: 1mm; }
figure.clip img { border: 2px solid #e11d48; }
figure.clip figcaption { color: #e11d48; font-weight: 600; }
.cliplink { color: #5b6475; font-size: 9pt; }
.cliplink .file { font-family: Consolas, monospace; font-size: 8pt; }
blockquote { margin: 3mm 0; padding: 2mm 4mm; border-left: 3px solid #3b82f6; background: #f3f7fe; page-break-inside: avoid; }
blockquote.important, blockquote.warning { border-color: #e11d48; background: #fef2f4; }
blockquote.tip { border-color: #16a34a; background: #f1fbf4; }
blockquote p { margin: 1mm 0; }
a { color: #2563eb; }
hr { border: 0; border-top: 1px solid #e3e6ec; margin: 6mm 0; }
`;

async function build(guide: (typeof GUIDES)[number]) {
  if (!existsSync(path.join(ROOT, guide.main))) {
    console.log(`[pdf] skip ${guide.key}: ${guide.main} not written yet`);
    return;
  }
  const headings: Heading[] = [];
  const sections = guideFiles(guide.main).map((rel) => {
    const md = readFileSync(path.join(ROOT, rel), "utf8");
    const id = `file-${slug(path.basename(rel, ".md"))}`;
    return `<section class="file" id="${id}">${render(md, path.posix.dirname(rel), headings)}</section>`;
  });
  const title = headings.find((h) => h.level === 1)?.text ?? guide.key;
  const toc = headings
    .filter((h) => h.level === 2 || (h.level === 1 && headings.filter((x) => x.level === 1).length > 1) || h.level === 3)
    .map((h) => `<li class="l${h.level === 1 ? 2 : h.level}"><a href="#${h.id}">${h.text}</a></li>`)
    .join("");
  const stamp = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title.replace(/<[^>]+>/g, "")}</title>
<style>${CSS}</style></head><body>
<div class="cover"><div class="brand">SVNT Service Desk</div><h1>${title}</h1><div class="sub">${stamp}</div></div>
<nav class="toc"><h2>Contents</h2><ol>${toc}</ol></nav>
${sections.join("\n")}</body></html>`;

  // The page sits in docs/guides so image paths (admin/images/x.png) resolve; removed afterwards.
  const tmp = path.join(ROOT, `.build-${guide.key}.html`);
  writeFileSync(tmp, html);
  mkdirSync(path.join(ROOT, "pdf"), { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(tmp).href, { waitUntil: "load" });
    const missing = await page.evaluate(() => [...document.images].filter((im) => !im.complete || im.naturalWidth === 0).map((im) => im.getAttribute("src")));
    if (missing.length) console.warn(`[pdf] ${guide.key}: ${missing.length} picture(s) missing: ${missing.join(", ")}`);
    await page.pdf({
      path: path.join(ROOT, "pdf", guide.pdf),
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: `<div style="font-size:8px;color:#8a93a5;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>SVNT Service Desk · ${title.replace(/<[^>]+>/g, "")}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      margin: { top: "18mm", bottom: "20mm", left: "16mm", right: "16mm" },
    });
    console.log(`[pdf] ${guide.key}: pdf/${guide.pdf} (${sections.length} file(s), ${headings.length} headings)`);
  } finally {
    await browser.close();
    // DOCS_PDF_KEEP_HTML=1 keeps docs/guides/.build-<guide>.html, to look at the layout in a browser.
    if (process.env.DOCS_PDF_KEEP_HTML !== "1") rmSync(tmp, { force: true });
  }
}

async function main() {
  const only = process.argv[2];
  for (const g of GUIDES) if (!only || g.key === only) await build(g);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
