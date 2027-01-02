// 行程新增／編輯底部抽屜元件（v0.8.0 支援國曆循環規則、單日覆寫與記事一鍵帶入草稿）

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { WEEK_LABELS } from "../lib/constants";
import {
  CATEGORY_LIST,
  REMINDER_OPTIONS,
  isReminderInPast,
  validateEventInput,
  type EventFormInput,
} from "../lib/events";
import { buildGoogleCalendarWebUrl } from "../lib/ics";
import { parseDateKeyLocal, parseRecurrence } from "../lib/recurrence";
import { addEventToAndroidCalendar } from "../lib/widgetBridge";
import type {
  CalendarEvent,
  EventCategory,
  RecurrenceFreq,
  RecurrenceRule,
  ReminderMinutes,
} from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

export interface EventEditorDraft {
  title: string;
  note: string;
  category?: EventCategory;
}

interface EventEditorProps {
  open: boolean;
  /** 新增時預設日期（YYYY-MM-DD） */
  initialDate: string;
  /** 新增時預設提醒提前分鐘數 */
  defaultReminderMinutes: ReminderMinutes;
  /** 編輯中的行程；新增模式為 null */
  editingEvent: CalendarEvent | null;
  /** 由記事本轉行程時帶入的草稿 */
  draft?: EventEditorDraft | null;
  /** 若為「僅編輯這一天」單日覆寫模式，隱藏循環規則欄位 */
  singleOverrideOnly?: boolean;
  onSave: (input: EventFormInput, editingId: string | null) => Promise<void>;
  onShowToast: (message: string) => void;
  onClose: () => void;
}

type EndMode = "never" | "until" | "count";

function buildInitialForm(
  initialDate: string,
  defaultReminderMinutes: ReminderMinutes,
  editingEvent: CalendarEvent | null,
  draft?: EventEditorDraft | null
): EventFormInput {
  if (editingEvent) {
    return {
      title: editingEvent.title,
      date: editingEvent.date,
      all_day: editingEvent.all_day === 1,
      start_time: editingEvent.start_time ?? "09:00",
      end_time: editingEvent.end_time ?? "",
      reminder_minutes: editingEvent.reminder_minutes,
      category: editingEvent.category,
      note: editingEvent.note,
      recurrence: parseRecurrence(editingEvent.recurrence),
    };
  }
  return {
    title: draft?.title ?? "",
    date: initialDate,
    all_day: false,
    start_time: "09:00",
    end_time: "",
    reminder_minutes: defaultReminderMinutes,
    category: draft?.category ?? "family",
    note: draft?.note ?? "",
    recurrence: null,
  };
}

const FREQ_OPTIONS: readonly { value: "none" | RecurrenceFreq; label: string }[] = [
  { value: "none", label: "不重複" },
  { value: "daily", label: "每日" },
  { value: "weekly", label: "每週" },
  { value: "monthly", label: "每月" },
  { value: "yearly", label: "每年" },
];

