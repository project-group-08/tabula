"use client";

import type { CollaborationStatus } from "apeiro/react";
import { useEffect, useRef, useState } from "react";

import { ConnectionStatus } from "@/shared/ui/connection-status";
import { useToast } from "@/shared/ui/toast";

import { useOnline } from "../../lib/use-online";

type ConnectionProps = { status?: CollaborationStatus };

// Связь пропадает и при живой сети: сервер перезапустился или сокет оборвался.
function useConnected(status: CollaborationStatus | undefined) {
  const online = useOnline();
  const [lost, setLost] = useState(false);
  const down = !online || status === "disconnected" || status === "error";
  const up = online && (status === undefined || status === "connected");
  if (down && !lost) setLost(true);
  if (up && lost) setLost(false);
  return !(down || (lost && !up));
}

export function ConnectionLabel({ status }: ConnectionProps) {
  const online = useConnected(status);

  return (
    <output className="flex min-w-0 items-center">
      {!online && (
        <ConnectionStatus state="offline" text="Нет соединения" size="large" />
      )}
    </output>
  );
}

export function ConnectionToasts({ status }: ConnectionProps) {
  const online = useConnected(status);
  const toast = useToast();
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      return;
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    toast.add({
      variant: "success",
      title: "Связь восстановлена",
      description: "Доска обновлена",
    });
  }, [online, toast]);

  return null;
}
