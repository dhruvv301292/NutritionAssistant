import { useRef, useState } from 'react';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { haptics } from './haptics';

type Options = {
  // A finished dictation with text (final result, or the recognizer ended
  // with a partial transcript).
  onText(text: string): void;
  // The recognizer ended or errored with nothing heard.
  onNothing(): void;
  // The user denied microphone/speech permission.
  onDenied?(): void;
  // Speech events are ignored while this returns false (the host's mode moved
  // away from dictation). Defaults to always on.
  active?(): boolean;
};

// Speech-to-text for one dictation at a time. The host owns the "which input
// is showing" state and the stale-session guard; it passes them in through
// `active` and `start(stillWanted)`.
export function useDictation(opts: Options) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [volume, setVolume] = useState(0);
  const transcriptRef = useRef('');
  // The current dictation has already been sent (final result or end).
  const sentRef = useRef(false);

  function reset() {
    setListening(false);
    setTranscript('');
    setVolume(0);
  }

  function finish(text: string) {
    sentRef.current = true;
    reset();
    optsRef.current.onText(text);
  }

  function stopped() {
    setVolume(0);
    if (optsRef.current.active?.() === false || sentRef.current) return;
    const text = transcriptRef.current.trim();
    if (text) {
      finish(text);
    } else {
      sentRef.current = true;
      setListening(false);
      optsRef.current.onNothing();
    }
  }

  useSpeechRecognitionEvent('result', (event) => {
    if (optsRef.current.active?.() === false || sentRef.current) return;
    const text = event.results[0]?.transcript ?? '';
    transcriptRef.current = text;
    setTranscript(text);
    if (event.isFinal && text.trim()) finish(text);
  });
  useSpeechRecognitionEvent('end', stopped);
  useSpeechRecognitionEvent('error', stopped);
  useSpeechRecognitionEvent('volumechange', (event) => {
    // value runs -2..10; below 0 is inaudible.
    setVolume(Math.max(0, Math.min(1, event.value / 8)));
  });

  // `stillWanted` is checked after the permission prompt: if it returns false
  // (sheet closed, mode changed) the mic is not started.
  async function start(stillWanted: () => boolean = () => true) {
    sentRef.current = false;
    transcriptRef.current = '';
    setTranscript('');
    setListening(true);
    let granted = false;
    try {
      granted = (await ExpoSpeechRecognitionModule.requestPermissionsAsync()).granted;
    } catch {
      granted = false;
    }
    if (!stillWanted()) return;
    if (!granted) {
      sentRef.current = true;
      setListening(false);
      optsRef.current.onDenied?.();
      return;
    }
    haptics.thump();
    ExpoSpeechRecognitionModule.start({
      lang: 'en-US',
      interimResults: true,
      continuous: false,
      volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
    });
  }

  // Stop listening and send what was heard (the recognizer's 'end' event).
  function stop() {
    ExpoSpeechRecognitionModule.stop();
  }

  // Throw the dictation away without sending anything (sheet closed).
  function abort() {
    sentRef.current = true;
    ExpoSpeechRecognitionModule.abort();
    reset();
  }

  return { listening, transcript, volume, start, stop, abort, clear: reset };
}
