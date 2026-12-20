import { BoardFileSchema } from "@tabula/contracts/http/files";

import { apiFetch } from "./http";

export async function uploadBoardFile(boardId: string, file: Blob) {
  const body = new FormData();
  body.append("file", file, file instanceof File ? file.name : "file");
  const response = await apiFetch(
    `boards/${encodeURIComponent(boardId)}/files`,
    { method: "POST", body },
  );
  return BoardFileSchema.parse(await response.json());
}
