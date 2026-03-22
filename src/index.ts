#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import * as cheerio from 'cheerio';
import { PDFDocument, PDFName, PDFString, PDFArray } from 'pdf-lib';
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';

export type PageJob = { url: string; slug: string; pdfPath: string };
export type BuildOptions = {
  tocUrl?: string;
  inputPdf?: string;
  out?: string;
  instructions?: string;
  rewriteLinks?: boolean;
  keepPages?: boolean;
  onProgress?: (msg: string) => void;
};
export type BuildResult = {
  outputPath: string;
  tempDir: string;
  rewritten: number;
  startBySlug: Record<string, number>;
  jobs: PageJob[];
};

async function fetchTocLinks(tocUrl: string): Promise<string[]> {
  const html = await fetch(tocUrl).then((r) => {
    if (!r.ok) throw new Error(`Failed to fetch TOC: ${r.status}`);
    return r.text();
  });
  const $ = cheerio.load(html);
  const links: string[] = [];
  $('a.reference.internal').each((_i, el) => {
    const href = $(el).attr('href');
    if (href && href.endsWith('.html')) {
      links.push(new URL(href, tocUrl).toString());
    }
  });
  return links;
}

function slugFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const last = u.pathname.split('/').filter(Boolean).pop() ?? 'page';
    return last.replace(/\.html$/, '') || 'page';
  } catch {
    return 'page';
  }
}

async function renderPages(urls: string[], tmpDir: string, onProgress?: (msg: string) => void): Promise<PageJob[]> {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const jobs: PageJob[] = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const slug = slugFromUrl(url);
    const pdfPath = path.join(tmpDir, `${String(i + 1).padStart(3, '0')}_${slug}.pdf`);
    const msg = `Rendering ${i + 1}/${urls.length}: ${url}`;
    if (onProgress) onProgress(msg);
    else process.stdout.write(msg + '\n');
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.emulateMedia({ media: 'screen' });
    await page.pdf({ path: pdfPath, format: 'Letter', printBackground: true });
    jobs.push({ url, slug, pdfPath });
  }
  await browser.close();
  return jobs;
}

async function mergePdfs(jobs: PageJob[], outputPath: string) {
  const merged = await PDFDocument.create();
  const startBySlug: Record<string, number> = {};
  let pageOffset = 0;

  for (const job of jobs) {
    const bytes = await fs.promises.readFile(job.pdfPath);
    const srcDoc = await PDFDocument.load(bytes);
    const copied = await merged.copyPages(srcDoc, srcDoc.getPageIndices());
    startBySlug[job.slug] = pageOffset;
    pageOffset += copied.length;
    copied.forEach((p) => merged.addPage(p));
  }

  return { merged, startBySlug };
}

function decodePdfString(val: any): string | undefined {
  if (!val) return undefined;
  if (val instanceof PDFString) return val.decodeText();
  if (typeof val.value === 'string') return val.value;
  return undefined;
}

function rewriteInternalLinks(doc: PDFDocument, startBySlug: Record<string, number>): number {
  let rewritten = 0;
  const pages = doc.getPages();
  pages.forEach((page) => {
    const annotsRef = page.node.Annots();
    if (!annotsRef) return;
    const annots = doc.context.lookup(annotsRef) as PDFArray;
    for (let i = 0; i < annots.size(); i++) {
      const annotRef = annots.get(i);
      const annot = doc.context.lookup(annotRef) as any;
      if (!annot || typeof annot.get !== 'function') continue;
      const action = annot.get(PDFName.of('A')) as any;
      if (!action) continue;
      const uriObj = action.get?.(PDFName.of('URI'));
      const uri = decodePdfString(uriObj);
      if (!uri || !uri.endsWith('.html')) continue;
      let slug: string | undefined;
      try {
        const u = new URL(uri);
        slug = u.pathname.split('/').filter(Boolean).pop()?.replace(/\.html$/, '');
      } catch {
        slug = uri.split('/').pop()?.replace(/\.html$/, '');
      }
      if (!slug || !(slug in startBySlug)) continue;
      const targetIndex = startBySlug[slug];
      const targetPage = pages[targetIndex];
      const destArray = doc.context.obj([targetPage.ref, PDFName.of('Fit')]);
      const newAction = doc.context.obj({}) as any;
      newAction.set?.(PDFName.of('S'), PDFName.of('GoTo'));
      newAction.set?.(PDFName.of('D'), destArray);
      annot.set?.(PDFName.of('A'), newAction);
      rewritten += 1;
    }
  });
  return rewritten;
}

export async function runPipeline(options: BuildOptions): Promise<BuildResult> {
  const out = options.out ?? 'output/pdf/book.pdf';
  const wantsRewrite =
    options.rewriteLinks ?? (options.instructions?.toLowerCase().includes('link') ?? true);
  const tmpDir = path.join('tmp', `pdf-maker-run-${Date.now()}`);
  await fs.promises.mkdir(tmpDir, { recursive: true });

  let jobs: PageJob[] = [];

  if (options.tocUrl) {
    const urls = await fetchTocLinks(options.tocUrl);
    if (urls.length === 0) throw new Error('No .html links found in TOC');
    jobs = await renderPages(urls, tmpDir, options.onProgress);
  }

  if (options.inputPdf && !options.tocUrl) {
    await fs.promises.mkdir(path.dirname(out), { recursive: true });
    await fs.promises.copyFile(options.inputPdf, out);
    return { outputPath: out, tempDir: tmpDir, rewritten: 0, startBySlug: {}, jobs };
  }

  const { merged, startBySlug } = await mergePdfs(jobs, out);
  let rewritten = 0;
  if (wantsRewrite) {
    rewritten = rewriteInternalLinks(merged, startBySlug);
    if (options.onProgress) options.onProgress(`Rewrote ${rewritten} links`);
  }

  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  const finalBytes = await merged.save();
  await fs.promises.writeFile(out, finalBytes);

  if (!options.keepPages) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return { outputPath: out, tempDir: tmpDir, rewritten, startBySlug, jobs };
}

async function main() {
  const argv = await yargs(hideBin(process.argv))
    .option('toc-url', { type: 'string', describe: 'TOC/index URL containing .html links' })
    .option('input-pdf', { type: 'string', describe: 'Existing PDF to post-process (skips render step)' })
    .option('out', { type: 'string', default: 'output/pdf/book.pdf' })
    .option('instructions', { type: 'string', describe: 'Free-form prompt (e.g., "rewrite links")' })
    .option('rewrite-links', { type: 'boolean', default: undefined, describe: 'Force rewrite on/off' })
    .option('keep-pages', { type: 'boolean', default: false })
    .check((args: any) => {
      if (!args['toc-url'] && !args['input-pdf']) {
        throw new Error('Provide --toc-url or --input-pdf');
      }
      return true;
    })
    .help()
    .parse();

  try {
    const result = await runPipeline({
      tocUrl: argv['toc-url'],
      inputPdf: argv['input-pdf'],
      out: argv.out,
      instructions: argv.instructions,
      rewriteLinks: argv['rewrite-links'],
      keepPages: argv['keep-pages'],
      onProgress: (msg) => console.log(msg),
    });
    console.log(`Wrote ${result.outputPath}`);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('index.ts')) {
  main();
}
