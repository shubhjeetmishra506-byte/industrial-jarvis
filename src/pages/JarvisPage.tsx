import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Cpu,
  Languages,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wrench,
  XCircle,
} from 'lucide-react';
import { VoiceStateOrb } from '../components/jarvis/VoiceStateOrb';
import { useFactory } from '../context/FactoryContext';
import { useJarvisSpeech } from '../hooks/useJarvisSpeech';
import type { JarvisVoiceState, UserRole } from '../types/factory';

const ENGLISH_COMMAND_SUGGESTIONS = [
  'Jarvis, show total machines.',
  'Jarvis, show healthy machines.',
  'Jarvis, show machines requiring attention.',
  'Jarvis, show critical alerts.',
  'Jarvis, analyze machine CNC-104.',
  'Jarvis, analyze machine M-104.',
  'Jarvis, show temperature history.',
  "Jarvis, summarize today's alerts.",
  'Jarvis, prepare a maintenance work order for CNC-104.',
];

const HINDI_COMMAND_SUGGESTIONS = [
  'Jarvis, कुल मशीनें दिखाओ।',
  'Jarvis, स्वस्थ मशीनें दिखाओ।',
  'Jarvis, गंभीर अलर्ट दिखाओ।',
  'Jarvis, CNC-104 का विश्लेषण करो।',
  'Jarvis, आज के अलर्ट का सारांश दो।',
  'Jarvis, CNC-104 के लिए मेंटेनेंस वर्क ऑर्डर तैयार करो।',
];

