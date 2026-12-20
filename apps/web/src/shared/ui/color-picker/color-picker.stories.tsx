import type { Meta, StoryObj } from "@storybook/react";
import { useArgs } from "storybook/preview-api";

import { ColorPicker, type ColorPickerOption, type ColorPickerProps } from ".";

const neutrals: ColorPickerOption[] = [
  { value: "black", color: "#18181b", label: "Чёрный" },
  { value: "gray", color: "#71717a", label: "Серый" },
  { value: "white", color: "#ffffff", label: "Белый" },
];

const options: ColorPickerOption[] = [
  { value: "light-red", color: "#fecaca", label: "Светло-красный" },
  { value: "light-orange", color: "#fed7aa", label: "Светло-оранжевый" },
  { value: "yellow", color: "#fff9b1", label: "Светло-жёлтый" },
  { value: "light-green", color: "#bbf7d0", label: "Светло-зелёный" },
  { value: "light-blue", color: "#bfdbfe", label: "Светло-синий" },
  { value: "light-violet", color: "#ddd6fe", label: "Светло-фиолетовый" },
  { value: "red", color: "#dc2626", label: "Красный" },
  { value: "orange", color: "#ea580c", label: "Оранжевый" },
  { value: "amber", color: "#eab308", label: "Жёлтый" },
  { value: "green", color: "#16a34a", label: "Зелёный" },
  { value: "blue", color: "#2563eb", label: "Синий" },
  { value: "violet", color: "#7c3aed", label: "Фиолетовый" },
];

const meta = {
  title: "UI/Color Picker",
  component: ColorPicker,
  args: {
    label: "Заливка",
    neutrals,
    options,
    value: "yellow",
    onValueChange: () => {},
  },
  argTypes: { onValueChange: { control: false } },
  parameters: {
    docs: {
      description: {
        component:
          "Управляемая панель с нативной радиогруппой. Передайте подпись, варианты с уникальными value, CSS-цветом и доступным названием, выбранное value и onValueChange. Необязательные neutrals (чёрный, серый, белый) встают отдельной строкой над цветами, но остаются в той же радиогруппе. Открытие, применение цвета и хранение состояния остаются у потребителя. Тема выбирается общей кнопкой Theme в Storybook и не меняет значение.",
      },
    },
  },
} satisfies Meta<typeof ColorPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

function createRender(narrow = false) {
  return function Render(args: ColorPickerProps) {
    const [, updateArgs] = useArgs();
    return (
      <div className={narrow ? "w-[100px]" : "w-[146px]"}>
        <ColorPicker
          {...args}
          onValueChange={(value) => {
            args.onValueChange(value);
            updateArgs({ value });
          }}
        />
      </div>
    );
  };
}

export const Playground: Story = { render: createRender() };
export const NarrowContainer: Story = { render: createRender(true) };

export const Focus: Story = {
  parameters: { pseudo: { focusVisible: '[value="yellow"]' } },
  render: createRender(),
};
