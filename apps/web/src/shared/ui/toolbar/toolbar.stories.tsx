import type { Meta, StoryObj } from "@storybook/react";
import { Hand, MousePointer2 } from "lucide-react";
import { useState } from "react";

import { Toolbar } from ".";
const meta = { title: "UI/Toolbar" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
function Example() {
  const [value, setValue] = useState("select");
  return (
    <Toolbar
      tools={{
        pointer: {
          label: "Перемещение",
          options: {
            select: {
              value: "select",
              label: "Выделение",
              icon: MousePointer2,
            },
            hand: { value: "hand", label: "Рука", icon: Hand },
          },
        },
      }}
      value={value}
      onValueChange={setValue}
    />
  );
}
export const Interactive: Story = { render: () => <Example /> };
