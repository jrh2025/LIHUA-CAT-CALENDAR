// 當日面板元件（顯示國曆／農曆／節氣／假日／建除十二神宜忌／行程列表含明確編輯鈕與循環徽章）

import catSitWave from "../assets/cat-poses/cat-sit-wave.png";
import { WEEK_LABELS } from "../lib/constants";
import { CATEGORY_META, formatEventTimeRange, formatReminderLabel } from "../lib/events";
import { getHolidayForDate } from "../lib/holidays";
import { formatDateKey, lunarLabel, solarTermOf, toLunar, yijiOf } from "../lib/lunar";
import { formatRecurrenceLabel } from "../lib/recurrence";
import type { AppSettings, CalendarEventInstance, HolidayRecord } from "../types";
import { CloseIcon, EditIcon, PawIcon, RepeatIcon } from "./Icons";

interface DayPanelProps {
  selectedDate: Date;
  settings: AppSettings;
  holidayMap: ReadonlyMap<string, HolidayRecord>;
  dayEvents: readonly CalendarEventInstance[];
  /** Android 環境是否尚未開啟通知權限（若未開啟則於有提醒之行程顯示提示） */
  showNotifDisabledTag: boolean;
  /** 剛完成蓋印動畫之行程鍵值（`${id}@${date}` 或 `${id}`） */
  recentlyStampedId: string | null;
  onAddEvent: () => void;
  onEditEvent: (event: CalendarEventInstance) => void;
  onToggleDone: (event: CalendarEventInstance) => void;
  onRequestDelete: (event: CalendarEventInstance) => void;
}

