// Google 日曆輕量互通模組（方案 A：RFC 5545 .ics 匯出／匯入與預填網址，零額外權限）

import type { CalendarEvent, RecurrenceFreq, RecurrenceRule, ReminderMinutes } from "../types";
import { APP_NAME, LUNAR_MAX_YEAR, LUNAR_MIN_YEAR } from "./constants";
import { generateEventId, isValidDateKey } from "./events";
import { addDays, formatDateKey } from "./lunar";
import { parseRecurrence, serializeRecurrence } from "./recurrence";

const ICS_WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

/** 將 RecurrenceRule 轉為 RFC 5545 RRULE 字串（UNTIL 與 DTSTART 型別一致：全天用純日期、時段用本地浮動時間不加 Z） */
function recurrenceToRrule(rule: RecurrenceRule, isAllDay: boolean): string {
  const parts: string[] = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval && rule.interval > 1) {
    parts.push(`INTERVAL=${Math.trunc(rule.interval)}`);
  }
  if (rule.freq === "weekly" && rule.byWeekday && rule.byWeekday.length > 0) {
    const byDay = rule.byWeekday
      .filter((d) => d >= 0 && d <= 6)
      .map((d) => ICS_WEEKDAYS[d])
      .join(",");
    if (byDay) parts.push(`BYDAY=${byDay}`);
  }
  if (rule.until && /^\d{4}-\d{2}-\d{2}$/.test(rule.until)) {
    const compact = rule.until.replace(/-/g, "");
    parts.push(isAllDay ? `UNTIL=${compact}` : `UNTIL=${compact}T235959`);
  } else if (rule.count && rule.count >= 1) {
    parts.push(`COUNT=${Math.trunc(rule.count)}`);
  }
  return parts.join(";");
}

/** 將 RFC 5545 RRULE 字串解析為 RecurrenceRule（僅支援標準國曆每日／每週／每月／每年） */
function parseRruleToRecurrence(raw: string): RecurrenceRule | null {
  const map: Record<string, string> = {};
  for (const seg of raw.split(";")) {
    const idx = seg.indexOf("=");
    if (idx <= 0) continue;
    map[seg.slice(0, idx).trim().toUpperCase()] = seg.slice(idx + 1).trim();
  }
  const freqRaw = (map.FREQ ?? "").toLowerCase();
  const allowed: readonly RecurrenceFreq[] = ["daily", "weekly", "monthly", "yearly"];
  if (!allowed.includes(freqRaw as RecurrenceFreq)) return null;

  const intervalNum = map.INTERVAL ? Number(map.INTERVAL) : 1;
  const interval =
    Number.isInteger(intervalNum) && intervalNum >= 1 && intervalNum <= 365 ? intervalNum : 1;

  let byWeekday: number[] | undefined;
  if (freqRaw === "weekly" && map.BYDAY) {
    const days = map.BYDAY.split(",")
      .map((tok) => tok.trim().toUpperCase().slice(-2))
      .map((code) => ICS_WEEKDAYS.indexOf(code as (typeof ICS_WEEKDAYS)[number]))
      .filter((n) => n >= 0);
    if (days.length > 0) {
      byWeekday = Array.from(new Set(days)).sort((a, b) => a - b);
    }
  }

  let until: string | null = null;
  if (map.UNTIL) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(map.UNTIL);
    if (m) {
      const candidate = `${m[1]}-${m[2]}-${m[3]}`;
      if (isValidDateKey(candidate)) until = candidate;
    }
  }

  let count: number | null = null;
  if (!until && map.COUNT) {
    const c = Number(map.COUNT);
    if (Number.isInteger(c) && c >= 1 && c <= 999) count = c;
  }

  return {
    freq: freqRaw as RecurrenceFreq,
    interval,
    ...(byWeekday ? { byWeekday } : {}),
    until,
    count,
  };
}

/** 單份 .ics 檔案大小上限（10 MB） */
export const ICS_MAX_BYTES = 10 * 1024 * 1024;
const ICS_MAX_EVENTS = 10_000;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type IcsParseResult =
  | {
      ok: true;
      events: CalendarEvent[];
      skippedInvalid: number;
      skippedCancelled: number;
      rruleCount: number;
      multiDayCount: number;
      warnings: string[];
    }
  | { ok: false; errors: string[] };

