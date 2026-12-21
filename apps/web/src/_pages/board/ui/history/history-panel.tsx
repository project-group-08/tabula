"use client";

import type { UserSummary } from "@tabula/contracts/common";
import type { BoardVersion } from "@tabula/contracts/http/versions";
import { presenceColor } from "@tabula/contracts/ws";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronRight, Clock, History } from "lucide-react";
import { useId, useState } from "react";

import { boardVersionsQueryOptions } from "@/shared/api";
import { Avatar } from "@/shared/ui/avatar";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { Skeleton } from "@/shared/ui/skeleton";
import { VersionItem } from "@/shared/ui/version-item";

import { versionCount } from "../../lib/counts";
import { formatTime } from "../../lib/format-date";
import { groupByDay, type DayGroup } from "../../lib/group-by-day";
import { nameInitial } from "../../lib/name-initial";
import { useBoardSession } from "../../model/board-session";
import { useBoardUi } from "../../model/board-ui";
import { SidePanel } from "../side-panel/side-panel";

// Список версий запрашиваем, только пока панель открыта.
export function HistoryPanel() {
  const open = useBoardUi((state) => state.sidePanel === "history");
  if (!open) return null;
  return <HistoryPanelView />;
}

function HistoryPanelView() {
  const { boardId } = useBoardSession();
  const previewId = useBoardUi((state) => state.previewVersionId);
  const previewVersion = useBoardUi((state) => state.previewVersion);
  const close = useBoardUi((state) => state.closeHistory);
  const restoreOpen = useBoardUi((state) => state.restoreOpen);
  const query = useInfiniteQuery(boardVersionsQueryOptions(boardId));
  const versions = query.data?.pages.flatMap((page) => page.items) ?? [];
  const days = groupByDay(versions, (version) => new Date(version.createdAt));
  // Что пользователь сам раскрыл или свернул; остальные дни раскрыты, только если
  // это последний день или в нём открытая версия.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  return (
    <SidePanel title="История" onClose={close} closeOnEscape={!restoreOpen}>
      <VersionItem
        title="Текущая версия"
        selected={previewId === null}
        onSelect={() => previewVersion(null)}
      />
      {days.map((day, index) => (
        <DayNode
          key={day.key}
          day={day}
          expanded={
            toggled[day.key] ??
            (index === 0 || day.items.some(({ id }) => id === previewId))
          }
          onToggle={(expanded) =>
            setToggled((state) => ({ ...state, [day.key]: expanded }))
          }
          previewId={previewId}
          onSelect={previewVersion}
        />
      ))}
      {query.isPending && (
        <output
          aria-label="Загружаем историю"
          className="flex flex-col gap-[var(--space-8)] px-[var(--space-8)] pt-[var(--space-12)]"
        >
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-[48px] w-full" />
          ))}
        </output>
      )}
      {query.isError && (
        <div className="flex flex-col items-start gap-[var(--space-8)] px-[var(--space-8)] pt-[var(--space-12)]">
          <p className="text-muted-foreground [font:var(--type-body-s)]">
            Не удалось загрузить историю
          </p>
          <Button
            variant="outline"
            size="small"
            onClick={() => void query.refetch()}
          >
            Повторить
          </Button>
        </div>
      )}
      {query.isSuccess && versions.length === 0 && (
        <EmptyState
          as="h3"
          icon={<History strokeWidth={1.5} />}
          title="Сохранённых версий пока нет"
          description="Версия появится сама, пока на доске работают, и когда все с неё уйдут"
          className="py-[var(--space-24)]"
        />
      )}
      {query.hasNextPage && (
        <Button
          variant="ghost"
          className="mt-[var(--space-8)]"
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Показать ещё
        </Button>
      )}
    </SidePanel>
  );
}

