import type { Meta, StoryObj } from "@storybook/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

import { authSessionQueryOptions } from "@/shared/api";

import { SettingsPage } from "./settings-page";

function Example() {
  const [client] = useState(() => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(authSessionQueryOptions().queryKey, {
      username: "Анна Иванова",
      email: "anna@example.com",
      needsProfile: false,
    });
    return queryClient;
  });

  return (
    <QueryClientProvider client={client}>
      <SettingsPage />
    </QueryClientProvider>
  );
}

const meta = {
  title: "Pages/Settings",
  component: Example,
} satisfies Meta<typeof Example>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
