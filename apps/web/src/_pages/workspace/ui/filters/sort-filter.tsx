import type { BoardListSort } from "@tabula/contracts/http/boards";
import { useState } from "react";

import { FilterButton } from "@/shared/ui/filter-button";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/shared/ui/menu";

import { sortLabels } from "../../model/filter";
import { FilterValueProps } from "./filter-value-props";

const SortedFilter = ({
  value,
  onValueChange,
}: FilterValueProps<BoardListSort>) => {
  const [open, setOpen] = useState(false);
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={<FilterButton text={sortLabels[value]} open={open} />}
      />
      <MenuContent>
        <MenuRadioGroup<BoardListSort>
          value={value}
          onValueChange={onValueChange}
        >
          <MenuRadioItem value="updated">{sortLabels.updated}</MenuRadioItem>
          <MenuRadioItem value="created">{sortLabels.created}</MenuRadioItem>
          <MenuRadioItem value="title">{sortLabels.title}</MenuRadioItem>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};

export default SortedFilter;
