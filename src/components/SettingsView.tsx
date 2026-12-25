import { useEffect, useState } from 'react';
import { Cloud, CloudOff, Download, LogOut, RefreshCw, Upload } from 'lucide-react';
import type { EffectiveCard, MigrationMetaRecord, UserSettings } from '../types/vocab';

interface SettingsViewProps {
  cards: EffectiveCard[];
  settings: UserSettings;
  isPersisted: boolean;
  migrationMeta: MigrationMetaRecord | null;
  user: { id: string; email: string; name: string; image?: string | null } | null;
  lastSyncedAt: number | null;
  isSyncing: boolean;
  syncError: string | null;
  cloudConfigured: boolean | null;
  isToppingUpOxford: boolean;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportFile: (file: File) => void;
  onRestoreGrade11: () => Promise<void>;
  onSyncOxford3000: () => Promise<void>;
  onOpenAuth: () => void;
  onSyncNow: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatSyncTime(ts: number | null): string {
  if (!ts) return 'Chưa đồng bộ';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit'
    });
  } catch {
    return new Date(ts).toISOString();
  }
}

export function SettingsView({
  cards,
  settings,
  isPersisted,
  migrationMeta,
  user,
  lastSyncedAt,
  isSyncing,
  syncError,
  cloudConfigured,
  isToppingUpOxford,
  onUpdateSettings,
  onExportBackup,
  onImportFile,
  onRestoreGrade11,
  onSyncOxford3000,
  onOpenAuth,
  onSyncNow,
  onSignOut
}: SettingsViewProps) {
  const now = Date.now();
  const total = cards.length;
  const mastered = cards.filter((c) => !c.isNew && c.interval >= 14).length;
  const due = cards.filter((c) => c.isNew || c.nextReview <= now).length;
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.image]);

  return (
    <section className="flex-1 overflow-y-auto p-4 space-y-4 pb-8">
      {/* Cloud Account & Sync Card */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {user ? (
              <Cloud className="w-4 h-4 text-sky-500" />
            ) : (
              <CloudOff className="w-4 h-4 text-slate-400" />
            )}
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Tài khoản & Đồng bộ Cloud (Neon)
            </h2>
          </div>
          {cloudConfigured === false && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              Chưa cấu hình DB
            </span>
          )}
        </div>

        {user ? (
          <div className="space-y-3">
            <div className="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/50 text-xs flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-indigo-600 text-white font-extrabold text-sm flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                {user.image && !avatarFailed ? (
                  <img
                    src={user.image}
                    alt={user.name || user.email}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (user.name || user.email).charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-bold text-slate-900 dark:text-white truncate">{user.name}</div>
                <div className="text-slate-600 dark:text-slate-300 truncate">{user.email}</div>
                <div className="text-slate-500 dark:text-slate-400">
                  Lần đồng bộ gần nhất: <strong className="text-slate-700 dark:text-slate-200">{formatSyncTime(lastSyncedAt)}</strong>
                </div>
                {syncError && (
                  <div className="text-rose-600 dark:text-rose-400 font-medium pt-0.5">{syncError}</div>
                )}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={isSyncing}
                onClick={onSyncNow}
                className="flex-1 py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}</span>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="py-2.5 px-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Đăng xuất</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Đăng xuất không xóa dữ liệu đang lưu trên thiết bị này.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Không bắt buộc đăng nhập để học. Khi đăng nhập, toàn bộ <strong>chuỗi ngày (streak)</strong>, tiến trình ôn tập và từ tự thêm trên máy này sẽ được <strong>tự động sao lưu & gộp lên Cloud</strong>.
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
            >
              <Cloud className="w-4 h-4" />
              <span>Đăng nhập / Tạo tài khoản đồng bộ</span>
            </button>
          </div>
        )}
      </div>

      {/* Stats Overview */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm">
        <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-3">
          Thống kê học tập cá nhân
        </h2>
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-100 dark:border-slate-800">
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white">{total}</div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
              Tổng số từ
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
            <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {mastered}
            </div>
            <div className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
              Đã thuộc vững
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40">
            <div className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400">{due}</div>
            <div className="text-[11px] font-medium text-indigo-700/80 dark:text-indigo-300/80 mt-0.5">
              Đến hạn ôn
            </div>
          </div>
        </div>

        <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between text-xs gap-2">
          <span className="text-slate-500 dark:text-slate-400">Bộ nhớ thiết bị:</span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-right">
            {isPersisted ? 'IndexedDB v2 • Đã khóa bền vững' : 'IndexedDB v2 • Tự động lưu'}
          </span>
        </div>

        {migrationMeta && migrationMeta.source !== 'fresh' && (
          <div className="mt-2 text-[11px] text-slate-400">
            Đã bảo toàn dữ liệu từ v1 ({migrationMeta.source}): {migrationMeta.migratedProgressCount} thẻ đang học,{' '}
            {migrationMeta.migratedCustomCount} từ tùy chỉnh.
          </div>
        )}
      </div>

      {/* Backup & Restore Card */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Sao lưu & Khôi phục trên điện thoại
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
            Dữ liệu tự động lưu mỗi lần chạm. Hỗ trợ khôi phục cả file sao lưu <strong>v1 cũ</strong> lẫn <strong>v2 mới</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={onExportBackup}
          className="w-full py-3.5 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 transition active:scale-[0.98]"
        >
          <Upload className="w-4 h-4" />
          <span>Sao lưu dữ liệu (Export JSON v2)</span>
        </button>

        <div className="pt-1">
          <label className="w-full py-3.5 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition active:scale-[0.98]">
            <Download className="w-4 h-4" />
            <span>Khôi phục từ file (.json)</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>
        </div>

        <div className="pt-1 border-t border-slate-100 dark:border-slate-700/70 space-y-2">
          <button
            type="button"
            onClick={onRestoreGrade11}
            className="w-full py-3 px-4 rounded-2xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98]"
          >
            <span>📘</span>
            <span>Nạp / Bổ sung kho Tiếng Anh 11 Global Success (180 từ)</span>
          </button>
          <button
            type="button"
            disabled={isToppingUpOxford}
            onClick={onSyncOxford3000}
            className="w-full py-3 px-4 rounded-2xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 disabled:opacity-60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98]"
          >
            <span>{isToppingUpOxford ? '⏳' : '🌍'}</span>
            <span>
              {isToppingUpOxford
                ? 'Đang kiểm tra & bổ sung đủ 3000 từ...'
                : 'Nạp & đồng bộ đủ 3000 từ tiếng Anh thông dụng nhất'}
            </span>
          </button>
        </div>
      </div>

      {/* Study Preferences */}
      <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-3.5">
        <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Tùy chỉnh học tập</h2>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium">Giọng phát âm ưu tiên</div>
            <div className="text-xs text-slate-400">Anh - Mỹ (US) hoặc Anh - Anh (UK)</div>
          </div>
          <select
            value={settings.accent}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                accent: e.target.value === 'en-GB' ? 'en-GB' : 'en-US'
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="en-US">🇺🇸 Anh - Mỹ</option>
            <option value="en-GB">🇬🇧 Anh - Anh</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Tự động phát âm khi mở thẻ</div>
            <div className="text-xs text-slate-400">Đọc ngay từ tiếng Anh ở mặt trước</div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoPlay}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  autoPlay: e.target.checked
                })
              }
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600" />
          </label>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60">
          <div>
            <div className="text-sm font-medium">Số từ mới tối đa / ngày</div>
            <div className="text-xs text-slate-400">Giúp tránh quá tải khi ôn tập lâu dài</div>
          </div>
          <select
            value={String(settings.dailyNewLimit)}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                dailyNewLimit: Number(e.target.value) || 15
              })
            }
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold outline-none"
          >
            <option value="5">5 từ/ngày</option>
            <option value="10">10 từ/ngày</option>
            <option value="15">15 từ/ngày</option>
            <option value="25">25 từ/ngày</option>
            <option value="50">50 từ/ngày</option>
          </select>
        </div>
      </div>

      {/* PWA Install Guide */}
      <div className="bg-gradient-to-br from-indigo-50 to-violet-50 dark:from-indigo-950/40 dark:to-violet-950/30 rounded-3xl p-4 border border-indigo-200/70 dark:border-indigo-800/50 space-y-2.5">
        <div className="flex items-center gap-2">
          <span className="text-lg">📱</span>
          <h2 className="text-sm font-bold text-indigo-950 dark:text-indigo-200">
            Cài ra màn hình chính như App gốc
          </h2>
        </div>
        <div className="text-xs text-indigo-900/80 dark:text-indigo-200/80 space-y-2 leading-relaxed">
          <p>
            <strong>iPhone (Safari):</strong> Bấm nút <strong>Chia sẻ (Share)</strong> ở thanh dưới cùng → kéo xuống chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.
          </p>
          <p>
            <strong>Android (Chrome):</strong> Bấm biểu tượng <strong>3 chấm (⋮)</strong> ở góc trên phải → chọn <strong>Thêm vào màn hình chính / Cài đặt ứng dụng</strong>.
          </p>
          <p className="text-[11px] opacity-80">
            * Mở từ màn hình chính giúp khóa dữ liệu chống dọn cache và hiển thị toàn màn hình không vướng thanh địa chỉ.
          </p>
        </div>
      </div>
    </section>
  );
}
