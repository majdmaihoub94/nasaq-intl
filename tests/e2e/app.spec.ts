import { expect, test, type Page } from "@playwright/test";
import { LOCAL_PASSWORD } from "../support/auth-stub";

const signIn = async (page: Page, name: string, password = LOCAL_PASSWORD) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(`${name}@local.test`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
};
const open = async (page: Page, name: string, path: string) => {
  await signIn(page, name);
  await page.waitForURL("**/today");
  await page.goto(path);
};

/** Every page must load without script errors or blocked resources. */
test.beforeEach(({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/status of 4\d\d/.test(m.text()) && problems.push(m.text()));
  test.info().annotations.push({ type: "problems", description: "" });
  (page as unknown as { problems: string[] }).problems = problems;
});
test.afterEach(({ page }) => {
  expect((page as unknown as { problems: string[] }).problems).toEqual([]);
});

test.describe.configure({ mode: "serial" });

test("signed-out visitors reach only the sign-in pages", async ({ page, request }) => {
  await page.goto("/companies?q=x");
  await expect(page).toHaveURL(/\/login\?next=%2Fcompanies%3Fq%3Dx/);
  await page.getByLabel("Email").fill("admin@local.test");
  await page.getByLabel("Password").fill("wrong password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email or password is not correct.")).toBeVisible();
  await page.getByLabel("Password").fill(LOCAL_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/companies\?q=x/);
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  const response = await request.get("/login");
  expect(response.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
});

test("an account without a membership sees no data", async ({ page }) => {
  await signIn(page, "outsider");
  await expect(page).toHaveURL(/\/no-access/);
  await page.goto("/companies");
  await expect(page).toHaveURL(/\/no-access/);
});

test("a campaign finds companies, and a person decides on the uncertain ones", async ({ page }) => {
  await open(page, "admin", "/today");
  await expect(page.getByRole("heading", { name: "No companies yet" }).or(page.getByText("No companies yet"))).toBeVisible();
  await page.goto("/discover/new");
  await page.getByRole("button", { name: "Create campaign" }).click();
  await expect(page.getByText("Choose a segment", { exact: true }).last()).toBeVisible();
  await page.getByLabel("Campaign name").fill("Interior designers");
  await page.getByLabel("Segment").selectOption({ index: 1 });
  await page.getByLabel("Arabic").uncheck();
  await page.getByLabel("Sharjah").check();
  await page.getByLabel(/Extra keywords/).fill("interior designers");
  await page.getByLabel("Searches per run").fill("2");
  await page.getByLabel(/Salesperson/).selectOption({ label: "sales@local.test" });
  await page.getByRole("button", { name: "Create campaign" }).click();

  await expect(page.getByRole("heading", { name: "Interior designers", exact: true })).toBeVisible();
  await expect(page.getByText(/2 credits, about/)).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page).toHaveURL(/\/discover\/runs\//);
  await expect(page.getByRole("status").getByText("Completed")).toBeVisible();
  await expect(page.getByText("2 of 2 searches")).toBeVisible();

  // Hostile page titles are text, nothing more.
  await expect(page.getByText("<img src=x onerror=window.__pwned=1> Interior designers").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();

  await page.getByRole("link", { name: /To review/ }).click();
  await page.getByLabel("Select maybe-dubai.com").or(page.getByLabel("Select Interior designers")).first().check();
  await page.getByRole("button", { name: "Accept", exact: true }).first().click();
  await expect(page.getByText("1 result accepted")).toBeVisible();
  await page.getByRole("link", { name: /Rejected/ }).click();
  await expect(page.getByText("List or directory page").first()).toBeVisible();

  await page.goto("/companies");
  await expect(page.getByRole("table")).toContainText("Juniper Dubai Studio");
  await expect(page.getByRole("table")).toContainText("sales@local.test");
});

test("a salesperson works a company from keyboard to profile", async ({ page }) => {
  await open(page, "sales", "/companies");
  // The shortcut works once the page's script has loaded.
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(page.getByRole("searchbox")).toBeFocused({ timeout: 500 });
  }).toPass();
  await page.keyboard.type("juniper dubai");
  await expect(page).toHaveURL(/q=juniper/);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.keyboard.type("zzz");
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await page.getByRole("searchbox").fill("juniper dubai");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.locator("a[data-row]").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Juniper Dubai Studio" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Not verified");
  await expect(page.getByRole("button", { name: "Delete company" })).toHaveCount(0);

  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByLabel(/Company phone/).fill("123");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter a valid phone number")).toBeVisible();
  await page.getByLabel(/Company phone/).fill("04 321 0000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("link", { name: "+97143210000" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Verified");

  await page.getByLabel("Status").selectOption("disqualified");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByText("Say why this company is not suitable")).toBeVisible();
  await page.getByLabel("Reason").fill("Closed down");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByRole("list").getByText("Closed down").or(page.getByText(/: Closed down/)).first()).toBeVisible();
});

