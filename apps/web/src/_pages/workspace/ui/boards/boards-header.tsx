import type { ReactNode } from "react";

import { PageHeader } from "@/shared/ui/page-header";

const BoardsHeader = ({ actions }: { actions?: ReactNode }) => {
  return <PageHeader title="Доски" actions={actions} />;
};

export default BoardsHeader;
