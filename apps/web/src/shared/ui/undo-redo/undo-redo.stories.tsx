import type { Meta, StoryObj } from "@storybook/react";
import { fn } from "storybook/test";

import { UndoRedo } from ".";
const meta = {
  title: "UI/Undo Redo",
  component: UndoRedo,
  args: { canUndo: true, canRedo: true, onUndo: fn(), onRedo: fn() },
} satisfies Meta<typeof UndoRedo>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Available: Story = {};
export const Empty: Story = { args: { canUndo: false, canRedo: false } };