export function DayPanel({
  selectedDate,
  settings,
  holidayMap,
  dayEvents,
  showNotifDisabledTag,
  recentlyStampedId,
  onAddEvent,
  onEditEvent,
  onToggleDone,
  onRequestDelete,
}: DayPanelProps) {
  const lunar = toLunar(selectedDate);
  const term = solarTermOf(selectedDate);
  const holiday = getHolidayForDate(selectedDate, lunar, term, holidayMap);
  const yiji = settings.show_yiji ? yijiOf(selectedDate, lunar) : null;

  const metaParts: string[] = [];
  if (lunar) {
    metaParts.push(`農曆 ${lunar.year} 年 ${lunarLabel(lunar)}`);
  }
  if (yiji) {
    metaParts.push(`${yiji.ganzhi}・${yiji.name}`);
  }
  if (term) {
    metaParts.push(`節氣${term}`);
  }
  if (holiday) {
    metaParts.push(holiday.name);
  }

  return (
    <section className="day-panel" aria-live="polite" aria-label="當日資訊與行程">
      <div className="panel-head">
        <div className="panel-big-day">{selectedDate.getDate()}</div>
        <div className="panel-meta">
          <div className="panel-solar">
            <span className="panel-chip">
              {selectedDate.getFullYear()} 年 {selectedDate.getMonth() + 1} 月{" "}
              {selectedDate.getDate()} 日
            </span>
            <span className="panel-chip">・週{WEEK_LABELS[selectedDate.getDay()]}</span>
          </div>
          {metaParts.length > 0 ? (
            <div className="panel-lunar">
              {metaParts.map((part, idx) => (
                <span key={part} className="panel-chip">
                  {idx > 0 ? "・" : ""}
                  {part}
                </span>
              ))}
            </div>
          ) : (
            <div className="panel-lunar">超出農曆支援範圍（1900–2100）</div>
          )}
        </div>
        <img
          key={formatDateKey(selectedDate)}
          className={`panel-peek${settings.reduce_motion ? "" : " is-peek-pop"}`}
          src={catSitWave}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      </div>

      {/* 農曆宜忌區（預設開啟、設定可關，明確註明民俗參考） */}
      {settings.show_yiji && yiji ? (
        <div className="yiji-box">
          <div className="yiji-row">
            <span className="yiji-badge is-yi">宜</span>
            <span className="yiji-text">{yiji.yi}</span>
          </div>
          <div className="yiji-row">
            <span className="yiji-badge is-ji">忌</span>
            <span className="yiji-text">{yiji.ji}</span>
          </div>
          <div className="yiji-note">依建除日推算・民俗參考，可在設定關閉</div>
        </div>
      ) : null}

      {/* 當日行程列表 */}
      <div className="event-section">
        {dayEvents.length === 0 ? (
          <div className="event-empty">
            <p className="event-empty-title">這天還沒有行程，小狸花貓陪你慢慢過。</p>
          </div>
        ) : (
          <ul className="event-list">
            {dayEvents.map((ev) => {
              const cat = CATEGORY_META[ev.category] ?? CATEGORY_META.other;
              const isDone = ev.done === 1;
              const stampKey = `${ev.id}@${ev.date}`;
              const stampAnimate =
                isDone &&
                (recentlyStampedId === stampKey || recentlyStampedId === ev.id) &&
                !settings.reduce_motion;
              const hasReminder = ev.reminder_minutes !== null;
              const recLabel = ev.is_recurring
                ? formatRecurrenceLabel(ev.recurrence, ev.series_start_date)
                : "";
              return (
                <li key={stampKey} className={`event-item${isDone ? " is-done" : ""}`}>
                  <button
                    type="button"
                    className="event-main-btn"
                    aria-label={`編輯行程：${ev.title}`}
                    onClick={() => onEditEvent(ev)}
                  >
                    <div className="event-top-line">
                      <span
                        className="event-cat-dot"
                        style={{ background: cat.color }}
                        aria-hidden="true"
                      />
                      <span className="event-time">{formatEventTimeRange(ev)}</span>
                      <span className="event-cat-name" style={{ color: cat.color }}>
                        {cat.label}
                      </span>
                      {ev.is_recurring ? (
                        <span className="event-rec-badge" title={recLabel}>
                          <RepeatIcon className="event-rec-icon" />
                          <span>{recLabel || "循環"}</span>
                        </span>
                      ) : null}
                    </div>
                    <div className="event-title">{ev.title}</div>
                    {ev.note ? <div className="event-note-preview">{ev.note}</div> : null}
                    <div className="event-meta">
                      {hasReminder
                        ? `提醒：${formatReminderLabel(ev.reminder_minutes)}`
                        : "不提醒"}
                      {hasReminder && showNotifDisabledTag ? (
                        <span className="event-notif-warn">・通知未開啟</span>
                      ) : null}
                      {ev.has_override && ev.is_recurring ? (
                        <span className="event-override-tag">・已單日調整</span>
                      ) : null}
                    </div>
                  </button>

                  {isDone ? (
                    <span
                      className={`event-stamp${stampAnimate ? " is-animate" : ""}`}
                      aria-hidden="true"
                    >
                      <PawIcon />
                    </span>
                  ) : null}

                  <div className="event-actions">
                    <button
                      type="button"
                      className="event-act-btn is-edit-btn"
                      aria-label={`修改行程：${ev.title}`}
                      onClick={() => onEditEvent(ev)}
                    >
                      <EditIcon />
                    </button>
                    <button
                      type="button"
                      className={`event-act-btn is-done-btn${isDone ? " is-checked" : ""}`}
                      aria-label={isDone ? `取消完成：${ev.title}` : `完成行程並蓋肉球印章：${ev.title}`}
                      onClick={() => onToggleDone(ev)}
                    >
                      <PawIcon />
                    </button>
                    <button
                      type="button"
                      className="event-act-btn is-del-btn"
                      aria-label={`刪除行程：${ev.title}`}
                      onClick={() => onRequestDelete(ev)}
                    >
                      <CloseIcon />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <button type="button" className="add-event-btn" onClick={onAddEvent}>
          ＋ 新增行程
        </button>
      </div>
    </section>
  );
}
