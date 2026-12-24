"use client";

import { useBoard } from "apeiro/react";
import { ImageUp } from "lucide-react";
import { useRef } from "react";

import { Button } from "@/shared/ui/button";
import { useToast } from "@/shared/ui/toast";
import { ToolButton } from "@/shared/ui/tool-button";
import { Tooltip } from "@/shared/ui/tooltip";

import { createBoardUploader } from "../../api/board-uploader";
import { imageFits } from "../../config/selection";
import { mediaAccept } from "../../config/tools";
import { useBoardSession } from "../../model/board-session";
import {
  imageFitPatch,
  readImageFile,
  replaceImagePatch,
  stopCrop,
  type ImageFit,
} from "../../model/image";

export function ImageControls({ fit }: { fit: ImageFit }) {
  const board = useBoard();
  const { boardId } = useBoardSession();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const selectedId = () => board.selection.ids[0];

  const setFit = (next: ImageFit) => {
    const target = selectedId();
    if (target === undefined) return;
    if (next === "crop") {
      board.elements.crop(target);
      return;
    }
    stopCrop(board);
    board.elements.update([target], (element) => imageFitPatch(element, next));
  };

  const replace = async (target: string, file: File) => {
    const failed = (description: string) =>
      toast.add({
        variant: "error",
        title: "Не удалось заменить изображение",
        description,
      });
    // Причину отказа загрузки называет загрузчик; иначе файл не прочитался как картинка.
    let uploadFailed = false;
    const upload = createBoardUploader(boardId, (message) => {
      uploadFailed = true;
      failed(message);
    });
    try {
      const media = await readImageFile(file, upload);
      stopCrop(board);
      board.elements.update([target], (element) =>
        replaceImagePatch(element, media),
      );
    } catch {
      if (!uploadFailed) failed("Файл не похож на картинку");
    }
  };

  return (
    <>
      <Button
        variant="ghost"
        size="small"
        leadingIcon={<ImageUp size={16} strokeWidth={2} />}
        onClick={() => input.current?.click()}
      >
        Заменить
      </Button>
      <input
        ref={input}
        type="file"
        accept={mediaAccept.image}
        hidden
        data-testid="image-replace-input"
        onChange={(event) => {
          const [file] = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          const target = selectedId();
          if (file !== undefined && target !== undefined) {
            void replace(target, file);
          }
        }}
      />
      <fieldset
        aria-label="Масштаб изображения"
        className="m-0 flex min-w-0 items-center gap-[2px] border-0 p-0"
      >
        {imageFits.map(({ value, label, icon: Icon }) => (
          <Tooltip key={value} label={label}>
            <ToolButton
              aria-label={label}
              selected={fit === value}
              className="size-[32px]"
              onClick={() => setFit(value)}
            >
              <Icon size={16} strokeWidth={2} />
            </ToolButton>
          </Tooltip>
        ))}
      </fieldset>
    </>
  );
}
