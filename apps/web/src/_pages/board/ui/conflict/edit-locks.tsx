"use client";

import type { Box } from "apeiro";
import { useBoardState } from "apeiro/react";

import { EditLockLabel } from "@/shared/ui/edit-lock-label";

import { toScreenBox, unionBoxes } from "../../lib/box";
import { useEditLocks } from "../../model/presence";
import type { EditLock } from "../../model/presence-store";

// Выделение одного участника: все его элементы под одной рамкой.
type PeerSelection = {
  peerId: string;
  name: string;
  color: string;
  elementIds: string[];
};

function byPeer(locks: readonly EditLock[]): PeerSelection[] {
  const peers = new Map<string, PeerSelection>();
  for (const lock of locks) {
    const peer = peers.get(lock.peerId);
    if (peer) {
      peer.elementIds.push(lock.elementId);
    } else {
      peers.set(lock.peerId, {
        peerId: lock.peerId,
        name: lock.name,
        color: lock.color,
        elementIds: [lock.elementId],
      });
    }
  }
  return [...peers.values()];
}

// Сам движок не даёт править чужое выделение; здесь только подсказка, кто его держит.
export function EditLocks() {
  const locks = useEditLocks();

  return byPeer(locks).map((selection) => (
    <EditLockFrame key={selection.peerId} selection={selection} />
  ));
}

function EditLockFrame({ selection }: { selection: PeerSelection }) {
  const box = useBoardState((editor) => {
    const bounds = unionBoxes(
      selection.elementIds.flatMap((id) => editor.scene.getBounds(id) ?? []),
    );
    return bounds ? toScreenBox(editor.camera, bounds) : null;
  }, sameBox);

  if (!box) return null;
  // Рамка не ловит указатель: иначе движок считает, что указатель ушёл с доски, и курсор
  // пропадает у всех участников. Утилита перебивает .ap-ui > * движка: его слой apeiro
  // объявлен раньше слоёв Tailwind (globals.css).
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-[5] rounded-[4px] border-2"
      style={{
        left: box.minX - 4,
        top: box.minY - 4,
        width: box.maxX - box.minX + 8,
        height: box.maxY - box.minY + 8,
        // Цвет участника тот же, что у его курсора и подписи на холсте.
        borderColor: selection.color,
      }}
    >
      <span className="absolute bottom-full left-[-2px] mb-[4px] whitespace-nowrap">
        {/* Цвета участников тёмные, как у подписи курсора движка: текст на них белый
            в обеих темах. */}
        <EditLockLabel
          text={`${selection.name} редактирует`}
          backgroundColor={selection.color}
          textColor="white"
        />
      </span>
    </div>
  );
}

function sameBox(a: Box | null, b: Box | null) {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.minX === b.minX &&
      a.minY === b.minY &&
      a.maxX === b.maxX &&
      a.maxY === b.maxY)
  );
}
