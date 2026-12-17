import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.E2E_URL || "http://127.0.0.1:15173";
const ROOT = path.resolve(process.cwd(), "..");
const SCREENS_DIR = path.join(ROOT, "docs", "screens");
const SUB_SCREENS_DIR = path.join(ROOT, "submission_template", "07_screenshots");

fs.mkdirSync(SCREENS_DIR, { recursive: true });
fs.mkdirSync(SUB_SCREENS_DIR, { recursive: true });

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    localStorage.setItem("destila-theme", t);
    document.documentElement.dataset.theme = t;
    document.documentElement.classList.toggle("dark", t === "dark");
    document.documentElement.style.colorScheme = t;
  }, theme);
  await page.waitForTimeout(150);
}

async function assertNoOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (metrics.scrollWidth > metrics.innerWidth + 1) {
    throw new Error(`Horizontal overflow at ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`);
  }
}

async function assertFontSizes(page, label) {
  const res = await page.evaluate(() => {
    const bodyPx = parseFloat(window.getComputedStyle(document.body).fontSize);
    const smallTableCells = [];
    for (const el of document.querySelectorAll("table th, table td")) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || el.offsetParent === null) continue;
      const fs = parseFloat(style.fontSize);
      if (fs < 13.99) {
        smallTableCells.push({ tag: el.tagName, text: (el.textContent || "").trim().slice(0, 40), fontSize: fs });
      }
    }
    return { bodyPx, smallTableCells };
  });
  if (res.bodyPx < 15.99) {
    throw new Error(`Body font too small at ${label}: ${res.bodyPx}px < 16px`);
  }
  if (res.smallTableCells.length > 0) {
    throw new Error(`Table font < 14px at ${label}: ${JSON.stringify(res.smallTableCells.slice(0, 5))}`);
  }
}