/** 跳脫 RFC 5545 文字欄位特殊字元 */
function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n/g, "\\n")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/** 還原 RFC 5545 文字欄位跳脫字元 */
function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

/** 將 Date 轉為 RFC 5545 UTC 時間戳（YYYYMMDDTHHMMSSZ） */
function formatUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** 將 YYYY-MM-DD 與 HH:mm 組合為本地 compact 字串 YYYYMMDDTHHMM00 */
function formatCompactDateTime(dateKey: string, hhmm: string): string {
  const [y, m, d] = dateKey.split("-");
  const [hh, mm] = hhmm.split(":");
  return `${y}${m}${d}T${hh}${mm}00`;
}

/** 計算時段行程的預設結束時間（無 end_time 時 +1 小時，上限至當日 23:59） */
function resolveEndTimeHHMM(startTime: string, endTime: string | null): string {
  if (endTime && TIME_RE.test(endTime) && endTime > startTime) {
    return endTime;
  }
  const [hh, mm] = startTime.split(":").map(Number);
  const total = Math.min(23 * 60 + 59, hh * 60 + mm + 60);
  const eh = String(Math.floor(total / 60)).padStart(2, "0");
  const em = String(total % 60).padStart(2, "0");
  return `${eh}:${em}`;
}

/** 取得隔日 YYYYMMDD 字串（RFC 5545 全天 DTEND 為 exclusive） */
function nextDayCompact(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const next = addDays(new Date(y, m - 1, d), 1);
  return formatDateKey(next).replace(/-/g, "");
}

/** 產生 .ics 匯出檔建議檔名 */
export function buildIcsFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `xiaolihua-calendar-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.ics`;
}

