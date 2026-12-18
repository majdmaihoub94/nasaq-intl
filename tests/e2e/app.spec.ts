import { expect, test, type Page } from "@playwright/test";
import { LOCAL_PASSWORD } from "../support/auth-stub";

const signIn = async (page: Page, name: string, password = LOCAL_PASSWORD) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(`${name}@local.test`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
};
/** Signs each person in once and reuses the session. The app limits sign-ins for one address to 8 a minute. */
const sessions = new Map<string, Awaited<ReturnType<ReturnType<Page["context"]>["cookies"]>>>();
const open = async (page: Page, name: string, path: string) => {
  const saved = sessions.get(name);
  if (saved) await page.context().addCookies(saved);
  else {
    await signIn(page, name);
    await page.waitForURL("**/today");
    sessions.set(name, await page.context().cookies());
  }
  await page.goto(path);
};

/** Opens a tab on a page split into tabs, such as a company. */
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();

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

/** Set E2E_SHOTS to a folder to keep pictures of the main screens. */
const shot = async (page: Page, name: string) => void (process.env.E2E_SHOTS && (await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true })));

test.describe.configure({ mode: "serial" });

test("signed-out visitors reach only the sign-in pages", async ({ page, request }) => {
  await page.goto("/companies?q=x");
  await expect(page).toHaveURL(/\/login\?next=%2Fcompanies%3Fq%3Dx/);
  await page.getByLabel("Email", { exact: true }).fill("admin@local.test");
  await page.getByLabel("Password", { exact: true }).fill("wrong password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email or password is not correct.")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(LOCAL_PASSWORD);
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
  await tab(page, "Scores and evidence");
  await expect(page.getByRole("table")).toContainText("Not verified");
  await expect(page.getByRole("button", { name: "Delete company" })).toHaveCount(0);

  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByLabel(/Company phone/).fill("123");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter a valid phone number")).toBeVisible();
  await page.getByLabel(/Company phone/).fill("04 321 0000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await tab(page, "Overview");
  await expect(page.getByRole("link", { name: "+97143210000" })).toBeVisible();
  await tab(page, "Scores and evidence");
  await expect(page.getByRole("table")).toContainText("Verified");

  await page.getByLabel("Status").selectOption("disqualified");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByText("Say why this company is not suitable")).toBeVisible();
  await page.getByLabel("Reason").fill("Closed down");
  await page.getByRole("button", { name: "Save status" }).click();
  await tab(page, "Activity");
  await expect(page.getByRole("list").getByText("Closed down").or(page.getByText(/: Closed down/)).first()).toBeVisible();
});

test("a salesperson researches a website and judges what it found", async ({ page }) => {
  await open(page, "sales", "/companies?q=juniper+sharjah");
  await expect(page.getByRole("table")).toContainText("Not scored");
  await page.locator("a[data-row]").first().click();
  await tab(page, "Research and sources");
  await page.getByRole("button", { name: "Research website" }).click();
  await expect(page.getByText("9 claims kept, 1 dropped because the page did not back them")).toBeVisible();

  // Advice links to the evidence behind it. Uncited praise and the invention are gone.
  await tab(page, "Overview");
  await expect(page.getByText("Start with Lina Example, the Managing Director.")).toBeVisible();
  await expect(page.getByText("The largest studio in the UAE.")).toHaveCount(0);
  await expect(page.getByText("Invented Palace")).toHaveCount(0);
  await page.getByRole("listitem").filter({ hasText: "Start with Lina Example" }).getByRole("link", { name: /^Evidence/ }).click();
  await expect(page.locator("tr:target")).toContainText("founded by Lina Example, Managing Director");

  // The page that addressed an AI is reported, and its claim counts for little.
  await expect(page.getByRole("row", { name: /lighting control tender/ })).toContainText("Low");
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();

  const fit = page.locator("dl > div").filter({ has: page.getByText("Company fit", { exact: true }) });
  await page.getByText("How this was worked out").click();
  await expect(page.getByRole("table", { name: "Company fit" })).toContainText("Unknown");
  await shot(page, "company");
  const before = await fit.innerText();
  const row = page.getByRole("row", { name: /Repeat villa programmes/ });
  await row.getByRole("button", { name: /Dispute/ }).click();
  await expect(row).toContainText("Disputed");
  await expect.poll(() => fit.innerText()).not.toBe(before);

  await page.getByRole("button", { name: "Add evidence" }).click();
  await page.getByLabel("Details").fill("Asked for a quotation");
  await page.getByRole("dialog").getByRole("button", { name: "Add evidence" }).click();
  await expect(page.getByText("Say how you know, or add a web address")).toBeVisible();
  await page.getByLabel("How you know").fill("Phone call");
  await page.getByRole("dialog").getByRole("button", { name: "Add evidence" }).click();
  await expect(page.getByRole("row", { name: /Asked for a quotation/ })).toContainText("Verified");

  // Paying for the same website again needs a decision.
  await tab(page, "Research and sources");
  await expect(page.getByText("A page contains text aimed at AI tools")).toBeVisible();
  await page.getByRole("button", { name: "Research again" }).click();
  await expect(page.getByRole("heading", { name: "Research this website again?" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "Highest priority" })).toBeVisible();
  await shot(page, "today");
  await page.goto("/companies?fit=40&sort=priority");
  await expect(page.locator("tbody tr")).toHaveCount(1);
});

