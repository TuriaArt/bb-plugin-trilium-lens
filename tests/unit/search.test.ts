import { describe, expect, it } from "vitest";
import { buildEtapiSearchQuery, parseCaptureLabels, parseSearchInput } from "../../lib/search.js";

describe("parseSearchInput", () => {
  it("разбирает обычный русский текст и метки", () => {
    const parsed = parseSearchInput("радар #topic=history #status=Сделать");
    expect(parsed.terms).toEqual(["радар"]);
    expect(parsed.labels).toEqual([
      { negated: false, name: "topic", value: "history" },
      { negated: false, name: "status", value: "Сделать" },
    ]);
  });

  it("сохраняет фразы в кавычках и отрицание меток", () => {
    const parsed = parseSearchInput('"общая память" #!archived #topic');
    expect(parsed.terms).toEqual(["общая память"]);
    expect(parsed.labels).toEqual([
      { negated: true, name: "archived" },
      { negated: false, name: "topic" },
    ]);
  });

  it("не падает на спецсимволах и эмодзи", () => {
    const parsed = parseSearchInput('🚀 # "=" тест');
    expect(parsed.terms).toContain("🚀");
    expect(parsed.terms).toContain("тест");
    expect(parsed.labels).toEqual([]);
  });
});

describe("buildEtapiSearchQuery", () => {
  it("всегда добавляет исключение защищённых заметок", () => {
    const q = buildEtapiSearchQuery({ text: "squirreldisk", topics: [] });
    expect(q).toBe("note.isProtected = false squirreldisk");
  });

  it("объединяет темы по ИЛИ по умолчанию и по И при topicMode=and", () => {
    const qOr = buildEtapiSearchQuery({
      text: "радар",
      topics: ["bb", "BB", "архив"],
    });
    expect(qOr).toBe("note.isProtected = false радар (#topic=bb OR #topic=архив)");

    const qAnd = buildEtapiSearchQuery({
      text: "радар",
      topics: ["bb", "архив"],
      topicMode: "and",
    });
    expect(qAnd).toBe("note.isProtected = false радар #topic=bb #topic=архив");
  });

  it("берёт в кавычки значения с дефисом и пробелами", () => {
    const q = buildEtapiSearchQuery({
      text: "",
      topics: ["github-radar", "общие заметки"],
    });
    expect(q).toBe('note.isProtected = false (#topic="github-radar" OR #topic="общие заметки")');
  });

  it("использует сортировку недавних для пустого запроса с recentFallback", () => {
    const q = buildEtapiSearchQuery({ text: "", topics: [], recentFallback: true });
    expect(q).toContain("note.isProtected = false");
    expect(q).toContain("orderBy note.dateModified desc");
  });

  it("пропускает одиночные символы # и =", () => {
    const q = buildEtapiSearchQuery({ text: "# = радар", topics: [] });
    expect(q).toBe("note.isProtected = false радар");
  });

  it("добавляет #project при фильтре по проекту и не дублирует явный #project в запросе", () => {
    expect(
      buildEtapiSearchQuery({ text: "план", topics: [], project: "docs" }),
    ).toBe("note.isProtected = false план #project=docs");

    expect(
      buildEtapiSearchQuery({ text: "план #project=bb", topics: [], project: "docs" }),
    ).toBe("note.isProtected = false план #project=bb");

    expect(
      buildEtapiSearchQuery({ text: "", topics: [], project: "docs", recentFallback: true }),
    ).toBe(
      "note.isProtected = false #project=docs note.isArchived = false note.type != search orderBy note.dateModified desc",
    );
  });
});

describe("parseCaptureLabels", () => {
  it("парсит пары ключ=значение и одиночные метки", () => {
    const labels = parseCaptureLabels("#topic=bb, status=Сделать; idea");
    expect(labels).toEqual([
      { name: "topic", value: "bb" },
      { name: "status", value: "Сделать" },
      { name: "idea", value: "" },
    ]);
  });

  it("ограничивает количество меток десятью", () => {
    const raw = Array.from({ length: 15 }, (_, i) => `t${i}=v${i}`).join(", ");
    expect(parseCaptureLabels(raw)).toHaveLength(10);
  });
});