/** 將行程陣列匯出為 Google 日曆相容之 RFC 5545 .ics 字串 */
export function exportEventsToIcs(
  events: readonly CalendarEvent[],
  now: Date = new Date()
): string {
  const dtStamp = formatUtcStamp(now);
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Xiaolihua//Lihua Cat Calendar//ZH",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(APP_NAME)}`,
    "X-WR-TIMEZONE:Asia/Taipei",
  ];

  for (const ev of events) {
    if (!isValidDateKey(ev.date)) continue;
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${ev.id}@xiaolihua.calendar`);
    lines.push(`DTSTAMP:${dtStamp}`);

    if (ev.all_day === 1 || !ev.start_time || !TIME_RE.test(ev.start_time)) {
      lines.push(`DTSTART;VALUE=DATE:${ev.date.replace(/-/g, "")}`);
      lines.push(`DTEND;VALUE=DATE:${nextDayCompact(ev.date)}`);
    } else {
      const endHHMM = resolveEndTimeHHMM(ev.start_time, ev.end_time);
      lines.push(`DTSTART;TZID=Asia/Taipei:${formatCompactDateTime(ev.date, ev.start_time)}`);
      lines.push(`DTEND;TZID=Asia/Taipei:${formatCompactDateTime(ev.date, endHHMM)}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (ev.note.trim()) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.note.trim())}`);
    }
    if (ev.done === 1) {
      lines.push("STATUS:CONFIRMED");
      lines.push("X-XIAOLIHUA-DONE:1");
    }

    const parsedRec = parseRecurrence(ev.recurrence);
    if (parsedRec) {
      const isAllDay = ev.all_day === 1 || !ev.start_time || !TIME_RE.test(ev.start_time);
      lines.push(`RRULE:${recurrenceToRrule(parsedRec, isAllDay)}`);
    }

    if (ev.reminder_minutes !== null) {
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push(`DESCRIPTION:${escapeIcsText(ev.title)}`);
      lines.push(`TRIGGER:-PT${ev.reminder_minutes}M`);
      lines.push("END:VALARM");
    }

    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

/** 以 Intl.DateTimeFormat 將指定 IANA TZID 的牆上時間轉為 UTC Date（不認得時區則回傳 null） */
function wallTimeInTzToUtc(
  tzid: string,
  y: number,
  mo: number,
  d: number,
  hh: number,
  mm: number,
  ss: number
): Date | null {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tzid,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const guessUtcMs = Date.UTC(y, mo - 1, d, hh, mm, ss);
    const parts = formatter.formatToParts(new Date(guessUtcMs));
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = Number(p.value);
    }
    const tzHour = map.hour === 24 ? 0 : map.hour;
    const asUtcMs = Date.UTC(map.year, map.month - 1, map.day, tzHour, map.minute, map.second);
    const offsetMs = asUtcMs - guessUtcMs;
    return new Date(guessUtcMs - offsetMs);
  } catch {
    return null;
  }
}

/** 解析單一 DTSTART／DTEND 值為本地日期與時間（支援 VALUE=DATE、UTC Z 與 IANA TZID 換算） */
function parseIcsDateValue(
  paramsPart: string,
  rawValue: string
): { date: string; time: string | null; allDay: boolean } | null {
  const val = rawValue.trim();
  const isDateOnly = /VALUE=DATE\b/i.test(paramsPart) || /^\d{8}$/.test(val);

  if (isDateOnly) {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(val);
    if (!m) return null;
    const dateKey = `${m[1]}-${m[2]}-${m[3]}`;
    if (!isValidDateKey(dateKey)) return null;
    return { date: dateKey, time: null, allDay: true };
  }

  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(val);
  if (!dtMatch) return null;
  const y = Number(dtMatch[1]);
  const mo = Number(dtMatch[2]);
  const d = Number(dtMatch[3]);
  const hh = Number(dtMatch[4]);
  const mm = Number(dtMatch[5]);
  const ss = Number(dtMatch[6] ?? "0");
  const isUtc = Boolean(dtMatch[7]);

  if (isUtc) {
    const local = new Date(Date.UTC(y, mo - 1, d, hh, mm, ss));
    const ly = local.getFullYear();
    if (ly < LUNAR_MIN_YEAR || ly > LUNAR_MAX_YEAR) return null;
    const dateKey = formatDateKey(local);
    if (!isValidDateKey(dateKey)) return null;
    const timeStr = `${String(local.getHours()).padStart(2, "0")}:${String(local.getMinutes()).padStart(2, "0")}`;
    return { date: dateKey, time: timeStr, allDay: false };
  }

  const tzMatch = /(?:^|;)TZID="?([^";]+)"?/i.exec(paramsPart);
  if (tzMatch) {
    const tzid = tzMatch[1].trim();
    const utcDate = wallTimeInTzToUtc(tzid, y, mo, d, hh, mm, ss);
    if (utcDate) {
      const ly = utcDate.getFullYear();
      if (ly < LUNAR_MIN_YEAR || ly > LUNAR_MAX_YEAR) return null;
      const dateKey = formatDateKey(utcDate);
      if (!isValidDateKey(dateKey)) return null;
      const timeStr = `${String(utcDate.getHours()).padStart(2, "0")}:${String(utcDate.getMinutes()).padStart(2, "0")}`;
      return { date: dateKey, time: timeStr, allDay: false };
    }
  }

  const dateKey = `${dtMatch[1]}-${dtMatch[2]}-${dtMatch[3]}`;
  if (!isValidDateKey(dateKey)) return null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  const timeStr = `${dtMatch[4]}:${dtMatch[5]}`;
  return { date: dateKey, time: timeStr, allDay: false };
}

/** 將 RFC 5545 TRIGGER（如 -PT15M、-PT1H、-P1D）映射為最接近的支援提醒值 */
function parseAlarmTriggerMinutes(rawTrigger: string): ReminderMinutes {
  const m = /^-P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i.exec(rawTrigger.trim());
  if (!m) {
    if (rawTrigger.trim() === "PT0S" || rawTrigger.trim() === "PT0M") return 0;
    return null;
  }
  const days = Number(m[1] ?? "0");
  const hours = Number(m[2] ?? "0");
  const mins = Number(m[3] ?? "0");
  const total = days * 1440 + hours * 60 + mins;
  const candidates: readonly Exclude<ReminderMinutes, null>[] = [0, 10, 60, 1440];
  let best = candidates[0];
  let bestDiff = Math.abs(total - best);
  for (const c of candidates) {
    const diff = Math.abs(total - c);
    if (diff < bestDiff) {
      best = c;
      bestDiff = diff;
    }
  }
  return best;
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 3;
}

/**
 * 解析 Google 日曆／標準 RFC 5545 .ics 檔案為行程清單
 */
export function parseIcsToEvents(icsText: string, byteSize?: number): IcsParseResult {
  const actualBytes = byteSize ?? utf8ByteLength(icsText);
  if (actualBytes > ICS_MAX_BYTES) {
    return { ok: false, errors: ["檔案過大（上限 10 MB）"] };
  }

  // RFC 5545 折行還原（換行後接空白或 tab 視為續行）
  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const rawLines = unfolded.split(/\r?\n/);

  if (!rawLines.some((l) => l.trim().toUpperCase() === "BEGIN:VCALENDAR")) {
    return { ok: false, errors: ["檔案不是合法的 .ics 行事曆格式（缺少 BEGIN:VCALENDAR）"] };
  }

  const events: CalendarEvent[] = [];
  let skippedInvalid = 0;
  let skippedCancelled = 0;
  let rruleCount = 0;
  let multiDayCount = 0;
  let inEvent = false;
  let inAlarm = false;
  let curSummary = "";
  let curDesc = "";
  let curUid = "";
  let curStatus = "";
  let curDoneFlag = false;
  let curHasRrule = false;
  let curRecurrence: string | null = null;
  let curStart: { date: string; time: string | null; allDay: boolean } | null = null;
  let curEnd: { date: string; time: string | null; allDay: boolean } | null = null;
  let curReminder: ReminderMinutes = null;
  const nowIso = new Date().toISOString();

  const resetEvent = () => {
    curSummary = "";
    curDesc = "";
    curUid = "";
    curStatus = "";
    curDoneFlag = false;
    curHasRrule = false;
    curRecurrence = null;
    curStart = null;
    curEnd = null;
    curReminder = null;
    inAlarm = false;
  };

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;
    const upper = line.toUpperCase();

    if (upper === "BEGIN:VEVENT") {
      inEvent = true;
      resetEvent();
      continue;
    }

    if (upper === "END:VEVENT") {
      if (inEvent) {
        if (events.length >= ICS_MAX_EVENTS) {
          return {
            ok: false,
            errors: [`行事曆事件超過上限（最多 ${ICS_MAX_EVENTS} 筆）`],
          };
        }
        const title = curSummary.trim().slice(0, 200);
        if (curStatus.toUpperCase() === "CANCELLED") {
          skippedCancelled += 1;
        } else if (!title || !curStart) {
          skippedInvalid += 1;
        } else {
          if (curHasRrule) {
            rruleCount += 1;
          }
          if (curEnd) {
            const nextDay = nextDayCompact(curStart.date);
            const endCompact = curEnd.date.replace(/-/g, "");
            if (curStart.allDay && curEnd.allDay && endCompact > nextDay) {
              multiDayCount += 1;
            } else if (!curStart.allDay && curEnd.date > curStart.date) {
              multiDayCount += 1;
            }
          }
          let endTime: string | null = null;
          if (
            !curStart.allDay &&
            curEnd &&
            !curEnd.allDay &&
            curEnd.date === curStart.date &&
            curEnd.time &&
            curStart.time &&
            curEnd.time > curStart.time
          ) {
            endTime = curEnd.time;
          }
          const cleanedUid = curUid.trim().replace(/[^a-zA-Z0-9._@-]/g, "").slice(0, 100);
          events.push({
            id: cleanedUid ? `ics-${cleanedUid}` : generateEventId(),
            title,
            date: curStart.date,
            start_time: curStart.allDay ? null : curStart.time,
            end_time: endTime,
            all_day: curStart.allDay ? 1 : 0,
            reminder_minutes: curReminder,
            category: "other",
            note: curDesc.trim().slice(0, 2000),
            done: curDoneFlag || curStatus.toUpperCase() === "COMPLETED" ? 1 : 0,
            recurrence: curRecurrence,
            created_at: nowIso,
            updated_at: nowIso,
          });
        }
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) continue;

    if (upper === "BEGIN:VALARM") {
      inAlarm = true;
      continue;
    }
    if (upper === "END:VALARM") {
      inAlarm = false;
      continue;
    }

    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const head = line.slice(0, colonIdx);
    const val = line.slice(colonIdx + 1);
    const semiIdx = head.indexOf(";");
    const propName = (semiIdx >= 0 ? head.slice(0, semiIdx) : head).toUpperCase();
    const paramsPart = semiIdx >= 0 ? head.slice(semiIdx + 1) : "";

    if (inAlarm) {
      if (propName === "TRIGGER" && curReminder === null) {
        curReminder = parseAlarmTriggerMinutes(val);
      }
      continue;
    }

    switch (propName) {
      case "SUMMARY":
        curSummary = unescapeIcsText(val);
        break;
      case "DESCRIPTION":
        curDesc = unescapeIcsText(val);
        break;
      case "UID":
        curUid = val;
        break;
      case "STATUS":
        curStatus = val.trim();
        break;
      case "X-XIAOLIHUA-DONE":
        curDoneFlag = val.trim() === "1" || val.trim().toLowerCase() === "true";
        break;
      case "RRULE": {
        curHasRrule = true;
        const parsedRule = parseRruleToRecurrence(val);
        if (parsedRule) {
          curRecurrence = serializeRecurrence(parsedRule);
        }
        break;
      }
      case "DTSTART":
        curStart = parseIcsDateValue(paramsPart, val);
        break;
      case "DTEND":
        curEnd = parseIcsDateValue(paramsPart, val);
        break;
      default:
        break;
    }
  }

  if (events.length === 0) {
    return {
      ok: false,
      errors: [
        skippedInvalid > 0 || skippedCancelled > 0
          ? `檔案內沒有可匯入的合法行程（忽略無效 ${skippedInvalid} 筆、已取消 ${skippedCancelled} 筆）`
          : "檔案內找不到任何行程（VEVENT）",
      ],
    };
  }

  const warnings: string[] = [];
  if (skippedCancelled > 0) {
    warnings.push(`已略過取消事件 ${skippedCancelled} 筆`);
  }
  if (rruleCount > 0) {
    warnings.push(`偵測到重複行程 ${rruleCount} 筆（支援國曆每日／每週／每月／每年自動匯入）`);
  }
  if (multiDayCount > 0) {
    warnings.push(`偵測到跨日行程 ${multiDayCount} 筆（僅匯入開始日當天）`);
  }

  return {
    ok: true,
    events,
    skippedInvalid,
    skippedCancelled,
    rruleCount,
    multiDayCount,
    warnings,
  };
}

/** 產生匯入去重鍵（以日期＋全天旗標＋開始時間＋標題比對） */
export function buildEventDedupeKey(
  event: Pick<CalendarEvent, "date" | "all_day" | "start_time" | "title">
): string {
  return `${event.date}|${event.all_day}|${event.start_time ?? ""}|${event.title.trim()}`;
}

/** 依既有行程過濾重複項目，回傳待新增行程與略過筆數 */
export function dedupeImportedEvents(
  existing: readonly CalendarEvent[],
  incoming: readonly CalendarEvent[]
): { toInsert: CalendarEvent[]; skipped: number } {
  const seen = new Set(existing.map(buildEventDedupeKey));
  const toInsert: CalendarEvent[] = [];
  let skipped = 0;

  for (const ev of incoming) {
    const key = buildEventDedupeKey(ev);
    if (seen.has(key)) {
      skipped += 1;
    } else {
      seen.add(key);
      toInsert.push(ev);
    }
  }
  return { toInsert, skipped };
}

/** 產生單筆行程的 Google 日曆網頁版新增預填網址（零權限、跨平台退路） */
export function buildGoogleCalendarWebUrl(
  event: Pick<CalendarEvent, "title" | "date" | "start_time" | "end_time" | "all_day" | "note">
): string {
  const params = new URLSearchParams();
  params.set("action", "TEMPLATE");
  params.set("text", event.title.trim());

  if (event.all_day === 1 || !event.start_time || !TIME_RE.test(event.start_time)) {
    params.set("dates", `${event.date.replace(/-/g, "")}/${nextDayCompact(event.date)}`);
  } else {
    const endHHMM = resolveEndTimeHHMM(event.start_time, event.end_time);
    params.set(
      "dates",
      `${formatCompactDateTime(event.date, event.start_time)}/${formatCompactDateTime(event.date, endHHMM)}`
    );
    params.set("ctz", "Asia/Taipei");
  }

  if (event.note.trim()) {
    params.set("details", event.note.trim());
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