test("a salesperson adds a contact, has a message approved and records it", async ({ page }) => {
  await open(page, "sales", "/companies?q=juniper+sharjah");
  await page.locator("a[data-row]").first().click();
  await tab(page, "Contacts and outreach");
  const contacts = page.locator("section").filter({ has: page.getByRole("heading", { name: "Contacts", exact: true }) });
  await expect(contacts.getByText("No contacts yet")).toBeVisible();
  // Searching LinkedIn only opens links. Nothing is fetched.
  await expect(contacts.getByRole("link", { name: "The company" })).toHaveAttribute("href", /linkedin\.com\/search\/results\/companies/);

  await page.getByRole("button", { name: "Add contact" }).click();
  await page.getByLabel(/^Name/).fill("Lina Example");
  await page.getByLabel(/^Job title/).fill("Managing Director");
  await page.getByLabel(/^Work email/).fill("lina@juniper-sharjah.ae");
  await page.getByRole("dialog").getByRole("button", { name: "Add contact" }).click();
  await expect(contacts.getByText("Lawful basis not recorded")).toBeVisible();
  await expect(contacts.getByText("Not checked")).toBeVisible();

  // Nobody can be written to before a lawful basis is recorded.
  await page.getByRole("button", { name: "New message" }).click();
  await expect(page.getByText("This person cannot be contacted on any channel")).toBeVisible();
  await page.keyboard.press("Escape");
  await contacts.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Lawful basis for contacting them").selectOption("legitimate_interest");
  await page.getByLabel("Why it applies").fill("Designs villas where our systems are specified");
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(contacts.getByText(/Legitimate business interest: Designs villas/)).toBeVisible();

  await page.getByRole("button", { name: "New message" }).click();
  await page.getByLabel("What is it for?").fill("Introduce lighting control");
  await page.getByRole("radio", { name: "I will" }).check();
  await page.getByLabel("Subject").fill("Lighting control for your villas");
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Dear Lina,\nCould we talk briefly?");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("link", { name: "Open in my email" })).toHaveAttribute("href", /^mailto:lina@juniper-sharjah\.ae\?subject=Lighting%20control/);
  await page.getByRole("button", { name: "Record as sent" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record" }).click();
  await expect(page.getByText(/^Sent \d/)).toBeVisible();
  await expect(page.getByText("Contacted").first()).toBeVisible();

  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByLabel("What needs doing").fill("Follow up with Lina");
  await page.getByRole("dialog").getByRole("button", { name: "Add task" }).click();
  // Leaving before the save finishes would cancel it.
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto("/today");
  await expect(page.getByText("Follow up with Lina")).toBeVisible();
  await page.goto("/pipeline");
  await expect(page.getByRole("heading", { name: "Contacted (1)" })).toBeVisible();
  await expect(page.getByText("Follow up with Lina")).toBeVisible();
  await shot(page, "pipeline");

  // A request not to be contacted stops further drafts.
  await page.getByRole("link", { name: /Juniper Sharjah/ }).click();
  await tab(page, "Contacts and outreach");
  await page.getByRole("button", { name: "Record contact" }).click();
  await page.getByLabel("Channel").selectOption("email");
  await page.getByLabel("Outcome").selectOption("asked_no_contact");
  await page.getByRole("dialog").getByRole("button", { name: "Record" }).click();
  await expect(page.getByText(/^Do not contact: Asked not to be contacted/)).toBeVisible();
  await page.goto("/settings/do-not-contact");
  await expect(page.getByRole("table")).toContainText("lina@juniper-sharjah.ae");
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
});

test("a manager researches a selection, follows the queue and changes the scoring rules", async ({ page }) => {
  await open(page, "admin", "/companies");
  await page.getByLabel("Select all on this page").check();
  await shot(page, "companies");
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await page.getByRole("button", { name: "Start research" }).click();
  await expect(page.getByText(/Research started for/)).toBeVisible();
  await expect(page.getByText(/left out/)).toBeVisible();
  await page.goto("/research");
  await expect(page.getByRole("row", { name: /Juniper Dubai Studio/ })).toContainText("Failed");
  await shot(page, "research");

  await page.goto("/settings/scoring");
  await page.getByLabel("Location").fill("10");
  await expect(page.getByText("Total must be 100")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save as a new version" })).toBeDisabled();
  await page.getByLabel("Fits our services").fill("30");
  await page.getByRole("button", { name: "Save as a new version" }).click();
  await expect(page.getByRole("row", { name: /In use/ })).toContainText("2");
  await shot(page, "scoring");
  await page.goto("/settings/research");
  await page.getByLabel("Pages to read for each company").fill("4");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await page.goto("/settings/providers");
  await expect(page.getByLabel("Daily budget in US cents")).toBeVisible();
  await shot(page, "providers");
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
  await expect(tabs.getByRole("link")).toHaveText(["Segments", "Members", "Providers and budgets", "Scoring", "Do not contact", "Jobs"]);
  await page.goto("/settings/audit");
  await expect(page.getByText("Only admins can read the audit log")).toBeVisible();
  await page.goto("/settings/providers");
  await expect(page.getByRole("button", { name: "Save limits" })).toHaveCount(0);
  await expect(page.getByText("2 of", { exact: false }).first()).toBeVisible();
});

test("an admin adds a member who signs in at once, and resets their password", async ({ page, browser }) => {
  await open(page, "admin", "/settings/members");
  await page.getByLabel("Name", { exact: true }).fill("New Person");
  await page.getByLabel("Email", { exact: true }).fill("new@local.test");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Add member" }).click();
  await expect(page.getByText("Use at least 12 characters")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(`${LOCAL_PASSWORD}-2`);
  await page.getByRole("button", { name: "Add member" }).click();
  await expect(page.getByText("Member added. They can sign in now.")).toBeVisible();
  await expect(page.getByRole("row", { name: /New Person/ })).toContainText("Active");

  const member = await (await browser.newContext()).newPage();
  const signIn = async (password: string) => {
    await member.goto("/login");
    await member.getByLabel("Email", { exact: true }).fill("new@local.test");
    await member.getByLabel("Password", { exact: true }).fill(password);
    await member.getByRole("button", { name: "Sign in" }).click();
  };
  await signIn(`${LOCAL_PASSWORD}-2`);
  await expect(member).toHaveURL(/\/today/);

  // A forgotten password is replaced by an admin, without email.
  await page.getByRole("row", { name: /New Person/ }).getByRole("button", { name: "Set password" }).click();
  await page.getByRole("dialog").getByLabel("New password").fill(`${LOCAL_PASSWORD}-3`);
  await page.getByRole("dialog").getByRole("button", { name: "Set password" }).click();
  await expect(page.getByText("Password set")).toBeVisible();
  await member.context().clearCookies();
  await signIn(`${LOCAL_PASSWORD}-3`);
  await expect(member).toHaveURL(/\/today/);

  // Removing access takes effect on the next request.
  await page.getByRole("row", { name: /New Person/ }).getByRole("button", { name: "Deactivate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByText("Member deactivated")).toBeVisible();
  await member.goto("/companies");
  await expect(member).toHaveURL(/\/no-access/);
  await member.context().close();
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
  await page.getByLabel("Daily budget in credits").first().fill("999999");
  await page.getByRole("button", { name: "Save limits" }).first().click();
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
  for (const path of ["/today", "/companies", "/companies/duplicates", "/discover", "/discover/new", "/discover/import", "/discover/import?type=csv", "/settings/segments", "/settings/members", "/settings/providers", "/settings/system", "/settings/audit", "/settings/discovery", "/settings/research", "/settings/scoring", "/settings/do-not-contact", "/settings/personal-data", "/settings/personal-data?q=lina", "/pipeline?owner=all", "/research"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
  }
  await page.goto("/companies");
  await shot(page, "phone-companies");
  await page.getByRole("link", { name: /Juniper Sharjah/ }).click();
  await expect(page.getByRole("heading", { name: /Juniper Sharjah/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, "phone-company");
  await context.close();
});

test("an Arabic speaker switches the dashboard to Arabic", async ({ page }) => {
  await open(page, "sales", "/today");
  await page.getByRole("button", { name: "اعرض الصفحة بالعربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "اليوم", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "التنقل الرئيسي" }).getByRole("link", { name: "الشركات" })).toBeVisible();
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await fits();
  await shot(page, "today-arabic");
  // Every page speaks Arabic, not only the dashboard.
  for (const [path, heading, name] of [["/companies", "الشركات", "companies"], ["/pipeline", "مسار الصفقات", "pipeline"], ["/discover", "الاستكشاف", "discover"], ["/research", "الأبحاث", "research"], ["/settings/segments", "الشرائح", "segments"], ["/settings/do-not-contact", "عدم التواصل", "do-not-contact"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await fits();
    await shot(page, `${name}-arabic`);
  }
  await page.goto("/companies");
  // The company page, when earlier tests have left one to open.
  if (await page.locator("a[data-row]").count()) {
    await page.locator("a[data-row]").first().click();
    await expect(page.getByRole("tab", { name: /^نظرة عامة/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "الخطوة التالية" })).toBeVisible();
    await fits();
    await shot(page, "company-arabic");
    await page.getByRole("tab", { name: /^الدرجات والأدلة/ }).click();
    await expect(page.getByRole("heading", { name: "الأدلة", exact: true })).toBeVisible();
    await shot(page, "company-evidence-arabic");
  }
  await page.goto("/today");
  await page.getByRole("button", { name: "Show the page in English" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
});

test("signing out ends the session", async ({ page }) => {
  await open(page, "admin", "/today");
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/companies");
  await expect(page).toHaveURL(/\/login/);
});
