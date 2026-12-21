import type { Meta, StoryObj } from "@storybook/react";
import { Hand, MousePointer2, Square } from "lucide-react";
import { useState } from "react";

import { ToolPicker } from ".";

const meta = { title: "UI/Tool Picker" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function Example() {
  const [value, setValue] = useState("select");
  return (
    <div className="flex items-center gap-4 p-8">
      <ToolPicker
        label="Перемещение"
        options={{
          select: {
            value: "select",
            label: "Выделение",
            icon: MousePointer2,
            shortcut: "V",
          },
          hand: { value: "hand", label: "Рука", icon: Hand, shortcut: "H" },
        }}
        value={value}
        onValueChange={setValue}
      />
      <ToolPicker
        label="Фигура"
        options={{
          rect: { value: "rect", label: "Прямоугольник", icon: Square },
        }}
        value={value}
        onValueChange={setValue}
      />
    </div>
  );
}

export const Interactive: Story = { render: () => <Example /> };
