import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const W = 1020;
const H = 840;
const DPR = 2;
const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:5214/?capture=1';
const OUT_DIR = resolve(process.cwd(), 'video/work');
const FRAMES_DIR = resolve(OUT_DIR, 'frames');

rmSync(FRAMES_DIR, { recursive: true, force: true });
mkdirSync(FRAMES_DIR, { recursive: true });

// Smooth minimum-jerk ease (0 velocity & 0 acceleration at endpoints)
const mj = (t) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * u * (10 + u * (-15 + 6 * u));
};

const lerp = (a, b, t) => a + (b - a) * t;

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--disable-features=CDPScreenshotNewSurface', '--disable-gpu-sandbox'],
});

const context = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: DPR,
});

const page = await context.newPage();
const cdp = await context.newCDPSession(page);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.waitForSelector('[data-sm-row="release"]');
// Let fonts & initial ResizeObserver settle
await page.waitForTimeout(150);

const boxOf = async (sel) => {
  const b = await page.locator(sel).boundingBox();
  if (!b) throw new Error(`Missing selector ${sel}`);
  return b;
};

const rowRelease = await boxOf('[data-sm-row="release"]');
const rowDiff = await boxOf('[data-sm-row="diff"]');

const frames = [];
const clicks = [];
const releases = [];
const lands = [];

let frameIdx = 0;
let curX = rowRelease.x + rowRelease.width * 0.48;
let curY = rowRelease.y + rowRelease.height * 0.5;
let isDown = 0;
let curStyle = 0; // 0=arrow, 1=grab-hand, 2=col-resize

await page.mouse.move(curX, curY);

let lastBuf = null;
const pendingWrites = [];

async function emitFrame(dirty = true) {
  const active = await page.evaluate(() => Boolean(window.__smCtrl?.step(1 / 60)));
  if (dirty || active || !lastBuf) {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    lastBuf = Buffer.from(data, 'base64');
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
    const u = mj(i / n);
    curX = lerp(sx, tx, u);
    curY = lerp(sy, ty, u) + Math.sin(Math.PI * (i / n)) * arcY;
    await page.mouse.move(curX, curY);
    await emitFrame();
  }
}

async function press(style = 1) {
  clicks.push(frameIdx);
  isDown = 1;
  curStyle = style;
  await page.mouse.down();
  await emitFrame();
}

async function release(landDelay = 12) {
  releases.push(frameIdx);
  if (landDelay >= 0) lands.push(frameIdx + landDelay);
  isDown = 0;
  curStyle = 0;
  await page.mouse.up();
  await emitFrame();
}

// =========================================================================
// BEAT 1 (0.0s - 4.5s, frames 0..270):
// Hook right on Frame 0! Grab release-notes.md row -> pull across sidebar
// edge -> morphs into floating live pane card while workspace steps back
// 0.93x & proration.ts slides left -> hover left/right -> drop into 2-pane!
// =========================================================================
await hold(6); // 0.10s crisp beat before immediate grab
await press(1); // frame 6: grab release-notes.md

// Pull cleanly across sidebar border (x=242) into right half of workspace
await glide(835, 420, 48, -28); // f 7..55 (morph blooms + 0.93x step-back!)
await hold(18); // f 55..73 let viewer read the live floating card + dashed slot + mini-map

// Smooth sweep left to show proration.ts physically sliding right (zero reflow!), then back right
await glide(405, 420, 34, 16); // f 73..107
await hold(12); // f 107..119
await glide(835, 420, 32, -14); // f 119..151
await hold(8); // f 151..159

// Release into crisp 2-pane split!
await release(12); // f 159
await hold(66); // f 160..226 settle into razor-sharp 2-pane split + mini-map

// Glide to 3rd row (invoice.diff)
await glide(rowDiff.x + rowDiff.width * 0.48, rowDiff.y + rowDiff.height * 0.5, 42, 18); // f 226..268
await hold(2); // f 268..270

