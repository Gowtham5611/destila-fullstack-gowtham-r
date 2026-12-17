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

async function run() {
  const executablePath = findBrowser();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ["--no-sandbox", "--disable-gpu"],
  });

  const consoleErrors = [];
  const failedRequests = [];

  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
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

  // 1. Overview (1366x768 light & dark)
  await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 25000 });
  await page.waitForSelector("text=1. Can build today", { timeout: 15000 });
  await setTheme(page, "light");
  await assertNoOverflow(page, "Overview 1366 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "overview_1366_light.png"), fullPage: true });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "01_overview.png"), fullPage: false });

  await setTheme(page, "dark");
  await assertNoOverflow(page, "Overview 1366 dark");
  await page.screenshot({ path: path.join(SCREENS_DIR, "overview_1366_dark.png"), fullPage: true });

  // Verify global jump search exists
  const searchInput = page.locator('input[aria-label="Global search"]');
  if (await searchInput.count()) {
    await searchInput.fill("PO-");
    await page.waitForTimeout(200);
    await searchInput.fill("");
  }

  // 2. Drill-Down tab
  await page.getByRole("button", { name: "Drill-Down" }).first().click();
  await page.waitForSelector("text=Drill Path:", { timeout: 15000 });
  await assertNoOverflow(page, "Drilldown 1366 dark");
  await page.screenshot({ path: path.join(SCREENS_DIR, "drilldown_1366_dark.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "02_drilldown.png"), fullPage: false });

  // Click first day row -> orders
  const firstDayRow = page.locator("table tbody tr").first();
  if (await firstDayRow.count()) {
    await firstDayRow.click();
    await page.waitForTimeout(500);
  }

  // 3. What to Chase tab
  await setTheme(page, "light");
  await page.getByRole("button", { name: "What to Chase" }).first().click();
  await page.waitForSelector("text=What to chase first", { timeout: 15000 });
  await assertNoOverflow(page, "Chase 1366 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "chase_1366_light.png"), fullPage: false });

  // 4. What-If Simulator tab
  await page.getByRole("button", { name: "What-If" }).first().click();
  await page.waitForSelector("text=What-If Readiness Simulator", { timeout: 15000 });
  await assertNoOverflow(page, "WhatIf 1366 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "what_if_1366_light.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "03_what_if.png"), fullPage: false });

  // Test preset button
  const presetBtn = page.getByRole("button", { name: /Supplier delivers 5 days late/i });
  await presetBtn.click();
  await page.waitForTimeout(800);

  // 5. Value Chain Inbox tab (Desktop + Mobile)
  await page.getByRole("button", { name: "Value Chain Inbox" }).first().click();
  await page.waitForSelector("text=Export date: 15 Dec 2026", { timeout: 15000 });
  await assertNoOverflow(page, "Inbox 1366 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "inbox_1366_light.png"), fullPage: false });

  // 6. Back-Test tab
  await setTheme(page, "dark");
  await page.getByRole("button", { name: "Back-Test" }).first().click();
  await page.waitForSelector("text=Back-Test &", { timeout: 15000 });
  await assertNoOverflow(page, "Backtest 1366 dark");
  await page.screenshot({ path: path.join(SCREENS_DIR, "backtest_1366_dark.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "05_backtest.png"), fullPage: false });

  // 7. Data Trust & Suppliers tab
  await setTheme(page, "light");
  await page.getByRole("button", { name: "Data Trust & Suppliers" }).first().click();
  await page.waitForSelector("text=Data Trust Center (", { timeout: 15000 });
  await assertNoOverflow(page, "Trust 1366 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "trust_1366_light.png"), fullPage: false });

  // Responsive Matrix: 1920x1080, 768x1024, 390x844 (light & dark)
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
      await page.screenshot({
        path: path.join(SCREENS_DIR, `overview_${tag}_${theme}.png`),
        fullPage: false,
      });
    }
  }

  // Mobile Value Chain Inbox screenshot (390x844 dark) -> docs/screens + submission_template/07_screenshots/04_value_chain_inbox.png
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, "light");
  await page.locator("nav.fixed button", { hasText: "Inbox" }).click();
  await page.waitForSelector("text=Export date: 15 Dec 2026", { timeout: 15000 });
  await assertNoOverflow(page, "Inbox 390 light");
  await page.screenshot({ path: path.join(SCREENS_DIR, "inbox_390_light.png"), fullPage: false });
  await page.screenshot({ path: path.join(SUB_SCREENS_DIR, "04_value_chain_inbox.png"), fullPage: false });

  await setTheme(page, "dark");
  await assertNoOverflow(page, "Inbox 390 dark");
  await page.screenshot({ path: path.join(SCREENS_DIR, "inbox_390_dark.png"), fullPage: false });

  await browser.close();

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
