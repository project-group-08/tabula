"use client";

import { documentFromSnapshot } from "@tabula/board-doc";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Board as ApeiroBoard } from "apeiro/react";
import { useMemo, useState } from "react";

import {
  boardVersionSnapshotQueryOptions,
  boardVersionsQueryOptions,
} from "@/shared/api";
import { useTheme } from "@/shared/lib/theme";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/shared/ui/dialog";

import { useRestoreVersion } from "../../api/restore-version";
import { boardConfig } from "../../config/board";
import { formatDayTime } from "../../lib/format-date";
import { restoreConfirmation } from "../../lib/version-messages";
import { useBoardSession } from "../../model/board-session";
import { useBoardUi } from "../../model/board-ui";
import { usePresencePeers } from "../../model/presence";

// Версию показываем отдельным движком поверх живой доски: живая остаётся подключённой,
// и после выхода из просмотра не нужно синхронизироваться заново.
export function VersionPreview() {
  const previewId = useBoardUi((state) => state.previewVersionId);
  // Список версий запрашиваем, только когда версию открыли.
  if (previewId === null) return null;
  return <VersionPreviewView previewId={previewId} />;
}

function VersionPreviewView({ previewId }: { previewId: string }) {
  const { boardId, readOnly } = useBoardSession();
  const versions = useInfiniteQuery(boardVersionsQueryOptions(boardId));
  const found = versions.data?.pages
    .flatMap((page) => page.items)
    .find(({ id }) => id === previewId);
  const [seen, setSeen] = useState(found);
  if (found && found !== seen) setSeen(found);
  const version = found ?? (seen?.id === previewId ? seen : undefined);

  if (!version) return null;
  return (
    <div className="absolute inset-0 z-10">
      <VersionCanvas
        key={version.id}
        boardId={boardId}
        versionId={version.id}
      />
      <VersionBanner
        boardId={boardId}
        versionId={version.id}
        createdAt={new Date(version.createdAt)}
        readOnly={readOnly}
      />
    </div>
  );
}

function VersionCanvas({
  boardId,
  versionId,
}: {
  boardId: string;
  versionId: string;
}) {
  const { theme } = useTheme();
  const snapshot = useQuery(
    boardVersionSnapshotQueryOptions(boardId, versionId),
  );
  // У документа нет провайдера и подписок: после просмотра его соберёт сборщик мусора.
  // Явный destroy в эффекте сломал бы повторный запуск эффектов в StrictMode.
  const document = useMemo(
    () => (snapshot.data ? documentFromSnapshot(snapshot.data) : null),
    [snapshot.data],
  );

  if (snapshot.isError) {
    return (
      <div className="bg-background flex h-full w-full items-center justify-center">
        <p className="text-muted-foreground [font:var(--type-body-s)]">
          Не удалось загрузить версию
        </p>
      </div>
    );
  }
  if (!document) {
    return <div className="bg-background h-full w-full" />;
  }
  return (
    <ApeiroBoard
      className="h-full w-full"
      config={{ ...boardConfig, theme, readOnly: true }}
      collaboration={{ document, showPresence: false }}
    />
  );
}

function VersionBanner({
  boardId,
  versionId,
  createdAt,
  readOnly,
}: {
  boardId: string;
  versionId: string;
  createdAt: Date;
  readOnly: boolean;
}) {
  const previewVersion = useBoardUi((state) => state.previewVersion);
  const restoreOpen = useBoardUi((state) => state.restoreOpen);
  const setRestoreOpen = useBoardUi((state) => state.setRestoreOpen);
  const others = usePresencePeers().filter(
    (peer) => !peer.isCurrentUser,
  ).length;
  const restore = useRestoreVersion(boardId, versionId, createdAt);
  const confirmation = restoreConfirmation(createdAt, others);

  return (
    <output className="border-border bg-background text-foreground absolute bottom-[68px] left-1/2 z-10 box-border flex max-w-[calc(100%-var(--space-32))] -translate-x-1/2 flex-wrap items-center gap-[var(--space-8)] rounded-[var(--radius-md)] border py-[3px] pr-[3px] pl-[11px]">
      <span className="[font:var(--type-label)]">
        {`Версия от ${formatDayTime(createdAt)}`}
      </span>
      <Button variant="ghost" onClick={() => previewVersion(null)}>
        К текущей версии
      </Button>
      {!readOnly && (
        <Dialog open={restoreOpen} onOpenChange={setRestoreOpen}>
          <Button variant="accent" onClick={() => setRestoreOpen(true)}>
            Восстановить
          </Button>
          <DialogContent
            title={confirmation.title}
            description={confirmation.description}
            actions={
              <>
                <DialogClose render={<Button variant="outline" />}>
                  Отмена
                </DialogClose>
                <Button
                  variant="accent"
                  loading={restore.isPending}
                  onClick={() => restore.mutate()}
                >
                  Восстановить
                </Button>
              </>
            }
          />
        </Dialog>
      )}
    </output>
  );
}
