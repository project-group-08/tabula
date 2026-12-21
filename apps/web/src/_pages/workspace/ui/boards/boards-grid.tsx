import type { BoardListItem } from "@tabula/contracts/http/boards";
import { MoreHorizontal } from "lucide-react";

import { routes } from "@/shared/routes";
import { BoardCard } from "@/shared/ui/board-card";
import { BoardMenu } from "@/shared/ui/board-menu";
import { IconButton } from "@/shared/ui/icon-button";

import { formatUpdated } from "../../lib/format-updated";

type BoardsGridProps =
  | { loading: true }
  | {
      loading?: false;
      boards: BoardListItem[];
      onRename: (board: BoardListItem) => void;
      onCopy: (board: BoardListItem) => void;
      onDelete: (board: BoardListItem) => void;
    };

const BoardsGrid = (props: BoardsGridProps) => {
  return (
    <ul className="grid grid-cols-1 gap-(--space-16) sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {props.loading
        ? Array.from({ length: 8 }, (_, index) => (
            <li key={index}>
              <BoardCard loading />
            </li>
          ))
        : props.boards.map((board) => (
            <li key={board.id}>
              <BoardCard
                title={board.title}
                meta={`Изменена ${formatUpdated(new Date(board.updatedAt))}`}
                href={routes.board(board.id)}
                preview={
                  <div className="from-muted size-full bg-linear-148 from-14% to-(--color-surface) to-86%" />
                }
                menu={
                  <BoardMenu
                    href={routes.board(board.id)}
                    labels={{
                      open: "Открыть",
                      rename: "Переименовать",
                      copy: "Копировать",
                      delete: "Удалить",
                    }}
                    onCopy={() => props.onCopy(board)}
                    onDelete={() => props.onDelete(board)}
                    onRename={() => props.onRename(board)}
                    trigger={
                      <IconButton
                        aria-label={`Действия с доской ${board.title}`}
                        className="data-[popup-open]:bg-muted-hover"
                      >
                        <MoreHorizontal strokeWidth={1.5} />
                      </IconButton>
                    }
                  />
                }
              />
            </li>
          ))}
    </ul>
  );
};

export default BoardsGrid;
