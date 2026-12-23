import type { GuideModeId } from '../domain/types';

interface PoseGuidesOverlayProps {
  mode: GuideModeId;
}

export function PoseGuidesOverlay({ mode }: PoseGuidesOverlayProps) {
  if (mode === 'none') return null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 800 480"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {mode === 'center-line' && (
        <g stroke="rgba(239, 233, 222, 0.34)" strokeWidth="1" fill="none">
          <line x1="400" y1="16" x2="400" y2="464" strokeDasharray="4 6" />
          <line x1="16" y1="240" x2="784" y2="240" strokeDasharray="4 6" strokeOpacity="0.45" />
          <circle cx="400" cy="240" r="14" strokeOpacity="0.55" />
        </g>
      )}

      {mode === 'eye-level' && (
        <g stroke="rgba(239, 233, 222, 0.38)" strokeWidth="1" fill="none">
          {/* Eye-level horizontal line across both rooms */}
          <line x1="24" y1="164" x2="776" y2="164" strokeDasharray="6 6" />
          {/* Shoulder baseline */}
          <line x1="24" y1="308" x2="776" y2="308" strokeDasharray="3 6" strokeOpacity="0.55" />
          {/* Left & right center vertical markers for head centering */}
          <line x1="200" y1="84" x2="200" y2="204" strokeOpacity="0.45" />
          <line x1="600" y1="84" x2="600" y2="204" strokeOpacity="0.45" />
        </g>
      )}

      {mode === 'connect-hands' && (
        <g stroke="rgba(239, 233, 222, 0.42)" strokeWidth="1.25" fill="none">
          <line x1="400" y1="16" x2="400" y2="464" strokeDasharray="4 6" strokeOpacity="0.5" />
          {/* Left hand meeting arc */}
          <path d="M 352 292 C 374 274, 392 276, 400 296" />
          {/* Right hand meeting arc */}
          <path d="M 448 292 C 426 274, 408 276, 400 296" />
          {/* Meeting point cross */}
          <circle cx="400" cy="296" r="18" strokeDasharray="3 4" />
          <circle cx="400" cy="296" r="3" fill="rgba(217, 119, 69, 0.85)" stroke="none" />
        </g>
      )}
    </svg>
  );
}
