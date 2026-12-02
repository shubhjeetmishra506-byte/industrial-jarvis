import { useCallback, useEffect, useRef, useState } from 'react';
import type { JarvisLanguage } from '../types/factory';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface UseJarvisSpeechReturn {
  speechRecognitionSupported: boolean;
  speechSynthesisSupported: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  interimTranscript: string;
  speechError: string | null;
  startListening: (
    lang: JarvisLanguage,
    onFinalTranscript: (transcript: string) => void
  ) => void;
  stopListening: () => void;
  speak: (text: string, lang: JarvisLanguage) => void;
  stopSpeaking: () => void;
  clearSpeechError: () => void;
}

export function useJarvisSpeech(): UseJarvisSpeechReturn {
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const [speechRecognitionSupported] = useState<boolean>(
    () => getSpeechRecognitionCtor() !== null
  );
  const [speechSynthesisSupported] = useState<boolean>(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window
  );
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors
      }
    }
    setIsSpeaking(false);
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already ended
      }
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(
    (lang: JarvisLanguage, onFinalTranscript: (transcript: string) => void) => {
      setSpeechError(null);
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setSpeechError(
          lang === 'hi-IN'
            ? 'इस ब्राउज़र में Web Speech Recognition समर्थित नहीं है। कृपया नीचे टेक्स्ट इनपुट का उपयोग करें।'
            : 'Web Speech Recognition is not supported in this browser. Please use the text command bar below.'
        );
        return;
      }

      // Stop any ongoing speech output before listening
      stopSpeaking();

      try {
        const recognition = new Ctor();
        recognitionRef.current = recognition;
        recognition.lang = lang;
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        let capturedFinal = '';

        recognition.onstart = () => {
          setIsListening(true);
          setInterimTranscript('');
        };

        recognition.onresult = (event: SpeechRecognitionEventLike) => {
          let interim = '';
          let finalChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            const transcript = res[0]?.transcript ?? '';
            if (res.isFinal) {
              finalChunk += transcript;
            } else {
              interim += transcript;
            }
          }
          if (interim) {
            setInterimTranscript(interim.trim());
          }
          if (finalChunk.trim()) {
            capturedFinal = finalChunk.trim();
            setInterimTranscript('');
          }
        };

        recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
          setIsListening(false);
          setInterimTranscript('');
          if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
            setSpeechError(
              lang === 'hi-IN'
                ? 'माइक्रोफ़ोन अनुमति अस्वीकृत। ब्राउज़र अनुमति दें या टेक्स्ट चैट का उपयोग करें।'
                : 'Microphone permission denied. Allow microphone access or use the text chat bar.'
            );
          } else if (event.error === 'no-speech') {
            setSpeechError(
              lang === 'hi-IN'
                ? 'कोई आवाज़ नहीं सुनी गई। कृपया पुनः प्रयास करें या टेक्स्ट टाइप करें।'
                : 'No speech detected. Try speaking closer to the mic or type your command.'
            );
          } else if (event.error !== 'aborted') {
            setSpeechError(`Voice input error (${event.error}). Text chat fallback remains ready.`);
          }
        };

        recognition.onend = () => {
          setIsListening(false);
          setInterimTranscript('');
          recognitionRef.current = null;
          if (capturedFinal) {
            onFinalTranscript(capturedFinal);
          }
        };

        recognition.start();
      } catch {
        setIsListening(false);
        setSpeechError(
          'Unable to start microphone speech capture in this browser context. Use the text command bar.'
        );
      }
    },
    [stopSpeaking]
  );

  const speak = useCallback(
    (text: string, lang: JarvisLanguage) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      const cleanText = text.replace(/[*_`#]/g, '').replace(/\n+/g, '. ').trim();
      if (!cleanText) return;

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(cleanText);
        utterance.lang = lang;
        utterance.rate = 1.0;
        utterance.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices();
        const langPrefix = lang.split('-')[0].toLowerCase();
        const matchingVoice =
          voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
          voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
        if (matchingVoice) {
          utterance.voice = matchingVoice;
        }

        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);

        window.speechSynthesis.speak(utterance);
      } catch {
        setIsSpeaking(false);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore unmount abort errors
        }
      }
      stopSpeaking();
    };
  }, [stopSpeaking]);

  const clearSpeechError = useCallback(() => setSpeechError(null), []);

  return {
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
  };
}
