import { CALLING_RULE } from "@/domain/outreach";

/** The words of the app's frame and the Today dashboard, in English and Arabic. Other pages are in English. */
export type Locale = "en" | "ar";
export const LOCALES: Locale[] = ["en", "ar"];
export const LOCALE_COOKIE = "nasaq_locale";
export const isLocale = (value: unknown): value is Locale => value === "en" || value === "ar";
export const direction = (locale: Locale) => (locale === "ar" ? "rtl" : "ltr");

const n = (value: number) => value.toLocaleString("en");

const en = {
  switchTo: "العربية", switchLang: "ar" as Locale, switchLabel: "اعرض الصفحة بالعربية",
  skip: "Skip to content", product: "Sales Intelligence", home: "Nasaq Sales Intelligence, Today", signOut: "Sign out",
  nav: { "/today": "Today", "/pipeline": "Pipeline", "/companies": "Companies", "/discover": "Discover", "/research": "Research", "/settings": "Settings" } as Record<string, string>,
  roles: { admin: "Admin", manager: "Manager", salesperson: "Salesperson" },
  channels: { email: "Email", phone: "Phone call", linkedin: "LinkedIn message", whatsapp: "WhatsApp", in_person: "In person" },
  nameNotEstablished: "name not established",
  today: {
    title: "Today",
    stats: { tasks: "Open tasks", messages: "Messages waiting", decisions: "Needs a decision", mine: "Your new companies", unassigned: "Unassigned" },
    tasks: (count: string) => `Your tasks (${count})`, messages: "Your messages", priority: "Highest priority", decisions: "Needs a decision",
    mine: (count: number) => `Your new companies (${n(count)})`, unassigned: (count: number) => `Unassigned companies (${n(count)})`,
    noTasks: "No open tasks", noMessages: "No messages waiting", noMine: "Nothing waiting for you", noMineHint: "Take an unassigned company to start.",
    noDecisions: "No decisions waiting", noUnassigned: "Every new company has an owner",
    noSegment: "No segment", yours: "Yours", unassignedOne: "Unassigned", seeAll: "See all", seeAllCount: (count: number) => `See all ${n(count)}`,
    fit: (v: number) => `Fit ${v}`, intent: (v: number) => `Intent ${v}`,
    done: "Done", taskDone: "Task done", call: (phone: string) => `Call ${phone}`, callingRule: CALLING_RULE,
    overdue: (date: string) => `Overdue, ${date}`, dueToday: "Today", noDate: "No date", onlyUrgent: (count: number) => `Only the ${count} most urgent are shown.`,
    to: "to", writing: "Being written", notWritten: "Not written", approved: "Approved, not sent", toApprove: "To approve",
    review: (count: number) => `${n(count)} search ${count === 1 ? "result" : "results"} to review`,
    duplicates: (count: number) => `${n(count)} possible ${count === 1 ? "duplicate" : "duplicates"} to review`, duplicatesDetail: "Decide whether each pair is one company",
    runFailed: "A run failed", runStopped: "A run stopped early", researchFailed: "Research failed", researchStopped: "Research stopped early",
    incomplete: "some parts could not be completed", importRun: "Import",
    workerOffline: "The background worker is not running", workerOfflineDetail: "Searches, imports and research will wait until it starts.",
    queueDown: "The job queue cannot be reached", queueDownDetail: "New searches and imports are saved and will start when it recovers.",
    suspended: (label: string) => `${label} is suspended`, openProviders: "Open provider settings", adminNeeded: "An administrator needs to fix this.",
    notConfigured: (label: string) => `${label} is not configured`, manyNotConfigured: (count: number) => `${count} services are not configured`, show: "Show",
    notConfiguredHint: {
      tavily: "URL and CSV imports work without it.", firecrawl: "Company research waits for it.", anthropic: "Company research and Claude drafts wait for it.",
      apollo: "Contact search uses Hunter alone, or contacts are added by hand.", hunter: "Contact search uses Apollo alone, and email checks wait for it.",
    } as Record<string, string>,
    empty: "No companies yet", emptyHint: "Run a search campaign or import a list. New companies appear here for you to work through.", find: "Find companies",
    order: "New companies are ordered by segment priority, then newest first.",
  },
};

export type Dictionary = typeof en;

