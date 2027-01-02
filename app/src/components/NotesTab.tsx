// 記事本分頁元件（即時搜尋、色卡篩選、置頂、圖片縮圖預覽、核取清單、一鍵轉行程）

import { useMemo, useState } from "react";
import type { NoteSaveInput } from "../lib/db";
import {
  NOTE_COLORS,
  NOTE_COLOR_MAP,
  convertNoteToEventDraft,
  filterAndSortNotes,
  formatNoteUpdatedAt,
  parseChecklist,
} from "../lib/notes";
import type { NoteColor, NoteRecord } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { CalendarTabIcon, CloseIcon, EditIcon, PinIcon, SearchIcon, TrashIcon } from "./Icons";
import { NoteEditor } from "./NoteEditor";

interface NotesTabProps {
  notes: readonly NoteRecord[];
  onCreateNote: (input: NoteSaveInput) => Promise<void>;
  onUpdateNote: (id: string, input: NoteSaveInput) => Promise<void>;
  onTogglePin: (id: string, pinned: boolean) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onConvertToEvent: (draft: { title: string; note: string }) => void;
  onShowToast: (message: string) => void;
}

export function NotesTab({
  notes,
  onCreateNote,
  onUpdateNote,
  onTogglePin,
  onDeleteNote,
  onConvertToEvent,
  onShowToast,
}: NotesTabProps) {
  const [query, setQuery] = useState("");
  const [colorFilter, setColorFilter] = useState<NoteColor | "all">("all");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<NoteRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteRecord | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const visibleNotes = useMemo(
    () => filterAndSortNotes(notes, query, colorFilter),
    [notes, query, colorFilter]
  );

  const handleSave = async (input: NoteSaveInput, editingId: string | null) => {
    if (editingId) {
      await onUpdateNote(editingId, input);
      onShowToast("已更新記事");
    } else {
      await onCreateNote(input);
      onShowToast("已新增記事");
    }
    setEditorOpen(false);
    setEditingNote(null);
  };

  return (
    <section className="tab-page notes-page" aria-label="記事本">
      <div className="notes-toolbar">
        <div className="search-input-wrap">
          <SearchIcon />
          <input
            type="search"
            className="search-input"
            placeholder="搜尋記事標題、內容或清單…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="搜尋記事"
          />
          {query ? (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="清除搜尋"
              onClick={() => setQuery("")}
            >
              <CloseIcon />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className="pill-primary-btn"
          onClick={() => {
            setEditingNote(null);
            setEditorOpen(true);
          }}
        >
          ＋ 新增記事
        </button>
      </div>

      {/* 色卡快速篩選 */}
      <div className="note-filter-row" role="radiogroup" aria-label="色卡篩選">
        <button
          type="button"
          role="radio"
          aria-checked={colorFilter === "all"}
          className={`note-filter-chip${colorFilter === "all" ? " is-active" : ""}`}
          onClick={() => setColorFilter("all")}
        >
          全部 ({notes.length})
        </button>
        {NOTE_COLORS.map((c) => (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={colorFilter === c.key}
            className={`note-filter-chip${colorFilter === c.key ? " is-active" : ""}`}
            style={{
              background: colorFilter === c.key ? c.swatch : undefined,
              borderColor: colorFilter === c.key ? "#3a2a1c" : c.border,
            }}
            onClick={() => setColorFilter(c.key)}
          >
            {c.label}
          </button>
        ))}
      </div>

      {visibleNotes.length === 0 ? (
        <div className="section-card notes-empty-card">
          <p className="empty-hint">
            {notes.length === 0
              ? "還沒有任何記事。重要的想法、採買清單、用藥說明或照片都可以安心存在這裡。"
              : "找不到符合條件的記事，試試其他關鍵字或色卡吧。"}
          </p>
        </div>
      ) : (
        <div className="notes-grid">
          {visibleNotes.map((note) => {
            const palette = NOTE_COLOR_MAP[note.color] ?? NOTE_COLOR_MAP.cream;
            const items = note.mode === "checklist" ? parseChecklist(note.checklist_json) : [];
            const doneCount = items.filter((i) => i.checked).length;
            const atts = note.attachments ?? [];

            return (
              <article
                key={note.id}
                className="note-card"
                style={{ background: palette.bg, borderColor: palette.border }}
              >
                <button
                  type="button"
                  className="note-card-body-btn"
                  onClick={() => {
                    setEditingNote(note);
                    setEditorOpen(true);
                  }}
                >
                  <div className="note-card-head">
                    <h3 className="note-card-title">
                      {note.title.trim() || (note.mode === "checklist" ? "待辦清單" : "未命名記事")}
                    </h3>
                    {note.pinned === 1 ? (
                      <span className="note-pinned-badge">置頂</span>
                    ) : null}
                  </div>

                  {note.mode === "checklist" ? (
                    <div className="note-checklist-preview">
                      {items.slice(0, 4).map((item) => (
                        <div key={item.id} className={`note-check-line${item.checked ? " is-done" : ""}`}>
                          <span>{item.checked ? "☑" : "☐"}</span>
                          <span>{item.text}</span>
                        </div>
                      ))}
                      {items.length > 4 ? (
                        <div className="note-more-hint">還有 {items.length - 4} 項…</div>
                      ) : null}
                      <div className="note-check-progress">
                        已完成 {doneCount}/{items.length} 項
                      </div>
                    </div>
                  ) : (
                    <p className="note-card-content">{note.content}</p>
                  )}
                </button>

                {atts.length > 0 ? (
                  <div className="note-card-thumbs">
                    {atts.slice(0, 4).map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        className="note-card-thumb-btn"
                        aria-label="放大檢視圖片"
                        onClick={() => setLightboxUrl(att.data_url)}
                      >
                        <img src={att.data_url} alt="記事附件縮圖" />
                      </button>
                    ))}
                    {atts.length > 4 ? (
                      <span className="note-thumb-more">+{atts.length - 4}</span>
                    ) : null}
                  </div>
                ) : null}

                <div className="note-card-foot">
                  <span className="note-card-time">{formatNoteUpdatedAt(note.updated_at)}</span>
                  <div className="note-card-actions">
                    <button
                      type="button"
                      className={`event-act-btn note-mini-act${note.pinned === 1 ? " is-pinned" : ""}`}
                      aria-label={note.pinned === 1 ? "取消置頂" : "置頂記事"}
                      onClick={async () => {
                        await onTogglePin(note.id, note.pinned !== 1);
                        onShowToast(note.pinned === 1 ? "已取消置頂" : "已置頂這則記事");
                      }}
                    >
                      <PinIcon filled={note.pinned === 1} />
                    </button>
                    <button
                      type="button"
                      className="event-act-btn note-mini-act is-edit-btn"
                      aria-label="編輯記事"
                      onClick={() => {
                        setEditingNote(note);
                        setEditorOpen(true);
                      }}
                    >
                      <EditIcon />
                    </button>
                    <button
                      type="button"
                      className="event-act-btn note-mini-act"
                      aria-label="轉為行程"
                      title="轉為行程"
                      onClick={() => onConvertToEvent(convertNoteToEventDraft(note))}
                    >
                      <CalendarTabIcon />
                    </button>
                    <button
                      type="button"
                      className="event-act-btn note-mini-act is-del-btn"
                      aria-label="刪除記事"
                      onClick={() => setDeleteTarget(note)}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <NoteEditor
        open={editorOpen}
        editingNote={editingNote}
        onSave={handleSave}
        onConvertToEvent={(draft) => {
          setEditorOpen(false);
          setEditingNote(null);
          onConvertToEvent(draft);
        }}
        onShowToast={onShowToast}
        onClose={() => {
          setEditorOpen(false);
          setEditingNote(null);
        }}
      />

      {lightboxUrl ? (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="圖片放大預覽"
          onClick={() => setLightboxUrl(null)}
        >
          <img src={lightboxUrl} alt="記事圖片放大預覽" className="lightbox-img" />
          <button
            type="button"
            className="lightbox-close"
            aria-label="關閉圖片預覽"
            onClick={() => setLightboxUrl(null)}
          >
            <CloseIcon />
          </button>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="確定要刪除這則記事嗎？"
        description={
          deleteTarget
            ? `即將刪除「${deleteTarget.title.trim() || "未命名記事"}」及其圖片附件。`
            : ""
        }
        confirmLabel="刪除記事"
        danger
        onConfirm={async () => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          setDeleteTarget(null);
          await onDeleteNote(target.id);
          onShowToast("已刪除記事");
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
