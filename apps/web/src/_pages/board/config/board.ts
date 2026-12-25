import type { BoardOptions, FloatingOptions } from "apeiro/react";

export const boardConfig = {
  camera: {
    minZoom: 0.2,
    maxZoom: 8,
    zoomStep: 1.2,
    wheelZoomSensitivity: 0.5,
  },
} satisfies BoardOptions;

// Отступ плавающих панелей (выделение, текст) от рамки выделения.
export const floatingToolbarOptions = {
  gap: 8,
} as const satisfies FloatingOptions;
