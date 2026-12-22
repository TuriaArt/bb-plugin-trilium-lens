export interface ParsedLabelFilter {
  negated: boolean;
  name: string;
  value?: string;
}

export interface ParsedSearchInput {
  terms: string[];
  labels: ParsedLabelFilter[];
}

/**
 * Безопасно экранирует значение метки/текста для синтаксиса поиска Trilium.
 * Спецсимволы (#, ", =, пробелы) и эмодзи/кириллица не должны ломать запрос.
 */
function quoteIfNeeded(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^[\p{L}\p{N}_]+$/u.test(trimmed)) {
    return trimmed;
  }
  const escaped = trimmed.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

/**
 * Разбирает пользовательскую строку поиска на текстовые термы и фильтры #метка[=значение].
 * Поддерживает кавычки, кириллицу, эмодзи и спецсимволы.
 */
export function parseSearchInput(rawText: string): ParsedSearchInput {
  const terms: string[] = [];
  const labels: ParsedLabelFilter[] = [];

  if (!rawText || typeof rawText !== "string") {
    return { terms, labels };
  }

  // Токенизация: строки в двойных кавычках остаются целыми
  const tokenRegex = /"((?:\\.|[^"\\])*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(rawText)) !== null) {
    const quoted = match[1];
    const bare = match[2];

    if (quoted !== undefined) {
      const unescaped = quoted.replace(/\\(["\\])/g, "$1").trim();
      if (unescaped) {
        terms.push(unescaped);
      }
      continue;
    }

    const token = bare.trim();
    if (!token) continue;

    // #label=value, #!label, #label
    if (token.startsWith("#") && token.length > 1) {
      const body = token.slice(1);
      const negated = body.startsWith("!");
      const expr = negated ? body.slice(1) : body;
      const eqIdx = expr.indexOf("=");

      if (eqIdx > 0) {
        const name = expr.slice(0, eqIdx).trim();
        const value = expr.slice(eqIdx + 1).replace(/^"|"$/g, "").trim();
        if (name && /^[\p{L}\p{N}_-]+$/u.test(name)) {
          labels.push({ negated, name, value: value || undefined });
          continue;
        }
      } else if (/^[\p{L}\p{N}_-]+$/u.test(expr)) {
        labels.push({ negated, name: expr });
        continue;
      }
    }

    // Обычное слово или спецсимвол (#, =, эмодзи)
    terms.push(token);
  }

  return { terms, labels };
}

/**
 * Собирает строку запроса для Trilium ETAPI `GET /etapi/notes?search=...`
 * Всегда исключает защищённые заметки (`note.isProtected = false`) на уровне запроса
 * (дополнительно фильтруются в коде клиента).
 */
export function buildEtapiSearchQuery(input: {
  text: string;
  topics: string[];
  topicMode?: "or" | "and";
  project?: string;
  recentFallback?: boolean;
}): string {
  const parts: string[] = ["note.isProtected = false"];
  const parsed = parseSearchInput(input.text);

  for (const term of parsed.terms) {
    // Одиночные символы вроде "#" или "=" безопаснее пропускать, если они не дают валидного поиска
    if (term === "#" || term === "=" || term === '""') continue;
    parts.push(quoteIfNeeded(term));
  }

  for (const label of parsed.labels) {
    const prefix = label.negated ? "#!" : "#";
    if (label.value !== undefined) {
      parts.push(`${prefix}${label.name}=${quoteIfNeeded(label.value)}`);
    } else {
      parts.push(`${prefix}${label.name}`);
    }
  }

  const project = (input.project || "").trim();
  const hasExplicitProjectLabel = parsed.labels.some(
    (l) => !l.negated && l.name.toLowerCase() === "project",
  );
  if (project && !hasExplicitProjectLabel) {
    parts.push(`#project=${quoteIfNeeded(project)}`);
  }

  const seenTopics = new Set<string>();
  const topicClauses: string[] = [];
  for (const topic of input.topics) {
    const clean = topic.trim();
    if (!clean || seenTopics.has(clean.toLowerCase())) continue;
    seenTopics.add(clean.toLowerCase());
    topicClauses.push(`#topic=${quoteIfNeeded(clean)}`);
  }

  if (topicClauses.length === 1) {
    parts.push(topicClauses[0]);
  } else if (topicClauses.length > 1) {
    const mode = input.topicMode === "and" ? "and" : "or";
    if (mode === "or") {
      parts.push(`(${topicClauses.join(" OR ")})`);
    } else {
      parts.push(...topicClauses);
    }
  }

  if (input.recentFallback && parsed.terms.length === 0 && parsed.labels.length === 0 && seenTopics.size === 0) {
    parts.push("note.isArchived = false note.type != search orderBy note.dateModified desc");
    return parts.join(" ");
  }

  return parts.join(" ");
}

/**
 * Разбирает строку пользовательских меток из CaptureBox:
 * например: "topic=bb, status=Сделать, idea"
 */
export function parseCaptureLabels(raw: string): { name: string; value: string }[] {
  if (!raw || typeof raw !== "string") return [];
  const items = raw
    .split(/[,\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const result: { name: string; value: string }[] = [];
  for (const item of items) {
    const clean = item.replace(/^#+/, "");
    const eqIdx = clean.indexOf("=");
    if (eqIdx > 0) {
      const name = clean.slice(0, eqIdx).trim();
      const value = clean.slice(eqIdx + 1).trim();
      if (name) {
        result.push({ name: name.slice(0, 64), value: value.slice(0, 200) });
      }
    } else if (clean) {
      result.push({ name: clean.slice(0, 64), value: "" });
    }
    if (result.length >= 10) break;
  }
  return result;
}
