import type { Meta, StoryObj } from "@storybook/react";

import { PageHeader } from ".";
import { Button } from "../button";

const meta = {
  title: "UI/PageHeader",
  component: PageHeader,
  args: { title: "Доски" },
  parameters: {
    docs: {
      description: {
        component:
          "PageHeader — шапка страницы пространства: заголовок первого уровня, необязательное описание под ним и действия справа.",
      },
    },
  },
} satisfies Meta<typeof PageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TitleOnly: Story = {};

export const WithActions: Story = {
  args: {
    actions: (
      <>
        <Button variant="outline">Пригласить</Button>
        <Button variant="accent">Создать доску</Button>
      </>
    ),
  },
};

export const WithDescription: Story = {
  args: {
    title: "Корзина",
    description: "Удалённые доски можно восстановить",
  },
};
