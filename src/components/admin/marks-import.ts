/** A local preview only. The API validates every mark and performs the merge transaction. */
export function previewMarks(text: string): { payload: Record<string, unknown>; films: number; series: number; label: string | null } | null {
  if (new TextEncoder().encode(text).length > 5 * 1024 * 1024) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const p = value as Record<string, unknown>;
    if (p.format !== 'cinematch-profile-marks' || p.version !== 1 || !Array.isArray(p.reactions) || !Array.isArray(p.series)) return null;
    if (p.label !== null && (typeof p.label !== 'string' || !p.label.trim() || p.label.trim().length > 60)) return null;
    if (typeof p.exportedAt !== 'string' || !Number.isFinite(Date.parse(p.exportedAt))) return null;
    if (p.reactions.length + p.series.length > 100_000) return null;
    if ([...p.reactions, ...p.series].some((mark) => !mark || typeof mark !== 'object' || Array.isArray(mark))) return null;
    return { payload: p, films: p.reactions.length, series: p.series.length, label: p.label as string | null };
  } catch { return null; }
}
