// 當日面板元件（顯示國曆／農曆／節氣／假日／建除十二神宜忌／當日行程）

import catSitWave from "../assets/cat-poses/cat-sit-wave.png";
import { WEEK_LABELS } from "../lib/constants";
import { getHolidayForDate } from "../lib/holidays";
import { lunarLabel, solarTermOf, toLunar, yijiOf } from "../lib/lunar";
import type { AppSettings, CalendarEvent, HolidayRecord } from "../types";

interface DayPanelProps {
  selectedDate: Date;
  settings: AppSettings;
  holidayMap: ReadonlyMap<string, HolidayRecord>;
  dayEvents: readonly CalendarEvent[];
}

export function DayPanel({
  selectedDate,
  settings,
  holidayMap,
  dayEvents,
}: DayPanelProps) {
  const lunar = toLunar(selectedDate);
  const term = solarTermOf(selectedDate);
  const holiday = getHolidayForDate(selectedDate, lunar, term, holidayMap);
  const yiji = settings.show_yiji ? yijiOf(selectedDate, lunar) : null;

  // 組裝副標資訊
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
          className="panel-peek"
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

      {/* 當日行程區（M1 讀取展示，M2 接續完整新增／編輯／完成／刪除與提醒排程） */}
      <div className="event-section">
        {dayEvents.length === 0 ? (
          <div className="event-empty">
            <p className="event-empty-title">這天還沒有行程，小狸花貓陪你慢慢過。</p>
            <p className="event-empty-hint">行程新增與提醒排程將於下一階段（M2）啟用</p>
          </div>
        ) : (
          <ul className="event-list">
            {dayEvents.map((ev) => (
              <li key={ev.id} className={`event-item${ev.done === 1 ? " is-done" : ""}`}>
                <span className="event-time">
                  {ev.all_day === 1 ? "全天" : ev.start_time ?? "全天"}
                </span>
                <span className="event-title">{ev.title}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
