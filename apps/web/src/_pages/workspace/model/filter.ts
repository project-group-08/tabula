import type {
  BoardListChanged,
  BoardListFilter,
  BoardListSort,
} from "@tabula/contracts/http/boards";

export interface Filters {
  search: string;
  filter: BoardListFilter;
  changed: BoardListChanged;
  sort: BoardListSort;
}

export const ownerLabels: Record<BoardListFilter, string> = {
  all: "все",
  mine: "я",
  shared: "другие",
};

export const changedLabels: Record<BoardListChanged, string> = {
  any: "за всё время",
  day: "за сутки",
  week: "за неделю",
  month: "за месяц",
};

export const sortLabels: Record<BoardListSort, string> = {
  updated: "Сначала новые",
  created: "Недавно созданные",
  title: "По названию",
};
