"use client";

import type { Vec2 } from "apeiro";
import { useLayoutEffect, useRef, type ReactNode } from "react";

import { PIN_SIZE } from "../../config/comments";

const CARD_WIDTH = 288;
const GAP = 4;
const MARGIN = 16;
const OPEN_DURATION = 220;

export function CommentCard({
  pin,
  pinWidth = PIN_SIZE,
  label,
  compact = false,
  children,
}: {
  pin: Vec2;
  pinWidth?: number;
  label: string;
  compact?: boolean;
  children: ReactNode;
}) {
  const fitsRight =
    pin.x + pinWidth + GAP + CARD_WIDTH + MARGIN <= window.innerWidth;
  const left = fitsRight
    ? pin.x + pinWidth + GAP
    : Math.max(MARGIN, pin.x - GAP - CARD_WIDTH);
  const top = Math.max(MARGIN, pin.y - PIN_SIZE);
  const ref = useRef<HTMLElement>(null);

  // Карточка вырастает из значка, как в Figma. Только при появлении: камера двигает
  // карточку вслед за значком, и повторять анимацию на каждый сдвиг нельзя.
  useLayoutEffect(() => {
    const card = ref.current;
    // В jsdom анимаций нет.
    if (!card || typeof card.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    card.animate(
      [
        { opacity: 0, transform: "scale(0.95)" },
        { opacity: 1, transform: "none" },
      ],
      // Та же кривая, что у раскрытия значка: быстрый старт и мягкая остановка.
      { duration: OPEN_DURATION, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
    );
  }, []);

  useLayoutEffect(() => {
    const card = ref.current;
    const layer = card?.offsetParent;
    if (!card || !(layer instanceof HTMLElement)) return;
    const lowest = layer.clientHeight - MARGIN - card.offsetHeight;
    card.style.top = `${Math.max(MARGIN, Math.min(top, lowest))}px`;
  });

  return (
    <section
      ref={ref}
      data-comment-keep=""
      aria-label={label}
      className={`border-border bg-background text-foreground pointer-events-auto absolute box-border flex max-h-[calc(100%-32px)] w-[288px] flex-col gap-[var(--space-16)] overflow-y-auto rounded-[var(--radius-md)] border shadow-[var(--shadow-floating)] ${compact ? "p-[1px]" : "p-[15px]"}`}
      // Точка, из которой карточка вырастает: угол со стороны значка.
      style={{
        left,
        top,
        transformOrigin: fitsRight ? "left top" : "right top",
      }}
    >
      {children}
    </section>
  );
}
