// 記事本新增／編輯底部抽屜元件（純文字／待辦清單互轉、5 色卡、置頂、圖片附件壓縮與燈箱預覽）

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { NoteSaveInput } from "../lib/db";
import { generateEventId } from "../lib/events";
import {
  MAX_NOTE_ATTACHMENTS,
  NOTE_COLORS,
  checklistToText,
  compressImageFileToAttachment,
  convertNoteToEventDraft,
  parseChecklist,
  textToChecklist,
} from "../lib/notes";
import type { NoteAttachment, NoteChecklistItem, NoteColor, NoteMode, NoteRecord } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { CloseIcon, ImageIcon, PinIcon } from "./Icons";

interface NoteEditorProps {
  open: boolean;
  editingNote: NoteRecord | null;
  onSave: (input: NoteSaveInput, editingId: string | null) => Promise<void>;
  onConvertToEvent: (draft: { title: string; note: string }) => void;
  onShowToast: (message: string) => void;
  onClose: () => void;
}

export function NoteEditor({
  open,
  editingNote,
  onSave,
  onConvertToEvent,
  onShowToast,
  onClose,
}: NoteEditorProps) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [mode, setMode] = useState<NoteMode>("text");
  const [checklist, setChecklist] = useState<NoteChecklistItem[]>([]);
  const [color, setColor] = useState<NoteColor>("cream");
  const [pinned, setPinned] = useState(false);
  const [attachments, setAttachments] = useState<Omit<NoteAttachment, "note_id" | "created_at">[]>([]);
  const [initialSnap, setInitialSnap] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (editingNote) {
      const items = parseChecklist(editingNote.checklist_json);
      const atts = (editingNote.attachments ?? []).map((a) => ({
        id: a.id,
        mime: a.mime,
        data_url: a.data_url,
        width: a.width,
        height: a.height,
      }));
      setTitle(editingNote.title);
      setContent(editingNote.content);
      setMode(editingNote.mode);
      setChecklist(items);
      setColor(editingNote.color);
      setPinned(editingNote.pinned === 1);
      setAttachments(atts);
      setInitialSnap(
        JSON.stringify({
          title: editingNote.title,
          content: editingNote.content,
          mode: editingNote.mode,
          checklist: items,
          color: editingNote.color,
          pinned: editingNote.pinned === 1,
          attIds: atts.map((a) => a.id),
        })
      );
    } else {
      setTitle("");
      setContent("");
      setMode("text");
      setChecklist([]);
      setColor("cream");
      setPinned(false);
      setAttachments([]);
      setInitialSnap(
        JSON.stringify({
          title: "",
          content: "",
          mode: "text",
          checklist: [],
          color: "cream",
          pinned: false,
          attIds: [],
        })
      );
    }
    setSaving(false);
    setUploading(false);
    setDiscardOpen(false);
    setLightboxUrl(null);
  }, [open, editingNote]);

  const isDirty = useMemo(() => {
    return (
      JSON.stringify({
        title,
        content,
        mode,
        checklist,
        color,
        pinned,
        attIds: attachments.map((a) => a.id),
      }) !== initialSnap
    );
  }, [title, content, mode, checklist, color, pinned, attachments, initialSnap]);

  if (!open) return null;

  const requestClose = () => {
    if (saving) return;
    if (isDirty) setDiscardOpen(true);
    else onClose();
  };

  const handleModeSwitch = (nextMode: NoteMode) => {
    if (nextMode === mode) return;
    if (nextMode === "checklist") {
      setChecklist(textToChecklist(content));
      setMode("checklist");
    } else {
      setContent(checklistToText(checklist));
      setMode("text");
    }
  };

  const handleAddChecklistItem = () => {
    setChecklist((prev) => [...prev, { id: generateEventId(), text: "", checked: false }]);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    const remain = MAX_NOTE_ATTACHMENTS - attachments.length;
    if (remain <= 0) {
      onShowToast(`單則記事最多可附加 ${MAX_NOTE_ATTACHMENTS} 張圖片`);
      return;
    }

    const targets = files.slice(0, remain);
    setUploading(true);
    const added: Omit<NoteAttachment, "note_id" | "created_at">[] = [];
    for (const file of targets) {
      try {
        const att = await compressImageFileToAttachment(file);
        added.push(att);
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : "圖片處理失敗");
      }
    }
    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added]);
      if (files.length > remain) {
        onShowToast(`已加入 ${added.length} 張圖片（上限 ${MAX_NOTE_ATTACHMENTS} 張）`);
      } else {
        onShowToast(`已加入 ${added.length} 張圖片`);
      }
    }
    setUploading(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanChecklist = checklist.filter((i) => i.text.trim().length > 0);
    const hasContent =
      title.trim().length > 0 ||
      (mode === "text" ? content.trim().length > 0 : cleanChecklist.length > 0) ||
      attachments.length > 0;

    if (!hasContent) {
      onShowToast("請輸入內容、清單項目或加入圖片喔");
      return;
    }

    setSaving(true);
    try {
      await onSave(
        {
          title: title.trim(),
          content: mode === "text" ? content : checklistToText(cleanChecklist),
          mode,
          checklist_json: JSON.stringify(cleanChecklist),
          color,
          pinned,
          attachments,
        },
        editingNote?.id ?? null
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : "儲存記事失敗");
      setSaving(false);
    }
  };

  const handleConvert = () => {
    const cleanChecklist = checklist.filter((i) => i.text.trim().length > 0);
    const draft = convertNoteToEventDraft({
      title,
      content,
      mode,
      checklist_json: JSON.stringify(cleanChecklist),
    });
    onConvertToEvent(draft);
  };

  return (
    <>
      <div
        className="sheet-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={editingNote ? "編輯記事" : "新增記事"}
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <form className="sheet-card editor-card" onSubmit={handleSubmit}>
          <div className="sheet-grab" aria-hidden="true" />
          <div className="editor-header">
            <h2 className="sheet-title">{editingNote ? "編輯記事" : "新增記事"}</h2>
            <div className="note-editor-head-actions">
              <button
                type="button"
                className={`event-act-btn note-pin-toggle${pinned ? " is-pinned" : ""}`}
                aria-label={pinned ? "取消置頂" : "置頂這則記事"}
                aria-pressed={pinned}
                onClick={() => setPinned((p) => !p)}
              >
                <PinIcon filled={pinned} />
              </button>
              <button type="button" className="editor-cancel-btn" onClick={requestClose}>
                取消
              </button>
            </div>
          </div>

          <div className="sheet-body">
            {/* 標題 */}
            <div className="field-group">
              <label className="field-label" htmlFor="note-title">
                標題（選填）
              </label>
              <input
                id="note-title"
                className="field-input"
                type="text"
                maxLength={120}
                placeholder="例如：採買清單、用藥注意事項、靈感…"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            {/* 模式切換 */}
            <div className="seg-group" role="tablist" aria-label="記事類型">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "text"}
                className={`seg-btn${mode === "text" ? " is-active" : ""}`}
                onClick={() => handleModeSwitch("text")}
              >
                純文字備忘
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "checklist"}
                className={`seg-btn${mode === "checklist" ? " is-active" : ""}`}
                onClick={() => handleModeSwitch("checklist")}
              >
                待辦核取清單
              </button>
            </div>

            {/* 內文或核取清單 */}
            {mode === "text" ? (
              <div className="field-group">
                <label className="field-label" htmlFor="note-content">
                  內容
                </label>
                <textarea
                  id="note-content"
                  className="field-textarea note-content-area"
                  rows={6}
                  maxLength={5000}
                  placeholder="寫下重要的想法、聯絡方式或提醒…"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                />
              </div>
            ) : (
              <div className="field-group">
                <span className="field-label">清單項目</span>
                <div className="checklist-editor">
                  {checklist.map((item, idx) => (
                    <div key={item.id} className="checklist-edit-row">
                      <input
                        type="checkbox"
                        className="checklist-cb"
                        checked={item.checked}
                        aria-label={`標記第 ${idx + 1} 項完成`}
                        onChange={(e) =>
                          setChecklist((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? { ...x, checked: e.target.checked } : x
                            )
                          )
                        }
                      />
                      <input
                        type="text"
                        className={`field-input checklist-text-input${item.checked ? " is-checked" : ""}`}
                        placeholder="輸入待辦項目…"
                        value={item.text}
                        onChange={(e) =>
                          setChecklist((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? { ...x, text: e.target.value } : x
                            )
                          )
                        }
                      />
                      <button
                        type="button"
                        className="event-act-btn is-del-btn"
                        aria-label={`移除第 ${idx + 1} 項`}
                        onClick={() =>
                          setChecklist((prev) => prev.filter((x) => x.id !== item.id))
                        }
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="spike-btn checklist-add-btn"
                    onClick={handleAddChecklistItem}
                  >
                    ＋ 新增項目
                  </button>
                </div>
              </div>
            )}

            {/* 圖片附件（絕不加 capture 屬性，純走系統相簿零額外權限） */}
            <div className="field-group">
              <div className="note-att-header">
                <span className="field-label">
                  圖片附件（{attachments.length}/{MAX_NOTE_ATTACHMENTS}）
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only-input"
                  aria-label="從相簿選擇圖片"
                  onChange={handleFileChange}
                />
                <button
                  type="button"
                  className="spike-btn note-add-img-btn"
                  disabled={uploading || attachments.length >= MAX_NOTE_ATTACHMENTS}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageIcon />
                  <span>{uploading ? "處理中…" : "附加圖片"}</span>
                </button>
              </div>
              {attachments.length > 0 ? (
                <div className="note-att-grid">
                  {attachments.map((att) => (
                    <div key={att.id} className="note-att-item">
                      <button
                        type="button"
                        className="note-att-thumb-btn"
                        aria-label="放大檢視圖片"
                        onClick={() => setLightboxUrl(att.data_url)}
                      >
                        <img src={att.data_url} alt="記事圖片附件" className="note-att-thumb" />
                      </button>
                      <button
                        type="button"
                        className="note-att-remove"
                        aria-label="移除這張圖片"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                        }
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {/* 紙張色卡 */}
            <div className="field-group">
              <span className="field-label">色卡風格</span>
              <div className="note-color-row" role="radiogroup" aria-label="記事色卡">
                {NOTE_COLORS.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    role="radio"
                    aria-checked={color === c.key}
                    className={`note-color-chip${color === c.key ? " is-active" : ""}`}
                    style={{ background: c.swatch, borderColor: color === c.key ? "#3a2a1c" : c.border }}
                    onClick={() => setColor(c.key)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="editor-footer-actions">
            <button type="button" className="editor-gcal-btn" onClick={handleConvert}>
              一鍵轉為行程
            </button>
            <button type="submit" className="editor-submit-btn" disabled={saving}>
              {saving ? "儲存中…" : "儲存記事"}
            </button>
          </div>
        </form>
      </div>

      {/* 圖片燈箱預覽 */}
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
        open={discardOpen}
        title="放棄未儲存的記事？"
        description="離開後，剛才編輯的內容與圖片不會保留。"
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
