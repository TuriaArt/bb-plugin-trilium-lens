import { describe, expect, it } from "vitest";
import { createTriliumClient } from "../../lib/etapi.js";

describe("Trilium live read-only integration", () => {
  const client = createTriliumClient();

  it("checks status, topics, and non-protected search", async () => {
    const status = await client.status();
    expect(status.ok).toBe(true);
    if (!status.ok || !status.data.connected) {
      // Trilium или BB_TOKEN недоступен в этом окружении — пропускаем проверку
      return;
    }

    const search = await client.search({
      text: "GitHub",
      topics: [],
      topicMode: "or",
      limit: 5,
      offset: 0,
    });
    expect(search.ok).toBe(true);
    if (search.ok) {
      expect(search.data.items.every((n) => !n.isProtected)).toBe(true);
      if (search.data.items[0]) {
        const detail = await client.noteDetail(search.data.items[0].id);
        expect(detail.ok).toBe(true);
      }
    }

    const topics = await client.topics(true);
    expect(topics.ok).toBe(true);
  }, 30_000);
});
