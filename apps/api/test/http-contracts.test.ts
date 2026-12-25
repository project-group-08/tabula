import {
  BoardSchema,
  BoardListPageSchema,
} from "@tabula/contracts/http/boards";
import { HttpErrorResponseSchema } from "@tabula/contracts/http/errors";
import { WorkspaceMutationResponseSchema } from "@tabula/contracts/http/workspaces";
import { expect, it } from "vitest";

const workspaceId = "34ed1738-6554-4221-964b-d3182149419a";
const boardId = "38bde877-7959-453a-a8fe-4fd66023c331";
const timestamp = "2026-12-17T09:00:00.000Z";
const workspace = {
  id: workspaceId,
  name: "Проекты",
  created_by: 1,
  personal_user_id: null,
  logo_asset_id: null,
  created_at: timestamp,
  updated_at: timestamp,
};
const createdBoard = {
  id: boardId,
  workspaceId,
  title: "План",
  role: "owner",
  updatedAt: timestamp,
};
const listedBoard = {
  ...createdBoard,
  createdAt: timestamp,
  createdBy: { id: 1, name: "Иван" },
};

it.each([
  {
    name: "пространство после создания или обновления",
    schema: WorkspaceMutationResponseSchema,
    valid: workspace,
    invalid: { ...workspace, updated_at: "2026-12-17" },
  },
  {
    name: "созданная доска",
    schema: BoardSchema,
    valid: createdBoard,
    invalid: { ...createdBoard, workspaceId: "invalid" },
  },
  {
    name: "список активных досок",
    schema: BoardListPageSchema,
    valid: { items: [listedBoard], nextCursor: null },
    invalid: { items: [{ ...listedBoard, title: 1 }], nextCursor: null },
  },
  {
    name: "ошибка без поля error",
    schema: HttpErrorResponseSchema,
    valid: {
      statusCode: 429,
      message: "Подождите перед повторной отправкой ссылки",
    },
    invalid: {
      statusCode: "429",
      message: "Подождите перед повторной отправкой ссылки",
    },
  },
  {
    name: "ошибка валидации",
    schema: HttpErrorResponseSchema,
    valid: {
      statusCode: 400,
      message: ["Некорректный адрес почты"],
      error: "Bad Request",
    },
    invalid: { statusCode: 400, message: [1], error: "Bad Request" },
  },
])("проверяет контракт ответа — $name", ({ schema, valid, invalid }) => {
  expect(schema.parse(valid)).toEqual(valid);
  expect(schema.safeParse(invalid).success).toBe(false);
});
