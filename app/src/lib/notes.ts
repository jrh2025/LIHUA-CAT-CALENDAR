// 記事本核心純邏輯：5 色紙張卡、核取清單解析／互轉、排序與搜尋、一鍵轉行程、圖片壓縮

import type { NoteAttachment, NoteChecklistItem, NoteColor, NoteRecord } from "../types";
import { generateEventId } from "./events";

export interface NoteColorMeta {
  key: NoteColor;
  label: string;
  bg: string;
  border: string;
  swatch: string;
}

/** 記事本 5 款溫暖紙張色卡（皆確保深色文字對比 ≥ 4.5:1） */
export const NOTE_COLORS: readonly NoteColorMeta[] = [
  { key: "cream", label: "暖米", bg: "#fffdf8", border: "#e7d6ba", swatch: "#f5e7ce" },
  { key: "rose", label: "櫻粉", bg: "#fff3f1", border: "#ecc7c1", swatch: "#f4d0ca" },
  { key: "sage", label: "茶綠", bg: "#f1f7f3", border: "#c3d9cb", swatch: "#cce3d4" },
  { key: "sky", label: "晴藍", bg: "#f1f6fc", border: "#c3d5ea", swatch: "#cee0f5" },
  { key: "butter", label: "奶油黃", bg: "#fffbe8", border: "#ead9a3", swatch: "#f6e7b4" },
];

export const NOTE_COLOR_MAP: Record<NoteColor, NoteColorMeta> = {
  cream: NOTE_COLORS[0],
  rose: NOTE_COLORS[1],
  sage: NOTE_COLORS[2],
  sky: NOTE_COLORS[3],
  butter: NOTE_COLORS[4],
};

/** 單則記事圖片附件上限 */
export const MAX_NOTE_ATTACHMENTS = 6;
/** 單張圖片原始檔上限（20 MB） */
export const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
/** 壓縮後長邊像素上限 */
const COMPRESSED_MAX_DIM = 1280;
/** JPEG 壓縮品質 */
const COMPRESSED_JPEG_QUALITY = 0.78;

/** 解析 checklist_json 為安全的 NoteChecklistItem 陣列 */
export function parseChecklist(rawJson: string | null | undefined): NoteChecklistItem[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: NoteChecklistItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      items.push({
        id: typeof obj.id === "string" && obj.id ? obj.id : generateEventId(),
        text: typeof obj.text === "string" ? obj.text : "",
        checked: Boolean(obj.checked),
      });
    }
    return items;
  } catch {
    return [];
  }
}

/** 將純文字每行轉為核取清單（保留既有內容不遺失） */
export function textToChecklist(text: string): NoteChecklistItem[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) {
    return [{ id: generateEventId(), text: "", checked: false }];
  }
  return lines.map((line) => ({
    id: generateEventId(),
    text: line.replace(/^[☐☑✓✗\-*•]\s*/, ""),
    checked: /^[☑✓]/.test(line),
  }));
}

/** 將核取清單轉回純文字 */
export function checklistToText(items: readonly NoteChecklistItem[]): string {
  return items
    .filter((i) => i.text.trim().length > 0)
    .map((i) => i.text.trim())
    .join("\n");
}

/** 排序與篩選記事本（置頂優先 → 更新時間新到舊，支援標題／內文／清單關鍵字搜尋與色卡篩選） */
export function filterAndSortNotes(
  notes: readonly NoteRecord[],
  query: string,
  colorFilter: NoteColor | "all"
): NoteRecord[] {
  const q = query.trim().toLowerCase();
  return notes
    .filter((n) => {
      if (colorFilter !== "all" && n.color !== colorFilter) return false;
      if (!q) return true;
      if (n.title.toLowerCase().includes(q)) return true;
      if (n.content.toLowerCase().includes(q)) return true;
      const items = parseChecklist(n.checklist_json);
      return items.some((i) => i.text.toLowerCase().includes(q));
    })
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return b.pinned - a.pinned;
      return b.updated_at.localeCompare(a.updated_at);
    });
}

/** 將記事轉為行程編輯器預填草稿 */
export function convertNoteToEventDraft(
  note: Pick<NoteRecord, "title" | "content" | "mode" | "checklist_json">
): { title: string; note: string } {
  const checklist = parseChecklist(note.checklist_json).filter((i) => i.text.trim().length > 0);
  const body =
    note.mode === "checklist" && checklist.length > 0
      ? checklist.map((i) => `${i.checked ? "☑" : "☐"} ${i.text.trim()}`).join("\n")
      : note.content.trim();

  const fallbackTitle =
    note.title.trim() ||
    (note.mode === "checklist" && checklist[0]?.text.trim()) ||
    note.content.trim().split(/\r?\n/)[0]?.trim() ||
    "重要記事";

  return {
    title: fallbackTitle.slice(0, 100),
    note: body.slice(0, 500),
  };
}

/** 使用瀏覽器原生 Image + Canvas 將圖片等比壓縮為 JPEG data URL（長邊 ≤ 1280px） */
export function compressImageFileToAttachment(
  file: File
): Promise<Omit<NoteAttachment, "note_id" | "created_at">> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error(`「${file.name}」不是圖片檔案`));
      return;
    }
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      reject(new Error(`「${file.name}」檔案過大（單張上限 20 MB）`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`無法讀取圖片「${file.name}」`));
    reader.onload = () => {
      const src = typeof reader.result === "string" ? reader.result : "";
      if (!src) {
        reject(new Error(`圖片「${file.name}」內容異常`));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error(`無法解析圖片「${file.name}」`));
      img.onload = () => {
        const origW = img.naturalWidth || img.width;
        const origH = img.naturalHeight || img.height;
        const scale = Math.min(1, COMPRESSED_MAX_DIM / Math.max(origW, origH, 1));
        const targetW = Math.max(1, Math.round(origW * scale));
        const targetH = Math.max(1, Math.round(origH * scale));
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("裝置不支援圖片壓縮"));
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL("image/jpeg", COMPRESSED_JPEG_QUALITY);
        resolve({
          id: generateEventId(),
          mime: "image/jpeg",
          data_url: dataUrl,
          width: targetW,
          height: targetH,
        });
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

/** 格式化記事更新時間 */
export function formatNoteUpdatedAt(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const mo = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${mo}/${day} ${hh}:${mm}`;
}
