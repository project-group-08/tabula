import { BOARD_TITLE_MAX_LENGTH } from "@tabula/contracts/common";
import type {
  BoardListChanged,
  BoardListFilter,
  BoardListSort,
} from "@tabula/contracts/http/boards";
import { Dispatch, SetStateAction, useEffect, useRef } from "react";

import { SearchInput } from "@/shared/ui/search-input";

import { Filters } from "../../model/filter";
import ChangedFilter from "../filters/changed-filter";
import OwnerFilter from "../filters/owner-filter";
import SortedFilter from "../filters/sort-filter";

interface BoardsToolbarProps {
  filters: Filters;
  setFilters: Dispatch<SetStateAction<Filters>>;
}

const BoardsToolbar = ({ filters, setFilters }: BoardsToolbarProps) => {
  const handleSearchChange = (search: string) => {
    setFilters((current) => ({ ...current, search }));
  };
  const handleOwnerChange = (filter: BoardListFilter) => {
    setFilters((current) => ({ ...current, filter }));
  };

  const handleChangedChange = (changed: BoardListChanged) => {
    setFilters((current) => ({ ...current, changed }));
  };

  const handleSortChange = (sort: BoardListSort) => {
    setFilters((current) => ({ ...current, sort }));
  };

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-(--space-8)">
      <div className="w-full min-w-0 flex-1 sm:max-w-[320px]">
        <SearchInput
          ref={searchRef}
          shortcut="Ctrl K"
          placeholder="Поиск досок"
          clearLabel="Очистить поиск"
          value={filters.search}
          maxLength={BOARD_TITLE_MAX_LENGTH}
          onValueChange={handleSearchChange}
        />
      </div>

      <div className="flex shrink-0 items-center gap-(--space-8)">
        <OwnerFilter value={filters.filter} onValueChange={handleOwnerChange} />
        <ChangedFilter
          value={filters.changed}
          onValueChange={handleChangedChange}
        />
      </div>

      <div className="ml-auto">
        <SortedFilter value={filters.sort} onValueChange={handleSortChange} />
      </div>
    </div>
  );
};

export default BoardsToolbar;
