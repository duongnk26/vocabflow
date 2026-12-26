import { useId } from 'react';
import {
  HEAD_CHIN_SHADE,
  HEAD_LEFT_EAR,
  HEAD_LEFT_EAR_TIP,
  HEAD_OUTLINE,
  HEAD_RIGHT_EAR,
  HEAD_RIGHT_EAR_TIP,
  KIWI_HEAD_VIEWBOX,
  type KiwiCoreExpression,
} from '../brand/kiwiBrand';

export interface KiwiMascotProps {
  /** Rendered width/height in px (controls responsive detail level) */
  size?: number;
  /** Expression variant */
  expression?: KiwiCoreExpression;
  /** Show rounded glasses accessory (auto-hidden below 24px or in calm mode) */
  showGlasses?: boolean;
  /** Show mini flashcard + paw accessory (auto-hidden below 64px or in calm mode) */
  showFlashcard?: boolean;
  /** Show solid primary backdrop (for app icon / avatar tiles) */
  backdrop?: boolean;
  /** Sticker-style white outer halo */
  sticker?: boolean;
  /** Enable subtle breathing animation (never applied in calm mode) */
  animated?: boolean;
  className?: string;
  'aria-label'?: string;
}

const FLASHCARD_PATH =
  'M 88 86 L 112 80 C 115 79.3, 117.5 81, 118.2 84 L 122 100 C 122.7 103, 121 105.5, 118 106.2 L 94 112.2 C 91 112.9, 88.5 111.2, 87.8 108.2 L 84 92.2 C 83.3 89.2, 85 86.7, 88 86 Z';
const PAW_PATH =
  'M 80 94 C 80 88.5, 84.5 85.5, 89 86.5 C 93.5 87.5, 95 92, 93.5 96.5 C 92 100.5, 86.5 102, 82.5 99.5 C 80.8 98.4, 80 96.2, 80 94 Z';

