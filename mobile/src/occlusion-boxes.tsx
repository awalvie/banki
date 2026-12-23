import { useMemo, useRef, useState } from "react";
import { Image, PanResponder, View } from "react-native";
import Svg, { Ellipse, G, Polygon, Rect, Text as SvgText, TSpan } from "react-native-svg";
import { frameOf, type AreaShape, type Box, type Shape, type TextShape } from "../../app/src/engine";
import { between, clamp, place, SMALLEST, type Item } from "../../app/src/shell/occlusion-boxes";
import { font, useTheme } from "./theme";

// The picture of the box editor with its boxes (app/src/shell/occlusion-picture.tsx): a finger draws and moves them.

type Size = { width: number; height: number };

/** A press that travels less than this only selects. */
const STILL = 6;

type Drag = { from: [number, number] } & ({ draw: true } | { key: number; frame: Box; before: Item[] });

/**
 * `size` is the size of the picture on screen. A drag on the picture draws a box, a drag on a box moves it.
 * `onMove` shows the boxes as the finger has them, and `onDone` gets them as they were before the drag.
 */
export function BoxPicture({ uri, size, items, selected, onSelect, onMove, onDraw, onDone }: {
  uri: string;
  size: Size;
  items: Item[];
  selected: number | null;
  onSelect: (key: number | null) => void;
  onMove: (items: Item[]) => void;
  onDraw: (frame: Box) => void;
  onDone: (before: Item[]) => void;
}) {
  const [draft, setDraft] = useState<Box | null>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef<Item[] | null>(null);
  // The responder is made once, and reads what is here now.
  const now = useRef({ size, items, onSelect, onMove, onDraw, onDone });
  now.current = { size, items, onSelect, onMove, onDraw, onDone };

  const responder = useMemo(() => {
    const at = (x: number, y: number): [number, number] => [clamp(x / now.current.size.width, 0, 1), clamp(y / now.current.size.height, 0, 1)];
    const end = () => {
      drag.current = null;
      setDraft(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // The sheet must not scroll under a finger that draws.
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (e) => {
        const from = at(e.nativeEvent.locationX, e.nativeEvent.locationY);
        // The last box lies on top.
        const found = [...now.current.items].reverse().find(({ mask: { shape } }) => {
          if (!shape || shape.kind === "text") return false;
          const f = frameOf(shape);
          return from[0] >= f.left && from[0] <= f.left + f.width && from[1] >= f.top && from[1] <= f.top + f.height;
        });
        now.current.onSelect(found?.key ?? null);
        moved.current = null;
        drag.current = found ? { from, key: found.key, frame: frameOf(found.mask.shape!), before: now.current.items } : { from, draw: true };
      },
      onPanResponderMove: (_, g) => {
        const d = drag.current;
        if (!d || Math.hypot(g.dx, g.dy) < STILL) return;
        const { size: s } = now.current;
        const to = at(d.from[0] * s.width + g.dx, d.from[1] * s.height + g.dy);
        if ("draw" in d) return setDraft(between(d.from, to));
        moved.current = place(d.before, d.key, { ...d.frame, left: d.frame.left + to[0] - d.from[0], top: d.frame.top + to[1] - d.from[1] });
        now.current.onMove(moved.current);
      },
      onPanResponderRelease: (_, g) => {
        const d = drag.current;
        end();
        if (!d) return;
        if ("draw" in d) {
          const { size: s } = now.current;
          const frame = between(d.from, at(d.from[0] * s.width + g.dx, d.from[1] * s.height + g.dy));
          if (Math.hypot(g.dx, g.dy) >= STILL && (frame.width >= SMALLEST || frame.height >= SMALLEST)) now.current.onDraw(frame);
        } else if (moved.current) now.current.onDone(d.before);
      },
      onPanResponderTerminate: end,
    });
  }, []);

  return (
    <View style={{ alignSelf: "center", width: size.width, height: size.height }}>
      <Image source={{ uri }} style={size} resizeMode="stretch" accessibilityLabel="Picture" accessible />
      <Shapes size={size} items={items} selected={selected} draft={draft} />
      {/* What a screen reader finds: one thing for each box. */}
      {items.map(({ key, mask: { shape, numbers } }) => {
        if (!shape || shape.kind === "text") return null;
        const f = frameOf(shape);
        return <View key={key} pointerEvents="none" accessible accessibilityRole="button" accessibilityLabel={`Box ${numbers.join(", ")}`} accessibilityState={{ selected: selected === key }} style={{ position: "absolute", left: f.left * size.width, top: f.top * size.height, width: f.width * size.width, height: f.height * size.height }} />;
      })}
      {/* The finger's place is read from this view, so it has no children. */}
      <View {...responder.panHandlers} accessible accessibilityLabel="Boxes on the picture" style={{ position: "absolute", left: 0, top: 0, ...size }} />
    </View>
  );
}

