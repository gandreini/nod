import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'react-native-reanimated';
import type { Fade } from './markdown';

const wordGap = 45;
const fadeTime = 700;
const catchUp = 8;
const frameGap = 32;

type Mark = { start: number; end: number; at: number };

export function useStreamReveal(text: string): { shown: string; fade?: Fade } {
  const reduce = useReducedMotion();
  const state = useRef({ shown: 0, last: 0, marks: [] as Mark[] });
  const [, redraw] = useState(0);

  useEffect(() => {
    if (reduce) return;
    let frame = 0;
    let drawn = 0;
    const loop = () => {
      const now = performance.now();
      const current = state.current;
      if (current.shown > text.length) current.shown = text.length;
      if (current.shown < text.length && now - current.last >= wordGap) {
        const words = text.slice(current.shown).match(/\s*\S+\s*|\s+/g) ?? [];
        const take = Math.max(1, Math.ceil(words.length / catchUp));
        const end = current.shown + words.slice(0, take).join('').length;
        current.marks.push({ start: current.shown, end, at: now });
        current.shown = end;
        current.last = now;
      }
      current.marks = current.marks.filter((mark) => now - mark.at < fadeTime);
      const busy = current.shown < text.length || current.marks.length > 0;
      if (now - drawn >= frameGap || !busy) {
        drawn = now;
        redraw((count) => count + 1);
      }
      if (busy) frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [text, reduce]);

  if (reduce) return { shown: text };
  const { shown, marks } = state.current;
  const source = text.slice(0, shown);
  if (!marks.length) return { shown: source };
  const now = performance.now();
  return {
    shown: source,
    fade: {
      source,
      from: marks[0].start,
      alpha(offset) {
        const mark = marks.find((item) => offset >= item.start && offset < item.end);
        if (!mark) return 1;
        const progress = Math.min(1, Math.max(0, (now - mark.at) / fadeTime));
        return 1 - (1 - progress) * (1 - progress);
      },
    },
  };
}
