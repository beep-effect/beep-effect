// Drives the dev server with real pointer input, screenshots every scenario,
// and writes .beep/qa/round-N/manifest.json for the vision-judging pass.
//
// Recording integration (v0.2): when spawned by `bun run beep qa record
// --lane playwright`, the env below is set and the harness ALSO records
// video (playwright recordVideo), injects the witness event log, and fires
// the clock-sync beacon. Standalone runs (no env) still work screenshots-only.
import * as NodeFS from "node:fs";
import { chromium } from "playwright";

const ROUND = process.env.QA_ROUND ?? "1";
const URL = process.env.QA_URL ?? "http://oip-web.beep.localhost:1355/";
const COLLECTOR = process.env.QA_COLLECTOR_URL; // e.g. http://127.0.0.1:43117
const SESSION_ID = process.env.QA_SESSION_ID;
const VIDEO_DIR = process.env.QA_VIDEO_DIR; // .beep/qa/round-N/video
const CURSOR = process.env.QA_CURSOR !== "0"; // --no-cursor exports QA_CURSOR=0
const BEACON = process.env.QA_BEACON !== "0"; // --no-beacon exports QA_BEACON=0
const OUT = new globalThis.URL(`./qa/round-${ROUND}/`, import.meta.url).pathname;
NodeFS.mkdirSync(OUT, { recursive: true });

const manifest = { round: ROUND, url: URL, scenarios: [] };
const scenario = (name) => {
  const record = { name, screenshots: [], assertions: [], consoleErrors: [], notes: [] };
  manifest.scenarios.push(record);
  return record;
};

// ---- browser + recording context -------------------------------------------
const VIEWPORT = { width: 1600, height: 1000 };
const browser = await chromium.launch();
// Snapshot a start hint BEFORE the context exists — the assumed-start clock
// fallback reads video/record-hint.json when the beacon is not detected.
const recordStartHintEpochMs = Date.now();
const context = await browser.newContext({
  viewport: VIEWPORT,
  ...(VIDEO_DIR ? { recordVideo: { dir: VIDEO_DIR, size: VIEWPORT } } : {}),
});
if (VIDEO_DIR) {
  NodeFS.mkdirSync(VIDEO_DIR, { recursive: true });
  NodeFS.writeFileSync(`${VIDEO_DIR}/record-hint.json`, JSON.stringify({ recordStartHintEpochMs }));
}
const page = await context.newPage();

// ---- witness injection (event log + fake cursor; survives navigations) -----
if (COLLECTOR) {
  const witnessSource = await (await fetch(`${COLLECTOR}/witness.js`)).text();
  // Witness reads TOP-LEVEL keys off window.__BEEP_QA__ (WitnessConfigInput).
  // Config beacon stays false — the beacon fires explicitly once below.
  const config = {
    collectorUrl: COLLECTOR,
    sessionId: SESSION_ID ?? `round-${ROUND}`,
    cursor: CURSOR,
    beacon: false,
  };
  await page.addInitScript({
    content: `window.__BEEP_QA__ = ${JSON.stringify(config)};\n${witnessSource}`,
  });
}
const mark = async (label) => {
  if (COLLECTOR) await page.evaluate((l) => window.__beepQa?.mark(l), label).catch(() => {});
};
const flushWitness = async () => {
  if (COLLECTOR) await page.evaluate(() => window.__beepQa?.flush()).catch(() => {});
};

const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
});
const drainConsole = (record) => {
  record.consoleErrors.push(...consoleErrors.splice(0));
};
const shot = async (record, label) => {
  const file = `${record.name}--${label}.png`;
  await page.screenshot({ path: `${OUT}${file}` });
  record.screenshots.push(file);
};
const assert = (record, name, ok, detail = "") => {
  record.assertions.push({ name, ok, detail });
};
const settle = (ms = 700) => page.waitForTimeout(ms);
// Gesture pacing: extraction needs frame density — keep drags ≥ 20 steps so a
// 25 fps recording catches every intermediate state (a 4-step flick is one
// frame). Slow is correct here.
const dragFrom = async (selector, delta) => {
  const box = await page.locator(selector).first().boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 10 + delta.x, box.y + 10 + delta.y, { steps: 24 });
};
// Mid-gesture cancel injection: dispatches pointercancel on the element that
// holds the capture. Synthetic (tests handler wiring, not an OS-level cancel —
// a Lane B round covers the native path).
const injectPointerCancel = async (selector) => {
  await page.locator(selector).first().dispatchEvent("pointercancel");
};

// ---- boot (+ one-time sync beacon) ----
await page.goto(URL, { waitUntil: "networkidle" });
await settle(3000);
if (COLLECTOR && BEACON) {
  // Fire the clock beacon exactly once, on a settled first page — the
  // correlator derives its probe window from these flip events.
  await page.evaluate(() => window.__beepQa?.runSyncBeacon());
  await settle(1600); // let all 8 flips land inside the recording
}

{
  const record = scenario("boot-and-slow-drag");
  await mark("scenario:boot-and-slow-drag");
  assert(record, "heading visible", await page.locator("h1").first().isVisible());
  await shot(record, "boot");
  await mark("gesture:slow-drag");
  await dragFrom("h1", { x: 160, y: 40 });
  await shot(record, "mid-drag");
  await injectPointerCancel("h1");
  await page.mouse.up();
  await settle();
  await shot(record, "after-drag");
  drainConsole(record);
  assert(record, "no console errors", record.consoleErrors.length === 0, record.consoleErrors.join("|"));
}

// ---- teardown: flush witness, then close context BEFORE reading the video
// path — playwright only guarantees the file after context.close().
await flushWitness();
const video = page.video();
await context.close();
if (video && VIDEO_DIR) {
  const recordedPath = await video.path();
  NodeFS.renameSync(recordedPath, `${VIDEO_DIR}/capture.webm`);
}
await browser.close();
NodeFS.writeFileSync(`${OUT}manifest.json`, JSON.stringify(manifest, null, 2));
const failures = manifest.scenarios.flatMap((s) =>
  s.assertions.filter((a) => !a.ok).map((a) => `${s.name}: ${a.name} (${a.detail})`)
);
console.log(JSON.stringify({ scenarios: manifest.scenarios.length, failures }, null, 2));
console.log(failures.length === 0 ? "CAPTURE-GREEN" : `CAPTURE-FAILURES: ${failures.length}`);
// `qa record` mirrors the harness exit (RecordOutcome.exitCode); exitCode (not
// process.exit) so stdout flushes after the teardown above.
process.exitCode = failures.length === 0 ? 0 : 1;
