import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import type { ComponentProps } from "react";
import { action } from "storybook/actions";

import { WorkspaceSidebar } from "./workspace-sidebar";

const team = {
  id: "team",
  name: "Проектная группа",
  meta: "8 участников",
  markFallback: "П",
};

const personal = {
  id: "personal",
  name: "Личное пространство",
  meta: "1 участник",
  markFallback: "Л",
};

const workspaces = [team, personal];

function Example({
  currentSection,
  onCreateWorkspace,
}: Pick<
  ComponentProps<typeof WorkspaceSidebar>,
  "currentSection" | "onCreateWorkspace"
>) {
  const [workspace, setWorkspace] = useState(team);

  return (
    <WorkspaceSidebar
      workspace={workspace}
      workspaces={workspaces}
      onSelectWorkspace={(id) => {
        const selected = workspaces.find((item) => item.id === id);
        if (selected) setWorkspace(selected);
      }}
      onCreateWorkspace={onCreateWorkspace}
      links={{
        boards: "#boards",
        members: "#members",
        settings: "#settings",
        trash: "#trash",
      }}
      currentSection={currentSection}
      profile={{
        name: "Никита",
        email: "nikita@company.ru",
        avatarFallback: "Н",
      }}
    />
  );
}

const meta = {
  title: "Widgets/AppShell/Sidebar",
  id: "workspace-sidebar",
  component: Example,
  args: {
    currentSection: "boards",
    onCreateWorkspace: action("Создать пространство"),
  },
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Example>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Light: Story = {
  name: "Светлая",
  globals: { theme: "light" },
  args: { currentSection: "members" },
};

export const Dark: Story = {
  name: "Тёмная",
  globals: { theme: "dark" },
};