async function run() {
  const executablePath = findBrowser();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ["--no-sandbox", "--disable-gpu"],
  });

  // Clean old oversized/legacy screenshots in docs/screens & submission_template/07_screenshots
  for (const dir of [SCREENS_DIR, SUB_SCREENS_DIR]) {
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith(".png")) fs.unlinkSync(path.join(dir, f));
    }
  }

  const consoleErrors = [];
  const failedRequests = [];

  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));
  page.on("response", (res) => {
    if (res.status() >= 400 && !res.url().includes("favicon")) {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  // Verify 1366x768 font floors & default landing state first
  await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 25000 });
  await page.waitForSelector("text=1. Can build today", { timeout: 15000 });
  await page.waitForSelector("text=As of 2026-12-15", { timeout: 15000 });
  await page.waitForSelector("text=Top 3 things to chase first", { timeout: 15000 });
  await setTheme(page, "light");
  await assertNoOverflow(page, "Overview 1366 light");
  await assertFontSizes(page, "Overview 1366 light");

  // Capture crisp 1440x900 100%-zoom gallery screenshots (all same desktop aspect ratio, <400KB)
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. Overview (1440x900 light + dark)
  await setTheme(page, "light");
  await assertNoOverflow(page, "Overview 1440 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "01_overview.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "01_overview.png"), fullPage: false });

  await setTheme(page, "dark");
  await assertNoOverflow(page, "Overview 1440 dark");
  await page.screenshot({ path: path.join(SCREENS_DIR, "08_overview_dark.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "06_overview_dark.png"), fullPage: false });

  const sysBtn = page.getByRole("button", { name: "System theme" });
  if (await sysBtn.count()) {
    await sysBtn.click();
    await page.waitForTimeout(150);
  }
  await setTheme(page, "light");

  // Global search check
  const searchInput = page.locator('input[aria-label="Global search"]');
  if (await searchInput.count()) {
    await searchInput.fill("PO-");
    await page.waitForTimeout(200);
    await searchInput.fill("");
  }

  // 2. Chase List tab (1440x900 light)
  await page.getByRole("button", { name: "What to Chase" }).first().click();
  await page.waitForSelector("text=What to chase first", { timeout: 15000 });
  await assertNoOverflow(page, "Chase 1440 light");
  await assertFontSizes(page, "Chase 1440 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "02_chase_list.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "02_chase_list.png"), fullPage: false });

  const callSheetBtn = page.getByRole("button", { name: "Buyer call sheet", exact: true });
  if (await callSheetBtn.count()) {
    await callSheetBtn.click();
    await page.waitForTimeout(200);
    await page.getByRole("button", { name: "Ranked list", exact: true }).click();
  }

  // 3. Drill-Down tab (1440x900 light)
  await page.getByRole("button", { name: "Drill-Down" }).first().click();
  await page.waitForSelector("text=Drill Path:", { timeout: 15000 });
  await assertNoOverflow(page, "Drilldown 1440 light");
  await assertFontSizes(page, "Drilldown 1440 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "03_drilldown.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "03_drilldown.png"), fullPage: false });

  const firstDayRow = page.locator("table tbody tr").first();
  if (await firstDayRow.count()) {
    await firstDayRow.click();
    await page.waitForTimeout(400);
  }

  // 4. What-If Simulator tab (1440x900 light)
  await page.getByRole("button", { name: "What-If" }).first().click();
  await page.waitForSelector("text=What-If Readiness Simulator", { timeout: 15000 });
  const presetBtn = page.getByRole("button", { name: /Supplier delivers 5 days late/i });
  await presetBtn.click();
  await page.waitForTimeout(800);
  await assertNoOverflow(page, "WhatIf 1440 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "04_what_if.png"), fullPage: false });

  // 5. Value Chain Inbox CEO view (1440x900 light)
  await page.getByRole("button", { name: "Value Chain Inbox" }).first().click();
  await page.waitForSelector("text=Export date: 15 Dec 2026", { timeout: 15000 });
  await assertNoOverflow(page, "Inbox 1440 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "05_inbox_ceo.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "04_value_chain_inbox.png"), fullPage: false });

  // 6. Back-Test tab (1440x900 light)
  await page.getByRole("button", { name: "Back-Test" }).first().click();
  await page.waitForSelector("text=Back-Test &", { timeout: 15000 });
  await assertNoOverflow(page, "Backtest 1440 light");
  await assertFontSizes(page, "Backtest 1440 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "06_backtest.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "05_backtest.png"), fullPage: false });

  // 7. Data Trust & Suppliers tab (1440x900 light)
  await page.getByRole("button", { name: "Data Trust & Suppliers" }).first().click();
  await page.waitForSelector("text=Data Trust Center (", { timeout: 15000 });
  await page.waitForSelector("text=Model Card", { timeout: 15000 });
  await assertNoOverflow(page, "Trust 1440 light");
  await assertFontSizes(page, "Trust 1440 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "07_trust_suppliers.png"), fullPage: false });

  // Responsive Matrix verification across 1920x1080, 768x1024, 390x844 (light & dark)
  await page.getByRole("button", { name: "Overview" }).first().click();
  await page.waitForSelector("text=1. Can build today", { timeout: 15000 });

  for (const [w, h, tag] of [
    [1920, 1080, "1920"],
    [768, 1024, "768"],
    [390, 844, "390"],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    for (const theme of ["light", "dark"]) {
      await setTheme(page, theme);
      await page.waitForTimeout(200);
      await assertNoOverflow(page, `Overview ${tag} ${theme}`);
    }
  }

  // 9. Mobile Overview (390x844 light) + Mobile Inbox verification
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, "light");
  await page.locator("nav.fixed button", { hasText: "Overview" }).click();
  await page.waitForSelector("text=1. Can build today", { timeout: 15000 });
  await assertNoOverflow(page, "Overview 390 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "09_mobile_overview.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "07_mobile_overview.png"), fullPage: false });

  await page.locator("nav.fixed button", { hasText: "Inbox" }).click();
  await page.waitForSelector("text=Export date: 15 Dec 2026", { timeout: 15000 });
  await assertNoOverflow(page, "Inbox 390 light");
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "08_mobile_inbox_light.png"), fullPage: false });

  await setTheme(page, "dark");
  await assertNoOverflow(page, "Inbox 390 dark");

  await browser.close();

  // Verify every screenshot in docs/screens/ is strictly under 400 KB
  const maxBytes = 400 * 1024;
  for (const f of fs.readdirSync(SCREENS_DIR)) {
    if (f.endsWith(".png")) {
      const sz = fs.statSync(path.join(SCREENS_DIR, f)).size;
      if (sz >= maxBytes) {
        throw new Error(`Screenshot ${f} is ${sz} bytes (>= 400 KB limit)`);
      }
      console.log(`SCREENSHOT_OK ${f} ${sz} bytes`);
    }
  }

  if (consoleErrors.length > 0) {
    throw new Error(`Console errors detected:\n${consoleErrors.join("\n")}`);
  }
  if (failedRequests.length > 0) {
    throw new Error(`HTTP >= 400 responses detected:\n${failedRequests.join("\n")}`);
  }
  console.log("PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
