import Link from "next/link";
import { requireUser } from "@/lib/session";
import { formatInZone, formatLocalDate } from "@/lib/time";
import { GUIDED_MODES } from "@/lib/reflection";
import { loadJournalExport } from "@/lib/journal-export";
import { PrintButton } from "./print-button";

export const metadata = { title: "Reflection export" };

/**
 * Every Reflection entry, oldest first, with its dates, times, mood, energy,
 * tags and any reflections Claude wrote on it — laid out for printing to PDF.
 */
export default async function JournalExport() {
  const { supabase, profile } = await requireUser();
  const tz = profile.timezone;
  const { entries, reflections: refls, byEntry, words } = await loadJournalExport(supabase);

  const when = (iso: string) => formatInZone(iso, tz, "EEEE, MMMM d, yyyy 'at' h:mm:ss a");
  const tzName = tz.replace(/_/g, " ");

  const paper: React.CSSProperties = { background: "#fff", color: "#16171a", minHeight: "100dvh", fontFamily: "var(--font-geist-sans), system-ui, sans-serif" };
  const meta: React.CSSProperties = { fontSize: 13, color: "#55565e", lineHeight: 1.6 };

  return (
    <div style={paper}>
      <style>{`
        @page { size: letter; margin: 0.7in 0.75in; }
        @media print { .no-print { display: none !important; } .entry { break-before: page; } body { background: #fff !important; } }
        .body-text { font-family: "Newsreader Variable", Georgia, serif; font-size: 16px; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
      `}</style>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "max(env(safe-area-inset-top), 24px) 20px 60px" }}>
        <div className="no-print" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 28, padding: 14, border: "1px solid #ddd", borderRadius: 12, background: "#f6f6f3" }}>
          <a href="/journal-export/pdf" target="_blank" rel="noopener"
            style={{ background: "#0f5c46", color: "#fff", borderRadius: 10, padding: "12px 18px", fontSize: 16, fontWeight: 600, textDecoration: "none" }}>
            Download PDF
          </a>
          <PrintButton />
          <Link href="/journal" style={{ color: "#55565e", fontSize: 15 }}>Back to Reflection</Link>
          <p style={{ ...meta, margin: 0, flexBasis: "100%" }}>
            Download PDF opens the file; tap the share button and choose Save to Files. Print uses your device’s print sheet instead (in Safari or on a computer).
          </p>
        </div>

        <header>
          <p style={{ ...meta, textTransform: "uppercase", letterSpacing: "0.14em", margin: 0 }}>The Standard</p>
          <h1 style={{ fontFamily: "Newsreader Variable, Georgia, serif", fontSize: 34, fontWeight: 500, margin: "6px 0 10px" }}>Reflection — complete journal</h1>
          <p style={meta}>
            {entries.length} {entries.length === 1 ? "entry" : "entries"} · {words.toLocaleString()} words · {refls.length} Claude {refls.length === 1 ? "reflection" : "reflections"}
            {entries.length > 0 && <><br />From {formatLocalDate(entries[0].entry_date, "MMMM d, yyyy")} to {formatLocalDate(entries[entries.length - 1].entry_date, "MMMM d, yyyy")}</>}
            <br />Exported {when(new Date().toISOString())} · All times {tzName}
          </p>
        </header>

        {entries.length === 0 && <p style={{ marginTop: 40 }}>There are no entries yet.</p>}

        {entries.map((e, i) => {
          const mode = e.guided_mode && e.guided_mode !== "free" ? GUIDED_MODES.find((m) => m.key === e.guided_mode)?.label ?? e.guided_mode : "Free writing";
          const rs = byEntry.get(e.id) ?? [];
          return (
            <article key={e.id} className="entry" style={{ marginTop: 44, paddingTop: 28, borderTop: "1px solid #ddd" }}>
              <p style={{ ...meta, margin: 0 }}>Entry {i + 1} of {entries.length}</p>
              <h2 style={{ fontFamily: "Newsreader Variable, Georgia, serif", fontSize: 26, fontWeight: 500, margin: "4px 0 2px", breakAfter: "avoid" }}>
                {e.title || formatLocalDate(e.entry_date, "EEEE, MMMM d, yyyy")}
              </h2>
              <p style={{ ...meta, marginTop: 6 }}>
                Entry date: {formatLocalDate(e.entry_date, "EEEE, MMMM d, yyyy")}<br />
                Written: {when(e.created_at)}<br />
                {e.updated_at !== e.created_at && <>Last edited: {when(e.updated_at)}<br /></>}
                Mode: {mode} · Mood: {e.mood ? `${e.mood}/5` : "—"} · Energy: {e.energy ? `${e.energy}/5` : "—"}<br />
                Tags: {e.tags.length ? e.tags.join(", ") : "—"} · {e.input_method === "voice" ? "Partly dictated" : "Typed"} · AI analysis: {e.ai_analysis_allowed ? "allowed" : "excluded"}
              </p>
              <div className="body-text" style={{ marginTop: 18 }}>{e.body}</div>
              {rs.map((r) => (
                <section key={r.id} style={{ marginTop: 22, padding: "14px 16px", background: "#f4f6f4", borderLeft: "3px solid #0f5c46", breakInside: "avoid" }}>
                  <p style={{ ...meta, margin: 0, textTransform: "uppercase", letterSpacing: "0.1em", fontSize: 11 }}>
                    Reflection written by Claude · {when(r.created_at)}{r.model ? ` · ${r.model}` : ""}
                  </p>
                  <p className="body-text" style={{ margin: "8px 0 0", fontSize: 15 }}>{r.reflection}</p>
                  {Array.isArray(r.questions) && r.questions.length > 0 && (
                    <ol style={{ margin: "10px 0 0", paddingLeft: 20, fontSize: 15, lineHeight: 1.6 }}>
                      {(r.questions as unknown[]).map((q, k) => <li key={k}>{String(q)}</li>)}
                    </ol>
                  )}
                </section>
              ))}
            </article>
          );
        })}
      </div>
    </div>
  );
}