test("a CSV import finds the companies already known and suggests duplicates", async ({ page }) => {
  await open(page, "sales", "/discover/import?type=csv");
  await page.getByLabel("CSV file").setInputFiles({ name: "list.csv", mimeType: "text/csv", buffer: Buffer.from("Company Name,Website,Phone,Contact Person\nJuniper Dubai Studio,juniperdubaistudio.ae,,A Person\nJuniper Dubai Studio LLC,juniper-dubai.com,,A Person\nمؤسسة المثال,almithal.ae,04 321 0009,A Person\n") });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Company name")).toHaveValue("0");
  await page.getByLabel("Where did this data come from?").fill("Exhibition list");
  await page.getByRole("button", { name: "Import 3 rows" }).click();
  await expect(page.getByText("Confirm that you may use this data")).toBeVisible();
  await page.getByLabel(/I confirm/).check();
  await page.getByRole("button", { name: "Import 3 rows" }).click();
  await expect(page.getByRole("status").getByText("Completed")).toBeVisible();
  await expect(page.getByText("Already known as")).toHaveCount(1);
  await page.goto("/companies/duplicates");
  await expect(page.getByText("Managers review duplicates")).toBeVisible();
});

test("an admin merges a duplicate", async ({ page }) => {
  await open(page, "admin", "/companies/duplicates");
  await expect(page.getByText(/Same name/)).toBeVisible();
  await page.getByRole("button", { name: "Merge, keep this one" }).first().click();
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(page.getByText("No possible duplicates")).toBeVisible();
});

test("websites can be pasted in", async ({ page }) => {
  await open(page, "sales", "/discover/import");
  await page.getByLabel("Company websites").fill("pasted-one.ae, Pasted One LLC\nnot a website");
  await page.getByLabel("Where did these come from?").fill("My notes");
  await page.getByRole("button", { name: "Import websites" }).click();
  await expect(page.getByRole("status").getByText(/Partly/)).toBeVisible();
  await expect(page.getByText("Not a valid public web address")).toBeVisible();
});

test("settings follow the role", async ({ page }) => {
  await open(page, "sales", "/settings/segments");
  const tabs = page.getByRole("navigation", { name: "Settings" });
  await expect(tabs.getByRole("link")).toHaveText(["Segments", "Members", "Providers and budgets", "Jobs"]);
  await page.goto("/settings/audit");
  await expect(page.getByText("Only admins can read the audit log")).toBeVisible();
  await page.goto("/settings/providers");
  await expect(page.getByRole("button", { name: "Save limits" })).toHaveCount(0);
  await expect(page.getByText("2 of", { exact: false }).first()).toBeVisible();
});

test("an invited person sets a password and starts work", async ({ page, browser, request }) => {
  await open(page, "admin", "/settings/members");
  await page.getByLabel("Email").fill("new@local.test");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("row", { name: /new@local.test/ })).toContainText("Invited");
  await expect(page.getByRole("row", { name: /new@local.test/ })).toBeVisible();
  const mail = (await (await request.get("http://127.0.0.1:54399/test/mail")).json()) as { to: string; path: string }[];
  const invited = await (await browser.newContext()).newPage();
  await invited.goto(mail.find((m) => m.to === "new@local.test")!.path);
  await invited.getByRole("button", { name: "Continue" }).click();
  await invited.getByLabel("Your name").fill("New Person");
  await invited.getByLabel("New password").fill("short");
  await invited.getByRole("button", { name: "Save and continue" }).click();
  await expect(invited.getByText("Use at least 12 characters")).toBeVisible();
  await invited.getByLabel("New password").fill(`${LOCAL_PASSWORD}-2`);
  await invited.getByRole("button", { name: "Save and continue" }).click();
  await expect(invited).toHaveURL(/\/today/);

  // Removing access takes effect on the next request.
  await page.reload();
  await page.getByRole("row", { name: /New Person/ }).getByRole("button", { name: "Deactivate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByText("Member deactivated")).toBeVisible();
  await invited.goto("/companies");
  await expect(invited).toHaveURL(/\/no-access/);
  await invited.context().close();
});

test("an admin edits a segment, limits and the organisation, and sees it in the audit log", async ({ page }) => {
  await open(page, "admin", "/settings/segments");
  await page.getByRole("table").getByRole("link").first().click();
  await page.getByLabel(/English keywords/).fill("first keyword\nsecond keyword");
  await page.getByRole("button", { name: "Save segment" }).click();
  await expect(page.getByText("Segment saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/English keywords/)).toHaveValue("first keyword\nsecond keyword");
  await page.goto("/settings/providers");
  await page.getByLabel("Daily budget in credits").fill("999999");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("The daily budget cannot be larger than the monthly budget")).toBeVisible();
  await page.goto("/settings/discovery");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await page.goto("/settings/audit");
  await expect(page.getByRole("table")).toContainText("segment.update");
});

test("pages fit a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
  const page = await context.newPage();
  await signIn(page, "admin");
  await page.waitForURL("**/today");
  for (const path of ["/today", "/companies", "/companies/duplicates", "/discover", "/discover/new", "/discover/import", "/discover/import?type=csv", "/settings/segments", "/settings/members", "/settings/providers", "/settings/system", "/settings/audit", "/settings/discovery"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
  }
  await page.goto("/companies");
  await page.getByRole("link", { name: /Juniper Sharjah/ }).click();
  await expect(page.getByRole("heading", { name: /Juniper Sharjah/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await context.close();
});

test("signing out ends the session", async ({ page }) => {
  await open(page, "admin", "/today");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/companies");
  await expect(page).toHaveURL(/\/login/);
});