// =========================================================================
// BEAT 2 (4.5s - 8.0s, frames 270..480):
// Pull 3rd row (invoice.diff) into bottom-right corner -> 3-pane nested
// split blooms cleanly -> grab live divider and resize smoothly!
// =========================================================================
await press(1); // f 270: grab invoice.diff
await glide(835, 680, 52, -24); // f 271..323 pull across into bottom-right drop slot
await hold(16); // f 323..339 pause on 3-pane preview + updated 3-pane mini-map
await release(12); // f 339: drop into 3-pane nested split!
await hold(42); // f 340..382 settle cleanly

// Locate live vertical divider seam [data-sm-seam="0"]
const seamBox = await boxOf('[data-sm-seam="0"]');
const seamX = seamBox.x + seamBox.width * 0.5;
const seamY = 420;
await glide(seamX, seamY, 24, -10); // f 382..406
curStyle = 2; // col-resize cursor on hover
await hold(4); // f 406..410

// Drag divider smoothly left -> right -> back to magnetic 50% snap!
await press(2); // f 410
await glide(seamX - 108, seamY, 22); // f 411..433
await glide(seamX + 86, seamY, 26); // f 433..459
await glide(seamX, seamY, 18); // f 459..477 (magnetic center snap!)
await release(2); // f 477

// =========================================================================
// BEAT 3 (8.0s - 11.5s, frames 480..690):
// The Bidirectional Payoff! Grab invoice.diff by its titlebar -> drag across
// workspace to swap to the left side -> then pull ALL the way back across
// the sidebar edge where it morphs cleanly back into a sidebar row!
// =========================================================================
const handleDiff = await boxOf('[data-pane-handle="diff"]');
await glide(handleDiff.x + 110, handleDiff.y + handleDiff.height * 0.5, 22, -8); // f 478..500
await hold(4); // f 500..504

await press(1); // f 504: grab invoice.diff pane header!
// Drag across workspace to left side so panes physically rearrange live
await glide(375, 420, 44, -22); // f 505..549
await hold(18); // f 549..567 show full-height left slot preview

// Pull all the way back across the left edge into the sidebar -> morphs back into row!
const rowDiffNow = await boxOf('[data-sm-row="diff"]');
await glide(rowDiffNow.x + rowDiffNow.width * 0.48, rowDiffNow.y + rowDiffNow.height * 0.5, 44, -10); // f 567..611
await hold(14); // f 611..625 hold morphed row inside sidebar so viewer sees the return clearly!

// Release back into sidebar -> unsplits cleanly, workspace expands back to 2-pane split!
await release(12); // f 625
await hold(64); // f 626..690 clean settled ending beat!
await Promise.all(pendingWrites);

if (errors.length > 0) {
  console.error('Console/page errors during capture:', errors);
  process.exit(1);
}

// Compute subtle motivated camera zoom keyframes (in 1440x1440 world coords)
// Window sits centered at winX=62, winY=193, winW=1316, winH=1083.76
const events = {
  w: W,
  h: H,
  total: frameIdx,
  backdrop: 'paper',
  motion_blur: true,
  clicks,
  releases,
  lands,
  zoom_keyframes: [
    { frame: 0, scale: 1.0, fx: 720, fy: 720, omega: 5.2 },
    // Subtle push-in during initial sidebar -> pane card morph
    { frame: 18, scale: 1.09, fx: 660, fy: 690, omega: 4.8 },
    // Ease back to full frame to show full 2-pane bloom
    { frame: 145, scale: 1.0, fx: 720, fy: 720, omega: 5.0 },
    // Subtle push toward right half during 3-pane bottom-right split
    { frame: 285, scale: 1.08, fx: 840, fy: 800, omega: 4.8 },
    // Ease out for divider resize + full workspace rearrangement
    { frame: 380, scale: 1.0, fx: 720, fy: 720, omega: 5.0 },
    // Subtle push toward sidebar border for the bidirectional return morph!
    { frame: 560, scale: 1.11, fx: 540, fy: 640, omega: 5.0 },
    // Clean full-frame settle at the end
    { frame: 632, scale: 1.0, fx: 720, fy: 720, omega: 4.8 },
  ],
  frames,
};

writeFileSync(resolve(OUT_DIR, 'events.json'), JSON.stringify(events));
console.log(`Captured ${frameIdx} real DOM frames (${(frameIdx / 60).toFixed(2)}s @ 60fps), clicks=${clicks.length}, releases=${releases.length}`);
await browser.close();
