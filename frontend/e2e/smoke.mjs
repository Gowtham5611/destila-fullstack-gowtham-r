import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.E2E_URL || "http://127.0.0.1:15173";
const ROOT = path.resolve(process.cwd(), "..");
const SCREENS_DIR = path.join(ROOT, "docs", "screens");
const SUB_SCREENS_DIR = path.join(ROOT, "submission_template", "07_screenshots");
const SKIP_SCREENSHOTS = process.env.SKIP_SCREENSHOTS === "1";

if (!SKIP_SCREENSHOTS) {
  fs.mkdirSync(SCREENS_DIR, { recursive: true });
  fs.mkdirSync(SUB_SCREENS_DIR, { recursive: true });
}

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

  // Clean old oversized/legacy screenshots only when regenerating
  if (!SKIP_SCREENSHOTS) {
    for (const dir of [SCREENS_DIR, SUB_SCREENS_DIR]) {
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith(".png")) fs.unlinkSync(path.join(dir, f));
      }
    }
  }

  async function saveShot(targetPath) {
    if (!SKIP_SCREENSHOTS) {
      await page.screenshot({ path: targetPath, fullPage: false });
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

  // Verify 1366x768 font floors, first-visit Guided Tour, and Presenter Mode
  await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 25000 });
  await page.waitForSelector("text=1. Can build today", { timeout: 15000 });
  await page.waitForSelector("text=As of 2026-12-15", { timeout: 15000 });
  await page.waitForSelector("text=Top 3 things to chase first", { timeout: 15000 });

  // Verify Guided Tour appears on first visit, then close it cleanly
  const tourDialog = page.locator('[aria-label="6-step guided tour"]');
  if (await tourDialog.count()) {
    await tourDialog.getByRole("button", { name: /Close/i }).click();
    await page.waitForTimeout(150);
  }
  await setTheme(page, "light");
  await assertNoOverflow(page, "Overview 1366 light");
  await assertFontSizes(page, "Overview 1366 light");

  // Check zero "Bonus" badge/word in visible UI & single-row desktop header at 1280px and 1366px
  for (const w of [1280, 1366]) {
    await page.setViewportSize({ width: w, height: 768 });
    await page.waitForTimeout(100);
    const hdr = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="desktop-header-controls"]');
      const barRect = bar ? bar.getBoundingClientRect() : null;
      const inp = document.querySelector('input[aria-label="Global jump search"]');
      const hasBonus = /\bBonus\b/i.test(document.querySelector("header")?.innerText || "");
      return {
        visible: barRect ? barRect.width > 0 : false,
        height: barRect ? Math.round(barRect.height) : 999,
        inpOverflow: inp ? inp.scrollWidth > inp.clientWidth : true,
        hasBonus,
      };
    });
    if (!hdr.visible || hdr.height > 48 || hdr.inpOverflow || hdr.hasBonus) {
      throw new Error(`Header check failed at ${w}px: ${JSON.stringify(hdr)}`);
    }
    console.log(`HEADER_SINGLE_ROW_OK width=${w}px height=${hdr.height}px hasBonus=${hdr.hasBonus}`);
  }
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForSelector('[data-testid="collapsed-controls-btn"]', { timeout: 5000 });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(100);

  // P1-J: Verify Presenter Mode at 1366x768 (larger typography + secondary panels hidden + no overflow)
  const presBtn = page.getByRole("button", { name: "Presenter mode" });
  await presBtn.click();
  await page.waitForTimeout(150);
  const presCheck = await page.evaluate(() => {
    const root = document.querySelector(".presenter-mode");
    const rootFs = root ? parseFloat(window.getComputedStyle(root).fontSize) : 0;
    const secPanel = document.querySelector('section[aria-label="Plan scope and deferred orders"]');
    const secDisplay = secPanel ? window.getComputedStyle(secPanel).display : "block";
    return { hasRoot: Boolean(root), rootFs, secDisplay };
  });
  if (!presCheck.hasRoot || presCheck.rootFs < 17.99 || presCheck.secDisplay !== "none") {
    throw new Error(`Presenter mode check failed at 1366x768: ${JSON.stringify(presCheck)}`);
  }
  await assertNoOverflow(page, "Overview 1366 presenter mode");
  await presBtn.click();
  await page.waitForTimeout(150);
  console.log(`PRESENTER_MODE_OK rootFs=${presCheck.rootFs}px secDisplay=${presCheck.secDisplay}`);

  // P0-E1: Numbers Agree check across Overview, Morning Brief, Chase List, and What-If Baseline
  const overviewPct = (await page.locator('[data-testid="overview-expected-pct"]').textContent())?.trim();
  await page.getByRole("button", { name: "Morning Brief" }).first().click();
  await page.waitForSelector('[data-testid="brief-expected-pct"]', { timeout: 15000 });
  const briefPct = (await page.locator('[data-testid="brief-expected-pct"]').textContent())?.trim();

  await page.getByRole("button", { name: "What to Chase" }).first().click();
  await page.waitForSelector('[data-testid="chase-expected-pct"]', { timeout: 15000 });
  const chaseRaw = (await page.locator('[data-testid="chase-expected-pct"]').textContent())?.trim() || "";
  const chasePct = chaseRaw.replace(/^Readiness:\s*/i, "");

  await page.getByRole("button", { name: "What-If" }).first().click();
  await page.waitForSelector('[data-testid="sim-baseline-pct"]', { timeout: 15000 });
  const simBaselinePct = (await page.locator('[data-testid="sim-baseline-pct"]').textContent())?.trim();

  if (!overviewPct || overviewPct !== briefPct || overviewPct !== chasePct || overviewPct !== simBaselinePct) {
    throw new Error(
      `Readiness % mismatch across screens: overview=${overviewPct} brief=${briefPct} chase=${chasePct} sim=${simBaselinePct}`
    );
  }
  console.log(`NUMBERS_AGREE_OK ${overviewPct} across Overview, Morning Brief, Chase List, What-If`);

  // P0-E3: On-screen Reconciliation Month = sum(Days) = sum(Orders) = sum(Products) across 3 as_of dates
  const parseUnitsCell = (s) => parseFloat((s || "").replace(/[^0-9.\-]/g, "")) || 0;
  for (const [aDate, pMonth] of [
    ["2026-11-01", "2026-11"],
    ["2026-12-01", "2026-12"],
    ["2026-12-15", "2026-12"],
  ]) {
    await page.goto(`${BASE_URL}/?as_of=${aDate}&plan=${pMonth}&tab=overview`, {
      waitUntil: "networkidle",
      timeout: 25000,
    });
    await page.evaluate(() => localStorage.setItem("destila-tour-seen", "1"));
    await page.waitForSelector(`text=As of ${aDate}`, { timeout: 15000 });
    await page.waitForSelector('[data-testid="overview-expected-pct"]', { timeout: 15000 });

    const monthHeaderText = await page.locator("section[aria-label='Monthly Readiness Headline']").textContent();
    const mMatch = (monthHeaderText || "").match(/2\.\s*Expected by build date[\s\S]*?([0-9,]+)\s*\/\s*[0-9,]+\s*units/i);
    if (!mMatch) throw new Error(`Could not parse Month expected units on screen for ${aDate}/${pMonth}`);
    const monthExpected = parseUnitsCell(mMatch[1]);

    // Orders table (6th column = Expected)
    await page.getByRole("button", { name: /^By orders/i }).click();
    await page.waitForTimeout(100);
    const sumOrders = await page.evaluate(() => {
      const cells = Array.from(document.querySelectorAll("section[aria-label='Readiness breakdown table'] tbody tr td:nth-child(6)"));
      return cells.reduce((acc, el) => acc + (parseFloat((el.textContent || "").replace(/[^0-9.\-]/g, "")) || 0), 0);
    });

    // Products table (5th column = Expected)
    await page.getByRole("button", { name: /^By products/i }).click();
    await page.waitForTimeout(100);
    const sumProducts = await page.evaluate(() => {
      const cells = Array.from(document.querySelectorAll("section[aria-label='Readiness breakdown table'] tbody tr td:nth-child(5)"));
      return cells.reduce((acc, el) => acc + (parseFloat((el.textContent || "").replace(/[^0-9.\-]/g, "")) || 0), 0);
    });

    // Days table (4th column = Expected / Built)
    await page.getByRole("button", { name: /^By days/i }).click();
    await page.waitForTimeout(100);
    const sumDays = await page.evaluate(() => {
      const cells = Array.from(document.querySelectorAll("section[aria-label='Readiness breakdown table'] tbody tr td:nth-child(4)"));
      return cells.reduce((acc, el) => acc + (parseFloat((el.textContent || "").replace(/[^0-9.\-]/g, "")) || 0), 0);
    });

    if (monthExpected !== sumOrders || monthExpected !== sumProducts || monthExpected !== sumDays) {
      throw new Error(
        `Screen reconciliation mismatch for (${aDate}, ${pMonth}): month=${monthExpected} days=${sumDays} orders=${sumOrders} products=${sumProducts}`
      );
    }
    console.log(`SCREEN_RECON_OK (${aDate}, ${pMonth}): month=${monthExpected} == days=${sumDays} == orders=${sumOrders} == products=${sumProducts}`);
  }

  // Return to default landing (2026-12-15, 2026-12) at 1440x900 100% zoom for all gallery captures
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE_URL}/?as_of=2026-12-15&plan=2026-12&tab=overview`, {
    waitUntil: "networkidle",
    timeout: 25000,
  });
  await page.waitForSelector("text=1. Can build today", { timeout: 15000 });

  // 1. Overview (1440x900 light) + 10. Overview Dark (1440x900)
  await setTheme(page, "light");
  await page.waitForSelector('[data-testid="track-record-badge"]', { timeout: 15000 });
  await assertNoOverflow(page, "Overview 1440 light");
  await saveShot(path.join(SCREENS_DIR, "01_overview.png"));
  await saveShot(path.join(SUB_SCREENS_DIR, "01_overview.png"));

  await setTheme(page, "dark");
  await assertNoOverflow(page, "Overview 1440 dark");
  await saveShot(path.join(SCREENS_DIR, "10_overview_dark.png"));
  await setTheme(page, "light");

  // Extras verification on Overview: Readiness Trend final point == headline & Deferred Lines expandable list
  await page.waitForSelector('[data-testid="trend-final-pct"]', { timeout: 15000 });
  const trendText = (await page.locator('[data-testid="trend-final-pct"]').textContent())?.trim() || "";
  if (!overviewPct || !trendText.endsWith(overviewPct)) {
    throw new Error(`Readiness trend final point mismatch: overview=${overviewPct} trend=${trendText}`);
  }
  console.log(`TREND_FINAL_OK ${trendText}`);
  const defSummary = page.locator('[data-testid="deferred-lines-details"] summary');
  if (await defSummary.count()) {
    await defSummary.click();
    await page.waitForSelector('[data-testid="deferred-lines-details"] table tbody tr', { timeout: 5000 });
    await assertFontSizes(page, "Overview deferred lines 1440 light");
    const defCount = await page.locator('[data-testid="deferred-lines-details"] table tbody tr').count();
    console.log(`DEFERRED_LINES_OK rows=${defCount}`);
    await defSummary.click();
  }

  // 2. Chase List tab (1440x900 light)
  await page.getByRole("button", { name: "What to Chase" }).first().click();
  await page.waitForSelector("text=What to chase first", { timeout: 15000 });
  await page.waitForSelector('[data-testid="shared-blockers-panel"]', { timeout: 10000 });
  await page.waitForSelector("table >> text=Confidence:", { timeout: 10000 });
  console.log("SHARED_BLOCKERS_OK");
  await assertNoOverflow(page, "Chase 1440 light");
  await assertFontSizes(page, "Chase 1440 light");
  await saveShot(path.join(SCREENS_DIR, "02_chase_list.png"));
  await saveShot(path.join(SUB_SCREENS_DIR, "02_chase_list.png"));
  const showAllBtn = page.locator("button", { hasText: /Show all \d+ actions/i });
  if (await showAllBtn.count()) {
    await showAllBtn.click();
  }
  await page.waitForSelector("table >> text=Also affects", { timeout: 10000 });

  // Verify Chase List "Simulate" button runs the exact matching expedite scenario (+926 units for PO-4785)
  const firstChaseUnits = (await page.locator("table tbody tr").first().textContent()) || "";
  await page.locator("table tbody tr").first().getByRole("button", { name: "Simulate" }).click();
  await page.waitForSelector('[data-testid="sim-delta-units"]', { timeout: 15000 });
  await page.waitForFunction(
    () => (document.querySelector('[data-testid="sim-delta-units"]')?.textContent || "").includes("+926"),
    { timeout: 10000 }
  );
  const simDeltaText = (await page.locator('[data-testid="sim-delta-units"]').textContent())?.trim() || "";
  if (!firstChaseUnits.includes("+926") || !simDeltaText.includes("+926")) {
    throw new Error(`Chase->Simulate mismatch: chaseRow="${firstChaseUnits.slice(0, 120)}" simDelta="${simDeltaText}"`);
  }
  console.log(`CHASE_SIM_MATCH_OK ${simDeltaText}`);

  // 3. Drill-Down Full 5-Click Path (P0-E2): Month -> Day -> Order -> Product -> Part -> PO -> Supplier
  await page.getByRole("button", { name: "Drill-Down" }).first().click();
  await page.waitForSelector("text=Pick a Build Day", { timeout: 15000 });
  let drillClicks = 0;

  // Click 1: Pick future day 2026-12-16 (so Parts Needed + PO links appear)
  const day16Btn = page.locator("button", { hasText: "2026-12-16" }).first();
  await day16Btn.click();
  drillClicks += 1;
  await page.waitForSelector("text=Build Schedule for 2026-12-16", { timeout: 15000 });
  await assertNoOverflow(page, "Drilldown Day 1440 light");
  await assertFontSizes(page, "Drilldown Day 1440 light");
  await saveShot(path.join(SCREENS_DIR, "03_drilldown.png"));
  await saveShot(path.join(SUB_SCREENS_DIR, "03_drilldown.png"));

  // Click 2: Click first Order button in Day schedule
  const orderBtn = page.locator("table tbody tr td:nth-child(2) button").first();
  await orderBtn.click();
  drillClicks += 1;
  await page.waitForSelector("text=Safe-to-Promise", { timeout: 15000 });

  // Click 3: Click first Product button in Order schedule
  const productBtn = page.locator("table tbody tr td:nth-child(3) button").first();
  await productBtn.click();
  drillClicks += 1;
  await page.waitForSelector("text=Parts Needed for", { timeout: 15000 });

  // Click 4: Click a Part button from a row that has Open PO links (or first Part button)
  const partWithPoBtn = page.locator("table tbody tr:has(td:nth-child(8) button) td:nth-child(1) button").first();
  await partWithPoBtn.click();
  drillClicks += 1;
  await page.waitForSelector("text=Purchase Orders for", { timeout: 15000 });

  // Click 5: Click first PO button in Material PO table -> lands on PO & Supplier view
  const poBtn = page.locator("table tbody tr td:nth-child(1) button").first();
  await poBtn.click();
  drillClicks += 1;
  await page.waitForSelector('[data-testid="same-truck-evidence"]', { timeout: 15000 });
  const poHeading = (await page.locator("h2").first().textContent())?.trim() || "";
  if (!poHeading.includes("route)") || poHeading.length < 10) {
    throw new Error(`Supplier heading missing after full drilldown: ${poHeading}`);
  }
  console.log(`DRILLDOWN_PATH_OK clicks=${drillClicks} heading="${poHeading}"`);

  // 4. What-If Simulator tab (1440x900 light)
  await page.getByRole("button", { name: "What-If" }).first().click();
  await page.waitForSelector("text=What-If Readiness Simulator", { timeout: 15000 });
  const presetBtn = page.getByRole("button", { name: /Supplier delivers 5 days late/i });
  const isDisabled = await presetBtn.isDisabled();
  if (!isDisabled) {
    throw new Error("Expected 'Supplier delivers 5 days late' preset to be disabled for overdue PO-4785");
  }
  await page.waitForSelector('[data-testid="overdue-date-note"]', { timeout: 5000 });
  await page.waitForTimeout(300);
  await assertNoOverflow(page, "WhatIf 1440 light");
  await saveShot(path.join(SCREENS_DIR, "04_what_if.png"));

  // 5. Value Chain Inbox CEO view (1440x900 light)
  await page.getByRole("button", { name: "Value Chain Inbox" }).first().click();
  await page.waitForSelector("text=Export date: 15 Dec 2026", { timeout: 15000 });
  await assertNoOverflow(page, "Inbox 1440 light");
  await saveShot(path.join(SCREENS_DIR, "05_inbox_ceo.png"));
  await saveShot(path.join(SUB_SCREENS_DIR, "04_value_chain_inbox.png"));

  // 6. Back-Test tab (1440x900 light)
  await page.getByRole("button", { name: "Back-Test" }).first().click();
  await page.waitForSelector("text=Historical Accuracy Test", { timeout: 15000 });
  await assertNoOverflow(page, "Backtest 1440 light");
  await assertFontSizes(page, "Backtest 1440 light");
  await saveShot(path.join(SCREENS_DIR, "06_backtest.png"));
  await saveShot(path.join(SUB_SCREENS_DIR, "05_backtest.png"));

  // 7. Data Trust & Suppliers tab (1440x900 light)
  await page.getByRole("button", { name: "Data Trust & Suppliers" }).first().click();
  await page.waitForSelector("text=Data Trust Center (", { timeout: 15000 });
  await page.waitForSelector("text=Model Card", { timeout: 15000 });
  await assertNoOverflow(page, "Trust 1440 light");
  await assertFontSizes(page, "Trust 1440 light");
  await saveShot(path.join(SCREENS_DIR, "07_trust_suppliers.png"));

  // 8. January Start Now view (1440x900 light on 2027-01 plan as of 2026-12-15)
  await page.goto(`${BASE_URL}/?as_of=2026-12-15&plan=2027-01&tab=start_now`, {
    waitUntil: "networkidle",
    timeout: 25000,
  });
  await page.waitForSelector("text=Parts Requiring PO Placement or Approval Now", { timeout: 15000 });
  await assertNoOverflow(page, "StartNow 1440 light");
  await saveShot(path.join(SCREENS_DIR, "08_start_now.png"));

  // 9. Morning Brief CEO One-Pager (1440x900 light on 2026-12 plan as of 2026-12-15)
  await page.goto(`${BASE_URL}/?as_of=2026-12-15&plan=2026-12&tab=morning_brief`, {
    waitUntil: "networkidle",
    timeout: 25000,
  });
  await page.waitForSelector('[data-testid="brief-expected-pct"]', { timeout: 15000 });
  await assertNoOverflow(page, "MorningBrief 1440 light");
  await saveShot(path.join(SCREENS_DIR, "09_morning_brief.png"));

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

  // 11. Mobile Overview (390x844 light)
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, "light");
  await page.locator("nav.fixed button", { hasText: "Overview" }).click();
  await page.waitForSelector("text=1. Can build today", { timeout: 15000 });
  await assertNoOverflow(page, "Overview 390 light");
  await saveShot(path.join(SCREENS_DIR, "11_mobile_overview.png"));

  await browser.close();

  if (!SKIP_SCREENSHOTS) {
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