export function EventEditor({
  open,
  initialDate,
  defaultReminderMinutes,
  editingEvent,
  draft,
  singleOverrideOnly = false,
  onSave,
  onShowToast,
  onClose,
}: EventEditorProps) {
  const [form, setForm] = useState<EventFormInput>(() =>
    buildInitialForm(initialDate, defaultReminderMinutes, editingEvent, draft)
  );
  const [initialSnapshot, setInitialSnapshot] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const init = buildInitialForm(initialDate, defaultReminderMinutes, editingEvent, draft);
    setForm(init);
    setInitialSnapshot(JSON.stringify(init));
    setErrorMsg(null);
    setSaving(false);
    setDiscardOpen(false);
  }, [open, initialDate, defaultReminderMinutes, editingEvent, draft]);

  const isDirty = useMemo(() => {
    return JSON.stringify(form) !== initialSnapshot;
  }, [form, initialSnapshot]);

  const reminderPassed = useMemo(() => {
    if (form.reminder_minutes === null) return false;
    return isReminderInPast(form);
  }, [form]);

  if (!open) return null;

  const rec: RecurrenceRule | null = form.recurrence ?? null;
  const freqVal: "none" | RecurrenceFreq = rec ? rec.freq : "none";
  const endMode: EndMode = rec?.until ? "until" : rec?.count ? "count" : "never";

  const updateRecurrence = (next: RecurrenceRule | null) => {
    setForm((prev) => ({ ...prev, recurrence: next }));
    if (errorMsg) setErrorMsg(null);
  };

  const handleFreqChange = (nextFreq: "none" | RecurrenceFreq) => {
    if (nextFreq === "none") {
      updateRecurrence(null);
      return;
    }
    const baseDow = parseDateKeyLocal(form.date).getDay();
    const prevRule = form.recurrence;
    updateRecurrence({
      freq: nextFreq,
      interval: prevRule?.interval ?? 1,
      byWeekday:
        nextFreq === "weekly"
          ? prevRule?.byWeekday && prevRule.byWeekday.length > 0
            ? prevRule.byWeekday
            : [baseDow]
          : undefined,
      until: prevRule?.until ?? null,
      count: prevRule?.count ?? null,
    });
  };

  const handleToggleWeekday = (dow: number) => {
    if (!rec || rec.freq !== "weekly") return;
    const cur = new Set(rec.byWeekday ?? [parseDateKeyLocal(form.date).getDay()]);
    if (cur.has(dow)) {
      if (cur.size <= 1) return; // 至少保留一天
      cur.delete(dow);
    } else {
      cur.add(dow);
    }
    updateRecurrence({
      ...rec,
      byWeekday: Array.from(cur).sort((a, b) => a - b),
    });
  };

  const handleEndModeChange = (mode: EndMode) => {
    if (!rec) return;
    if (mode === "never") {
      updateRecurrence({ ...rec, until: null, count: null });
    } else if (mode === "until") {
      const defaultUntil = form.date;
      updateRecurrence({ ...rec, until: rec.until ?? defaultUntil, count: null });
    } else {
      updateRecurrence({ ...rec, until: null, count: rec.count ?? 10 });
    }
  };

  const requestClose = () => {
    if (saving) return;
    if (isDirty) {
      setDiscardOpen(true);
    } else {
      onClose();
    }
  };

  const handleAddToGoogleCalendar = () => {
    const normalized: EventFormInput = {
      ...form,
      title: form.title.trim(),
      start_time: form.all_day ? null : form.start_time,
      end_time: form.all_day || !form.end_time?.trim() ? null : form.end_time.trim(),
      note: form.note.trim(),
    };
    const err = validateEventInput(normalized);
    if (err) {
      setErrorMsg(err);
      return;
    }

    const nativeRes = addEventToAndroidCalendar({
      title: normalized.title,
      date: normalized.date,
      startTime: normalized.start_time,
      endTime: normalized.end_time,
      allDay: normalized.all_day,
      note: normalized.note,
    });
    if (nativeRes.available && nativeRes.ok) {
      onShowToast("已開啟系統日曆，請確認後儲存");
      return;
    }

    const url = buildGoogleCalendarWebUrl({
      title: normalized.title,
      date: normalized.date,
      start_time: normalized.start_time,
      end_time: normalized.end_time,
      all_day: normalized.all_day ? 1 : 0,
      note: normalized.note,
    });
    window.open(url, "_blank", "noopener,noreferrer");
    onShowToast("已開啟 Google 日曆新增頁面");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const normalized: EventFormInput = {
      ...form,
      title: form.title.trim(),
      start_time: form.all_day ? null : form.start_time,
      end_time: form.all_day || !form.end_time?.trim() ? null : form.end_time.trim(),
      note: form.note.trim(),
      recurrence: singleOverrideOnly ? null : (form.recurrence ?? null),
    };
    const err = validateEventInput(normalized);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    setSaving(true);
    try {
      await onSave(normalized, editingEvent?.id ?? null);
    } catch (saveErr) {
      setErrorMsg(saveErr instanceof Error ? saveErr.message : "儲存行程失敗，請再試一次");
      setSaving(false);
    }
  };

  const headerTitle = singleOverrideOnly
    ? "僅修改這一天"
    : editingEvent
      ? "編輯行程"
      : "新增行程";

  return (
    <>
      <div
        className="sheet-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={headerTitle}
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <form className="sheet-card editor-card" onSubmit={handleSubmit} noValidate>
          <div className="sheet-grab" aria-hidden="true" />
          <div className="editor-header">
            <h2 className="sheet-title">{headerTitle}</h2>
            <button type="button" className="editor-cancel-btn" onClick={requestClose}>
              取消
            </button>
          </div>

          <div className="sheet-body">
            {singleOverrideOnly ? (
              <div className="field-hint-info">
                這次修改僅套用於 {form.date.replace(/-/g, "/")}，不會改變其他循環日期。
              </div>
            ) : null}

            {/* 標題 */}
            <div className="field-group">
              <label className="field-label" htmlFor="ev-title">
                行程名稱（必填）
              </label>
              <input
                id="ev-title"
                className="field-input"
                type="text"
                maxLength={200}
                placeholder="例如：回診、買菜、和家人吃飯"
                value={form.title}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, title: e.target.value }));
                  if (errorMsg) setErrorMsg(null);
                }}
                autoFocus
              />
            </div>

            {/* 日期 */}
            <div className="field-group">
              <label className="field-label" htmlFor="ev-date">
                {editingEvent && rec && !singleOverrideOnly ? "起始日期" : "日期"}
              </label>
              <input
                id="ev-date"
                className="field-input"
                type="date"
                min="1900-01-01"
                max="2100-12-31"
                disabled={singleOverrideOnly}
                value={form.date}
                onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
              />
            </div>

            {/* 全天開關 */}
            <div className="field-toggle-row">
              <span className="field-label" id="ev-allday-label">
                全天行程
              </span>
              <button
                type="button"
                className={`switch-btn${form.all_day ? " is-on" : ""}`}
                role="switch"
                aria-checked={form.all_day}
                aria-labelledby="ev-allday-label"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    all_day: !prev.all_day,
                    start_time: prev.start_time ?? "09:00",
                  }))
                }
              />
            </div>

            {/* 開始／結束時間（非全天時顯示） */}
            {!form.all_day ? (
              <div className="field-time-grid">
                <div className="field-group">
                  <label className="field-label" htmlFor="ev-start">
                    開始時間
                  </label>
                  <input
                    id="ev-start"
                    className="field-input"
                    type="time"
                    value={form.start_time ?? "09:00"}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, start_time: e.target.value }));
                      if (errorMsg) setErrorMsg(null);
                    }}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="ev-end">
                    結束（選填）
                  </label>
                  <input
                    id="ev-end"
                    className="field-input"
                    type="time"
                    value={form.end_time ?? ""}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, end_time: e.target.value }));
                      if (errorMsg) setErrorMsg(null);
                    }}
                  />
                </div>
              </div>
            ) : null}

            {/* 國曆重複循環（僅在非單日覆寫模式顯示） */}
            {!singleOverrideOnly ? (
              <div className="field-group rec-box">
                <label className="field-label" htmlFor="ev-freq">
                  重複循環（國曆）
                </label>
                <div className="rec-freq-row">
                  <select
                    id="ev-freq"
                    className="field-input"
                    value={freqVal}
                    onChange={(e) =>
                      handleFreqChange(e.target.value as "none" | RecurrenceFreq)
                    }
                  >
                    {FREQ_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  {rec ? (
                    <div className="rec-interval-wrap">
                      <span className="rec-inline-text">每</span>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        className="field-input rec-num-input"
                        aria-label="循環間隔"
                        value={rec.interval ?? 1}
                        onChange={(e) => {
                          const v = Math.max(1, Math.min(365, Math.trunc(Number(e.target.value) || 1)));
                          updateRecurrence({ ...rec, interval: v });
                        }}
                      />
                      <span className="rec-inline-text">
                        {rec.freq === "daily"
                          ? "天"
                          : rec.freq === "weekly"
                            ? "週"
                            : rec.freq === "monthly"
                              ? "個月"
                              : "年"}
                      </span>
                    </div>
                  ) : null}
                </div>

                {rec && rec.freq === "weekly" ? (
                  <div className="rec-weekday-row" role="group" aria-label="選擇重複星期">
                    {WEEK_LABELS.map((label, dow) => {
                      const active = (rec.byWeekday ?? []).includes(dow);
                      return (
                        <button
                          key={dow}
                          type="button"
                          className={`rec-dow-btn${active ? " is-active" : ""}`}
                          aria-pressed={active}
                          aria-label={`週${label}`}
                          onClick={() => handleToggleWeekday(dow)}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {rec ? (
                  <div className="rec-end-group">
                    <span className="rec-sub-label">結束條件</span>
                    <div className="seg-group" role="radiogroup" aria-label="循環結束條件">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={endMode === "never"}
                        className={`seg-btn${endMode === "never" ? " is-active" : ""}`}
                        onClick={() => handleEndModeChange("never")}
                      >
                        永不
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={endMode === "until"}
                        className={`seg-btn${endMode === "until" ? " is-active" : ""}`}
                        onClick={() => handleEndModeChange("until")}
                      >
                        直到日期
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={endMode === "count"}
                        className={`seg-btn${endMode === "count" ? " is-active" : ""}`}
                        onClick={() => handleEndModeChange("count")}
                      >
                        重複次數
                      </button>
                    </div>
                    {endMode === "until" ? (
                      <input
                        type="date"
                        className="field-input rec-end-input"
                        min={form.date}
                        max="2100-12-31"
                        aria-label="循環結束日期"
                        value={rec.until ?? form.date}
                        onChange={(e) => updateRecurrence({ ...rec, until: e.target.value })}
                      />
                    ) : null}
                    {endMode === "count" ? (
                      <div className="rec-interval-wrap rec-end-input">
                        <span className="rec-inline-text">共</span>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="field-input rec-num-input"
                          aria-label="循環總次數"
                          value={rec.count ?? 10}
                          onChange={(e) => {
                            const v = Math.max(1, Math.min(999, Math.trunc(Number(e.target.value) || 1)));
                            updateRecurrence({ ...rec, count: v });
                          }}
                        />
                        <span className="rec-inline-text">次</span>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* 提醒 */}
            <div className="field-group">
              <label className="field-label" htmlFor="ev-remind">
                提醒通知
              </label>
              <select
                id="ev-remind"
                className="field-input"
                value={form.reminder_minutes === null ? "none" : String(form.reminder_minutes)}
                onChange={(e) => {
                  const raw = e.target.value;
                  const next: ReminderMinutes =
                    raw === "none" ? null : (Number(raw) as ReminderMinutes);
                  setForm((prev) => ({ ...prev, reminder_minutes: next }));
                }}
              >
                {REMINDER_OPTIONS.map((opt) => (
                  <option
                    key={opt.value === null ? "none" : opt.value}
                    value={opt.value === null ? "none" : String(opt.value)}
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
              {reminderPassed ? (
                <div className="field-hint-warn">
                  所選提醒時間已過，行程會照常儲存，但不會發送通知。
                </div>
              ) : null}
            </div>

            {/* 分類 */}
            <div className="field-group">
              <span className="field-label">分類</span>
              <div className="cat-grid" role="radiogroup" aria-label="行程分類">
                {CATEGORY_LIST.map((cat) => {
                  const active = form.category === cat.key;
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`cat-chip${active ? " is-active" : ""}`}
                      style={
                        active
                          ? { borderColor: cat.color, background: cat.bg, color: cat.color }
                          : undefined
                      }
                      onClick={() =>
                        setForm((prev) => ({ ...prev, category: cat.key as EventCategory }))
                      }
                    >
                      <span
                        className="cat-dot"
                        style={{ background: cat.color }}
                        aria-hidden="true"
                      />
                      <span>{cat.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 備註 */}
            <div className="field-group">
              <label className="field-label" htmlFor="ev-note">
                備註（選填）
              </label>
              <textarea
                id="ev-note"
                className="field-textarea"
                rows={3}
                maxLength={500}
                placeholder="需要攜帶的東西、地點或提醒小語…"
                value={form.note}
                onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
              />
            </div>

            {errorMsg ? (
              <div className="field-error" role="alert">
                {errorMsg}
              </div>
            ) : null}
          </div>

          <div className="editor-footer-actions">
            {editingEvent || form.title.trim().length > 0 ? (
              <button
                type="button"
                className="editor-gcal-btn"
                onClick={handleAddToGoogleCalendar}
              >
                加到 Google／系統日曆
              </button>
            ) : null}
            <button type="submit" className="editor-submit-btn" disabled={saving}>
              {saving ? "儲存中…" : editingEvent ? "儲存變更" : "加到這一天"}
            </button>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={discardOpen}
        title="放棄未儲存的變更？"
        description="離開後，剛才填寫或修改的行程內容不會保留。"
        confirmLabel="確定離開"
        cancelLabel="繼續編輯"
        danger
        onConfirm={() => {
          setDiscardOpen(false);
          onClose();
        }}
        onCancel={() => setDiscardOpen(false)}
      />
    </>
  );
}
