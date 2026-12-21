"use client";

import { useBoard } from "apeiro/react";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";

import { IconButton } from "@/shared/ui/icon-button";

import {
  useFollow,
  useFollowAcrossTabs,
  useFollowedPeer,
} from "../../model/follow";

// Наблюдение за участником, как в Figma: на своём холсте видно то же, что у него, вокруг
// холста рамка его цвета. Камеру ведёт движок (board.presence.follow): он вписывает вид
// участника в холст, плавно идёт за ним и кончает слежение, когда камеру сдвинул
// пользователь или код, или когда участник ушёл. Здесь — рамка, плашка, Escape и клик
// по холсту.
export function FollowPeer() {
  const board = useBoard();
  const peer = useFollowedPeer();
  const follow = useFollow();
  const following = peer !== null;
  useFollowAcrossTabs();

  useEffect(() => {
    if (!following) return;
    const { presence } = board;
    // Пока следим, свой курсор у остальных не показываем: мышь стоит, а смотрим чужое.
    presence.setCursorHidden(true);
    // На перехвате: подсказка у аватара, по которому только что нажали, гасит Escape
    // и дальше его не пускает, а наблюдение должно кончиться с первого нажатия.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") presence.follow(null);
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      presence.setCursorHidden(false);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [board, following]);

  if (!peer) return null;

  return (
    <>
      <ObserverLayer />
      <div
        className="pointer-events-none absolute inset-0 z-[15] border-[3px]"
        style={{ borderColor: peer.color }}
      />
      {/* Ряд той же высоты и с тем же отступом, что у панелей шапки: компактная плашка
          стоит по центру их линии, а не внутри рамки, которая сдвинула бы её на свою толщину. */}
      <div className="pointer-events-none absolute top-[var(--space-16)] left-1/2 z-20 flex h-[44px] -translate-x-1/2 items-center">
        <output
          className="pointer-events-auto flex min-w-0 items-center gap-[var(--space-4)] rounded-full py-[2px] pr-[2px] pl-[var(--space-12)] text-white shadow-[var(--shadow-floating)] [font:var(--type-label)]"
          style={{ backgroundColor: peer.color }}
        >
          <span className="truncate">Слежение: {peer.name}</span>
          <IconButton
            aria-label="Перестать следовать"
            onClick={() => follow(null)}
            className="size-[24px] rounded-full text-white hover:not-disabled:bg-white/20 focus-visible:bg-white/20"
          >
            <X strokeWidth={2} />
          </IconButton>
        </output>
      </div>
    </>
  );
}

// Прозрачный слой над холстом, но под всеми панелями: у .ap-ui свой z-index, и
// отрицательный внутри него остаётся выше холста. Клик или прокрутка по холсту выходят
// из наблюдения, как в Figma, а не выделяют элемент и не двигают камеру.
function ObserverLayer() {
  const follow = useFollow();
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = layer.current;
    if (!element) return;
    // Не пассивный: иначе Ctrl+колесо масштабировало бы страницу, а не выходило.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      follow(null);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [follow]);

  return (
    <div
      ref={layer}
      aria-hidden="true"
      data-observer-layer=""
      onPointerDown={() => follow(null)}
      className="absolute inset-0 -z-10 touch-none"
    />
  );
}
