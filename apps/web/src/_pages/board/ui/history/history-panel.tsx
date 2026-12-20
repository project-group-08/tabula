"use client";

import { VersionItem } from "@/shared/ui/version-item";

import { formatVersionDate } from "../../lib/format-version-date";
import { useDismiss } from "../../lib/use-dismiss";
import { useBoardUi } from "../../model/board-ui";
import { useBoardVersions } from "../../model/versions";

export function HistoryPanel() {
  const open = useBoardUi((state) => state.historyOpen);
  if (!open) return null;
  return <HistoryPanelView />;
}

function HistoryPanelView() {
  const previewId = useBoardUi((state) => state.previewVersionId);
  const previewVersion = useBoardUi((state) => state.previewVersion);
  const versions = useBoardVersions();
  const close = useBoardUi((state) => state.closeHistory);
  const restoreOpen = useBoardUi((state) => state.restoreOpen);

  useDismiss(!restoreOpen, close, "data-history-keep");

  return (
    <aside
      aria-labelledby="board-history-title"
      data-history-keep=""
      className="border-border bg-background text-foreground absolute top-[72px] bottom-[72px] left-[var(--space-16)] z-10 box-border flex w-[320px] max-w-[calc(100%-var(--space-32))] flex-col gap-[var(--space-12)] rounded-[var(--radius-md)] border p-[15px] shadow-[var(--shadow-floating)]"
    >
      <h2 id="board-history-title" className="[font:var(--type-heading-3)]">
        История
      </h2>
      <ol className="-mx-[var(--space-8)] flex min-h-0 flex-1 list-none flex-col overflow-y-auto px-[var(--space-8)]">
        <li>
          <VersionItem
            title="Текущая версия"
            selected={previewId === null}
            lineBottom={versions.length > 0}
            onSelect={() => previewVersion(null)}
          />
        </li>
        {versions.map((version, index) => (
          <li key={version.id}>
            <VersionItem
              title={formatVersionDate(version.createdAt)}
              selected={previewId === version.id}
              lineTop
              lineBottom={index < versions.length - 1}
              onSelect={() => previewVersion(version.id)}
            />
          </li>
        ))}
      </ol>
      {versions.length === 0 && (
        <p className="text-muted-foreground [font:var(--type-caption)]">
          {"Сохранённых версий пока нет"}
        </p>
      )}
    </aside>
  );
}
