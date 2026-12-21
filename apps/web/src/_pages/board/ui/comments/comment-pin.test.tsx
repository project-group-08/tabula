import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { CommentPin, type PinDrag } from "./comment-pin";

it("отменяет перенос значка, если указатель потерян, и ничего не сохраняет", () => {
  const drag = {
    move: vi.fn<PinDrag["move"]>(),
    drop: vi.fn<PinDrag["drop"]>(),
    cancel: vi.fn<PinDrag["cancel"]>(),
  };
  render(
    <CommentPin
      at={{ x: 10, y: 10 }}
      people={[{ name: "Никита" }]}
      open={false}
      drag={drag}
    />,
  );
  const pin = screen.getByRole("button", { name: "Комментарий: Никита" });
  pin.setPointerCapture = () => undefined;

  fireEvent.pointerDown(pin, {
    button: 0,
    clientX: 0,
    clientY: 0,
    pointerId: 1,
  });
  fireEvent.pointerMove(pin, { clientX: 40, clientY: 40, pointerId: 1 });
  fireEvent.pointerCancel(pin, { pointerId: 1 });

  expect(drag.move).toHaveBeenCalled();
  expect(drag.cancel).toHaveBeenCalledOnce();
  expect(drag.drop).not.toHaveBeenCalled();
});
