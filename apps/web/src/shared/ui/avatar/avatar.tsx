"use client";

import { Avatar as BaseAvatar } from "@base-ui/react/avatar";
import { PRESENCE_COLORS } from "@tabula/contracts/ws";

export type AvatarProps = {
  src?: string;
  name: string;
  fallback: string;
  size?: "small" | "default" | "large";
  // Аватар рядом с уже написанным именем: читалка его пропускает, а корень — span,
  // чтобы аватар можно было положить внутрь кнопки (figure там недопустим).
  decorative?: boolean;
  // Цвет человека, как у его курсора на доске. Без него цвет берётся по имени из той же
  // палитры. Заливка — плавный градиент от светлого оттенка к самому цвету, буква белая.
  color?: string;
};

// Одно имя — всегда один цвет: аватар без фото не бывает серым.
function colorByName(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0;
  return PRESENCE_COLORS[Math.abs(hash) % PRESENCE_COLORS.length];
}

const sizes = {
  small: "size-[20px] text-[11px]/[16px] font-medium",
  default: "size-[32px] [font:var(--type-label)]",
  large: "size-[64px] [font:var(--type-heading-3)]",
} as const;

export function Avatar({
  src,
  name,
  fallback,
  size = "default",
  decorative = false,
  color,
}: AvatarProps) {
  const fill = color ?? colorByName(name);
  return (
    <BaseAvatar.Root
      key={src}
      render={decorative ? <span aria-hidden="true" /> : <figure />}
      aria-label={decorative ? undefined : name}
      // Буква — часть картинки: её не выделить вместе с текстом рядом.
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full align-middle text-white select-none ${sizes[size]}`}
      style={{
        backgroundColor: fill,
        backgroundImage: `linear-gradient(135deg, color-mix(in oklab, ${fill} 55%, white), ${fill})`,
      }}
    >
      {src && (
        <BaseAvatar.Image
          src={src}
          alt=""
          aria-hidden="true"
          className="size-full object-cover"
        />
      )}
      <BaseAvatar.Fallback aria-hidden="true">{fallback}</BaseAvatar.Fallback>
    </BaseAvatar.Root>
  );
}
