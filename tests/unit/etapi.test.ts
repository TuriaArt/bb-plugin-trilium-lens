import { describe, expect, it, vi } from "vitest";
import {
  buildNoteUrl,
  createTriliumClient,
  isLocalhostUrl,
  type EtapiWorkerRunner,
} from "../../lib/etapi.js";

describe("isLocalhostUrl", () => {
  it("разрешает localhost и 127.0.0.1", () => {
    expect(isLocalhostUrl("http://localhost:37840")).toBe(true);
    expect(isLocalhostUrl("http://127.0.0.1:37840")).toBe(true);
    expect(isLocalhostUrl("https://[::1]:37840")).toBe(true);
  });

  it("отклоняет внешние адреса и опасные схемы", () => {
    expect(isLocalhostUrl("https://example.com")).toBe(false);
    expect(isLocalhostUrl("http://192.168.1.10:37840")).toBe(false);
    expect(isLocalhostUrl("file:///etc/passwd")).toBe(false);
    expect(isLocalhostUrl("javascript:alert(1)")).toBe(false);
  });
});

describe("createTriliumClient", () => {
  it("отклоняет non-localhost baseUrl", async () => {
    const runner = vi.fn<EtapiWorkerRunner>();
    const client = createTriliumClient({ baseUrl: "https://evil.example", runner });
    const res = await client.status();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("VALIDATION");
    expect(runner).not.toHaveBeenCalled();
  });

  it("исключает защищённые заметки из результатов поиска", async () => {
    const runner = vi.fn<EtapiWorkerRunner>().mockResolvedValue({
      ok: true,
      data: {
        hasMore: false,
        items: [
          {
            note: {
              noteId: "n1",
              title: "Открытая",
              type: "text",
              mime: "text/html",
              isProtected: false,
              attributes: [{ type: "label", name: "topic", value: "bb" }],
            },
            parentPath: ["BB"],
            relations: [],
          },
          {
            note: {
              noteId: "n2",
              title: "Секрет",
              type: "text",
              mime: "text/html",
              isProtected: true,
              attributes: [],
            },
            parentPath: [],
            relations: [],
          },
        ],
      },
    });

    const client = createTriliumClient({ runner });
    const res = await client.search({ text: "тест", topics: [], topicMode: "or", limit: 50, offset: 0 });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.items.map((x) => x.id)).toEqual(["n1"]);
      expect(res.data.items[0].parentPath).toEqual(["BB"]);
    }
  });

  it("санитизирует превью в списке при includePreview=true", async () => {
    const runner = vi.fn<EtapiWorkerRunner>().mockResolvedValue({
      ok: true,
      data: {
        hasMore: false,
        items: [
          {
            note: { noteId: "n1", title: "Заметка", type: "text", mime: "text/html", isProtected: false, attributes: [] },
            parentPath: [],
            relations: [],
            content: "<p>Привет <b>мир</b></p><script>bad()</script>",
          },
        ],
      },
    });
    const client = createTriliumClient({ runner });
    const res = await client.search({
      text: "привет",
      topics: [],
      topicMode: "or",
      includePreview: true,
      limit: 20,
      offset: 0,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.items[0].preview).toContain("Привет мир");
      expect(res.data.items[0].preview).not.toContain("bad");
    }
  });

  it("возвращает PROTECTED_NOTE для защищённой заметки в detail", async () => {
    const runner = vi.fn<EtapiWorkerRunner>().mockResolvedValue({
      ok: true,
      data: {
        note: { noteId: "secret", isProtected: true, title: "Hidden" },
        content: "top secret",
      },
    });
    const client = createTriliumClient({ runner });
    const res = await client.noteDetail("secret");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("PROTECTED_NOTE");
  });

  it("сортирует темы по убыванию count, затем по алфавиту, и кэширует на 60с", async () => {
    const runner = vi.fn<EtapiWorkerRunner>().mockResolvedValue({
      ok: true,
      data: {
        topics: [
          { value: "заметки", count: 5 },
          { value: "яблоко", count: 2 },
          { value: "bb", count: 5 },
        ],
      },
    });
    const client = createTriliumClient({ runner });
    const first = await client.topics(false);
    const second = await client.topics(false);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok) {
      expect(first.data.cached).toBe(false);
      expect(first.data.topics.map((t) => t.value)).toEqual(["заметки", "bb", "яблоко"]);
    }
    if (second.ok) {
      expect(second.data.cached).toBe(true);
    }
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("возвращает VALIDATION при пустом поиске", async () => {
    const runner = vi.fn<EtapiWorkerRunner>();
    const client = createTriliumClient({ runner });
    const res = await client.search({ text: "   ", topics: [], topicMode: "or", limit: 50, offset: 0 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("VALIDATION");
    expect(runner).not.toHaveBeenCalled();
  });

  it("обрабатывает недоступность Trilium понятным русским сообщением", async () => {
    const runner = vi.fn<EtapiWorkerRunner>().mockResolvedValue({
      ok: false,
      errorCode: "TRILIUM_UNAVAILABLE",
    });
    const client = createTriliumClient({ runner });
    const res = await client.search({ text: "радар", topics: [], topicMode: "or", limit: 50, offset: 0 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("TRILIUM_UNAVAILABLE");
      expect(res.error.message).toMatch(/Trilium недоступен/);
    }
  });

  it("строит корректный deep-link URL и экранирует capture", async () => {
    expect(buildNoteUrl("http://localhost:37840", "abc123")).toBe(
      "http://localhost:37840/#root/abc123",
    );
    const runner = vi.fn<EtapiWorkerRunner>().mockResolvedValue({
      ok: true,
      data: { noteId: "new1", title: "Моя мысль" },
    });
    const client = createTriliumClient({ runner });
    const res = await client.capture({
      text: "Моя мысль\nс <тегом>",
      parentNoteId: "branch_main",
      labels: [{ name: "topic", value: "bb" }],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.url).toBe("http://localhost:37840/#root/new1");
    }
    const call = runner.mock.calls[0][0];
    expect(call.op).toBe("capture");
    if (call.op === "capture") {
      expect(call.content).toContain("&lt;тегом&gt;");
    }
  });

  it("передаёт ancestorNoteId и #project в search и recent", async () => {
    const runner = vi.fn<EtapiWorkerRunner>().mockResolvedValue({
      ok: true,
      data: { hasMore: false, items: [] },
    });
    const client = createTriliumClient({ runner });

    const sRes = await client.search({
      text: "",
      topics: [],
      topicMode: "or",
      ancestorNoteId: "branch_alpha",
      project: "docs",
      limit: 20,
      offset: 0,
    });
    expect(sRes.ok).toBe(true);
    const first = runner.mock.calls[0][0];
    expect(first.op).toBe("search");
    if (first.op === "search") {
      expect(first.ancestorNoteId).toBe("branch_alpha");
      expect(first.query).toContain("#project=docs");
      expect(first.query).toContain("orderBy note.dateModified desc");
    }

    const rRes = await client.recent({ limit: 10, ancestorNoteId: "branch_beta" });
    expect(rRes.ok).toBe(true);
    const second = runner.mock.calls[1][0];
    if (second.op === "search") {
      expect(second.ancestorNoteId).toBe("branch_beta");
    }
  });

  it("возвращает отсортированные метки #project", async () => {
    const runner = vi.fn<EtapiWorkerRunner>().mockResolvedValue({
      ok: true,
      data: {
        labels: [
          { value: "bb", count: 2 },
          { value: "docs", count: 5 },
        ],
      },
    });
    const client = createTriliumClient({ runner });
    const res = await client.projectLabels(true);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.labels.map((l) => l.value)).toEqual(["docs", "bb"]);
    }
  });
});
