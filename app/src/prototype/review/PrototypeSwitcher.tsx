import { useEffect } from "react";
import { Button } from "react-aria-components";

export type VariantInfo = { id: string; name: string };

export function PrototypeSwitcher({
  variants,
  current,
  onChange,
}: {
  variants: VariantInfo[];
  current: string;
  onChange: (id: string) => void;
}) {
  const i = Math.max(0, variants.findIndex((v) => v.id === current));
  const go = (d: number) => onChange(variants[(i + d + variants.length) % variants.length].id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="proto-switch" role="group" aria-label="Prototype variants">
      <Button className="proto-arrow" aria-label="Previous variant" onPress={() => go(-1)}>←</Button>
      <span className="proto-label">
        {variants[i].id} · {variants[i].name}
      </span>
      <Button className="proto-arrow" aria-label="Next variant" onPress={() => go(1)}>→</Button>
    </div>
  );
}
