import type { Vec2 } from "apeiro";
import { useLayoutEffect, useRef, useState } from "react";

import { Avatar } from "@/shared/ui/avatar";

import { PIN_SIZE } from "../../config/comments";
import { replyCount } from "../../lib/counts";
import { canMeasureText, measureTextWidth } from "../../lib/measure-text-width";
import { nameInitial } from "../../lib/name-initial";

// Сдвиг меньше этого считаем кликом, а не переносом.
const DRAG_THRESHOLD = 3;
// Самое широкое превью при наведении.
const PREVIEW_MAX_WIDTH = 240;
// Каждый следующий аватар в значке заходит на предыдущий: виден на 22 px из 32.
const AVATAR_STEP = 22;

// Ширина значка: карточка встаёт справа от него и не должна его закрывать.
export function pinWidth(people: number) {
  return PIN_SIZE + (Math.max(1, people) - 1) * AVATAR_STEP;
}

export type PinPerson = { name: string; color?: string };

// Что видно, когда значок раскрывается при наведении: начало ветки и сколько в ней ответов.
export type PinPreview = {
  time: string;
  dateTime: string;
  text: string;
  replies: number;
};

export type PinDrag = {
  move: (from: Vec2, to: Vec2) => void;
  drop: () => void;
  cancel: () => void;
};

export function CommentPin({
  at,
  people,
  preview,
  open,
  muted = false,
  onClick,
  drag,
}: {
  at: Vec2;
  // Автор первым, за ним ответившие; цвет у каждого как у его курсора.
  people: [PinPerson, ...PinPerson[]];
  preview?: PinPreview;
  open: boolean;
  muted?: boolean;
  onClick?: () => void;
  drag?: PinDrag;
}) {
  const gesture = useRef<{ from: Vec2; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [author] = people;
  const replies = preview?.replies ?? 0;
  // Открытая ветка уже видна в карточке, а тащимый значок не должен расти под курсором.
  const expandable = preview !== undefined && !open && !dragging;
  const content = useRef<HTMLSpanElement>(null);

  // Превью по ширине текста: перенесённые строки короче блока, и без подгонки отступ
  // справа выходил шире, чем слева.
  useLayoutEffect(() => {
    const box = content.current;
    if (!box || !canMeasureText()) return;
    const fit = () => {
      box.style.width = "";
      box.style.width = `${measureTextWidth(box, PREVIEW_MAX_WIDTH)}px`;
    };
    fit();
    // Пока шрифт грузится, строки другой ширины: после загрузки меряем заново.
    void document.fonts.ready.then(fit);
  }, [preview?.text, preview?.time, author.name, replies]);

  return (
    <button
      type="button"
      data-comment-keep=""
      aria-label={`Комментарий: ${author.name}${replies > 0 ? `, ${replyCount(replies)}` : ""}`}
      aria-expanded={open}
      onPointerDown={(event) => {
        if (!drag || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture.current = {
          from: { x: event.clientX, y: event.clientY },
          moved: false,
        };
      }}
      onPointerMove={(event) => {
        const current = gesture.current;
        if (!current || !drag) return;
        const to = { x: event.clientX, y: event.clientY };
        if (
          !current.moved &&
          Math.hypot(to.x - current.from.x, to.y - current.from.y) <
            DRAG_THRESHOLD
        )
          return;
        if (!current.moved) setDragging(true);
        current.moved = true;
        drag.move(current.from, to);
      }}
      onPointerUp={() => {
        const moved = gesture.current?.moved ?? false;
        dragged.current = moved;
        gesture.current = null;
        setDragging(false);
        if (moved) drag?.drop();
      }}
      onPointerCancel={() => {
        const moved = gesture.current?.moved ?? false;
        gesture.current = null;
        setDragging(false);
        if (moved) drag?.cancel();
      }}
      onClick={() => {
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        onClick?.();
      }}
      // Нижний левый угол стоит в точке комментария: раскрываясь, значок растёт вверх и
      // вправо, а превью встаёт под аватарами, как в Figma. Размер, поля и аватары идут
      // по одной кривой, иначе раскрытие распадается на рывки.
      className={`group bg-background pointer-events-auto absolute box-border flex -translate-y-full touch-none flex-col items-start rounded-[20px] rounded-bl-[4px] border p-[3px] text-left shadow-[var(--shadow-floating)] hover:z-10 focus-visible:z-10 motion-safe:transition-[padding,box-shadow,border-color] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)] ${expandable ? "hover:p-[12px] hover:shadow-[0_8px_24px_0_var(--color-shadow)] focus-visible:p-[12px]" : ""} focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-2 focus-visible:outline-transparent ${drag ? "cursor-grab active:cursor-grabbing" : ""} ${muted ? "opacity-60" : ""} ${open ? "border-accent" : "border-border hover:border-dot"}`}
      style={{ left: at.x, top: at.y }}
    >
      <span aria-hidden="true" className="flex shrink-0">
        {people.map((person, index) => (
          <span
            // Порядок людей в значке не меняется местами: индекс годится как ключ.
            key={index}
            // Свёрнутый значок держит аватары внахлёст, раскрытый разводит их с отступом.
            className={`flex rounded-full ${index > 0 ? `-ml-[10px] shadow-[0_0_0_2px_var(--color-background)] motion-safe:transition-[margin] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)] ${expandable ? "group-hover:ml-[var(--space-4)] group-focus-visible:ml-[var(--space-4)]" : ""}` : ""}`}
          >
            <Avatar
              name={person.name}
              fallback={nameInitial(person.name)}
              color={person.color}
              decorative
            />
          </span>
        ))}
      </span>
      {preview && (
        // Сетка 0fr → 1fr растёт ровно до размера превью: max-width и max-height тянулись
        // к запасу и дёргались. Ширина по содержимому, но не больше 240 px; ширина задана
        // самому превью, поэтому текст не переносится заново на каждом кадре.
        // Текст проявляется чуть позже, когда место уже есть.
        <span
          aria-hidden="true"
          data-pin-preview=""
          className={`grid grid-cols-[0fr] grid-rows-[0fr] motion-safe:transition-[grid-template-columns,grid-template-rows] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)] ${expandable ? "group-hover:grid-cols-[1fr] group-hover:grid-rows-[1fr] group-focus-visible:grid-cols-[1fr] group-focus-visible:grid-rows-[1fr]" : ""}`}
        >
          <span className="min-h-0 min-w-0 overflow-hidden">
            <span
              ref={content}
              className={`text-foreground flex w-max max-w-[240px] translate-y-[4px] flex-col gap-[var(--space-4)] pt-[var(--space-12)] opacity-0 motion-safe:transition-[opacity,translate] motion-safe:duration-150 motion-safe:ease-out ${expandable ? "group-hover:translate-y-0 group-hover:opacity-100 group-hover:delay-75 group-hover:duration-200 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:delay-75 group-focus-visible:duration-200" : ""}`}
            >
              <span className="flex items-baseline gap-[var(--space-8)]">
                <span className="truncate [font:var(--type-label)]">
                  {author.name}
                </span>
                <time
                  dateTime={preview.dateTime}
                  className="text-muted-foreground shrink-0 [font:var(--type-caption)]"
                >
                  {preview.time}
                </time>
              </span>
              <span className="line-clamp-2 [overflow-wrap:anywhere] [font:var(--type-body-s)]">
                {preview.text}
              </span>
              {replies > 0 && (
                <span className="text-muted-foreground [font:var(--type-caption)]">
                  {replyCount(replies)}
                </span>
              )}
            </span>
          </span>
        </span>
      )}
    </button>
  );
}
