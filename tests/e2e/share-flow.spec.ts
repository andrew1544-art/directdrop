import { test, expect, type Page } from "@playwright/test";
import { execSync } from "node:child_process";
import path from "node:path";

const FIXTURE_EXE = path.resolve(process.cwd(), "tests", "fixtures", "tiny.exe");
const FIXTURE_DLL = path.resolve(process.cwd(), "tests", "fixtures", "libcurl.dll");

const CONTAINER = "directdrop-postgres-1";

function resetInstall() {
  try {
    // Truncate ALL app tables + reset installation_setup. This gives
    // each test a truly fresh install Ã¢â‚¬â€ registerCompany refuses when
    // any users/workspaces rows already exist, so a partial reset is not enough.
    const sql = [
      "TRUNCATE TABLE",
      "  download_events,",
      "  share_artifacts,",
      "  shares,",
      "  artifacts,",
      "  landing_designs,",
      "  publisher_keys,",
      "  image_assets,",
      "  custom_templates,",
      "  themes,",
      "  workspace_members,",
      "  workspaces,",
      "  users,",
      "  audit_events,",
      "  installation_setup,", "  installation_setup_attempts",
      "RESTART IDENTITY CASCADE;",
      "INSERT INTO installation_setup (singleton, completed) VALUES (TRUE, FALSE)",
      "  ON CONFLICT (singleton) DO UPDATE SET completed = FALSE, completed_at = NULL;",
      "INSERT INTO installation_setup_attempts (singleton, attempts, window_started_at)",
      "VALUES (TRUE, 0, NOW())",
      "  ON CONFLICT (singleton) DO UPDATE SET attempts = 0, window_started_at = NOW();",
    ].join(" ");

    execSync(
      `docker exec -i ${CONTAINER} psql -U directdrop -d directdrop -v ON_ERROR_STOP=1 -c "${sql}"`,
      { stdio: "pipe" }
    );
  } catch (err) {
    // If truncation fails, log so a real problem isn't swallowed
    console.error("resetInstall failed:", (err as Error).message);
    throw err;
  }
}