function Shapes({ size, items, selected, draft }: { size: Size; items: Item[]; selected: number | null; draft: Box | null }) {
  const { c } = useTheme();
  const { width: w, height: h } = size;
  return (
    <Svg style={{ position: "absolute", left: 0, top: 0 }} width={w} height={h}>
      {items.map(({ key, mask: { shape, numbers } }) => {
        if (!shape) return null;
        if (shape.kind === "text") return <ShapeText key={key} shape={shape} size={size} />;
        const on = selected === key;
        return (
          <G key={key}>
            <Area shape={shape} size={size} fill={on ? c.maskAsk : c.mask} stroke={c.maskLine} strokeWidth={on ? 3 : 1.5} />
            <Mark shape={shape} size={size} color={c.maskLine}>{numbers.join(", ")}</Mark>
          </G>
        );
      })}
      {draft && <Rect x={draft.left * w} y={draft.top * h} width={draft.width * w} height={draft.height * h} fill={c.maskAsk} fillOpacity={0.6} stroke={c.maskLine} strokeWidth={1.5} strokeDasharray="4 3" />}
    </Svg>
  );
}

/** A rectangle, ellipse or polygon. A turn goes round its top left corner, as in Anki. */
function Area({ shape, size: { width: w, height: h }, ...paint }: { shape: AreaShape; size: Size; fill: string; stroke: string; strokeWidth: number }) {
  if (shape.kind === "polygon") return <Polygon {...paint} strokeLinejoin="round" points={shape.points.map(([x, y]) => `${x * w},${y * h}`).join(" ")} />;
  const [x, y] = [shape.left * w, shape.top * h];
  const transform = shape.angle ? `rotate(${shape.angle} ${x} ${y})` : undefined;
  if (shape.kind === "rect") return <Rect {...paint} x={x} y={y} width={shape.width * w} height={shape.height * h} transform={transform} />;
  return <Ellipse {...paint} cx={x + shape.rx * w} cy={y + shape.ry * h} rx={shape.rx * w} ry={shape.ry * h} transform={transform} />;
}

/** The number of a box, in its middle. */
function Mark({ shape, size: { width: w, height: h }, color, children }: { shape: Shape; size: Size; color: string; children: string }) {
  const box = frameOf(shape);
  const size = Math.min(box.width * w, box.height * h) * 0.6;
  return (
    <SvgText x={(box.left + box.width / 2) * w} y={(box.top + box.height / 2) * h + size * 0.35} fontSize={size} fontFamily={font.displayBlack} textAnchor="middle" fill={color}>
      {children}
    </SvgText>
  );
}

/** A label of the picture, black on a white edge as Anki draws it. */
function ShapeText({ shape, size: { width: w, height: h } }: { shape: TextShape; size: Size }) {
  const { c } = useTheme();
  const [x, y] = [shape.left * w, shape.top * h];
  const letters = shape.size * h;
  const text = (props: { fill: string; stroke?: string; strokeWidth?: number }) => (
    <SvgText x={x} y={y} fontSize={letters} fontFamily={font.ui} transform={shape.angle ? `rotate(${shape.angle} ${x} ${y})` : undefined} {...props}>
      {shape.text.split("\n").map((line, i) => <TSpan key={i} x={x} dy={i === 0 ? letters * 0.9 : letters * 1.2}>{line}</TSpan>)}
    </SvgText>
  );
  return (
    <G>
      {text({ fill: c.maskHalo, stroke: c.maskHalo, strokeWidth: letters * 0.3 })}
      {text({ fill: c.maskLine })}
    </G>
  );
}
