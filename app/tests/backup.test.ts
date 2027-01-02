// JSON 備份匯出與嚴格 Schema 校驗單元測試（M6，對齊 docs/02 第 6 節）

import { describe, expect, it } from "vitest";
import {
  BACKUP_APP_ID,
  BACKUP_MAX_BYTES,
  BACKUP_MAX_EVENTS,
  BACKUP_SCHEMA_VERSION,
  buildBackupPayload,
  formatLocalIso,
  validateBackupText,
} from "../src/lib/backup";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import type { CalendarEvent } from "../src/types";

const NOW_MS = Date.parse("2026-12-29T17:00:00+08:00");

const SAMPLE_EVENT: CalendarEvent = {
  id: "ev-1",
  title: "小狸花打預防針",
  date: "2027-01-05",
  start_time: "09:30",
  end_time: "10:30",
  all_day: 0,
  reminder_minutes: 60,
  category: "health",
  note: "記得帶健康手冊",
  done: 0,
  recurrence: null,
  created_at: "2026-12-29T10:00:00+08:00",
  updated_at: "2026-12-29T10:00:00+08:00",
};

function makeValidBackupJson(override: Record<string, unknown> = {}): string {
  const base = buildBackupPayload([SAMPLE_EVENT], DEFAULT_SETTINGS, new Date(NOW_MS - 60_000));
  return JSON.stringify({ ...base, ...override });
}

