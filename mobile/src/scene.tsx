import { View } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";
import { sceneColors, useTheme, type Cover } from "./theme";

// The phone strip of components/Drawings.tsx (a 600x120 box), without the grain. The sun walks the dotted path.
const PATH: [number, number][] = Array.from({ length: 9 }, (_, i) => {
  const x = 130 + 42.5 * i;
  const u = (x - 300) / 170;
  return [x, 34 + 32 * u * u];
});

const clamp = (t: number) => Math.min(1, Math.max(0, t));

function sunAt(t: number): [number, number] {
  const f = clamp(t) * (PATH.length - 1);
  const i = Math.min(PATH.length - 2, Math.floor(f));
  const k = f - i;
  return [PATH[i]![0] + (PATH[i + 1]![0] - PATH[i]![0]) * k, PATH[i]![1] + (PATH[i + 1]![1] - PATH[i]![1]) * k];
}

/** The deck's landscape. `progress` (0 to 1) puts the sun on its path; `sunDown` sets it behind the hills. Without `progress`, the sun sits at its rest place. */
export function Scene({ cover, height, progress, sunDown = false }: { cover: Cover; height: number; progress?: number; sunDown?: boolean }) {
  const { c, isDark } = useTheme();
  const k = sceneColors(c, isDark, cover);
  const [sx, sy] = sunDown ? [PATH[8]![0], 96] : progress === undefined ? [173, 44] : sunAt(progress);
  const done = progress === undefined ? -1 : clamp(progress) * (PATH.length - 1) + 0.001;
  return (
    // The drawing keeps its shape (5 to 1) at the bottom. The sky colour fills the space above it, under the status bar.
    <View style={{ height, backgroundColor: k.sky, justifyContent: "flex-end" }}>
    <Svg width="100%" style={{ aspectRatio: 5 }} viewBox="0 0 600 120">
      <Rect x={-20} y={-20} width={640} height={160} fill={k.sky} />
      {PATH.map(([x, y], i) => (
        <Circle key={i} cx={x} cy={y} r={i <= done ? 5.5 : 4.5} fill={k.dot} opacity={i <= done ? 0.95 : 0.55} />
      ))}
      <Circle cx={sx} cy={sy} r={19} fill={k.sun} />
      {/* night: a disc of sky colour bites the sun into a moon */}
      {isDark && <Circle cx={sx + 11} cy={sy - 7} r={17} fill={k.sky} />}
      <G>
        <Path d="M-20 98C40 72 70 54 96 52c20-1 34 16 54 26 40 18 80 4 112-16 18-11 34-8 50 6 38 30 88 18 128-4 18-9 34-4 50 10 40 28 90 24 130 18v50H-20z" fill={k.far} />
        <Path d="M300 140c40-40 72-56 92-56 18 0 32 12 52 20 56 20 116 6 176-4v40z" fill={k.near} />
        <Path d="M-20 104c170-6 420-4 640 2v34H-20z" fill={k.water} />
        <Path d="M-20 108c40-12 96-12 134 0 16 5 24 14 30 32H-20z" fill={k.land} />
        <Path d="M44 110l1-19 14-12 14 12 1 19z" fill={k.cabin} />
        <Path d="M40 93l19-17 19 17" fill="none" strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" stroke={k.roof} />
        <Rect x={54} y={94} width={10} height={9} rx={2} fill={k.win} />
      </G>
    </Svg>
    </View>
  );
}
