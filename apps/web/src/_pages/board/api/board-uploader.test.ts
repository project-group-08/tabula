import { FILE_MAX_SIZE } from "@tabula/contracts/common";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

import { ApiRequestError } from "@/shared/api";

import { createBoardUploader, uploadProblem } from "./board-uploader";

const boardId = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
const uploaded = vi.fn<() => void>();
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
beforeEach(() => {
  const fetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    fetch(new URL(input, "http://localhost"), init),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  server.resetHandlers();
});

function respond(status: number) {
  server.use(
    http.post(`*/api/boards/${boardId}/files`, () => {
      uploaded();
      return status === 201
        ? HttpResponse.json(
            {
              id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
              boardId,
              kind: "image",
              mime: "image/png",
              size: 3,
              name: "file.png",
              url: "/api/files/1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
              createdAt: "2026-12-07T10:00:00.000Z",
            },
            { status },
          )
        : new HttpResponse(null, { status });
    }),
  );
}

// Размер Blob берётся из содержимого: большой файл подменяем свойством.
function fileOf(type: string, size = 3) {
  const file = new File([new Uint8Array(3)], "file", { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

it("пропускает картинки и аудио в пределах лимита", () => {
  expect(uploadProblem(fileOf("image/png"))).toBeNull();
  expect(uploadProblem(fileOf("audio/mpeg", FILE_MAX_SIZE.audio))).toBeNull();
});

it("называет причину для чужого формата и большого файла", () => {
  expect(uploadProblem(fileOf("image/svg+xml"))).toBe(
    "Такой формат файла на доску не загрузить",
  );
  expect(uploadProblem(fileOf("image/png", FILE_MAX_SIZE.image + 1))).toBe(
    "Картинка больше 10 МБ",
  );
});

it("не отправляет файл, который сервер всё равно отклонит", async () => {
  respond(201);
  const onFailure = vi.fn<(message: string) => void>();
  const upload = createBoardUploader(boardId, onFailure);

  await expect(
    upload(fileOf("audio/mpeg", FILE_MAX_SIZE.audio + 1)),
  ).rejects.toThrow("Аудио больше 25 МБ");
  expect(onFailure).toHaveBeenCalledWith("Аудио больше 25 МБ");
  expect(uploaded).not.toHaveBeenCalled();
});

it("возвращает адрес загруженного файла", async () => {
  respond(201);
  const onFailure = vi.fn<(message: string) => void>();

  await expect(
    createBoardUploader(boardId, onFailure)(fileOf("image/png")),
  ).resolves.toBe("/api/files/1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f");
  expect(onFailure).not.toHaveBeenCalled();
});

it.each([
  [415, "Такой формат файла на доску не загрузить"],
  [413, "Картинка больше 10 МБ"],
  [422, "Слишком много пикселей. Максимум 16 777 216 суммарно по всем кадрам"],
  [429, "Слишком много загрузок. Повторите попытку позже"],
  [500, "Не удалось загрузить файл"],
])("на ответ %i сообщает «%s» и пробрасывает ошибку", async (status, text) => {
  respond(status);
  const onFailure = vi.fn<(message: string) => void>();

  await expect(
    createBoardUploader(boardId, onFailure)(fileOf("image/png")),
  ).rejects.toBeInstanceOf(ApiRequestError);
  expect(onFailure).toHaveBeenCalledWith(text);
});
