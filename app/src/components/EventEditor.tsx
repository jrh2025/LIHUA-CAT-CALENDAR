// 行程新增／編輯底部抽屜元件（M2）

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CATEGORY_LIST,
  REMINDER_OPTIONS,
  isReminderInPast,
  validateEventInput,
  type EventFormInput,
} from "../lib/events";
import { buildGoogleCalendarWebUrl } from "../lib/ics";
import { addEventToAndroidCalendar } from "../lib/widgetBridge";
import type { CalendarEvent, EventCategory, ReminderMinutes } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

interface EventEditorProps {
  open: boolean;
  /** 新增時預設日期（YYYY-MM-DD） */
  initialDate: string;
  /** 新增時預設提醒提前分鐘數（取自 settings.default_reminder_minutes） */
  defaultReminderMinutes: ReminderMinutes;
  /** 編輯中的行程；新增模式為 null */
  editingEvent: CalendarEvent | null;
  onSave: (input: EventFormInput, editingId: string | null) => Promise<void>;
  onShowToast: (message: string) => void;
  onClose: () => void;
}

function buildInitialForm(
  initialDate: string,
  defaultReminderMinutes: ReminderMinutes,
  editingEvent: CalendarEvent | null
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
    };
  }
  return {
    title: "",
    date: initialDate,
    all_day: false,
    start_time: "09:00",
    end_time: "",
    reminder_minutes: defaultReminderMinutes,
    category: "family",
    note: "",
  };
}

export function EventEditor({
  open,
  initialDate,
  defaultReminderMinutes,
  editingEvent,
  onSave,
  onShowToast,
  onClose,
}: EventEditorProps) {
  const [form, setForm] = useState<EventFormInput>(() =>
    buildInitialForm(initialDate, defaultReminderMinutes, editingEvent)
  );
  const [initialSnapshot, setInitialSnapshot] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  // 每次開啟或切換編輯對象時重設表單
  useEffect(() => {
    if (!open) return;
    const init = buildInitialForm(initialDate, defaultReminderMinutes, editingEvent);
    setForm(init);
    setInitialSnapshot(JSON.stringify(init));
    setErrorMsg(null);
    setSaving(false);
    setDiscardOpen(false);
  }, [open, initialDate, defaultReminderMinutes, editingEvent]);

  const isDirty = useMemo(() => {
    return JSON.stringify(form) !== initialSnapshot;
  }, [form, initialSnapshot]);

  const reminderPassed = useMemo(() => {
    if (form.reminder_minutes === null) return false;
    return isReminderInPast(form);
  }, [form]);

  if (!open) return null;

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

  return (
    <>
      <div
        className="sheet-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={editingEvent ? "編輯行程" : "新增行程"}
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <form className="sheet-card editor-card" onSubmit={handleSubmit} noValidate>
          <div className="sheet-grab" aria-hidden="true" />
          <div className="editor-header">
            <h2 className="sheet-title">{editingEvent ? "編輯行程" : "新增行程"}</h2>
            <button type="button" className="editor-cancel-btn" onClick={requestClose}>
              取消
            </button>
          </div>

          <div className="sheet-body">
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
                日期
              </label>
              <input
                id="ev-date"
                className="field-input"
                type="date"
                min="1900-01-01"
                max="2100-12-31"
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
