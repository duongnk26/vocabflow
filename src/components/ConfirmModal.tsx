export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
}

interface ConfirmModalProps {
  state: ConfirmState | null;
  onCancel: () => void;
}

export function ConfirmModal({ state, onCancel }: ConfirmModalProps) {
  if (!state) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-[360px] bg-white dark:bg-slate-900 rounded-3xl p-5 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
        <h3 className="text-base font-extrabold">{state.title}</h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{state.message}</p>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-semibold text-xs"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={async () => {
              const fn = state.onConfirm;
              onCancel();
              await fn();
            }}
            className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white font-bold text-xs"
          >
            {state.confirmLabel || 'Đồng ý'}
          </button>
        </div>
      </div>
    </div>
  );
}
