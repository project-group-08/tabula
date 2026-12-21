import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { authSessionQueryOptions } from "@/shared/api";

import { SettingsPage } from "./settings-page";

it("показывает профиль и инициалы из имени", () => {
  const client = new QueryClient();
  client.setQueryData(authSessionQueryOptions().queryKey, {
    username: "Анна Иванова",
    email: "anna@example.com",
    needsProfile: false,
  });
  render(
    <QueryClientProvider client={client}>
      <SettingsPage />
    </QueryClientProvider>,
  );
  expect(screen.getByRole("heading", { name: "Личный кабинет" })).toBeVisible();
  expect(
    screen.getByRole("figure", { name: "Анна Иванова" }),
  ).toHaveTextContent("А");
  expect(screen.getByRole("textbox", { name: "Имя" })).toHaveValue(
    "Анна Иванова",
  );
  expect(screen.getByRole("textbox", { name: "Почта" })).toHaveValue(
    "anna@example.com",
  );
});
