import type { ParsedBackup } from '../domain/backup';

interface ImportChoiceModalProps {
  backup: ParsedBackup | null;
  onConfirm: (mode: 'merge' | 'overwrite') => void;
  onCancel: () => void;
}

export function ImportChoiceModal({ backup, onConfirm, onCancel }: ImportChoiceModalProps) {
  if (!backup) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
        <h3 className="text-base font-extrabold">Khôi phục dữ liệu từ file</h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Tìm thấy <strong>{backup.totalWordCount}</strong> từ vựng (định dạng sao lưu{' '}
          <strong>v{backup.version}</strong>
          {backup.progress.length > 0 ? `, gồm ${backup.progress.length} thẻ có tiến trình ôn tập` : ''}
          {backup.customDecks.length > 0
            ? `, ${backup.customDecks.filter((d) => !d.isDeleted).length} bộ từ tùy chỉnh`
            : ''}
          ). Bạn muốn khôi phục theo cách nào?
        </p>
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onConfirm('merge')}
            className="w-full py-3 px-4 rounded-2xl bg-indigo-600 text-white font-bold text-sm text-left flex items-center justify-between"
          >
            <div>
              <div>Gộp thông minh (Khuyên dùng)</div>
              <div className="text-[11px] font-normal opacity-85">
                Giữ nguyên tiến trình hiện tại, gộp thêm từ mới và tiến trình mới hơn
              </div>
            </div>
            <span>→</span>
          </button>
          <button
            type="button"
            onClick={() => onConfirm('overwrite')}
            className="w-full py-3 px-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-bold text-sm text-left flex items-center justify-between"
          >
            <div>
              <div>Ghi đè toàn bộ</div>
              <div className="text-[11px] font-normal opacity-85">
                Thay thế hoàn toàn dữ liệu hiện tại bằng file backup
              </div>
            </div>
            <span>→</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2.5 rounded-xl text-xs font-semibold text-slate-500"
          >
            Hủy bỏ
          </button>
        </div>
      </div>
    </div>
  );
}
