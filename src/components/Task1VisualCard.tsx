import { TASK1_FOCUS_META, type Task1Focus, type Task1Visual } from '../domain/writingTask2';

interface Task1VisualCardProps {
  visual: Task1Visual;
  focus: Task1Focus;
}

function formatVal(val: number, unit: string): string {
  if (unit === '$') return `$${val}`;
  if (unit === '%') return `${val}%`;
  if (unit === '00s') return (val * 100).toLocaleString('en-US');
  return `${val}${unit}`;
}

export function Task1VisualCard({ visual, focus }: Task1VisualCardProps) {
  const hasSecondary = visual.points.some((p) => typeof p.secondaryValue === 'number');
  const maxVal = Math.max(
    1,
    ...visual.points.flatMap((p) =>
      typeof p.secondaryValue === 'number' ? [p.value, p.secondaryValue] : [p.value]
    )
  );

  return (
    <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 leading-snug">
            {visual.title}
          </div>
          {hasSecondary && visual.seriesLabels && (
            <div className="mt-1 flex items-center gap-3 text-[10px] font-bold text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
                {visual.seriesLabels[0]}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-indigo-500" aria-hidden="true" />
                {visual.seriesLabels[1]}
              </span>
            </div>
          )}
        </div>
        <span className="shrink-0 px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300">
          {TASK1_FOCUS_META[focus].label}
        </span>
      </div>

      {visual.type === 'line' && (
        <MiniLineChart visual={visual} maxVal={maxVal} hasSecondary={hasSecondary} />
      )}

      {visual.type === 'bar' && (
        <MiniBarChart visual={visual} maxVal={maxVal} hasSecondary={hasSecondary} />
      )}

      {visual.type === 'table' && (
        <MiniDataTable visual={visual} hasSecondary={hasSecondary} />
      )}
    </div>
  );
}

function MiniLineChart({
  visual,
  maxVal,
  hasSecondary
}: {
  visual: Task1Visual;
  maxVal: number;
  hasSecondary: boolean;
}) {
  const width = 320;
  const height = 128;
  const padX = 28;
  const padTop = 20;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const yCeiling = maxVal * 1.15;

  const getX = (idx: number) =>
    visual.points.length <= 1
      ? width / 2
      : padX + (idx / (visual.points.length - 1)) * innerW;

  const getY = (val: number) => padTop + innerH - (val / yCeiling) * innerH;

  const primaryCoords = visual.points.map((p, i) => ({ x: getX(i), y: getY(p.value), v: p.value }));
  const secondaryCoords = hasSecondary
    ? visual.points.map((p, i) => ({
        x: getX(i),
        y: getY(p.secondaryValue ?? 0),
        v: p.secondaryValue ?? 0
      }))
    : [];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto block"
      role="img"
      aria-label={visual.title}
    >
      {[0, 0.5, 1].map((ratio) => {
        const y = padTop + innerH * ratio;
        return (
          <line
            key={ratio}
            x1={padX}
            y1={y}
            x2={width - padX}
            y2={y}
            className="stroke-slate-200 dark:stroke-slate-700"
            strokeWidth={1}
            strokeDasharray={ratio === 1 ? undefined : '3 3'}
          />
        );
      })}

      <polyline
        fill="none"
        className="stroke-amber-500"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={primaryCoords.map((pt) => `${pt.x},${pt.y}`).join(' ')}
      />

      {hasSecondary && (
        <polyline
          fill="none"
          className="stroke-indigo-500"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={secondaryCoords.map((pt) => `${pt.x},${pt.y}`).join(' ')}
        />
      )}

      {primaryCoords.map((pt, i) => {
        const sec = secondaryCoords[i];
        const primaryAbove = !sec || pt.y <= sec.y;
        return (
          <g key={visual.points[i].label}>
            <circle cx={pt.x} cy={pt.y} r={4} className="fill-amber-500 stroke-white dark:stroke-slate-900" strokeWidth={1.5} />
            <text
              x={pt.x}
              y={primaryAbove ? pt.y - 8 : pt.y + 13}
              textAnchor="middle"
              className="fill-amber-700 dark:fill-amber-300 text-[9.5px] font-bold"
            >
              {formatVal(pt.v, visual.unit)}
            </text>
            {sec && (
              <>
                <circle cx={sec.x} cy={sec.y} r={4} className="fill-indigo-500 stroke-white dark:stroke-slate-900" strokeWidth={1.5} />
                <text
                  x={sec.x}
                  y={primaryAbove ? sec.y + 13 : sec.y - 8}
                  textAnchor="middle"
                  className="fill-indigo-700 dark:fill-indigo-300 text-[9.5px] font-bold"
                >
                  {formatVal(sec.v, visual.unit)}
                </text>
              </>
            )}
            <text
              x={pt.x}
              y={height - 6}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-semibold"
            >
              {visual.points[i].label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function MiniBarChart({
  visual,
  maxVal,
  hasSecondary
}: {
  visual: Task1Visual;
  maxVal: number;
  hasSecondary: boolean;
}) {
  return (
    <div className="space-y-2">
      {visual.points.map((point) => {
        const w1 = Math.max(4, Math.round((point.value / maxVal) * 100));
        const w2 =
          typeof point.secondaryValue === 'number'
            ? Math.max(4, Math.round((point.secondaryValue / maxVal) * 100))
            : 0;
        return (
          <div key={point.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                {point.label}
              </span>
              <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                <span className="text-amber-700 dark:text-amber-300">
                  {formatVal(point.value, visual.unit)}
                </span>
                {hasSecondary && typeof point.secondaryValue === 'number' && (
                  <>
                    <span className="text-slate-400 mx-1">/</span>
                    <span className="text-indigo-700 dark:text-indigo-300">
                      {formatVal(point.secondaryValue, visual.unit)}
                    </span>
                  </>
                )}
              </span>
            </div>
            <div className="space-y-1">
              <div className="w-full h-2.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-500 transition-all"
                  style={{ width: `${w1}%` }}
                />
              </div>
              {hasSecondary && typeof point.secondaryValue === 'number' && (
                <div className="w-full h-2.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all"
                    style={{ width: `${w2}%` }}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MiniDataTable({
  visual,
  hasSecondary
}: {
  visual: Task1Visual;
  hasSecondary: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-800/80">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-slate-200/80 dark:border-slate-700/80 text-slate-500 dark:text-slate-400">
            <th className="py-1.5 px-2.5 text-left font-bold">Mục</th>
            <th className="py-1.5 px-2.5 text-right font-bold text-amber-700 dark:text-amber-300">
              {visual.seriesLabels?.[0] ?? `Giá trị (${visual.unit})`}
            </th>
            {hasSecondary && (
              <th className="py-1.5 px-2.5 text-right font-bold text-indigo-700 dark:text-indigo-300">
                {visual.seriesLabels?.[1] ?? 'So sánh'}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {visual.points.map((point) => (
            <tr
              key={point.label}
              className="border-b last:border-b-0 border-slate-100 dark:border-slate-700/50"
            >
              <td className="py-1.5 px-2.5 font-semibold text-slate-700 dark:text-slate-200">
                {point.label}
              </td>
              <td className="py-1.5 px-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                {formatVal(point.value, visual.unit)}
              </td>
              {hasSecondary && (
                <td className="py-1.5 px-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                  {typeof point.secondaryValue === 'number'
                    ? formatVal(point.secondaryValue, visual.unit)
                    : '—'}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
