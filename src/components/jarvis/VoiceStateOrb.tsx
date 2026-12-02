import { Bot, Loader2, Mic, Volume2 } from 'lucide-react';
import type { JarvisVoiceState } from '../../types/factory';

interface VoiceStateOrbProps {
  state: JarvisVoiceState;
  compact?: boolean;
}

const STATE_META: Record<
  JarvisVoiceState,
  {
    label: string;
    ringClass: string;
    coreClass: string;
    badgeClass: string;
  }
> = {
  idle: {
    label: 'Standby · Ready',
    ringClass: 'border-slate-700/80 bg-slate-900/60',
    coreClass: 'border-cyan-500/40 bg-[#0A1525] text-cyan-400',
    badgeClass: 'border-slate-700 bg-slate-900 text-slate-300',
  },
  listening: {
    label: 'Listening · Acoustic Capture',
    ringClass: 'border-rose-500/60 bg-rose-500/10',
    coreClass: 'border-rose-400 bg-rose-500/20 text-rose-300 shadow-[0_0_24px_rgba(244,63,94,0.35)]',
    badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  thinking: {
    label: 'Thinking · Querying Telemetry',
    ringClass: 'border-amber-400/60 bg-amber-500/10',
    coreClass: 'border-amber-400 bg-amber-500/20 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.3)]',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  speaking: {
    label: 'Speaking · Voice Synthesis',
    ringClass: 'border-emerald-400/60 bg-emerald-500/10',
    coreClass: 'border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-[0_0_24px_rgba(16,185,129,0.35)]',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
};

export function VoiceStateOrb({ state, compact = false }: VoiceStateOrbProps) {
  const meta = STATE_META[state];

  if (compact) {
    return (
      <div className="inline-flex items-center gap-2">
        <span
          className={`relative flex h-7 w-7 items-center justify-center rounded-full border ${meta.coreClass}`}
          aria-hidden="true"
        >
          {state === 'listening' && (
            <span className="absolute inset-0 animate-ping rounded-full bg-rose-500/30" />
          )}
          {state === 'thinking' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : state === 'speaking' ? (
            <Volume2 className="h-3.5 w-3.5 animate-pulse" />
          ) : state === 'listening' ? (
            <Mic className="h-3.5 w-3.5" />
          ) : (
            <Bot className="h-3.5 w-3.5" />
          )}
        </span>
        <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}>
          {meta.label}
        </span>
      </div>
    );
  }

  return (
    <div
      data-testid="jarvis-voice-orb"
      data-voice-state={state}
      className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#070B12] px-4 py-5"
    >
      <div className="relative flex h-28 w-28 items-center justify-center">
        {/* Outer reactive ring */}
        <div
          className={`absolute inset-0 rounded-full border transition-all duration-300 ${meta.ringClass} ${
            state === 'listening'
              ? 'animate-ping opacity-50'
              : state === 'thinking'
                ? 'animate-spin border-dashed border-amber-400/70'
                : state === 'speaking'
                  ? 'animate-pulse'
                  : ''
          }`}
        />
        {/* Middle telemetry ring */}
        <div
          className={`absolute inset-2.5 rounded-full border border-dashed transition-colors ${
            state === 'listening'
              ? 'border-rose-400/50 animate-spin'
              : state === 'thinking'
                ? 'border-amber-300/60'
                : state === 'speaking'
                  ? 'border-emerald-400/60'
                  : 'border-cyan-500/25'
          }`}
        />

        {/* Core icon */}
        <div
          className={`relative z-10 flex h-16 w-16 items-center justify-center rounded-full border transition-all duration-300 ${meta.coreClass}`}
        >
          {state === 'thinking' ? (
            <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
          ) : state === 'speaking' ? (
            <Volume2 className="h-7 w-7 animate-pulse" aria-hidden="true" />
          ) : state === 'listening' ? (
            <Mic className="h-7 w-7 animate-pulse" aria-hidden="true" />
          ) : (
            <Bot className="h-7 w-7" aria-hidden="true" />
          )}
        </div>
      </div>

      {/* Equalizer bars during active listening or speaking */}
      <div className="mt-3 flex h-5 items-end gap-1" aria-hidden="true">
        {[12, 20, 16, 22, 14, 18, 11].map((heightPx, idx) => (
          <span
            key={idx}
            style={{
              height:
                state === 'idle'
                  ? '4px'
                  : state === 'thinking'
                    ? `${6 + (idx % 3) * 4}px`
                    : `${heightPx}px`,
              animationDelay: `${idx * 90}ms`,
            }}
            className={`w-1 rounded-full transition-all duration-200 ${
              state === 'listening'
                ? 'animate-pulse bg-rose-400'
                : state === 'speaking'
                  ? 'animate-bounce bg-emerald-400'
                  : state === 'thinking'
                    ? 'animate-pulse bg-amber-400'
                    : 'bg-slate-700'
            }`}
          />
        ))}
      </div>

      <span
        className={`mt-2.5 rounded-md border px-2.5 py-1 text-xs font-medium ${meta.badgeClass}`}
      >
        {meta.label}
      </span>
    </div>
  );
}
