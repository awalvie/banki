import type { ReactNode } from "react";
import { View } from "react-native";
import Svg, { Circle, G, Mask, Path, Rect } from "react-native-svg";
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
export function Scene({ cover, height, progress, sunDown = false, fill = false }: { cover: Cover; height: number; progress?: number; sunDown?: boolean; /** The drawing fills the height and its sides are cut, as on the web's result screen. */ fill?: boolean }) {
  const { c, isDark } = useTheme();
  const k = sceneColors(c, isDark, cover);
  const [sx, sy] = sunDown ? [PATH[8]![0], 96] : progress === undefined ? [173, 44] : sunAt(progress);
  const done = progress === undefined ? -1 : clamp(progress) * (PATH.length - 1) + 0.001;
  const sky = (
    <G>
      {PATH.map(([x, y], i) => (
        // A dot under the moon would show through its bite, so it is not drawn.
        !(isDark && !sunDown && Math.hypot(x - sx, y - sy) < 30) && <Circle key={i} cx={x} cy={y} r={i <= done ? 5.5 : 4.5} fill={k.dot} opacity={i <= done ? 0.95 : 0.55} />
      ))}
      {/* night: a bite out of the sun makes a moon. A hole, not a disc of sky colour, which would show on a hill. */}
      <Mask id="bite" maskUnits="userSpaceOnUse" x={sx - 20} y={sy - 20} width={40} height={40}>
        <Rect x={sx - 20} y={sy - 20} width={40} height={40} fill="#fff" />
        {isDark && <Circle cx={sx + 11} cy={sy - 7} r={17} fill="#000" />}
      </Mask>
      <Circle cx={sx} cy={sy} r={19} fill={k.sun} mask="url(#bite)" />
    </G>
  );
  const shore = (
    <G>
      <Path d="M-20 108c40-12 96-12 134 0 16 5 24 14 30 32H-20z" fill={k.land} />
      <Path d="M44 110l1-19 14-12 14 12 1 19z" fill={k.cabin} />
      <Path d="M40 93l19-17 19 17" fill="none" strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" stroke={k.roof} />
      <Rect x={54} y={94} width={10} height={9} rx={2} fill={k.win} />
    </G>
  );
  return (
    // The drawing keeps its shape (5 to 1) at the bottom. The sky colour fills the space above it, under the status bar.
    <View style={{ height, backgroundColor: k.sky, justifyContent: "flex-end" }}>
    <Svg width="100%" height={fill ? "100%" : undefined} style={fill ? undefined : { aspectRatio: 5 }} viewBox="0 0 600 120" preserveAspectRatio={fill ? "xMidYMid slice" : undefined}>
      <Rect x={-20} y={-20} width={640} height={160} fill={k.sky} />
      {/* A sun that is down is behind the hills. Else it is in front of them, as on the web. */}
      {sunDown && sky}
      <G>
        <Path d="M-20 98C40 72 70 54 96 52c20-1 34 16 54 26 40 18 80 4 112-16 18-11 34-8 50 6 38 30 88 18 128-4 18-9 34-4 50 10 40 28 90 24 130 18v50H-20z" fill={k.far} />
        <Path d="M300 140c40-40 72-56 92-56 18 0 32 12 52 20 56 20 116 6 176-4v40z" fill={k.near} />
        <Path d="M-20 104c170-6 420-4 640 2v34H-20z" fill={k.water} />
        {!fill && shore}
      </G>
      {!sunDown && sky}
    </Svg>
    {/* The sides of a filled drawing are cut. The house keeps to the left edge, so it is never cut off. */}
    {fill && (
      <Svg width="100%" height="100%" viewBox="0 0 600 120" preserveAspectRatio="xMinYMid slice" style={{ position: "absolute" }}>
        {shore}
      </Svg>
    )}
    </View>
  );
}

const HILLS_H = 80;

/** The head of Decks, Deck and Import (app/src/shell/Band.tsx): the title on plain sky, the hills right under it. */
export function Band({ cover, children }: { cover: Cover; children: ReactNode }) {
  const { c, s, isDark } = useTheme();
  const k = sceneColors(c, isDark, cover);
  return (
    <View style={{ backgroundColor: k.sky }}>
      <Svg style={{ position: "absolute", left: 0, right: 0, bottom: 0 }} width="100%" height={HILLS_H} viewBox="0 100 1600 220" preserveAspectRatio="xMaxYMax slice">
        <Circle cx={1240} cy={190} r={44} fill={k.sun} />
        {isDark && <Circle cx={1268} cy={174} r={42} fill={k.sky} />}
        <G transform="translate(0 28)">
          <Path d="M-100 250C100 190 220 150 340 150c90 0 150 50 240 80 140 46 260 6 380-46 70-30 130-24 190 22 90 70 200 60 340 30l210-30v150H-100z" fill={k.far} />
          <Path d="M700 340c140-100 260-140 360-140 80 0 140 36 220 58 110 28 220 14 330-14v100H700z" fill={k.near} />
          <Path d="M-100 284c420-14 1000-10 1800 6v60H-100z" fill={k.water} />
          <G transform="translate(760 -2)">
            <Path d="M130 282l2-42 36-28 36 28 2 42z" fill={k.cabin} />
            <Path d="M118 242l50-42 50 42" fill="none" stroke={k.roof} strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
            <Rect x="158" y="246" width="22" height="20" rx="5" fill={k.win} />
          </G>
        </G>
      </Svg>
      <View style={{ paddingTop: s.space4, paddingHorizontal: s.space4, paddingBottom: Math.round(HILLS_H * 0.62) + s.space4 }}>{children}</View>
    </View>
  );
}
