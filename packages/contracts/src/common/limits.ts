// TODO(решение): числа предварительные, уточнить по замерам прототипа вместе с бэком.
export const BOARD_TITLE_MAX_LENGTH = 255;
// Для анимации считаем всю площадь холста на каждый кадр.
export const BOARD_IMAGE_MAX_PIXELS = 4096 * 4096;

// SVG не принимаем: в нём может быть скрипт, а файлы отдаёт наш домен.
export const FILE_MIME_TYPES = {
  image: ["image/png", "image/jpeg", "image/webp", "image/gif"],
  audio: ["audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav", "audio/webm"],
} as const;

export const FILE_MAX_SIZE = {
  image: 10 * 1024 * 1024,
  audio: 25 * 1024 * 1024,
} as const;

export const WORKSPACE_LOGO_MIME_TYPES = ["image/png", "image/jpeg"] as const;

export const WORKSPACE_LOGO_MAX_SIZE = 2 * 1024 * 1024;

export const AVATAR_MAX_SIZE = 2 * 1024 * 1024;
// Сжатый файл может занимать мало места, но требовать много памяти при декодировании.
export const AVATAR_MAX_PIXELS = 4096 * 4096;
export const AVATAR_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

// Клиент Apeiro при входе шлёт документ целиком и сразу повторяет его апдейтом,
// поэтому один лимит на сообщение с документом и на апдейт.
export const BOARD_DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;

// Присутствие одного участника: имя, курсор и выделение.
export const BOARD_AWARENESS_MAX_BYTES = 64 * 1024;

export const COMMENT_TEXT_MAX_LENGTH = 5000;

// Элементов на одной доске. Сервер отклоняет правку, после которой их стало бы больше;
// фронт не даёт добавить лишнее ещё до отправки.
export const BOARD_ELEMENTS_MAX = 10_000;

// Досок на одной странице списка и корзины.
export const BOARD_LIST_PAGE_SIZE = 50;