// Узел дерева: день с числом версий, под ним ветки версий на общей линии.
function DayNode({
  day,
  expanded,
  onToggle,
  previewId,
  onSelect,
}: {
  day: DayGroup<BoardVersion>;
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  previewId: string | null;
  onSelect: (versionId: string) => void;
}) {
  const listId = useId();

  return (
    <section aria-label={day.heading} className="flex flex-col">
      {/* День прилипает к верху, пока листают его версии. */}
      <h3 className="bg-background sticky top-0 z-10">
        <button
          type="button"
          aria-label={`${day.heading}, ${versionCount(day.items.length)}`}
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => onToggle(!expanded)}
          className="hover:bg-muted relative flex h-[36px] w-full cursor-pointer items-center gap-[var(--space-8)] rounded-[var(--radius-sm)] border-0 bg-transparent py-0 pr-[var(--space-8)] pl-[var(--space-8)] text-left focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-2 focus-visible:outline-transparent"
        >
          <ChevronRight
            aria-hidden="true"
            size={16}
            strokeWidth={2}
            className={`text-muted-foreground shrink-0 motion-safe:transition-transform ${expanded ? "rotate-90" : ""}`}
          />
          <span className="text-foreground min-w-0 flex-1 truncate [font:var(--type-label)]">
            {day.heading}
          </span>
          <span className="text-muted-foreground shrink-0 [font:var(--type-caption)]">
            {versionCount(day.items.length)}
          </span>
          {/* Начало ствола: от стрелки к первой ветке. */}
          {expanded && (
            <span
              aria-hidden="true"
              className="bg-border absolute top-[28px] bottom-0 left-[15.5px] w-px"
            />
          )}
        </button>
      </h3>
      <ol id={listId} hidden={!expanded} className="list-none p-0">
        {day.items.map((version, index) => (
          <li key={version.id} className="relative pl-[16px]">
            {/* Ствол идёт до последней версии, к каждой версии отходит ветка. */}
            <span aria-hidden="true">
              <span
                className={`bg-border absolute top-0 left-[15.5px] w-px ${index === day.items.length - 1 ? "h-[18px]" : "bottom-0"}`}
              />
              <span className="bg-border absolute top-[17.5px] left-[16px] h-px w-[12px]" />
            </span>
            <VersionRow
              version={version}
              selected={previewId === version.id}
              onSelect={() => onSelect(version.id)}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

// Старый сервер присылает только самого активного автора, без списка.
function editorsOf(version: BoardVersion): UserSummary[] {
  if (version.editors.length > 0) return version.editors;
  return version.author ? [version.author] : [];
}

// Версии сохраняет сервер сам, поэтому под временем не «кто сохранил», а все, кто
// правил доску с прошлой версии, от самого активного.
function VersionRow({
  version,
  selected,
  onSelect,
}: {
  version: BoardVersion;
  selected: boolean;
  onSelect: () => void;
}) {
  const editors = editorsOf(version);
  return (
    <VersionItem
      title={formatTime(new Date(version.createdAt))}
      author={
        editors.length > 0
          ? editors.map(({ name }) => name).join(", ")
          : "Без изменений"
      }
      authorAvatar={<EditorAvatars editors={editors} />}
      selected={selected}
      onSelect={onSelect}
    />
  );
}

const MAX_EDITOR_AVATARS = 3;

// Стопка маленьких аватаров. AvatarGroup не подходит: он список (ul), а строка
// версии целиком кнопка. Белое кольцо, как в AvatarGroup, разделяет аватары и
// отделяет их от серого фона выбранной строки. Без изменений вместо аватаров часы.
function EditorAvatars({ editors }: { editors: UserSummary[] }) {
  if (editors.length === 0)
    return (
      <span className="bg-muted text-muted-foreground inline-flex size-[20px] items-center justify-center rounded-full shadow-[0_0_0_2px_var(--color-background)]">
        <Clock size={12} strokeWidth={2} />
      </span>
    );
  return (
    <span className="flex">
      {editors.slice(0, MAX_EDITOR_AVATARS).map((editor) => (
        <span key={editor.id} className="flex w-[15px] shrink-0 last:w-[20px]">
          <span className="flex rounded-full shadow-[0_0_0_2px_var(--color-background)]">
            <Avatar
              name={editor.name}
              fallback={nameInitial(editor.name)}
              size="small"
              color={presenceColor(editor.id)}
              decorative
            />
          </span>
        </span>
      ))}
    </span>
  );
}
