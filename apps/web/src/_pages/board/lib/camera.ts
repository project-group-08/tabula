import type { BoardEditor, CameraState, Vec2 } from "apeiro";

type Camera = Pick<BoardEditor["camera"], "zoom" | "width" | "height">;

// Куда поставить камеру (её левый верхний угол), чтобы точка доски оказалась в середине
// видимой части холста. insetLeft — сколько пикселей слева закрывает панель: середину
// считаем по оставшейся части. Масштаб не меняется.
export function cameraCenteredOn(
  camera: Camera,
  point: Vec2,
  insetLeft = 0,
): Pick<CameraState, "x" | "y"> {
  const visibleInset = Math.min(insetLeft, camera.width);
  const screenX = visibleInset + (camera.width - visibleInset) / 2;
  return {
    x: point.x - screenX / camera.zoom,
    y: point.y - camera.height / 2 / camera.zoom,
  };
}
