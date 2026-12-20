import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { action } from "storybook/actions";

import { Zoom } from ".";
import { TooltipProvider } from "../tooltip";

const MIN = 20;
const MAX = 800;

function Example() {
  const [zoomPercent, setZoomPercent] = useState(100);
  const setZoom = (percent: number) =>
    setZoomPercent(Math.min(MAX, Math.max(MIN, Math.round(percent))));
  return (
    <TooltipProvider>
      <Zoom
        zoomPercent={zoomPercent}
        canZoomIn={zoomPercent < MAX}
        canZoomOut={zoomPercent > MIN}
        onShowAll={action("onShowAll")}
        onShowSelection={action("onShowSelection")}
        onZoomIn={() => setZoom(zoomPercent * 1.2)}
        onZoomOut={() => setZoom(zoomPercent / 1.2)}
        onSetZoom={setZoom}
      />
    </TooltipProvider>
  );
}

const meta = {
  title: "UI/Zoom",
  component: Example,
  parameters: {
    controls: { disable: true },
    docs: {
      description: {
        component:
          "Панель масштаба: шаги − и +, процент открывает меню масштаба. Значение и доступность шагов задаёт потребитель; в примере шаг ×1.2 и пределы 20–800%.",
      },
    },
  },
} satisfies Meta<typeof Example>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Interactive: Story = {
  render: () => (
    <div className="p-[var(--space-64)]">
      <Example />
    </div>
  ),
};
