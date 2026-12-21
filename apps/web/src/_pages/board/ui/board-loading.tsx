import { useEffect, useRef, useState } from "react";

export type BoardProgress = { percent: number; failed: boolean };

function ProgressTrack({ percent }: { percent: number }) {
  const fill = useRef<HTMLDivElement>(null);
  const goal = useRef(percent);

  useEffect(() => {
    goal.current = percent;
  }, [percent]);

  useEffect(() => {
    const element = fill.current;
    if (!element) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let shown = 0;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const step = Math.min((now - last) / 1000, 0.1);
      last = now;
      const target = goal.current;
      if (still) {
        shown = target;
      } else if (shown < target) {
        shown = Math.min(
          target,
          shown + Math.max((target - shown) * 8, 30) * step,
        );
      } else if (target < 100) {
        const cap = Math.min(target + 20, 95);
        if (shown < cap) shown += (cap - shown) * 0.5 * step;
      }
      element.style.width = `${shown}%`;
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      aria-hidden="true"
      className="bg-muted h-[4px] w-full overflow-hidden rounded-full"
    >
      <div
        ref={fill}
        data-slot="progress-fill"
        className="bg-foreground h-full rounded-full"
        style={{ width: "0%" }}
      />
    </div>
  );
}

export function BoardLoading({ percent }: { percent: number }) {
  const finished = percent >= 100;
  const [gone, setGone] = useState(finished);

  useEffect(() => {
    if (!finished) return;
    const timer = window.setTimeout(() => setGone(true), 500);
    return () => window.clearTimeout(timer);
  }, [finished]);

  if (finished && gone) return null;

  return (
    <div
      data-finished={finished || undefined}
      className="bg-background absolute inset-0 z-50 flex items-center justify-center p-(--space-16) transition-opacity delay-200 duration-300 ease-out data-finished:pointer-events-none data-finished:opacity-0 motion-reduce:transition-none"
    >
      <div className="flex w-fit flex-col items-stretch gap-(--space-20)">
        <p className="text-foreground [letter-spacing:var(--tracking-heading-2)] whitespace-nowrap [font:var(--type-heading-2-mobile)]">
          <span className="font-semibold">Tabula</span>
        </p>
        <progress
          aria-label="Загрузка доски"
          max={100}
          value={percent}
          className="sr-only"
        />
        <ProgressTrack percent={percent} />
      </div>
    </div>
  );
}
