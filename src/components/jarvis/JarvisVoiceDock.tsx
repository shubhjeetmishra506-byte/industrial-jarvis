import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { useJarvisSpeech } from '../../hooks/useJarvisSpeech';
import type { JarvisVoiceState } from '../../types/factory';
import { VoiceStateOrb } from './VoiceStateOrb';

interface JarvisVoiceDockProps {
  isOpen: boolean;
  onClose: () => void;
}

export function JarvisVoiceDock({ isOpen, onClose }: JarvisVoiceDockProps) {
  const navigate = useNavigate();
  const {
    jarvisMessages,
    jarvisLanguage,
    setJarvisLanguage,
    voiceOutputEnabled,
    setVoiceOutputEnabled,
    isJarvisSending,
    sendJarvisCommand,
  } = useFactory();

  const {
    speechRecognitionSupported,
    isListening,
    isSpeaking,
    interimTranscript,
    speechError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  } = useJarvisSpeech();

  const [quickInput, setQuickInput] = useState('');

  if (!isOpen) return null;

  const voiceState: JarvisVoiceState = isListening
    ? 'listening'
    : isJarvisSending
      ? 'thinking'
      : isSpeaking
        ? 'speaking'
        : 'idle';

  const lastAssistant = [...jarvisMessages]
    .reverse()
    .find((m) => m.role === 'assistant');

  const handleCommand = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setQuickInput('');
    const result = await sendJarvisCommand(trimmed, jarvisLanguage);
    if (result) {
      if (voiceOutputEnabled) {
        speak(result.replyText, result.language);
      }
      if (result.navigationTarget) {
        navigate(result.navigationTarget);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleCommand(quickInput);
  };

  return (
    <aside
      aria-label="JARVIS Quick Voice Dock"
      className="fixed right-4 bottom-4 z-40 w-[calc(100vw-2rem)] max-w-md rounded-xl border border-cyan-500/35 bg-[#0E141F]/95 p-4 shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <VoiceStateOrb state={voiceState} compact />
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-700 bg-[#070B12] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setJarvisLanguage('en-US')}
              className={`rounded-md px-2 py-0.5 font-medium ${
                jarvisLanguage === 'en-US'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setJarvisLanguage('hi-IN')}
              className={`rounded-md px-2 py-0.5 font-medium ${
                jarvisLanguage === 'hi-IN'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              HI
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (isSpeaking) stopSpeaking();
              setVoiceOutputEnabled(!voiceOutputEnabled);
            }}
            aria-label={voiceOutputEnabled ? 'Mute JARVIS voice' : 'Enable JARVIS voice'}
            className="rounded-lg border border-slate-700 bg-[#070B12] p-1.5 text-slate-300 hover:border-cyan-500/40"
          >
            {voiceOutputEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              navigate('/jarvis');
              onClose();
            }}
            aria-label="Open full JARVIS Console"
            className="rounded-lg border border-slate-700 bg-[#070B12] p-1.5 text-cyan-300 hover:border-cyan-500/40"
          >
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick Voice Dock"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {lastAssistant && (
        <div className="mt-3 max-h-28 overflow-y-auto rounded-lg border border-slate-800 bg-[#070B12] p-2.5 text-xs text-slate-200">
          {lastAssistant.content}
        </div>
      )}

      {interimTranscript && (
        <div className="mt-2 rounded-md border border-rose-500/30 bg-rose-950/20 px-2.5 py-1 text-xs text-rose-200">
          Heard: “{interimTranscript}”
        </div>
      )}

      {speechError && (
        <div className="mt-2 text-[11px] text-amber-300">{speechError}</div>
      )}

      <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() =>
            isListening
              ? stopListening()
              : startListening(jarvisLanguage, (transcript) => {
                  void handleCommand(transcript);
                })
          }
          title={
            speechRecognitionSupported
              ? 'Speak voice command'
              : 'SpeechRecognition unavailable — type below'
          }
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
            isListening
              ? 'border-rose-400 bg-rose-500/20 text-rose-300'
              : speechRecognitionSupported
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                : 'border-slate-700 bg-slate-900 text-slate-500'
          }`}
        >
          {isListening ? (
            <MicOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Mic className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <input
          type="text"
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
          placeholder={
            jarvisLanguage === 'hi-IN'
              ? 'बोलें या हिंदी/अंग्रेज़ी कमांड लिखें...'
              : 'Ask JARVIS or navigate dashboard...'
          }
          aria-label="Quick JARVIS command"
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
        />

        <button
          type="submit"
          disabled={isJarvisSending || !quickInput.trim()}
          aria-label="Send quick command"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </form>
    </aside>
  );
}
