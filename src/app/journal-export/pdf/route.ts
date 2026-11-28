import { requireUser } from "@/lib/session";
import { formatInZone, formatLocalDate } from "@/lib/time";
import { GUIDED_MODES } from "@/lib/reflection";
import { loadJournalExport } from "@/lib/journal-export";
import { buildJournalPdf } from "@/lib/pdf/journal-pdf";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Every Reflection entry as one downloadable PDF. */
export async function GET() {
  const { supabase, profile } = await requireUser();
  const tz = profile.timezone;
  const { entries, reflections, byEntry, words } = await loadJournalExport(supabase);
  const when = (iso: string) => formatInZone(iso, tz, "EEEE, MMMM d, yyyy 'at' h:mm:ss a");
  const pdf = await buildJournalPdf({
    entries, byEntry, words, reflectionCount: reflections.length,
    tzName: tz.replace(/_/g, " "),
    when,
    day: (date) => formatLocalDate(date, "EEEE, MMMM d, yyyy"),
    modeLabel: (k) => (k && k !== "free" ? GUIDED_MODES.find((m) => m.key === k)?.label ?? k : "Free writing"),
    exportedAt: when(new Date().toISOString()),
  });
  const stamp = formatInZone(new Date(), tz, "yyyy-MM-dd");
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Reflection-${stamp}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
