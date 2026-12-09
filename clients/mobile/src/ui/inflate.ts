import { useEffect } from 'react';
import {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

const duration = 420;

export function useInflate(active: boolean, side: 'start' | 'end', dim = 1) {
  const reduce = useReducedMotion();
  const progress = useSharedValue(active && !reduce ? 0 : 1);
  useEffect(() => {
    if (progress.value < 1) progress.value = withTiming(1, { duration, easing: Easing.linear });
  }, [progress]);
  const origin = side === 'start' ? 'left bottom' : 'right bottom';
  return useAnimatedStyle(() => {
    const value = progress.value;
    if (value >= 1)
      return { opacity: dim, transform: [{ scaleX: 1 }, { scaleY: 1 }], transformOrigin: origin };
    if (value < 0.6) {
      const eased = 1 - (1 - value / 0.6) ** 3;
      return {
        opacity: eased * dim,
        transform: [{ scaleX: 0.2 + 0.83 * eased }, { scaleY: 0.4 + 0.6 * eased }],
        transformOrigin: origin,
      };
    }
    const step = (value - 0.6) / 0.4;
    const eased = step * step * (3 - 2 * step);
    return {
      opacity: dim,
      transform: [{ scaleX: 1.03 - 0.03 * eased }, { scaleY: 1 }],
      transformOrigin: origin,
    };
  });
}
