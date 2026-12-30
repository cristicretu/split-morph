import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

// Full-bleed 1:1 edge-to-edge 960x960 @ 2x DPR = exact 1920x1920 native Retina (Emil/Aadi style)
const W = 960;
const H = 960;
const DPR = 2;
const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:4173/?capture=1';
const OUT_DIR = resolve(process.cwd(), 'video/work_v2');
const FRAMES_DIR = resolve(OUT_DIR, 'frames');

rmSync(FRAMES_DIR, { recursive: true, force: true });
mkdirSync(FRAMES_DIR, { recursive: true });

const ease = (t) => {
  const u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
};
const lerp = (a, b, t) => a + (b - a) * t;

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--disable-dev-shm-usage'],
});

const context = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: DPR,
});

const page = await context.newPage();
const cdp = await page.context().newCDPSession(page);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.waitForSelector('[data-sm-row="spec-pdf"]');
await page.waitForTimeout(250);

// Pre-warm attention.pdf in browser cache
await page.evaluate(async () => {
  await fetch('/attention.pdf').then((r) => r.arrayBuffer());
});
await page.waitForTimeout(150);

const boxOf = async (sel) => {
  const b = await page.locator(sel).boundingBox();
  if (!b) throw new Error(`Missing selector ${sel}`);
  return b;
};

const rowPdf = await boxOf('[data-sm-row="spec-pdf"]');
const rowDiff = await boxOf('[data-sm-row="diff"]');

const startX = rowPdf.x + rowPdf.width * 0.52;
const startY = rowPdf.y + rowPdf.height * 0.5;

const frames = [];
let frameIdx = 0;
let curX = startX;
let curY = startY;
let isDown = 0;
let curStyle = 0;

await page.mouse.move(curX, curY);

let lastBuf = null;
const pendingWrites = [];

async function snap() {
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    optimizeForSpeed: true,
    clip: { x: 0, y: 0, width: W, height: H, scale: 2 },
  });
  return Buffer.from(data, 'base64');
}

async function emitFrame(force = true) {
  const active = await page.evaluate(() => Boolean(window.__smCtrl?.step(1 / 60)));
  if (force || active || !lastBuf) {
    const b = await snap();
    if (b) lastBuf = b;
  }
  const path = resolve(FRAMES_DIR, `f-${String(frameIdx).padStart(4, '0')}.png`);
  pendingWrites.push(writeFile(path, lastBuf));
  if (pendingWrites.length >= 16) await Promise.all(pendingWrites.splice(0));
  frames.push([Number(curX.toFixed(2)), Number(curY.toFixed(2)), isDown, curStyle]);
  frameIdx += 1;
}

async function hold(n) {
  for (let i = 0; i < n; i++) await emitFrame(i === 0);
}

async function glide(tx, ty, n, arcY = 0) {
  const sx = curX;
  const sy = curY;
  for (let i = 1; i <= n; i++) {
    const u = ease(i / n);
    curX = lerp(sx, tx, u);
    curY = lerp(sy, ty, u) + Math.sin(Math.PI * (i / n)) * arcY;
    await page.mouse.move(curX, curY);
    await emitFrame(true);
  }
}

async function press(style = 1) {
  isDown = 1;
  curStyle = style;
  await page.mouse.down();
  await emitFrame(true);
}

async function release() {
  isDown = 0;
  curStyle = 0;
  await page.mouse.up();
  await emitFrame(true);
}

// BEAT 1: Pull attention.pdf into live 2-pane split (zero text reflow on proration.ts)
await hold(10);
await press(1);
await glide(745, 440, 30, -12);
await hold(12);
await glide(395, 440, 24, 6);
await hold(8);
await glide(745, 440, 22, -6);
await release();

await page.waitForFunction(() => {
  const cvs = document.querySelectorAll('.pdf-page-canvas');
  return cvs.length > 0 && cvs[0].width > 1000;
}, { timeout: 8000 }).catch(() => {});
await page.waitForTimeout(250);
await hold(68);

// BEAT 2: Pull invoice.diff into bottom-right -> 3-pane split + magnetic divider resize
await glide(rowDiff.x + rowDiff.width * 0.52, rowDiff.y + rowDiff.height * 0.5, 22, 6);
await press(1);
await glide(745, 740, 28, -10);
await hold(12);
await release();
await hold(48);

const seamBox = await boxOf('[data-sm-seam="0"]');
const seamX = seamBox.x + seamBox.width * 0.5;
const seamY = 460;
await glide(seamX, seamY, 18, -4);
curStyle = 2;
await hold(4);
await press(2);
await glide(seamX - 96, seamY, 20);
await glide(seamX + 76, seamY, 22);
await glide(seamX, seamY, 16);
await release();
await hold(22);

// BEAT 3: Drag invoice.diff pane straight back into sidebar
const handleDiff = await boxOf('[data-pane-handle="diff"]');
await glide(handleDiff.x + 84, handleDiff.y + handleDiff.height * 0.5, 18, -4);
await press(1);
const rowDiffNow = await boxOf('[data-sm-row="diff"]');
await glide(rowDiffNow.x + rowDiffNow.width * 0.52, rowDiffNow.y + rowDiffNow.height * 0.5, 30, -8);
await hold(14);
await release();
await hold(34);

// BEAT 4: Drag attention.pdf pane straight back into sidebar -> exact Frame 0 seamless loop!
const handlePdf = await boxOf('[data-pane-handle="spec-pdf"]');
await glide(handlePdf.x + 90, handlePdf.y + handlePdf.height * 0.5, 18, -4);
await press(1);
const rowPdfNow = await boxOf('[data-sm-row="spec-pdf"]');
await glide(rowPdfNow.x + rowPdfNow.width * 0.52, rowPdfNow.y + rowPdfNow.height * 0.5, 30, -8);
await hold(14);
await release();
await hold(34);

await glide(startX, startY, 16, 0);
await hold(14);

await Promise.all(pendingWrites);
if (errors.length > 0) {
  console.error('Errors during capture:', errors);
  process.exit(1);
}

writeFileSync(resolve(OUT_DIR, 'events.json'), JSON.stringify({ w: W, h: H, dpr: DPR, total: frameIdx, frames }));
console.log(`Captured ${frameIdx} crisp ${W * DPR}x${H * DPR} frames (${(frameIdx / 60).toFixed(2)}s @ 60fps)`);
await browser.close();
