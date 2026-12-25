import type { BoardRole, UserSummary } from "@tabula/contracts/common";
import {
  BOARD_PRESENCE_FIELD_PREFIX,
  presenceColor,
  type BoardPresenceUser,
} from "@tabula/contracts/ws";

import { BoardSyncError } from "./sync-errors.js";

type Cursor = {
  bytes: Uint8Array;
  position: number;
};

const decoder = new TextDecoder("utf-8", { fatal: true });

function readVarUint(cursor: Cursor) {
  let value = 0;
  let multiplier = 1;
  while (cursor.position < cursor.bytes.length) {
    const byte = cursor.bytes[cursor.position++] ?? 0;
    value += (byte & 0x7f) * multiplier;
    if (byte < 0x80) {
      if (Number.isSafeInteger(value)) {
        return value;
      }
      break;
    }
    multiplier *= 128;
    if (multiplier > Number.MAX_SAFE_INTEGER) {
      break;
    }
  }
  throw broken();
}

function broken() {
  return new BoardSyncError("Повреждённый апдейт присутствия");
}

function readVarBytes(cursor: Cursor) {
  const length = readVarUint(cursor);
  const end = cursor.position + length;
  if (end > cursor.bytes.length) {
    throw broken();
  }
  const bytes = cursor.bytes.subarray(cursor.position, end);
  cursor.position = end;
  return bytes;
}

function writeVarUint(target: number[], value: number) {
  let rest = value;
  while (rest > 0x7f) {
    target.push((rest % 128) | 0x80);
    rest = Math.floor(rest / 128);
  }
  target.push(rest);
}

const encoder = new TextEncoder();

export function stampAwarenessUpdate(
  bytes: Uint8Array,
  clientId: number,
  user: UserSummary,
  role: BoardRole,
): Uint8Array {
  const cursor = {
    bytes,
    position: 0,
  };

  if (readVarUint(cursor) !== 1 || readVarUint(cursor) !== clientId) {
    throw new BoardSyncError(
      "Присутствие должно описывать только этого участника",
    );
  }

  const clock = readVarUint(cursor);
  const state = parseState(readVarBytes(cursor));
  if (cursor.position !== bytes.length) {
    throw broken();
  }

  const stamp: BoardPresenceUser = {
    id: String(user.id),
    name: user.name,
    color: presenceColor(user.id),
    role,
  };
  const stamped =
    state === null
      ? null
      : Object.fromEntries(
          Object.entries(state).map(([field, value]) => [
            field,
            field.startsWith(BOARD_PRESENCE_FIELD_PREFIX) && isRecord(value)
              ? { ...value, user: stamp }
              : value,
          ]),
        );

  const json = encoder.encode(JSON.stringify(stamped));
  const out: number[] = [];
  writeVarUint(out, 1);
  writeVarUint(out, clientId);
  writeVarUint(out, clock);
  writeVarUint(out, json.length);
  const result = new Uint8Array(out.length + json.length);
  result.set(out);
  result.set(json, out.length);
  return result;
}

function parseState(bytes: Uint8Array): Record<string, unknown> | null {
  let state: unknown;

  try {
    state = JSON.parse(decoder.decode(bytes));
  } catch {
    throw broken();
  }

  if (state !== null && !isRecord(state)) {
    throw broken();
  }

  return state;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
