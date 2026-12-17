import { Languages } from "lucide-react";
import { setLocale } from "@/app/actions/locale";
import { getLocale } from "@/app/locale";

/** Switches between English and Arabic. It is written in the language it switches to. */
export async function LanguageSwitch() {
  const other = (await getLocale()) === "ar"
    ? { locale: "en", label: "English", hint: "Show the page in English" }
    : { locale: "ar", label: "العربية", hint: "اعرض الصفحة بالعربية" };
  return (
    <form action={setLocale}>
      <input type="hidden" name="locale" value={other.locale} />
      <button lang={other.locale} aria-label={other.hint} title={other.hint} className="flex h-9 items-center gap-1.5 rounded-full border border-white bg-white/70 px-3 text-xs font-medium text-muted-foreground shadow-xs transition hover:bg-white hover:text-foreground">
        <Languages className="size-4" aria-hidden /><span className="max-sm:sr-only">{other.label}</span>
      </button>
    </form>
  );
}
