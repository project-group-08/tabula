import type { Meta, StoryObj } from "@storybook/react";
import type { CreateWorkspace } from "@tabula/contracts/http/workspaces";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

import { workspacesQueryOptions } from "@/shared/api";

import { AppShellScreen } from "./app-shell";

const profile = {
  username: "Александр",
  needsProfile: false,
  email: "alexander@example.com",
};

function Example() {
  const [preview] = useState(() => {
    let workspaces = [
      {
        id: "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34",
        name: "Проектная группа",
        memberCount: 8,
        personal: false,
      },
      {
        id: "97c64a2d-c26a-4f4a-9bcb-68f822dd1a45",
        name: "Личное пространство",
        memberCount: 1,
        personal: true,
      },
    ];
    const client = new QueryClient();
    const options = {
      ...workspacesQueryOptions(profile.email),
      queryFn: () => Promise.resolve(workspaces),
    };
    client.setQueryData(options.queryKey, workspaces);

    function create({ name }: CreateWorkspace) {
      const workspace = {
        id: crypto.randomUUID(),
        name,
        memberCount: 1,
        personal: false,
      };
      workspaces = [...workspaces, workspace];
      return Promise.resolve(workspace);
    }

    return { client, options, create };
  });

  return (
    <QueryClientProvider client={preview.client}>
      <AppShellScreen
        profile={profile}
        options={preview.options}
        create={preview.create}
        workspaceId="8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34"
        section="boards"
      >
        <h1 className="text-2xl font-medium">Доски</h1>
      </AppShellScreen>
    </QueryClientProvider>
  );
}

const meta = {
  title: "Widgets/AppShell",
  component: Example,
  parameters: {
    controls: { disable: true },
    nextjs: { appDirectory: true },
  },
} satisfies Meta<typeof Example>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
