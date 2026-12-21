import type { CommentAnchor } from "@tabula/contracts/http/comments";
import type { Box, Vec2 } from "apeiro";

type BoundsLookup = { getBounds: (id: string) => Box | undefined };
type SceneLookup = BoundsLookup & {
  hitTest: (point: Vec2) => { id: string } | undefined;
};

// Комментарий держится за элемент под точкой. Координаты на доске храним всегда:
// по ним значок останется на месте, если элемент удалят.
export function anchorAt(scene: SceneLookup, at: Vec2): CommentAnchor {
  const elementId = scene.hitTest(at)?.id;
  const bounds = elementId ? scene.getBounds(elementId) : undefined;
  if (!elementId || !bounds) {
    return { elementId: null, dx: 0, dy: 0, x: at.x, y: at.y };
  }
  return {
    elementId,
    dx: at.x - bounds.minX,
    dy: at.y - bounds.minY,
    x: at.x,
    y: at.y,
  };
}

export function anchoredPoint(
  scene: BoundsLookup,
  anchor: CommentAnchor,
): Vec2 {
  const bounds = anchor.elementId
    ? scene.getBounds(anchor.elementId)
    : undefined;
  if (!bounds) return { x: anchor.x, y: anchor.y };
  return { x: bounds.minX + anchor.dx, y: bounds.minY + anchor.dy };
}
