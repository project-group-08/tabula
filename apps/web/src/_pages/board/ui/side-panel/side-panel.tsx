"use client";

import { X } from "lucide-react";
import {
  useEffect,
  useId,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

import { IconButton } from "@/shared/ui/icon-button";
import { Tooltip } from "@/shared/ui/tooltip";

type SidePanelProps = Omit<
  ComponentPropsWithoutRef<"aside">,
  "title" | "children" | "className" | "aria-labelledby"
> & {
  title: string;
  onClose: () => void;
  // Escape закрывает панель, только если поверх неё ничего не открыто (диалог, карточка
  // комментария): иначе одно нажатие закрыло бы оба.
  closeOnEscape?: boolean;
  children: ReactNode;
};

// Панель слева под шапкой доски, высота по содержимому. Над кнопками отмены внизу
// слева остаётся место. Клик по холсту её не закрывает: с открытой историей или
// списком комментариев двигают холст и смотрят найденное.
export function SidePanel({
  title,
  onClose,
  closeOnEscape = true,
  children,
  ...attributes
}: SidePanelProps) {
  const titleId = useId();

  useEffect(() => {
    if (!closeOnEscape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // В поле ввода и в тексте на холсте Escape завершает ввод, а не закрывает панель.
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, [contenteditable]")
      )
        return;
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeOnEscape, onClose]);

  return (
    <aside
      {...attributes}
      aria-labelledby={titleId}
      className="border-border bg-background text-foreground absolute top-[72px] left-[var(--space-16)] z-20 box-border flex max-h-[calc(100%-144px)] w-[320px] max-w-[calc(100%-var(--space-32))] flex-col overflow-hidden rounded-[var(--radius-md)] border shadow-[var(--shadow-floating)]"
    >
      <header className="flex shrink-0 items-start gap-[var(--space-8)] py-[var(--space-12)] pr-[var(--space-8)] pl-[var(--space-16)]">
        <h2
          id={titleId}
          className="min-w-0 flex-1 pt-[6px] [overflow-wrap:anywhere] [font:var(--type-label)]"
        >
          {title}
        </h2>
        <Tooltip label="Закрыть" side="bottom">
          <IconButton aria-label="Закрыть панель" onClick={onClose}>
            <X size={16} strokeWidth={2} />
          </IconButton>
        </Tooltip>
      </header>
      <div className="flex min-h-0 flex-1 [scrollbar-width:thin] flex-col overflow-y-auto px-[var(--space-8)] pb-[var(--space-8)]">
        {children}
      </div>
    </aside>
  );
}
