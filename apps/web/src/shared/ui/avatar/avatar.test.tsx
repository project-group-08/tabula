import { readFileSync } from "node:fs";

import tailwindcss from "@tailwindcss/postcss";
import { fireEvent, render, screen, within } from "@testing-library/react";
import postcss from "postcss";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { Avatar } from ".";

let compiledCss: string;

beforeAll(async () => {
  compiledCss = (
    await postcss([tailwindcss()]).process(
      readFileSync("src/_app/styles/globals.css", "utf8"),
      { from: "src/_app/styles/globals.css" },
    )
  ).css;
});

describe("Avatar", () => {
  it.each([
    ["small", "20px"],
    ["default", "32px"],
    ["large", "64px"],
  ] as const)("renders %s at %s without a border", (size, pixels) => {
    const style = document.createElement("style");
    style.textContent = compiledCss;
    document.head.appendChild(style);
    try {
      render(<Avatar name="Надежда Иванова" fallback="НИ" size={size} />);
      const avatar = screen.getByRole("figure", {
        name: "Надежда Иванова",
      });
      expect(getComputedStyle(avatar).width).toBe(pixels);
      expect(getComputedStyle(avatar).height).toBe(pixels);
      expect(getComputedStyle(avatar).borderWidth).toBe("0px");
      expect(avatar).toHaveClass("rounded-full", "text-white", "select-none");
      expect(avatar).not.toHaveAttribute("tabindex");
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    } finally {
      style.remove();
    }
  });

  it("hides a decorative avatar from assistive tech and renders it as a span", () => {
    render(
      <button type="button">
        <Avatar name="Надежда Иванова" fallback="НИ" size="small" decorative />
        Надежда Иванова
      </button>,
    );

    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
    const avatar = screen.getByText("НИ").closest("[aria-hidden='true']");
    expect(avatar?.tagName).toBe("SPAN");
    expect(avatar).not.toHaveAttribute("aria-label");
    expect(
      screen.getByRole("button", { name: "Надежда Иванова" }),
    ).toBeInTheDocument();
  });

  it("fills with the participant color and keeps the letter readable", () => {
    render(<Avatar name="Слава Лось" fallback="С" color="#16a34a" />);

    const avatar = screen.getByRole("figure", { name: "Слава Лось" });
    expect(avatar).toHaveStyle({ backgroundColor: "#16a34a" });
    // jsdom переписывает градиент по-своему: проверяем, что он есть и смешан с белым.
    expect(avatar.getAttribute("style")).toMatch(
      /background-image: linear-gradient\(135deg, color-mix\(.*white.*\)/,
    );
    expect(avatar).toHaveClass("text-white");
  });

  it("without a color is still colored: one name, one color from the palette", () => {
    render(
      <>
        <Avatar name="Надежда Иванова" fallback="НИ" />
        <Avatar name="Надежда Иванова" fallback="НИ" size="small" />
      </>,
    );

    const [first, second] = screen.getAllByRole("figure", {
      name: "Надежда Иванова",
    });
    const fill = first?.style.backgroundColor;
    expect(fill).toMatch(/^rgb\(/);
    expect(second?.style.backgroundColor).toBe(fill);
    expect(first).toHaveClass("text-white", "select-none");
  });

  it("uses the existing typography tokens", () => {
    render(<Avatar name="Надежда Иванова" fallback="НИ" />);
    expect(screen.getByRole("figure")).toHaveClass("[font:var(--type-label)]");
  });

  it("shows only the supplied fallback and full accessible name without src", () => {
    render(<Avatar name="Надежда Иванова" fallback="НИ" />);
    const avatar = screen.getByRole("figure", {
      name: "Надежда Иванова",
    });
    expect(avatar).toHaveTextContent("НИ");
    expect(avatar.querySelectorAll("img")).toHaveLength(0);
    expect(screen.getAllByRole("figure")).toHaveLength(1);
  });

  it("shows fallback while loading and the image on success without duplicating its name", () => {
    const image = document.createElement("img");
    vi.spyOn(window, "Image").mockImplementation(function () {
      return image;
    });
    render(<Avatar name="Надежда Иванова" fallback="НИ" src="/photo.png" />);
    const avatar = screen.getByRole("figure", {
      name: "Надежда Иванова",
    });
    expect(avatar).toHaveTextContent("НИ");
    expect(avatar.querySelectorAll("img")).toHaveLength(0);
    fireEvent.load(image);
    const displayed = avatar.querySelector('img[src="/photo.png"]');
    expect(displayed).toHaveAttribute("src", "/photo.png");
    expect(displayed).toHaveAttribute("alt", "");
    expect(displayed).toHaveAttribute("aria-hidden", "true");
    expect(displayed).toHaveClass("object-cover", "size-full");
    expect(avatar).not.toHaveTextContent("НИ");
    expect(screen.getAllByRole("figure")).toHaveLength(1);
    expect(within(avatar).queryByRole("img")).not.toBeInTheDocument();
  });

  it("keeps fallback on image error and resets while a new image loads", () => {
    const images: HTMLImageElement[] = [];
    vi.spyOn(window, "Image").mockImplementation(function () {
      const image = document.createElement("img");
      images.push(image);
      return image;
    });
    const { rerender } = render(
      <Avatar name="Надежда Иванова" fallback="НИ" src="/one.png" />,
    );
    fireEvent.load(images[0]!);
    expect(
      screen.getByRole("figure").querySelector('img[src="/one.png"]'),
    ).toBeInTheDocument();
    rerender(<Avatar name="Надежда Иванова" fallback="НИ" src="/two.png" />);
    expect(screen.getByRole("figure")).toHaveTextContent("НИ");
    fireEvent.error(images[1]!);
    expect(
      screen.getByRole("figure", { name: "Надежда Иванова" }),
    ).toHaveTextContent("НИ");
    expect(screen.getAllByRole("figure")).toHaveLength(1);
    rerender(<Avatar name="Надежда Иванова" fallback="НИ" />);
    expect(screen.getByRole("figure")).toHaveTextContent("НИ");
  });
});
