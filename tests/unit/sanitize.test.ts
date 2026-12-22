import { describe, expect, it } from "vitest";
import {
  deriveNoteTitle,
  plainTextToHtml,
  sanitizeToPreview,
} from "../../lib/sanitize.js";

describe("sanitizeToPreview", () => {
  it("удаляет опасные теги и скрипты вместе с содержимым", () => {
    const html = `
      <h2>Заголовок</h2>
      <script>alert('xss')</script>
      <style>.x { color: red; }</style>
      <iframe src="https://evil.example"></iframe>
      <p>Безопасный &amp; чистый <b>текст</b>.</p>
    `;
    const res = sanitizeToPreview(html);
    expect(res.text).toContain("Заголовок");
    expect(res.text).toContain("Безопасный & чистый текст .");
    expect(res.text).not.toContain("alert");
    expect(res.text).not.toContain("script");
    expect(res.text).not.toContain("color: red");
    expect(res.text).not.toContain("iframe");
    expect(res.truncated).toBe(false);
  });

  it("обрезает очень длинные заметки до лимита", () => {
    const long = Array.from({ length: 200 }, () => "слово").join(" ");
    const res = sanitizeToPreview(`<p>${long}</p>`, 120);
    expect(res.truncated).toBe(true);
    expect(res.text.endsWith("…")).toBe(true);
    expect(res.text.length).toBeLessThanOrEqual(121);
  });

  it("декодирует HTML-сущности и списки", () => {
    const res = sanitizeToPreview("<ul><li>Первый</li><li>Второй &laquo;</li></ul>");
    expect(res.text).toContain("• Первый");
    expect(res.text).toContain("• Второй");
  });
});

describe("plainTextToHtml", () => {
  it("экранирует HTML и разбивает абзацы", () => {
    const html = plainTextToHtml("Привет <b>мир</b>\nстрока 2\n\nНовый абзац");
    expect(html).toBe("<p>Привет &lt;b&gt;мир&lt;/b&gt;<br>строка 2</p><p>Новый абзац</p>");
  });
});

describe("deriveNoteTitle", () => {
  it("берёт первую непустую строку и обрезает длинный текст", () => {
    expect(deriveNoteTitle("\n  Первая строка\nВторая")).toBe("Первая строка");
    const long = "Очень длинное предложение для заголовка заметки которое явно превышает допустимый предел длины";
    const title = deriveNoteTitle(long, 50);
    expect(title.endsWith("…")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(51);
  });
});
