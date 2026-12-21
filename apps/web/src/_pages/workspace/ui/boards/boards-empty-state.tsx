import { LayoutGrid } from "lucide-react";

import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";

const BoardsEmptyState = ({
  creating,
  onCreate,
}: {
  creating: boolean;
  onCreate: () => void;
}) => {
  return (
    <section className="border-border flex min-h-0 min-w-0 flex-1 items-center justify-center rounded-lg border border-dashed bg-(--color-surface)">
      <EmptyState
        icon={<LayoutGrid />}
        title="Досок пока нет"
        description="Создайте первую доску и пригласите команду"
        action={
          <Button variant="accent" loading={creating} onClick={onCreate}>
            Создать доску
          </Button>
        }
      />
    </section>
  );
};

export default BoardsEmptyState;
