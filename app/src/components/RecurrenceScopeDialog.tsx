// 循環行程修改／刪除範圍選擇對話框（僅這一天／這一天及之後／全部循環）

export type RecurrenceScope = "single" | "future" | "all";

interface RecurrenceScopeDialogProps {
  open: boolean;
  mode: "edit" | "delete";
  eventTitle: string;
  occurrenceDate: string;
  onSelect: (scope: RecurrenceScope) => void;
  onCancel: () => void;
}

export function RecurrenceScopeDialog({
  open,
  mode,
  eventTitle,
  occurrenceDate,
  onSelect,
  onCancel,
}: RecurrenceScopeDialogProps) {
  if (!open) return null;

  const isDelete = mode === "delete";
  const heading = isDelete ? "要刪除哪個範圍的循環行程？" : "要套用到哪個範圍的循環行程？";
  const displayDate = occurrenceDate.replace(/-/g, "/");

  return (
    <div
      className="confirm-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-label={heading}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="confirm-card">
        <h3 className="confirm-title">{heading}</h3>
        <p className="confirm-desc">
          「{eventTitle}」（{displayDate}）是循環行程，請選擇操作範圍：
        </p>
        <div className="scope-btn-stack">
          <button
            type="button"
            className={`scope-btn${isDelete ? " is-danger" : ""}`}
            onClick={() => onSelect("single")}
          >
            <strong>僅這一天（{displayDate}）</strong>
            <span>{isDelete ? "只略過當天，其餘日期照常" : "只修改這一天，保留原本循環"}</span>
          </button>
          <button
            type="button"
            className={`scope-btn${isDelete ? " is-danger" : ""}`}
            onClick={() => onSelect("future")}
          >
            <strong>這一天及之後所有循環</strong>
            <span>{isDelete ? "保留過去紀錄，停止之後重複" : "拆分為新的循環系列"}</span>
          </button>
          <button
            type="button"
            className={`scope-btn${isDelete ? " is-danger" : ""}`}
            onClick={() => onSelect("all")}
          >
            <strong>全部循環</strong>
            <span>{isDelete ? "完整刪除這組循環行程" : "同步更新整組循環的所有日期"}</span>
          </button>
        </div>
        <button type="button" className="confirm-btn scope-cancel-btn" onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}
