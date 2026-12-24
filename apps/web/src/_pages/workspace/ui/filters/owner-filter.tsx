import type { BoardListFilter } from "@tabula/contracts/http/boards";
import { useState } from "react";

import { FilterButton } from "@/shared/ui/filter-button";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/shared/ui/menu";

import { ownerLabels } from "../../model/filter";
import { FilterValueProps } from "./filter-value-props";

const OwnerFilter = ({
  value,
  onValueChange,
}: FilterValueProps<BoardListFilter>) => {
  const [open, setOpen] = useState(false);
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <FilterButton text={`Владелец: ${ownerLabels[value]}`} open={open} />
        }
      />
      <MenuContent>
        <MenuRadioGroup<BoardListFilter>
          value={value}
          onValueChange={onValueChange}
        >
          <MenuRadioItem value="all">Все</MenuRadioItem>
          <MenuRadioItem value="mine">Я</MenuRadioItem>
          <MenuRadioItem value="shared">Другие</MenuRadioItem>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};

export default OwnerFilter;