export function JarvisPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    machines,
    activeRole,
    setActiveRole,
    jarvisMessages,
    jarvisLanguage,
    setJarvisLanguage,
    voiceOutputEnabled,
    setVoiceOutputEnabled,
    isJarvisSending,
    sendJarvisCommand,
    confirmJarvisWorkOrderDraft,
    discardJarvisWorkOrderDraft,
    clearJarvisHistory,
  } = useFactory();

  const {
    speechRecognitionSupported,
    speechSynthesisSupported,
    isListening,
    isSpeaking,
    interimTranscript,
    speechError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    clearSpeechError,
  } = useJarvisSpeech();

  const [focusMachineId, setFocusMachineId] = useState<string>(
    searchParams.get('machine') ?? 'ALL'
  );
  const [input, setInput] = useState('');
  const [autoNavigate, setAutoNavigate] = useState(true);
  const [geminiReady, setGeminiReady] = useState<boolean | null>(null);
  const [draftActionNotice, setDraftActionNotice] = useState<string | null>(null);

  const chatFeedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data: { geminiConfigured?: boolean }) => {
        setGeminiReady(Boolean(data.geminiConfigured));
      })
      .catch(() => {
        setGeminiReady(false);
      });
  }, []);

  useEffect(() => {
    const el = chatFeedRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [jarvisMessages, isJarvisSending]);

  const voiceState: JarvisVoiceState = isListening
    ? 'listening'
    : isJarvisSending
      ? 'thinking'
      : isSpeaking
        ? 'speaking'
        : 'idle';

  const handleDispatchCommand = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || isJarvisSending) return;

    setInput('');
    clearSpeechError();
    setDraftActionNotice(null);

    const result = await sendJarvisCommand(trimmed, jarvisLanguage, focusMachineId);
    if (result) {
      if (voiceOutputEnabled && speechSynthesisSupported) {
        speak(result.replyText, result.language);
      }
      if (autoNavigate && result.navigationTarget) {
        navigate(result.navigationTarget);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleDispatchCommand(input);
  };

  const toggleVoiceCapture = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening(jarvisLanguage, (transcript) => {
        void handleDispatchCommand(transcript);
      });
    }
  };

  const suggestions =
    jarvisLanguage === 'hi-IN'
      ? HINDI_COMMAND_SUGGESTIONS
      : ENGLISH_COMMAND_SUGGESTIONS;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
      {/* Left Voice Core, Language Controls & Command Suggestions */}
      <aside className="order-2 space-y-4 lg:order-1 lg:col-span-4">
        <div className="rounded-xl border border-slate-800 bg-[#0E141F] p-4">
          <VoiceStateOrb state={voiceState} />

          {/* Language & Audio Controls */}
          <div className="mt-4 space-y-3">
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <Languages className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                <span>Voice &amp; Reply Language</span>
              </div>
              <div
                role="group"
                aria-label="Select JARVIS language"
                className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-800 bg-[#070B12] p-1"
              >
                <button
                  type="button"
                  onClick={() => setJarvisLanguage('en-US')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    jarvisLanguage === 'en-US'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  English (en-US)
                </button>
                <button
                  type="button"
                  onClick={() => setJarvisLanguage('hi-IN')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    jarvisLanguage === 'hi-IN'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  हिन्दी (hi-IN)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (isSpeaking) stopSpeaking();
                  setVoiceOutputEnabled(!voiceOutputEnabled);
                }}
                aria-pressed={voiceOutputEnabled}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
              >
                {voiceOutputEnabled ? (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Voice TTS: On</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <span>Voice TTS: Off</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setAutoNavigate((prev) => !prev)}
                aria-pressed={autoNavigate}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/40"
              >
                <Compass
                  className={`h-3.5 w-3.5 ${autoNavigate ? 'text-cyan-400' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
                <span>{autoNavigate ? 'Auto-Nav: On' : 'Auto-Nav: Off'}</span>
              </button>
            </div>

            {isSpeaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
              >
                Stop Speaking Output
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="jarvis-machine-focus"
                  className="block text-[11px] font-medium text-slate-400"
                >
                  Asset Scope
                </label>
                <select
                  id="jarvis-machine-focus"
                  value={focusMachineId}
                  onChange={(e) => setFocusMachineId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#070B12] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="ALL">All ({machines.length})</option>
                  {machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="jarvis-active-role"
                  className="block text-[11px] font-medium text-slate-400"
                >
                  Operator Role
                </label>
                <select
                  id="jarvis-active-role"
                  value={activeRole}
                  onChange={(e) => setActiveRole(e.target.value as UserRole)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#070B12] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="supervisor">supervisor</option>
                  <option value="admin">admin</option>
                  <option value="engineer">engineer</option>
                  <option value="operator">operator</option>
                  <option value="viewer">viewer</option>
                </select>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#070B12] p-2.5 text-xs">
              <div className="font-medium text-slate-300">Server AI &amp; Telemetry Link</div>
              {geminiReady === null ? (
                <p className="mt-0.5 text-slate-400">Checking server health...</p>
              ) : geminiReady ? (
                <p className="mt-0.5 text-emerald-400">
                  Connected: Grounded Backend Telemetry + Server-side Gemini API.
                </p>
              ) : (
                <p className="mt-0.5 text-cyan-300">
                  Grounded Backend Telemetry Active (Gemini key optional via server secrets).
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Command Suggestions */}
        <div className="rounded-xl border border-slate-800 bg-[#0E141F] p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-200">
              {jarvisLanguage === 'hi-IN'
                ? 'सुझाए गए वॉयस / चैट कमांड'
                : 'Voice & Command Suggestions'}
            </h2>
            <span className="font-mono text-[11px] text-slate-500">
              {jarvisLanguage === 'hi-IN' ? 'HI' : 'EN'}
            </span>
          </div>
          <div className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto pr-1">
            {suggestions.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => void handleDispatchCommand(prompt)}
                disabled={isJarvisSending}
                className="w-full rounded-lg border border-slate-800 bg-[#070B12] px-3 py-2 text-left text-xs text-slate-300 transition-colors hover:border-cyan-500/40 hover:text-slate-100 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Right Chat Console & Work Order Draft Workflow */}
      <section className="order-1 flex h-[560px] flex-col rounded-xl border border-slate-800 bg-[#0E141F] lg:sticky lg:top-20 lg:order-2 lg:col-span-8 lg:h-[calc(100vh-7.5rem)]">
        {/* Console Header & Safety Policy Banner */}
        <div className="border-b border-slate-800 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-cyan-400" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-100">
                Industrial JARVIS Multimodal Console
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <span className="rounded-md border border-slate-700 bg-[#070B12] px-2.5 py-1 font-mono text-[11px] text-slate-300">
                Role: {activeRole}
              </span>
              <button
                type="button"
                onClick={() => void clearJarvisHistory()}
                aria-label="Clear conversation history"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#070B12] px-2.5 py-1 text-xs text-slate-300 hover:border-slate-500 hover:text-slate-100"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Clear History</span>
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-[#070B12] px-3 py-2 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            <span>
              Guardrails enforced: Read-only grounded DB telemetry · No arbitrary SQL · No physical machine actuation · Work orders require preview confirmation &amp; authorized Supervisor/Admin approval.
            </span>
          </div>
        </div>

        {/* Speech Support / Error Notices */}
        {(!speechRecognitionSupported || speechError) && (
          <div className="border-b border-slate-800 bg-amber-950/20 px-5 py-2.5 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>
                {speechError ??
                  'Web Speech API microphone recognition is unavailable in this browser context. Text command chat fallback is active below.'}
              </span>
            </div>
          </div>
        )}

        {draftActionNotice && (
          <div
            role="status"
            className="border-b border-slate-800 bg-emerald-950/25 px-5 py-2.5 text-xs text-emerald-200"
          >
            {draftActionNotice}
          </div>
        )}

        {/* Chat History Feed */}
        <div
          ref={chatFeedRef}
          data-testid="jarvis-chat-history"
          className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5"
        >
          {jarvisMessages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-2xl rounded-xl border px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                  msg.role === 'user'
                    ? 'border-cyan-500/30 bg-cyan-500/12 text-slate-100'
                    : msg.source === 'policy-guard'
                      ? 'border-rose-500/40 bg-rose-950/25 text-rose-100'
                      : msg.source === 'error'
                        ? 'border-amber-500/40 bg-amber-950/25 text-amber-200'
                        : 'border-slate-800 bg-[#070B12] text-slate-200'
                }`}
              >
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-300">
                      {msg.role === 'user'
                        ? 'Operator'
                        : msg.source === 'gemini'
                          ? 'JARVIS AI (Gemini)'
                          : msg.source === 'policy-guard'
                            ? 'JARVIS Security Guard'
                            : msg.source === 'error'
                              ? 'Backend Notice'
                              : 'JARVIS Backend Engine'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{msg.timestamp}</span>
                    {msg.language && (
                      <span className="rounded border border-slate-700 px-1.5 py-0.2 font-mono text-[10px]">
                        {msg.language === 'hi-IN' ? 'HI' : 'EN'}
                      </span>
                    )}
                  </div>

                  {msg.role === 'assistant' && speechSynthesisSupported && (
                    <button
                      type="button"
                      onClick={() => speak(msg.content, msg.language ?? jarvisLanguage)}
                      aria-label="Speak response aloud"
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-cyan-300"
                    >
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                      <span>Speak</span>
                    </button>
                  )}
                </div>

                {msg.source === 'policy-guard' && (
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-rose-300">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Policy Protection Triggered</span>
                  </div>
                )}

                <div>{msg.content}</div>

                {/* Inline Work Order Preview Card (Preview + Explicit Confirm Gate) */}
                {msg.workOrderDraft && (
                  <div
                    data-testid="jarvis-wo-draft-card"
                    className="mt-3 rounded-lg border border-cyan-500/35 bg-[#0E141F] p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                      <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                        <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Work Order Preview (Human Confirmation Required)</span>
                      </div>
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                        {msg.workOrderDraft.priority}
                      </span>
                    </div>

                    <dl className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <dt className="text-slate-400">Target Machine</dt>
                        <dd className="font-mono font-medium text-slate-100">
                          {msg.workOrderDraft.machineId} — {msg.workOrderDraft.machineName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Proposed Technician / Due</dt>
                        <dd className="font-mono text-slate-100">
                          {msg.workOrderDraft.assignee} · {msg.workOrderDraft.dueDate} (
                          {msg.workOrderDraft.estimatedHours}h)
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-slate-400">Title &amp; Scope</dt>
                        <dd className="text-slate-100">{msg.workOrderDraft.title}</dd>
                        <dd className="mt-0.5 text-slate-400">{msg.workOrderDraft.notes}</dd>
                      </div>
                    </dl>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2.5">
                      {msg.workOrderDraft.confirmed ? (
                        <div className="flex flex-wrap items-center gap-2 text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            Submitted {msg.workOrderDraft.createdWorkOrderId} as Pending Supervisor Approval.
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate('/work-orders')}
                            className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-200 hover:bg-emerald-500/25"
                          >
                            Review &amp; Approve on Work Orders
                          </button>
                        </div>
                      ) : msg.workOrderDraft.cancelled ? (
                        <div className="flex items-center gap-1.5 text-slate-400">
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Draft discarded by operator.</span>
                        </div>
                      ) : (
                        <>
                          <span className="text-[11px] text-amber-300/90">
                            Will enter queue as Pending Supervisor Approval.
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => discardJarvisWorkOrderDraft(msg.id)}
                              className="rounded-md border border-slate-700 bg-[#070B12] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                            >
                              Discard
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const res = confirmJarvisWorkOrderDraft(
                                  msg.id,
                                  msg.workOrderDraft!
                                );
                                if (res.ok && res.workOrder) {
                                  setDraftActionNotice(
                                    `Created pending work order ${res.workOrder.id} for ${res.workOrder.machineId}. Authorized Supervisor/Admin approval is required on the Work Orders page before execution.`
                                  );
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Confirm &amp; Submit Pending Draft</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Navigation / Machine Quick Links */}
                {(msg.navigationTarget ||
                  (msg.referencedMachineIds && msg.referencedMachineIds.length > 0)) && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-2.5">
                    {msg.navigationTarget && (
                      <button
                        type="button"
                        onClick={() => navigate(msg.navigationTarget!)}
                        className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/12 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20"
                      >
                        <Compass className="h-3 w-3" aria-hidden="true" />
                        <span>Open {msg.navigationTarget}</span>
                      </button>
                    )}
                    {msg.referencedMachineIds?.map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => navigate(`/analytics?machine=${id}`)}
                        className="rounded-md border border-slate-700 bg-[#0E141F] px-2.5 py-1 font-mono text-xs text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300"
                      >
                        Inspect {id}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {isJarvisSending && (
            <div className="flex items-center gap-2 text-xs text-amber-300">
              <span>JARVIS is analyzing grounded backend telemetry...</span>
            </div>
          )}
        </div>

        {/* Live Transcript & Multimodal Voice/Text Input Bar */}
        <div className="border-t border-slate-800 p-4">
          {(isListening || interimTranscript) && (
            <div className="mb-2.5 flex items-center justify-between rounded-lg border border-rose-500/40 bg-rose-950/20 px-3 py-2 text-xs text-rose-200">
              <span>
                {interimTranscript
                  ? `Listening transcript: “${interimTranscript}”`
                  : jarvisLanguage === 'hi-IN'
                    ? 'सुन रहा हूँ... अपना कमांड बोलें'
                    : 'Listening... Speak a JARVIS command clearly'}
              </span>
              <button
                type="button"
                onClick={stopListening}
                className="font-medium text-rose-300 underline"
              >
                Stop
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleVoiceCapture}
              aria-pressed={isListening}
              aria-label={isListening ? 'Stop voice recognition' : 'Start voice command'}
              title={
                speechRecognitionSupported
                  ? 'Start Web Speech voice command'
                  : 'Web SpeechRecognition unsupported in this browser — click for notice or type below'
              }
              className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isListening
                  ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                  : speechRecognitionSupported
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                    : 'border-slate-700 bg-[#070B12] text-slate-400 hover:text-slate-200'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="h-4 w-4" aria-hidden="true" />
                  <span>Stop Mic</span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Voice Input</span>
                </>
              )}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                jarvisLanguage === 'hi-IN'
                  ? 'कमांड लिखें (उदा. "Jarvis, स्वस्थ मशीनें दिखाओ")...'
                  : 'Type or speak a command (e.g., "Jarvis, show critical alerts")...'
              }
              aria-label="Ask Industrial JARVIS"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#070B12] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />

            <button
              type="submit"
              disabled={isJarvisSending || !input.trim()}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
