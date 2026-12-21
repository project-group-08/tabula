import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { EditForm, MessageForm } from "./message-form";

function renderMessageForm(onSubmit: (text: string) => Promise<unknown>) {
  render(
    <MessageForm label="Ответ" placeholder="Ответить" onSubmit={onSubmit} />,
  );
  return screen.getByRole("textbox", { name: "Ответ" });
}

it("оставляет текст, если отправить не вышло, и очищает после успеха", async () => {
  const onSubmit = vi
    .fn<(text: string) => Promise<unknown>>()
    .mockRejectedValueOnce(new Error("Нет связи"))
    .mockResolvedValueOnce(undefined);
  const input = renderMessageForm(onSubmit);
  const user = userEvent.setup();

  await user.type(input, "  Идея  {Enter}");
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith("Идея"));
  expect(input).toHaveValue("  Идея  ");

  await user.click(screen.getByRole("button", { name: "Отправить" }));
  await waitFor(() => expect(input).toHaveValue(""));
  expect(onSubmit).toHaveBeenCalledTimes(2);
});

it("не отправляет текст длиннее лимита и объясняет почему", async () => {
  const onSubmit = vi.fn<(text: string) => Promise<unknown>>();
  const input = renderMessageForm(onSubmit);
  const user = userEvent.setup();

  await user.click(input);
  await user.paste("а".repeat(5001));
  await user.keyboard("{Enter}");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Не больше 5000 символов",
  );
  expect(onSubmit).not.toHaveBeenCalled();
});

it("не закрывает правку сообщения, пока сохранение не прошло", async () => {
  const onSave = vi
    .fn<(text: string) => Promise<unknown>>()
    .mockRejectedValueOnce(new Error("Нет связи"));
  render(<EditForm text="Было" onSave={onSave} onCancel={() => undefined} />);
  const user = userEvent.setup();
  const input = screen.getByRole("textbox", { name: "Текст сообщения" });

  await user.clear(input);
  await user.type(input, "Стало");
  await user.click(screen.getByRole("button", { name: "Сохранить" }));

  await waitFor(() => expect(onSave).toHaveBeenCalledWith("Стало"));
  expect(input).toHaveValue("Стало");
  expect(screen.getByRole("button", { name: "Сохранить" })).toBeEnabled();
});
