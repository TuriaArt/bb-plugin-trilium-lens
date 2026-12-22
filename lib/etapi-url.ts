/**
 * Лёгкий helper без node-зависимостей для браузерного бандла.
 */
export function buildNoteUrl(baseUrl: string, noteId: string): string {
  const clean = (baseUrl || "http://localhost:37840").trim().replace(/\/+$/, "").replace(/\/etapi$/i, "");
  return `${clean}/#root/${encodeURIComponent(noteId)}`;
}
