export const MAX_PREVIEW_CHARS = 600;

const HTML_ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
};

function decodeEntities(input: string): string {
  return input
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39|#x27);/gi, (match) => {
      return HTML_ENTITY_MAP[match.toLowerCase()] ?? match;
    })
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    });
}

/**
 * Превращает HTML/текст заметки Trilium в безопасный plain-text предпросмотр.
 * Исполняемый HTML (script/style/iframe/object/svg/inline handlers) полностью вырезается.
 */
export function sanitizeToPreview(
  raw: string,
  maxChars: number = MAX_PREVIEW_CHARS,
): { text: string; truncated: boolean } {
  if (!raw || typeof raw !== "string") {
    return { text: "", truncated: false };
  }

  let cleaned = raw
    // Вырезаем потенциально опасные контейнеры вместе с содержимым
    .replace(/<\s*(script|style|iframe|object|embed|noscript|svg|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, " ")
    // Вырезаем комментарии HTML
    .replace(/<!--[\s\S]*?-->/g, " ")
    // Блочные теги -> перенос строки
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote)\b[^>]*>/gi, "\n")
    // Маркеры списков
    .replace(/<\s*li\b[^>]*>/gi, "• ")
    // Все остальные теги удаляем
    .replace(/<[^>]+>/g, " ");

  cleaned = decodeEntities(cleaned)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (maxChars <= 0) {
    return { text: "", truncated: cleaned.length > 0 };
  }

  if (cleaned.length <= maxChars) {
    return { text: cleaned, truncated: false };
  }

  const slice = cleaned.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > Math.floor(maxChars * 0.7) ? slice.slice(0, lastSpace) : slice;
  return { text: `${cut.trimEnd()}…`, truncated: true };
}

/**
 * Экранирует текст перед вставкой в HTML-содержимое при создании заметки.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Конвертирует plain-text мысли в безопасные HTML-параграфы для ETAPI create-note.
 */
export function plainTextToHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "<p></p>";
  return normalized
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/**
 * Вычисляет безопасный заголовок заметки из первой непустой строки текста.
 */
export function deriveNoteTitle(text: string, maxLen = 80): string {
  const firstLine = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!firstLine) return "Заметка из BB";
  if (firstLine.length <= maxLen) return firstLine;
  const cut = firstLine.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
