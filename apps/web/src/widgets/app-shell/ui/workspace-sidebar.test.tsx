import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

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

const links = {
  boards: "/w/team",
  members: "/w/team/members",
  settings: "/w/team/settings",
  trash: "/w/team/trash",
};

const sidebarProps = {
  workspace: team,
  workspaces: [team, personal],
  profile: { name: "Никита", email: "user@example.com", avatarFallback: "Н" },
  links,
  currentSection: "members",
  onSelectWorkspace: vi.fn<(id: string) => void>(),
  onCreateWorkspace: vi.fn<() => void>(),
} as const;

describe("WorkspaceSidebar", () => {
  it("uses the supplied section links and marks only the current section", () => {
    render(<WorkspaceSidebar {...sidebarProps} />);

    const navigation = within(screen.getByRole("navigation"));
    expect(
      navigation
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["Доски", links.boards],
      ["Участники", links.members],
      ["Настройки", links.settings],
      ["Корзина", links.trash],
    ]);
    expect(navigation.getAllByRole("link", { current: "page" })).toEqual([
      navigation.getByRole("link", { name: "Участники" }),
    ]);
    expect(screen.getByText(sidebarProps.profile.name)).toBeInTheDocument();
    expect(screen.getByText(sidebarProps.profile.email)).toBeInTheDocument();
  });

  it("opens the workspace menu from the keyboard and reports the selection", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSidebar {...sidebarProps} />);

    const trigger = screen.getByRole("button", {
      name: "Проектная группа 8 участников",
    });
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard("{Enter}");

    const selected = await screen.findByRole("menuitemradio", {
      checked: true,
    });
    expect(selected).toHaveAccessibleName("Проектная группа 8 участников");
    await waitFor(() => expect(selected).toHaveFocus());
    await user.keyboard("{ArrowDown}{Enter}");

    expect(sidebarProps.onSelectWorkspace).toHaveBeenCalledWith(personal.id);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("sends a create action through the workspace menu", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSidebar {...sidebarProps} />);

    await user.click(screen.getByRole("button"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Создать пространство" }),
    );

    expect(sidebarProps.onCreateWorkspace).toHaveBeenCalledOnce();
  });
});
