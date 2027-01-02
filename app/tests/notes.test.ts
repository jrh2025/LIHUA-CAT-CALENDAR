import { describe, expect, it } from "vitest";
import {
  checklistToText,
  convertNoteToEventDraft,
  filterAndSortNotes,
  textToChecklist,
} from "../src/lib/notes";
import type { NoteRecord } from "../src/types";

function makeNote(overrides: Partial<NoteRecord>): NoteRecord {
  return {
    id: "n-1",
    title: "測試記事",
    content: "內文",
    mode: "text",
    checklist_json: "[]",
    color: "cream",
    pinned: 0,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("記事本核心模組 notes.ts", () => {
  it("排序優先置頂，其次依更新時間新到舊", () => {
    const list = [
      makeNote({ id: "old", updated_at: "2027-01-01T01:00:00Z", pinned: 0 }),
      makeNote({ id: "new", updated_at: "2027-01-02T01:00:00Z", pinned: 0 }),
      makeNote({ id: "pin", updated_at: "2026-12-30T01:00:00Z", pinned: 1 }),
    ];
    const sorted = filterAndSortNotes(list, "", "all");
    expect(sorted.map((n) => n.id)).toEqual(["pin", "new", "old"]);
  });

  it("關鍵字搜尋可比對標題、內文與核取清單項目", () => {
    const list = [
      makeNote({ id: "a", title: "買菜清單", content: "高麗菜" }),
      makeNote({
        id: "b",
        title: "旅行",
        mode: "checklist",
        checklist_json: JSON.stringify([{ id: "i1", text: "護照與充電器", checked: false }]),
      }),
    ];
    expect(filterAndSortNotes(list, "充電器", "all").map((n) => n.id)).toEqual(["b"]);
    expect(filterAndSortNotes(list, "高麗菜", "all").map((n) => n.id)).toEqual(["a"]);
  });

  it("純文字與核取清單互轉不遺失內容", () => {
    const items = textToChecklist("牛奶\n雞蛋\n☑ 衛生紙");
    expect(items).toHaveLength(3);
    expect(items[2].checked).toBe(true);
    expect(checklistToText(items)).toBe("牛奶\n雞蛋\n衛生紙");
  });

  it("一鍵轉為行程草稿可將核取清單整理成條列備註", () => {
    const draft = convertNoteToEventDraft({
      title: "採買",
      content: "",
      mode: "checklist",
      checklist_json: JSON.stringify([
        { id: "1", text: "蘋果", checked: true },
        { id: "2", text: "香蕉", checked: false },
      ]),
    });
    expect(draft.title).toBe("採買");
    expect(draft.note).toBe("☑ 蘋果\n☐ 香蕉");
  });
});