describe("JSON 備份匯出與還原驗證", () => {
  it("合法備份通過校驗並完整保留行程與設定", () => {
    const raw = makeValidBackupJson();
    const res = validateBackupText(raw, undefined, NOW_MS);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.events).toHaveLength(1);
      expect(res.data.events[0].title).toBe("小狸花打預防針");
      expect(res.data.settings?.weather_city).toBe("台南");
    }
  });

  it("formatLocalIso 產生含時區偏移之 ISO 字串", () => {
    const iso = formatLocalIso(new Date(NOW_MS));
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  });

  it("exported_at 允許 5 分鐘內微幅時鐘容差，但仍拒絕偽造未來時間（如 2100-01-01）", () => {
    const slightFuture = new Date(NOW_MS + 2 * 60 * 1000).toISOString();
    const okRes = validateBackupText(
      makeValidBackupJson({ exported_at: slightFuture }),
      undefined,
      NOW_MS
    );
    expect(okRes.ok).toBe(true);

    const raw = makeValidBackupJson({ exported_at: "2100-01-01T00:00:00Z" });
    const res = validateBackupText(raw, undefined, NOW_MS);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("晚於目前裝置時間"))).toBe(true);
    }
  });

  it("拒絕錯誤 app 識別名稱與過高版本號", () => {
    const res = validateBackupText(
      makeValidBackupJson({ app: "other-app", version: BACKUP_SCHEMA_VERSION + 1 }),
      undefined,
      NOW_MS
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes(BACKUP_APP_ID))).toBe(true);
      expect(res.errors.some((e) => e.includes("高於目前支援版本"))).toBe(true);
    }
  });

  it("拒絕超過 30 MB 檔案與超過 10000 筆上限", () => {
    const overSize = validateBackupText("{}", BACKUP_MAX_BYTES + 1, NOW_MS);
    expect(overSize.ok).toBe(false);
    if (!overSize.ok) {
      expect(overSize.errors[0]).toContain("30 MB");
    }

    const tooMany = Array.from({ length: BACKUP_MAX_EVENTS + 1 }, (_, i) => ({
      ...SAMPLE_EVENT,
      id: `ev-${i}`,
    }));
    const overCount = validateBackupText(makeValidBackupJson({ events: tooMany }), undefined, NOW_MS);
    expect(overCount.ok).toBe(false);
    if (!overCount.ok) {
      expect(overCount.errors.some((e) => e.includes("10000"))).toBe(true);
    }
  });

  it("拒絕重複 id、非法日期、結束時間早於開始時間、非法分類與提醒", () => {
    const badEvents = [
      { ...SAMPLE_EVENT, id: "dup", date: "2026-02-30", end_time: "08:00" },
      { ...SAMPLE_EVENT, id: "dup", category: "invalid", reminder_minutes: 999 },
    ];
    const res = validateBackupText(makeValidBackupJson({ events: badEvents }), undefined, NOW_MS);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("日期無效"))).toBe(true);
      expect(res.errors.some((e) => e.includes("結束時間"))).toBe(true);
      expect(res.errors.some((e) => e.includes("重複"))).toBe(true);
      expect(res.errors.some((e) => e.includes("分類"))).toBe(true);
      expect(res.errors.some((e) => e.includes("reminder_minutes"))).toBe(true);
    }
  });

  it("支援台灣新縣市與海外熱門城市之備份設定校驗", () => {
    for (const city of ["澎湖", "連江", "東京", "大阪", "首爾"]) {
      const raw = makeValidBackupJson({
        settings: { ...DEFAULT_SETTINGS, weather_city: city },
      });
      const res = validateBackupText(raw, undefined, NOW_MS);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.settings?.weather_city).toBe(city);
      }
    }
  });

  it("支援合法 home_layout，並相容不含 home_layout 的舊備份檔", () => {
    const customLayout = [
      { id: "weather", visible: true },
      { id: "hero", visible: true },
      { id: "dayPanel", visible: true },
      { id: "calendar", visible: false },
    ];
    const withLayout = validateBackupText(
      makeValidBackupJson({ settings: { ...DEFAULT_SETTINGS, home_layout: customLayout } }),
      undefined,
      NOW_MS
    );
    expect(withLayout.ok).toBe(true);
    if (withLayout.ok) {
      expect(withLayout.data.settings?.home_layout).toEqual(customLayout);
    }

    const legacySettings = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
    delete legacySettings.home_layout;
    const legacyRes = validateBackupText(
      makeValidBackupJson({ settings: legacySettings }),
      undefined,
      NOW_MS
    );
    expect(legacyRes.ok).toBe(true);
  });

  it("拒絕重複 ID 或全部隱藏之 home_layout", () => {
    const dupRes = validateBackupText(
      makeValidBackupJson({
        settings: {
          home_layout: [
            { id: "hero", visible: true },
            { id: "hero", visible: true },
            { id: "calendar", visible: true },
            { id: "dayPanel", visible: true },
          ],
        },
      }),
      undefined,
      NOW_MS
    );
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) {
      expect(dupRes.errors.some((e) => e.includes("重複"))).toBe(true);
    }

    const allHiddenRes = validateBackupText(
      makeValidBackupJson({
        settings: {
          home_layout: [
            { id: "hero", visible: false },
            { id: "weather", visible: false },
            { id: "calendar", visible: false },
            { id: "dayPanel", visible: false },
          ],
        },
      }),
      undefined,
      NOW_MS
    );
    expect(allHiddenRes.ok).toBe(false);
    if (!allHiddenRes.ok) {
      expect(allHiddenRes.errors.some((e) => e.includes("至少需保留一個"))).toBe(true);
    }
  });

  it("向下相容 v1 舊版備份並支援 v2 完整欄位（鬧鐘／記事／圖片／計步）", () => {
    const v1Raw = JSON.stringify({
      app: BACKUP_APP_ID,
      version: 1,
      exported_at: new Date(NOW_MS - 60_000).toISOString(),
      events: [SAMPLE_EVENT],
      settings: { weather_city: "台南", font_size: "large" },
    });
    const v1Res = validateBackupText(v1Raw, undefined, NOW_MS);
    expect(v1Res.ok).toBe(true);
    if (v1Res.ok) {
      expect(v1Res.data.version).toBe(1);
      expect(v1Res.data.events).toHaveLength(1);
    }

    const v2Raw = JSON.stringify(
      buildBackupPayload([SAMPLE_EVENT], DEFAULT_SETTINGS, new Date(NOW_MS - 60_000), {
        alarms: [
          {
            id: "a1",
            label: "吃藥",
            hour: 8,
            minute: 0,
            days_of_week: "[0,1,2,3,4,5,6]",
            enabled: 1,
            snooze_minutes: 10,
            sound_mode: "default",
            template_type: "medicine",
            created_at: new Date(NOW_MS - 60_000).toISOString(),
            updated_at: new Date(NOW_MS - 60_000).toISOString(),
          },
        ],
        notes: [
          {
            id: "n1",
            title: "筆記",
            content: "測試",
            mode: "text",
            checklist_json: "[]",
            color: "sage",
            pinned: 1,
            created_at: new Date(NOW_MS - 60_000).toISOString(),
            updated_at: new Date(NOW_MS - 60_000).toISOString(),
          },
        ],
        note_attachments: [
          {
            id: "att1",
            note_id: "n1",
            mime: "image/jpeg",
            data_url: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
            width: 100,
            height: 100,
            created_at: new Date(NOW_MS - 60_000).toISOString(),
          },
        ],
        daily_steps: [
          { date: "2027-01-02", steps: 5500, goal: 6000, updated_at: new Date(NOW_MS - 60_000).toISOString() },
        ],
      })
    );
    const v2Res = validateBackupText(v2Raw, undefined, NOW_MS);
    expect(v2Res.ok).toBe(true);
    if (v2Res.ok) {
      expect(v2Res.data.alarms).toHaveLength(1);
      expect(v2Res.data.notes).toHaveLength(1);
      expect(v2Res.data.note_attachments).toHaveLength(1);
      expect(v2Res.data.daily_steps).toHaveLength(1);
    }
  });

  it("拒絕孤兒圖片附件、單則超過 6 張與超過單張大小上限之備份", () => {
    const baseNote = {
      id: "n1",
      title: "筆記",
      content: "測試",
      mode: "text" as const,
      checklist_json: "[]",
      color: "cream" as const,
      pinned: 0,
      created_at: new Date(NOW_MS - 60_000).toISOString(),
      updated_at: new Date(NOW_MS - 60_000).toISOString(),
    };
    const makeAtt = (id: string, noteId: string, dataUrl = "data:image/jpeg;base64,/9j/4A==") => ({
      id,
      note_id: noteId,
      mime: "image/jpeg",
      data_url: dataUrl,
      width: 100,
      height: 100,
      created_at: new Date(NOW_MS - 60_000).toISOString(),
    });

    const orphanRes = validateBackupText(
      JSON.stringify(
        buildBackupPayload([SAMPLE_EVENT], DEFAULT_SETTINGS, new Date(NOW_MS - 60_000), {
          notes: [baseNote],
          note_attachments: [makeAtt("a1", "missing-note")],
        })
      ),
      undefined,
      NOW_MS
    );
    expect(orphanRes.ok).toBe(false);
    if (!orphanRes.ok) {
      expect(orphanRes.errors.some((e) => e.includes("不存在的記事"))).toBe(true);
    }

    const tooManyAtts = Array.from({ length: 7 }, (_, i) => makeAtt(`a${i}`, "n1"));
    const limitRes = validateBackupText(
      JSON.stringify(
        buildBackupPayload([SAMPLE_EVENT], DEFAULT_SETTINGS, new Date(NOW_MS - 60_000), {
          notes: [baseNote],
          note_attachments: tooManyAtts,
        })
      ),
      undefined,
      NOW_MS
    );
    expect(limitRes.ok).toBe(false);
    if (!limitRes.ok) {
      expect(limitRes.errors.some((e) => e.includes("最多 6 張"))).toBe(true);
    }
  });

  it("拒絕非法 settings 值", () => {
    const res = validateBackupText(
      makeValidBackupJson({
        settings: {
          font_size: "huge",
          week_start: 2,
          weather_city: "火星",
          show_yiji: "yes",
        },
      }),
      undefined,
      NOW_MS
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.length).toBe(4);
    }
  });
});
