import { FILE_MAX_SIZE } from "@tabula/contracts/common";
import {
  BoardSchema,
  CreateBoardSchema,
  UpdateBoardSchema,
} from "@tabula/contracts/http/boards";
import {
  CommentMessageSchema,
  CreateCommentMessageSchema,
} from "@tabula/contracts/http/comments";
import {
  BoardFileSchema,
  UploadFileMetaSchema,
} from "@tabula/contracts/http/files";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const board = {
  id: "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f",
  workspaceId: "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
  title: "Мозговой штурм: онбординг",
  role: "editor",
  updatedAt: "2026-12-06T10:24:00.000Z",
};

describe("BoardSchema", () => {
  it("принимает доску из ответа сервера", () => {
    expect(BoardSchema.parse(board)).toEqual(board);
  });

  it("отбрасывает поля, которых старый клиент ещё не знает", () => {
    expect(BoardSchema.parse({ ...board, linkAccess: "view" })).toEqual(board);
  });

  it("не принимает неизвестную роль", () => {
    expect(BoardSchema.safeParse({ ...board, role: "admin" }).success).toBe(
      false,
    );
  });

  it("строит JSON Schema", () => {
    expect(() => z.toJSONSchema(BoardSchema)).not.toThrow();
  });
});

describe("CreateBoardSchema", () => {
  it("принимает id от клиента и обрезает название", () => {
    expect(CreateBoardSchema.parse({ id: board.id, title: " Ретро " })).toEqual(
      {
        id: board.id,
        title: "Ретро",
      },
    );
  });

  it("не принимает доску без id от клиента", () => {
    expect(CreateBoardSchema.safeParse({ title: "Ретро" }).success).toBe(false);
  });

  it("отбрасывает workspaceId из тела", () => {
    expect(
      CreateBoardSchema.parse({
        id: board.id,
        workspaceId: board.workspaceId,
        title: "Ретро",
      }),
    ).toEqual({ id: board.id, title: "Ретро" });
  });
});

describe("UpdateBoardSchema", () => {
  it("обрезает пробелы в названии", () => {
    expect(UpdateBoardSchema.parse({ title: "  Ретро  " })).toEqual({
      title: "Ретро",
    });
  });

  it.each([["   "], ["a".repeat(256)], [`до${String.fromCharCode(0)}ска`]])(
    "не принимает название %#",
    (title) => {
      expect(UpdateBoardSchema.safeParse({ title }).success).toBe(false);
    },
  );
});

describe("UploadFileMetaSchema", () => {
  it("принимает картинку и аудио в пределах лимита", () => {
    expect(
      UploadFileMetaSchema.safeParse({ mime: "image/png", size: 1024 }).success,
    ).toBe(true);
    expect(
      UploadFileMetaSchema.safeParse({
        mime: "audio/mpeg",
        size: FILE_MAX_SIZE.audio,
      }).success,
    ).toBe(true);
  });

  it("меряет картинку её собственным лимитом, а не лимитом аудио", () => {
    expect(
      UploadFileMetaSchema.safeParse({
        mime: "image/png",
        size: FILE_MAX_SIZE.image + 1,
      }).success,
    ).toBe(false);
  });

  it.each([["image/svg+xml"], ["application/pdf"]])(
    "не принимает тип %s",
    (mime) => {
      expect(UploadFileMetaSchema.safeParse({ mime, size: 1024 }).success).toBe(
        false,
      );
    },
  );
});

describe("BoardFileSchema", () => {
  it("принимает файл из ответа сервера", () => {
    const file = {
      id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
      boardId: board.id,
      kind: "image",
      mime: "image/webp",
      size: 2048,
      name: "Схема.webp",
      url: "/api/boards/0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f/files/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
      createdAt: "2026-12-06T10:24:00.000Z",
    };

    expect(BoardFileSchema.parse(file)).toEqual(file);
  });
});

describe("ответ на сообщение комментария", () => {
  const replyToId = "4f6a2b1c-8d3e-4f5a-9b6c-7d8e9f0a1b2c";
  const message = {
    id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
    author: { id: 1, name: "Никита" },
    text: "Да, Redis",
    createdAt: "2026-12-08T10:00:00.000Z",
  };

  it("принимает сообщение от старого бэка без поля replyToId", () => {
    expect(CommentMessageSchema.parse(message).replyToId).toBeUndefined();
    expect(
      CommentMessageSchema.parse({ ...message, replyToId: null }).replyToId,
    ).toBeNull();
    expect(
      CommentMessageSchema.parse({ ...message, replyToId }).replyToId,
    ).toBe(replyToId);
  });

  it("принимает ответ ветке без цитаты и отклоняет кривой id цитаты", () => {
    const body = { id: message.id, text: "Ответ" };

    expect(CreateCommentMessageSchema.parse(body)).toEqual(body);
    expect(CreateCommentMessageSchema.parse({ ...body, replyToId })).toEqual({
      ...body,
      replyToId,
    });
    expect(
      CreateCommentMessageSchema.safeParse({ ...body, replyToId: "nope" })
        .success,
    ).toBe(false);
  });
});
