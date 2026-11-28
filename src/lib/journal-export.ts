import type { SupabaseClient } from "@supabase/supabase-js";
import type { JournalEntry } from "@/lib/types";

export type ExportReflection = { id: string; entry_id: string; reflection: string; questions: unknown; model: string | null; created_at: string };

/** Reads every row of a query in pages, so nothing is cut off at the API's row cap. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const size = 500;
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < size) return out;
  }
}

/** Every journal entry (oldest first) and every Claude reflection, grouped by entry. */
export async function loadJournalExport(supabase: SupabaseClient) {
  const entries = await all<JournalEntry>((a, b) => supabase.from("journal_entries").select("*")
    .order("entry_date", { ascending: true }).order("created_at", { ascending: true }).order("id").range(a, b));
  const reflections = await all<ExportReflection>((a, b) => supabase.from("journal_reflections").select("id,entry_id,reflection,questions,model,created_at")
    .order("created_at", { ascending: true }).order("id").range(a, b));
  const byEntry = new Map<string, ExportReflection[]>();
  for (const r of reflections) byEntry.set(r.entry_id, [...(byEntry.get(r.entry_id) ?? []), r]);
  const words = entries.reduce((n, e) => n + (e.body.trim() ? e.body.trim().split(/\s+/).length : 0), 0);
  return { entries, reflections, byEntry, words };
}
