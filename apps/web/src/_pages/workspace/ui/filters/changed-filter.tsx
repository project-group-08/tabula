import type { BoardListChanged } from "@tabula/contracts/http/boards";
import { useState } from "react";

import { FilterButton } from "@/shared/ui/filter-button";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/shared/ui/menu";

import { changedLabels } from "../../model/filter";
import { FilterValueProps } from "./filter-value-props";

const ChangedFilter = ({
  value,
  onValueChange,
}: FilterValueProps<BoardListChanged>) => {
  const [open, setOpen] = useState(false);
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <FilterButton
            text={`Изменены: ${changedLabels[value]}`}
            open={open}
          />
        }
      />
      <MenuContent>
        <MenuRadioGroup<BoardListChanged>
          value={value}
          onValueChange={onValueChange}
        >
          <MenuRadioItem value="any">За всё время</MenuRadioItem>
          <MenuRadioItem value="day">За сутки</MenuRadioItem>
          <MenuRadioItem value="week">За неделю</MenuRadioItem>
          <MenuRadioItem value="month">За месяц</MenuRadioItem>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};

export default ChangedFilter;
