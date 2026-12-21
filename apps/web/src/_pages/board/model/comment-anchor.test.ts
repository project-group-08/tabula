import type { Box } from "apeiro";
import { expect, it } from "vitest";

import { anchorAt, anchoredPoint } from "./comment-anchor";

function scene(boxes: Record<string, Box>) {
  return {
    getBounds: (id: string) => boxes[id],
    hitTest: (point: { x: number; y: number }) => {
      const id = Object.keys(boxes).find((key) => {
        const box = boxes[key];
        return (
          box !== undefined &&
          point.x >= box.minX &&
          point.x <= box.maxX &&
          point.y >= box.minY &&
          point.y <= box.maxY
        );
      });
      return id ? { id } : undefined;
    },
  };
}

const sticky = { minX: 100, minY: 100, maxX: 200, maxY: 200 };

it("держится за элемент под точкой и едет вместе с ним", () => {
  const anchor = anchorAt(scene({ sticky }), { x: 120, y: 150 });

  expect(anchor).toEqual({
    elementId: "sticky",
    dx: 20,
    dy: 50,
    x: 120,
    y: 150,
  });
  expect(
    anchoredPoint(
      scene({ sticky: { minX: 300, minY: 0, maxX: 400, maxY: 100 } }),
      anchor,
    ),
  ).toEqual({ x: 320, y: 50 });
});

it("на пустом месте и после удаления элемента стоит по координатам", () => {
  const free = anchorAt(scene({ sticky }), { x: 10, y: 10 });
  const orphan = anchorAt(scene({ sticky }), { x: 120, y: 150 });

  expect(free).toEqual({ elementId: null, dx: 0, dy: 0, x: 10, y: 10 });
  expect(anchoredPoint(scene({}), orphan)).toEqual({ x: 120, y: 150 });
});
