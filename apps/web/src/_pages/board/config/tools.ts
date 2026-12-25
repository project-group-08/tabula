import { FILE_MIME_TYPES } from "@tabula/contracts/common";
import type { Tool } from "apeiro";
import {
  AudioLines,
  Circle,
  Eraser,
  Hand,
  ImageIcon,
  MessageCircle,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Pentagon,
  Square,
  StickyNote,
  Type,
} from "lucide-react";

import type { ToolPickerOption } from "@/shared/ui/tool-picker";
import type { ToolbarGroup } from "@/shared/ui/toolbar";

export type ToolbarValue = Tool | "image" | "audio";

type GroupTools = {
  pointer: "select" | "hand";
  sticky: "sticky";
  shapes: "rect" | "ellipse" | "polygon";
  text: "text";
  connector: "connector";
  drawing: "pen" | "eraser";
  media: "image" | "audio";
  comments: "comment";
};

type ToolGroupConfig<Values extends ToolbarValue> = {
  readonly label: string;
  readonly separatorBefore?: boolean;
  readonly options: { readonly [Value in Values]: ToolPickerOption<Value> };
};

type ToolbarConfig = {
  readonly [Group in keyof GroupTools]: ToolGroupConfig<GroupTools[Group]>;
};

export const tools: ToolbarConfig = {
  pointer: {
    label: "Перемещение",
    options: {
      select: {
        value: "select",
        label: "Выделение",
        icon: MousePointer2,
        shortcut: "V",
      },
      hand: {
        value: "hand",
        label: "Рука",
        icon: Hand,
        shortcut: "H",
      },
    },
  },
  sticky: {
    separatorBefore: true,
    label: "Стикер",
    options: {
      sticky: {
        value: "sticky",
        label: "Стикер",
        icon: StickyNote,
        shortcut: "S",
      },
    },
  },
  shapes: {
    label: "Фигуры",
    options: {
      rect: {
        value: "rect",
        label: "Прямоугольник",
        icon: Square,
        shortcut: "R",
      },
      ellipse: {
        value: "ellipse",
        label: "Эллипс",
        icon: Circle,
        shortcut: "O",
      },
      polygon: {
        value: "polygon",
        label: "Многоугольник",
        icon: Pentagon,
      },
    },
  },
  text: {
    label: "Текст",
    options: {
      text: {
        value: "text",
        label: "Текст",
        icon: Type,
        shortcut: "T",
      },
    },
  },
  connector: {
    label: "Стрелка",
    options: {
      connector: {
        value: "connector",
        label: "Стрелка",
        icon: MoveUpRight,
        shortcut: "L",
      },
    },
  },
  drawing: {
    label: "Рисование",
    options: {
      pen: {
        value: "pen",
        label: "Карандаш",
        icon: Pencil,
        shortcut: "Shift P",
      },
      eraser: {
        value: "eraser",
        label: "Ластик",
        icon: Eraser,
        shortcut: "Shift E",
      },
    },
  },
  media: {
    label: "Медиа",
    options: {
      image: { value: "image", label: "Изображение", icon: ImageIcon },
      audio: { value: "audio", label: "Аудио", icon: AudioLines },
    },
  },
  comments: {
    separatorBefore: true,
    label: "Комментарии",
    options: {
      comment: {
        value: "comment",
        label: "Комментарий",
        icon: MessageCircle,
        shortcut: "C",
      },
    },
  },
};

// Наблюдатель видит все инструменты, но доступны ему только просмотр и комментарии:
// движок пускает его только к ним. В просмотре версии недоступно всё.
const viewerGroups: ReadonlySet<string> = new Set(["pointer", "comments"]);

type Toolbar = Readonly<Record<string, ToolbarGroup<ToolbarValue>>>;

function disabledWhere(disabled: (id: string) => boolean): Toolbar {
  return Object.fromEntries(
    Object.entries(tools).map(([id, group]) => [
      id,
      { ...group, disabled: disabled(id) },
    ]),
  );
}

// Наборы собираем один раз: панель получает тот же объект, пока режим не сменился.
const viewerTools = disabledWhere((id) => !viewerGroups.has(id));
const previewTools = disabledWhere(() => true);

export function toolbarFor(readOnly: boolean, previewing: boolean): Toolbar {
  if (previewing) return previewTools;
  return readOnly ? viewerTools : tools;
}

export type MediaKind = "image" | "audio";

// Только типы, которые принимает API: остальное он всё равно отклонит.
export const mediaAccept: Record<MediaKind, string> = {
  image: FILE_MIME_TYPES.image.join(","),
  audio: FILE_MIME_TYPES.audio.join(","),
};

export function isMediaKind(value: string): value is MediaKind {
  return value === "image" || value === "audio";
}