export function KiwiMascot({
  size = 48,
  expression = 'default',
  showGlasses = true,
  showFlashcard = false,
  backdrop = false,
  sticker = false,
  animated = false,
  className = '',
  'aria-label': ariaLabel = 'KiwiVocab mascot',
}: KiwiMascotProps) {
  const uid = useId().replace(/:/g, '');
  const isCalm = expression === 'calm';
  const effectiveSize = isCalm ? Math.min(size, 32) : size;
  const isMicro = effectiveSize < 24;
  const isFullDetail = effectiveSize >= 64;

  const renderGlasses = showGlasses && !isMicro && !isCalm;
  const renderFlashcard = showFlashcard && isFullDetail && !isCalm;
  const renderAmbient = isFullDetail && !isCalm;
  const shouldAnimate = animated && !isCalm;

  const leftEarClipId = `${uid}-left-ear`;
  const rightEarClipId = `${uid}-right-ear`;
  const headClipId = `${uid}-head`;

  return (
    <svg
      width={effectiveSize}
      height={effectiveSize}
      viewBox={KIWI_HEAD_VIEWBOX}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={ariaLabel}
      data-mascot-sticker={sticker ? 'true' : undefined}
      className={`kiwi-mascot-tokens ${shouldAnimate ? 'kiwi-mascot-animated' : ''} ${className}`.trim()}
    >
      <defs>
        <clipPath id={leftEarClipId}>
          <path d={HEAD_LEFT_EAR} />
        </clipPath>
        <clipPath id={rightEarClipId}>
          <path d={HEAD_RIGHT_EAR} />
        </clipPath>
        <clipPath id={headClipId}>
          <path d={HEAD_OUTLINE} />
        </clipPath>
      </defs>

      {/* Layer 1: Backdrop */}
      {backdrop && (
        <rect x="0" y="0" width="128" height="128" rx="28" fill="var(--kiwi-primary)" />
      )}

      {/* Layer 2: Halo (union of ears + head + optional handheld prop & paw) */}
      <g
        stroke="var(--kiwi-halo)"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        <path d={HEAD_LEFT_EAR} />
        <path d={HEAD_RIGHT_EAR} />
        <path d={HEAD_OUTLINE} />
        {renderFlashcard && (
          <>
            <path d={FLASHCARD_PATH} />
            <path d={PAW_PATH} />
          </>
        )}
      </g>

      {/* Layer 3: Base (Two-tone lop ears + spotless white head + chin shade + blush) */}
      <g>
        {/* Left Ear */}
        <path d={HEAD_LEFT_EAR} fill="var(--kiwi-ear-top)" />
        <path d={HEAD_LEFT_EAR_TIP} fill="var(--kiwi-ear-tip)" clipPath={`url(#${leftEarClipId})`} />
        <path
          d={HEAD_LEFT_EAR}
          stroke="var(--kiwi-ink)"
          strokeWidth={isMicro ? '4.8' : '3.6'}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Right Ear */}
        <path d={HEAD_RIGHT_EAR} fill="var(--kiwi-ear-top)" />
        <path d={HEAD_RIGHT_EAR_TIP} fill="var(--kiwi-ear-tip)" clipPath={`url(#${rightEarClipId})`} />
        <path
          d={HEAD_RIGHT_EAR}
          stroke="var(--kiwi-ink)"
          strokeWidth={isMicro ? '4.8' : '3.6'}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Head */}
        <path d={HEAD_OUTLINE} fill="var(--kiwi-fur)" />
        {!isMicro && (
          <path d={HEAD_CHIN_SHADE} fill="var(--kiwi-shade)" clipPath={`url(#${headClipId})`} />
        )}
        <path
          d={HEAD_OUTLINE}
          stroke="var(--kiwi-ink)"
          strokeWidth={isMicro ? '4.8' : '3.6'}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Blush */}
        {!isMicro && (
          <>
            <ellipse cx="42" cy="74" rx="6.2" ry="3.4" fill="var(--kiwi-blush)" opacity="0.58" />
            <ellipse cx="86" cy="74" rx="6.2" ry="3.4" fill="var(--kiwi-blush)" opacity="0.58" />
          </>
        )}
      </g>

      {/* Layer 4: Expression */}
      <g stroke="var(--kiwi-ink)" strokeLinecap="round" strokeLinejoin="round">
        {expression === 'default' && (
          <>
            <ellipse cx="49" cy="61" rx="3.4" ry="4.4" fill="var(--kiwi-ink)" stroke="none" />
            <ellipse cx="79" cy="61" rx="3.4" ry="4.4" fill="var(--kiwi-ink)" stroke="none" />
            {/* Tiny nose + gentle :3 mouth */}
            <path d="M 61.5 68.5 L 64 70.5 L 66.5 68.5" strokeWidth="3" fill="none" />
            <path d="M 59 74.5 Q 61.5 77, 64 74.5 Q 66.5 77, 69 74.5" strokeWidth="3" fill="none" />
          </>
        )}

        {expression === 'happy' && (
          <>
            <path d="M 44 62 Q 49 56, 54 62" strokeWidth="3.2" fill="none" />
            <path d="M 74 62 Q 79 56, 84 62" strokeWidth="3.2" fill="none" />
            <path d="M 61.5 68.5 L 64 70.5 L 66.5 68.5" strokeWidth="3" fill="none" />
            <path d="M 57.5 74 Q 64 80.5, 70.5 74" strokeWidth="3.1" fill="none" />
          </>
        )}

        {expression === 'thinking' && (
          <>
            <ellipse cx="51" cy="62" rx="3.2" ry="3.8" fill="var(--kiwi-ink)" stroke="none" />
            <ellipse cx="81" cy="62" rx="3.2" ry="3.8" fill="var(--kiwi-ink)" stroke="none" />
            <path d="M 44 57 L 54 57" strokeWidth="2.8" fill="none" />
            <path d="M 74 57 L 84 57" strokeWidth="2.8" fill="none" />
            <path d="M 61.5 68.5 L 64 70.5 L 66.5 68.5" strokeWidth="3" fill="none" />
            <path d="M 61 75.5 Q 64 74, 67 75.5" strokeWidth="3" fill="none" />
          </>
        )}

        {expression === 'calm' && (
          <>
            <path d="M 44.5 61 Q 49 65.5, 53.5 61" strokeWidth="3.1" fill="none" />
            <path d="M 74.5 61 Q 79 65.5, 83.5 61" strokeWidth="3.1" fill="none" />
            <path d="M 61.5 68.5 L 64 70.5 L 66.5 68.5" strokeWidth="2.9" fill="none" />
            <path d="M 60 74.5 Q 64 77.2, 68 74.5" strokeWidth="2.9" fill="none" />
          </>
        )}
      </g>

      {/* Layer 5: Accessories */}
      {/* Forehead: Round glasses (KiwiVocab signature) */}
      {renderGlasses && (
        <g
          stroke="var(--kiwi-ink)"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          <circle cx="49" cy="61" r="10.2" fill="var(--kiwi-ear-top)" fillOpacity="0.18" />
          <circle cx="79" cy="61" r="10.2" fill="var(--kiwi-ear-top)" fillOpacity="0.18" />
          <path d="M 59.2 61 Q 64 59, 68.8 61" />
        </g>
      )}

      {/* Handheld: Mini flashcard + rounded paw */}
      {renderFlashcard && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d={FLASHCARD_PATH}
            fill="var(--kiwi-fur)"
            stroke="var(--kiwi-ink)"
            strokeWidth="3.4"
          />
          <path d="M 92 94 L 111 89.2" stroke="var(--kiwi-ear-tip)" strokeWidth="2.6" />
          <path d="M 94 101 L 106 98" stroke="var(--kiwi-ear-top)" strokeWidth="2.6" />
          <path
            d={PAW_PATH}
            fill="var(--kiwi-fur)"
            stroke="var(--kiwi-ink)"
            strokeWidth="3.4"
          />
        </g>
      )}

      {/* Ambient: Sparkle (happy) or thinking dots (thinking) */}
      {renderAmbient && expression === 'happy' && (
        <path
          d="M 109 12 Q 109 20, 117 20 Q 109 20, 109 28 Q 109 20, 101 20 Q 109 20, 109 12 Z"
          fill="var(--kiwi-accent)"
        />
      )}
      {renderAmbient && expression === 'thinking' && (
        <g fill="var(--kiwi-primary)">
          <circle cx="104" cy="24" r="2.8" />
          <circle cx="113" cy="17" r="4" />
        </g>
      )}
    </svg>
  );
}
