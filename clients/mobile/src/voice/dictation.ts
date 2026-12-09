import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioStream } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { allowIn } from '../connection/permissions';
import { errorText, refusedToken, request, tokenRefused } from '../connection/api';
import type { Connection } from '../connection/connection';
import { levelMeter } from './voice';

const rate = 16000;
const chunkBytes = rate / 5;
const settleMillis = 2500;

export function joinSpeech(...parts: string[]) {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');
}

function resample(data: ArrayBuffer, from: number) {
  const input = new Int16Array(data, 0, Math.floor(data.byteLength / 2));
  if (from === rate) return input;
  const output = new Int16Array(Math.floor((input.length * rate) / from));
  const step = from / rate;
  for (let index = 0; index < output.length; index++) {
    const position = index * step;
    const left = Math.floor(position);
    const right = Math.min(left + 1, input.length - 1);
    output[index] = Math.round(input[left]! + (input[right]! - input[left]!) * (position - left));
  }
  return output;
}

function base64(bytes: Uint8Array) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

type Session = {
  socket: WebSocket;
  base: string;
  committed: string;
  partial: string;
  pending: Uint8Array[];
  size: number;
  open: boolean;
  settle?: () => void;
};

export function useDictation(connection: Connection, onRefused: (message: string) => void) {
  const meter = useRef(levelMeter()).current;
  const session = useRef<Session | null>(null);
  const [active, setActive] = useState(false);
  const [text, setText] = useState({ committed: '', partial: '' });
  const [levels, setLevels] = useState<number[]>([]);
  const [error, setError] = useState<string>();
  const busy = useRef(false);

  function flush(current: Session) {
    if (!current.open || !current.size) return;
    const bytes = new Uint8Array(current.size);
    let offset = 0;
    for (const piece of current.pending) {
      bytes.set(piece, offset);
      offset += piece.length;
    }
    current.pending = [];
    current.size = 0;
    current.socket.send(
      JSON.stringify({
        message_type: 'input_audio_chunk',
        audio_base_64: base64(bytes),
        commit: false,
        sample_rate: rate,
      }),
    );
  }

  const { stream } = useAudioStream({
    sampleRate: rate,
    channels: 1,
    encoding: 'int16',
    onBuffer: (buffer) => {
      const current = session.current;
      if (!current) return;
      meter.push(buffer.data);
      const samples = resample(buffer.data, buffer.sampleRate);
      current.pending.push(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
      current.size += samples.byteLength;
      if (current.size >= chunkBytes) flush(current);
    },
  });

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setLevels(meter.bars()), 100);
    return () => clearInterval(timer);
  }, [active, meter]);

  useEffect(() => () => close(), []);

  function show(current: Session) {
    setText({ committed: joinSpeech(current.base, current.committed), partial: current.partial });
  }

  function close() {
    const current = session.current;
    session.current = null;
    current?.settle?.();
    try {
      current?.socket.close();
    } catch {}
    try {
      if (stream.isStreaming) stream.stop();
    } catch {}
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    setActive(false);
    setLevels([]);
    meter.reset();
  }

  function fail(message: string) {
    if (!session.current) return;
    close();
    setError(message);
  }

  async function start(base: string) {
    if (busy.current || session.current) return;
    busy.current = true;
    setError(undefined);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError(`Nod needs the microphone to dictate. ${allowIn}`);
        return;
      }
      const { url } = await request<{ url: string }>(
        connection,
        '/api/fork/voice/dictation',
        'POST',
        {},
      );
      const socket = new WebSocket(url);
      const current: Session = {
        socket,
        base,
        committed: '',
        partial: '',
        pending: [],
        size: 0,
        open: false,
      };
      session.current = current;
      socket.onopen = () => {
        current.open = true;
        flush(current);
      };
      socket.onmessage = (event) => {
        if (session.current !== current) return;
        let message: { message_type?: string; text?: string; error?: string };
        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (message.message_type === 'partial_transcript') {
          current.partial = message.text ?? '';
          show(current);
        } else if (message.message_type === 'committed_transcript') {
          current.committed = joinSpeech(current.committed, message.text ?? '');
          current.partial = '';
          show(current);
          current.settle?.();
        } else if (
          message.message_type &&
          !['session_started', 'committed_transcript_with_timestamps'].includes(
            message.message_type,
          )
        ) {
          fail(
            `Dictation failed (${message.message_type}): ${message.error ?? message.text ?? 'no reason given'}`,
          );
        }
      };
      socket.onerror = () => {
        fail('Dictation lost its connection to ElevenLabs.');
      };
      socket.onclose = (event) => {
        if (session.current !== current || current.settle) return;
        fail(
          `Dictation stopped: ElevenLabs closed the connection (${event.code}${event.reason ? `: ${event.reason}` : ''}).`,
        );
      };
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await stream.start();
      meter.reset();
      setText({ committed: joinSpeech(base), partial: '' });
      setActive(true);
    } catch (problem) {
      close();
      if (refusedToken(problem)) onRefused(tokenRefused(connection.origin));
      else setError(`Dictation did not start: ${errorText(problem)}`);
    } finally {
      busy.current = false;
    }
  }

  async function finish(): Promise<string | null> {
    const current = session.current;
    if (!current) return null;
    try {
      if (stream.isStreaming) stream.stop();
    } catch {}
    flush(current);
    if (current.open) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, settleMillis);
        current.settle = () => {
          clearTimeout(timer);
          resolve();
        };
        current.socket.send(
          JSON.stringify({
            message_type: 'input_audio_chunk',
            audio_base_64: '',
            commit: true,
            sample_rate: rate,
          }),
        );
      });
    }
    const result = joinSpeech(current.base, current.committed, current.partial);
    if (session.current === current) close();
    return result;
  }

  return {
    active,
    text,
    levels,
    error,
    clearError: () => setError(undefined),
    start,
    finish,
    cancel: close,
  };
}
