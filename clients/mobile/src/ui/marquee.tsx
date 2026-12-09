import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Reanimated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { EdgeFade, fadeEdges } from './scroll-fade';

const pause = 1800;
const speed = 28;
const returnDuration = 400;
const fadeWidth = 24;

export function Marquee({
  text,
  style,
  fadeColor,
}: {
  text: string;
  style?: StyleProp<TextStyle>;
  fadeColor: string;
}) {
  const reduceMotion = useReducedMotion();
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const offset = useSharedValue(0);
  const [edges, setEdges] = useState({ start: false, end: false });
  const overflow = Math.max(0, Math.ceil(content - box));

  useEffect(() => {
    cancelAnimation(offset);
    offset.value = 0;
    update(0);
    if (reduceMotion || !box || overflow < 2) return;
    offset.value = withRepeat(
      withSequence(
        withDelay(
          pause,
          withTiming(-overflow, {
            duration: (overflow / speed) * 1000,
            easing: Easing.linear,
          }),
        ),
        withDelay(
          pause,
          withTiming(0, { duration: returnDuration, easing: Easing.out(Easing.cubic) }),
        ),
      ),
      -1,
    );
    return () => cancelAnimation(offset);
  }, [offset, overflow, box, reduceMotion, text]);

  const update = (shift: number) => {
    const now = fadeEdges(-shift, box, content);
    setEdges((was) => (was.start === now.start && was.end === now.end ? was : now));
  };

  useAnimatedReaction(
    () => offset.value,
    (shift) => scheduleOnRN(update, shift),
    [box, content],
  );

  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }] }));

  if (reduceMotion) {
    return (
      <Text style={style} numberOfLines={1}>
        {text}
      </Text>
    );
  }

  return (
    <View style={styles.box} onLayout={(event) => setBox(event.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        onContentSizeChange={(width) => setContent(width)}
      >
        <Reanimated.View style={moving}>
          <Text style={style} numberOfLines={1}>
            {text}
          </Text>
        </Reanimated.View>
      </ScrollView>
      <EdgeFade color={fadeColor} side="start" shown={edges.start} width={fadeWidth} />
      <EdgeFade color={fadeColor} side="end" shown={edges.end} width={fadeWidth} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', alignSelf: 'stretch' },
});