async function signup(page: Page, email: string, password: string) {
  const stamp = Date.now().toString().slice(-6);
  await page.goto("/signup");
  await page.fill('input[name="companyName"]', "E2E Co");
  await page.fill('input[name="username"]', `e2e${stamp}`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.fill('input[name="confirmPassword"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/login/, { timeout: 30_000 });
}

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
}

async function uploadArtifact(page: Page, filePath: string) {
  const filename = path.basename(filePath);

  // Artifacts is the default tab, but click it explicitly for safety.
  const artifactsTab = page.getByRole("button", { name: /^artifacts$/i });
  if (await artifactsTab.count()) await artifactsTab.first().click();

  // Listen for the upload response so a 4xx/5xx surfaces with detail.
  const uploadPromise = page.waitForResponse(
    (r) => r.url().includes("/api/artifacts/upload") && r.request().method() === "POST",
    { timeout: 120_000 }
  );

  // File input inside the upload form.
  const fileInput = page.locator('form input[name="file"]').first();
  await fileInput.setInputFiles(filePath);

  // Submit the upload form.
  const submit = page.getByRole("button", { name: /upload and scan|processing/i }).first();
  await submit.click();

  // Wait for the response.
  const res = await uploadPromise;
  const status = res.status();
  let body = "";
  try { body = await res.text(); } catch {}

  if (status !== 201) {
    throw new Error(
      `Upload of ${filename} failed: HTTP ${status}. Body: ${body.slice(0, 800)}`
    );
  }

  // Wait for the artifact card to show up.
  await expect(
    page.locator("article", { hasText: filename }).first()
  ).toBeVisible({ timeout: 60_000 });

  // Wait for approved + clean.
  await page.waitForFunction(
    (name) => {
      const cards = Array.from(document.querySelectorAll("article"));
      return cards.some((card) => {
        const txt = card.textContent || "";
        return txt.includes(name) && /approved/i.test(txt) && /clean/i.test(txt);
      });
    },
    filename,
    { timeout: 60_000 }
  );

  console.log(`Uploaded ${filename} OK (HTTP ${status})`);
}

test("signup -> upload EXE+DLL -> create share -> both files download", async ({ page }) => {
  test.setTimeout(180_000);

  const stamp = Date.now().toString().slice(-6);
  const email = `e2e-${stamp}@test.local`;
  const password = "SuperSecretPassword1234"; // 24 chars, >= 14 required

  // Reset install so /signup is available.
  resetInstall();

  // 1. Signup
  await test.step("signup", async () => {
    await signup(page, email, password);
  });

  // 2. Login
  await test.step("login", async () => {
    await login(page, email, password);
  });

  // 3. Upload EXE
  await test.step("upload tiny.exe", async () => {
    await uploadArtifact(page, FIXTURE_EXE);
  });

  // 4. Upload DLL
  await test.step("upload libcurl.dll", async () => {
    await uploadArtifact(page, FIXTURE_DLL);
  });

  // 5. Create share
  let publicUrl = "";
  await test.step("create share", async () => {
    const sharesTab = page.getByRole("button", { name: /^shares$/i });
    await sharesTab.click();

    // The CreateShareForm waits for /api/artifacts and /api/themes to populate
    // the <select>s. Wait for at least one .exe option and one .dll option.
    const exeSelect = page.locator("select").filter({ has: page.locator("option", { hasText: /\.exe$/i }) }).first();
    await exeSelect.waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForFunction(() => {
      const sels = Array.from(document.querySelectorAll("select"));
      const exeSel = sels.find((s) => Array.from(s.options).some((o) => /\.exe$/i.test(o.textContent || "")));
      const dllSel = sels.find((s) => Array.from(s.options).some((o) => /\.dll$/i.test(o.textContent || "")));
      return Boolean(exeSel && dllSel &&
        Array.from(exeSel!.options).length > 1 &&
        Array.from(dllSel!.options).length > 1);
    }, { timeout: 60_000 });

    // Title
    await page.fill('input[placeholder="Title"]', "E2E Share");

    // Pick the EXE <select> ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â the first select on the form after Title/Description is EXE, second is DLL, third is Theme.
    const selects = page.locator("form select");
    const exeOption = await selects.nth(0).locator("option").evaluateAll((opts) =>
      opts.find((o) => /\.exe$/i.test(o.textContent || ""))?.getAttribute("value") || ""
    );
    const dllOption = await selects.nth(1).locator("option").evaluateAll((opts) =>
      opts.find((o) => /\.dll$/i.test(o.textContent || ""))?.getAttribute("value") || ""
    );
    if (!exeOption || !dllOption) throw new Error("Could not find EXE/DLL options");

    await selects.nth(0).selectOption(exeOption);
    await selects.nth(1).selectOption(dllOption);

    // Create share
    await page.getByRole("button", { name: /^create share$/i }).click();

    // Success panel: emerald container with the URL input and QR
    await expect(page.locator(".text-emerald-200, .text-emerald-300").first())
      .toBeVisible({ timeout: 30_000 });

    // Grab publicUrl from the readonly input inside the success block
    const urlInput = page.locator('input[readonly]').last();
    await expect(urlInput).toBeVisible();
    publicUrl = await urlInput.inputValue();
    expect(publicUrl).toMatch(/\/d\/[A-Za-z0-9_-]+$/);
  });

  // 6. Open the landing page
  await test.step("open landing page", async () => {
    await page.goto(publicUrl);
    await expect(page.locator("#dl-btn")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#dl-exe")).toBeVisible();
    await expect(page.locator("#dl-dll")).toBeVisible();
  });

  // 7. Click and assert BOTH downloads land
  await test.step("click Download both files -> expect two downloads", async () => {
    const downloads: { name: string }[] = [];
    page.on("download", (d) => downloads.push({ name: d.suggestedFilename() }));

    // Start listening BEFORE click to catch both
    await page.click("#dl-btn");

    // Poll up to 20s for 2 downloads
    await expect
      .poll(() => downloads.length, { timeout: 20_000, intervals: [250, 500, 1000] })
      .toBeGreaterThanOrEqual(2);

    const names = downloads.map((d) => d.name.toLowerCase());
    expect(names.some((n) => n.endsWith(".exe"))).toBe(true);
    expect(names.some((n) => n.endsWith(".dll"))).toBe(true);
  });
});
