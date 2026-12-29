import { test } from "node:test";
import assert from "node:assert/strict";
import { noticeHtml } from "../scripts/notices.mjs";

globalThis.game = { i18n: { localize: key => key, format: (key, data) => `${key} ${data.n}` } };
const plain = html => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("a notice names the quest, says what happened, and has a key that opens it at the right tab", () => {
  const html = noticeHtml({
    title: "Die stumme Bake", uuid: "JournalEntry.a.JournalEntryPage.b", tab: "clues",
    lines: [{ icon: "fa-solid fa-magnifying-glass", kind: "Clue found", text: "Frische Ölspuren" }]
  });
  assert.equal(plain(html), "Die stumme Bake Clue found Frische Ölspuren MQL.Notify.Open");
  assert.match(html, /<button type="button"[^>]* data-uuid="JournalEntry\.a\.JournalEntryPage\.b" data-tab="clues">/);
});

test("without a quest there is no key", () => {
  assert.doesNotMatch(noticeHtml({ lines: [{ text: "Copied" }] }), /<button/);
});

test("names and texts can't bring HTML along", () => {
  const html = noticeHtml({ title: "<img src=x>", uuid: "\"><script>", lines: [{ kind: "<b>", text: "<script>alert(1)</script>" }] });
  assert.doesNotMatch(html, /<(img|script)/);
});

test("four lines at most, the rest is counted", () => {
  const lines = Array.from({ length: 7 }, (_, i) => ({ text: `line${i}` }));
  assert.equal(plain(noticeHtml({ lines })), "line0 line1 line2 line3 MQL.Delete.More 3");
  assert.equal(plain(noticeHtml({ lines: lines.slice(0, 4) })), "line0 line1 line2 line3");
});

test("Foundry puts the notice into a paragraph: only elements that may stand in one", () => {
  const html = noticeHtml({ title: "A", uuid: "u", lines: [{ icon: "i", kind: "K", text: "t" }] });
  const tags = new Set([...html.matchAll(/<([a-z0-9]+)/g)].map(m => m[1]));
  assert.deepEqual([...tags].filter(tag => !["span", "strong", "b", "i", "button"].includes(tag)), []);
});
