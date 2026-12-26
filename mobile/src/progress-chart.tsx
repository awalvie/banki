import { useState } from "react";
import { Text, View, type GestureResponderEvent } from "react-native";
import Svg, { G, Rect, Text as SvgText } from "react-native-svg";
import { ABOVE, FEW_BARS, type Bar } from "../../app/src/shell/progress-chart";
import { font, useTheme } from "./theme";

// The bars of app/src/shell/progress-chart.tsx, drawn the same way.

/** The height of the lowest bar that is not zero: one card must show over the base line. */
const LOWEST = 8;
/** The height of the tallest bar, and the room under it for the base line and the mark. */
const HEIGHT = 86;
const BELOW = 8;

/** A row of bars. A finger picks a bar, and the line over the chart says it. A screen reader steps through them. */
export function Bars({ label, bars, start }: { label: string; bars: Bar[]; /** The bar picked at first. */ start: number }) {
  const { c, s } = useTheme();
  const [picked, setPicked] = useState(start);
  const [width, setWidth] = useState(0);
  const at = Math.min(picked, bars.length - 1);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const step = width / bars.length;
  const few = bars.length <= FEW_BARS;
  const base = HEIGHT + (few ? ABOVE : 0);
  const small = Math.min(s.textXs, width * 0.04);
  const read = `${bars[at]!.name} · ${bars[at]!.text}`;
  const pick = (i: number) => setPicked(Math.max(0, Math.min(bars.length - 1, i)));
  const point = (e: GestureResponderEvent) => step > 0 && pick(Math.floor(e.nativeEvent.locationX / step));
  const ends = { fontFamily: font.ui, fontSize: s.textSm, color: c.textMuted } as const;

  return (
    <View style={{ gap: s.space2 }}>
      {/* A few bars have their numbers and days on them. */}
      {!few && <Text importantForAccessibility="no" style={{ fontFamily: font.display, fontSize: s.textMd, color: c.text }}>{read}</Text>}
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: read }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => pick(at + (e.nativeEvent.actionName === "increment" ? 1 : -1))}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => !few}
        onResponderGrant={point}
        onResponderMove={point}
        style={{ height: base + BELOW }}
      >
        {/* The drawing takes no touches, so the place of a touch is counted from the left of the chart. */}
        <View pointerEvents="none">
          <Svg width={width} height={base + BELOW}>
            {bars.map((b, i) => {
              const x = i * step;
              const w = step * 0.82;
              const h = b.value > 0 ? Math.max(LOWEST, (b.value / max) * HEIGHT) : 0;
              const on = !few && i === at;
              return (
                <G key={i}>
                  {h > 0 && <Rect x={x} y={base - h} width={w} height={h} rx={2} fill={on ? c.text : c.accent} />}
                  {few && <SvgText x={x + w / 2} y={base - h - 6} textAnchor="middle" fontFamily={font.display} fontSize={small} fill={c.text}>{b.top}</SvgText>}
                  {/* Each day has a mark on the base line, so a day with nothing is a day, not a hole. */}
                  <Rect x={x} y={base} width={w} height={2} fill={on ? c.text : c.textMuted} />
                  {on && <Rect x={x} y={base + 4} width={w} height={4} rx={2} fill={c.text} />}
                </G>
              );
            })}
          </Svg>
        </View>
      </View>
      {few ? (
        <View importantForAccessibility="no-hide-descendants" style={{ flexDirection: "row" }}>
          {bars.map((b, i) => (
            <Text key={i} numberOfLines={1} allowFontScaling={false} style={{ width: step * 0.82, marginRight: step * 0.18, textAlign: "center", fontFamily: font.ui, fontSize: small, color: b.name === "Today" ? c.text : c.textMuted }}>{b.short}</Text>
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: s.space4 }}>
          <Text style={ends}>{bars[0]!.name}</Text>
          <Text style={ends}>{bars.at(-1)!.name}</Text>
        </View>
      )}
    </View>
  );
}