const ar: Dictionary = {
  switchTo: "English", switchLang: "en", switchLabel: "Show the page in English",
  skip: "تخطَّ إلى المحتوى", product: "ذكاء المبيعات", home: "نسق لذكاء المبيعات، اليوم", signOut: "تسجيل الخروج",
  nav: { "/today": "اليوم", "/pipeline": "مسار الصفقات", "/companies": "الشركات", "/discover": "الاستكشاف", "/research": "الأبحاث", "/settings": "الإعدادات" },
  roles: { admin: "مسؤول النظام", manager: "مدير", salesperson: "مندوب مبيعات" },
  channels: { email: "بريد إلكتروني", phone: "مكالمة هاتفية", linkedin: "رسالة لينكدإن", whatsapp: "واتساب", in_person: "لقاء مباشر" },
  nameNotEstablished: "الاسم غير مؤكد",
  today: {
    title: "اليوم",
    stats: { tasks: "مهام مفتوحة", messages: "رسائل بانتظارك", decisions: "بحاجة إلى قرار", mine: "شركاتك الجديدة", unassigned: "غير مُسندة" },
    tasks: (count) => `مهامك (${count})`, messages: "رسائلك", priority: "الأعلى أولوية", decisions: "بحاجة إلى قرار",
    mine: (count) => `شركاتك الجديدة (${n(count)})`, unassigned: (count) => `شركات غير مُسندة (${n(count)})`,
    noTasks: "لا توجد مهام مفتوحة", noMessages: "لا توجد رسائل بانتظارك", noMine: "لا شيء بانتظارك", noMineHint: "استلم شركة غير مُسندة لتبدأ.",
    noDecisions: "لا توجد قرارات معلّقة", noUnassigned: "لكل شركة جديدة مسؤول",
    noSegment: "بلا شريحة", yours: "لك", unassignedOne: "غير مُسندة", seeAll: "عرض الكل", seeAllCount: (count) => `عرض الكل (${n(count)})`,
    fit: (v) => `الملاءمة ${v}`, intent: (v) => `نية الشراء ${v}`,
    done: "تم", taskDone: "أُنجزت المهمة", call: (phone) => `اتصال ${phone}`, callingRule: "يُسمح بالاتصال من 09:00 إلى 18:00 بتوقيت الإمارات.",
    overdue: (date) => `متأخرة، ${date}`, dueToday: "اليوم", noDate: "بلا تاريخ", onlyUrgent: (count) => `تُعرض أكثر ${count} مهام إلحاحًا فقط.`,
    to: "إلى", writing: "قيد الكتابة", notWritten: "لم تُكتب", approved: "معتمدة، لم تُرسل", toApprove: "بانتظار الاعتماد",
    review: (count) => `نتائج بحث للمراجعة: ${n(count)}`,
    duplicates: (count) => `شركات قد تكون مكررة للمراجعة: ${n(count)}`, duplicatesDetail: "قرّر ما إذا كان كل زوج شركةً واحدة",
    runFailed: "فشلت عملية بحث", runStopped: "توقفت عملية بحث مبكرًا", researchFailed: "فشل البحث عن الشركة", researchStopped: "توقف البحث عن الشركة مبكرًا",
    incomplete: "تعذّر إكمال بعض الأجزاء", importRun: "استيراد",
    workerOffline: "المعالج الخلفي متوقف", workerOfflineDetail: "ستنتظر عمليات البحث والاستيراد والأبحاث حتى يعمل.",
    queueDown: "تعذّر الوصول إلى قائمة المهام الخلفية", queueDownDetail: "تُحفظ عمليات البحث والاستيراد الجديدة وتبدأ عند عودتها.",
    suspended: (label) => `${label} موقوف`, openProviders: "افتح إعدادات المزوّدين", adminNeeded: "يحتاج مسؤول النظام إلى إصلاح ذلك.",
    notConfigured: (label) => `${label} غير مُهيّأ`, manyNotConfigured: (count) => `خدمات غير مُهيّأة: ${count}`, show: "عرض",
    notConfiguredHint: {
      tavily: "الاستيراد من رابط أو ملف CSV يعمل من دونه.", firecrawl: "البحث عن الشركات ينتظره.", anthropic: "البحث عن الشركات ومسودات Claude تنتظره.",
      apollo: "البحث عن جهات الاتصال يستخدم Hunter وحده، أو تُضاف جهات الاتصال يدويًا.", hunter: "البحث عن جهات الاتصال يستخدم Apollo وحده، والتحقق من البريد ينتظره.",
    },
    empty: "لا توجد شركات بعد", emptyHint: "شغّل حملة بحث أو استورد قائمة. ستظهر الشركات الجديدة هنا لتعمل عليها.", find: "ابحث عن شركات",
    order: "تُرتَّب الشركات الجديدة حسب أولوية الشريحة، ثم الأحدث أولًا.",
  },
};

export const dictionary = (locale: Locale): Dictionary => (locale === "ar" ? ar : en);

/** Dates in the UAE zone. Arabic keeps Western digits, as UAE business writing usually does. */
export const dateIn = (locale: Locale, value: Date, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", { timeZone: "Asia/Dubai", ...options }).format(value);
