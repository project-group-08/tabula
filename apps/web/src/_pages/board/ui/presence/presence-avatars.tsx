"use client";

import type { BoardRole } from "@tabula/contracts/common";
import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/shared/ui/avatar";
import { PresencePopover } from "@/shared/ui/presence-popover";
import { Tooltip } from "@/shared/ui/tooltip";

import { useFollow, useFollowedPeer } from "../../model/follow";
import { usePresencePeers } from "../../model/presence";
import type { PresencePeer } from "../../model/presence-store";

const roleLabels: Record<BoardRole, string> = {
  owner: "Владелец",
  editor: "Редактор",
  viewer: "Наблюдатель",
};

const MAX_OTHERS = 3;

// Как в Figma: аватары остальных, за ними свой, справа стрелка со списком всех.
// Нажатие на чужой аватар включает слежение за тем, что он видит, повторное — выключает.
export function PresenceAvatars() {
  const peers = usePresencePeers();
  const followedId = useFollowedPeer()?.id ?? null;
  const follow = useFollow();
  const [open, setOpen] = useState(false);

  const self = peers.find((peer) => peer.isCurrentUser);
  const others = peers.filter((peer) => !peer.isCurrentUser);
  const shown = others.slice(0, MAX_OTHERS);
  const hidden = others.length - shown.length;
  const toggleFollow = (id: string) => follow(followedId === id ? null : id);

  return (
    <div className="flex h-[44px] shrink-0 items-center gap-[var(--space-4)]">
      <ul
        aria-label={`На доске сейчас ${peers.length}`}
        className="flex list-none items-center p-0"
      >
        {shown.map((peer) => (
          <li key={peer.id} className="flex not-first:-ml-[6px] hover:z-10">
            <PeerAvatar
              peer={peer}
              following={peer.id === followedId}
              onToggle={() => toggleFollow(peer.id)}
            />
          </li>
        ))}
        {hidden > 0 && (
          <li className="flex not-first:-ml-[6px]">
            <span
              aria-hidden="true"
              className="bg-muted text-muted-foreground inline-flex size-[32px] items-center justify-center rounded-full shadow-[0_0_0_2px_var(--color-background)] select-none [font:var(--type-label)]"
            >
              +{hidden}
            </span>
            <span className="sr-only">Ещё {hidden}</span>
          </li>
        )}
        {self && (
          <li className="flex not-first:-ml-[6px]">
            <Tooltip label={`${self.name} (вы)`} side="bottom">
              <span className="flex rounded-full shadow-[0_0_0_2px_var(--color-background)]">
                <Avatar
                  name={`${self.name} (вы)`}
                  fallback={self.fallback}
                  color={self.color || undefined}
                />
              </span>
            </Tooltip>
          </li>
        )}
      </ul>
      <PresencePopover
        open={open}
        onOpenChange={setOpen}
        trigger={
          <button
            type="button"
            aria-label="Все участники"
            className="bg-muted text-muted-foreground hover:bg-muted-hover inline-flex size-[24px] shrink-0 cursor-pointer items-center justify-center rounded-full border-0 p-0 focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-2 focus-visible:outline-transparent"
          >
            <ChevronDown aria-hidden="true" size={14} strokeWidth={2} />
          </button>
        }
        participants={peers.map(toParticipant)}
        onParticipantSelect={(id) => {
          toggleFollow(id);
          setOpen(false);
        }}
        showTitle={false}
        labels={{
          title: `На доске сейчас ${peers.length}`,
          currentUser: "Вы",
        }}
      />
    </div>
  );
}

function PeerAvatar({
  peer,
  following,
  onToggle,
}: {
  peer: PresencePeer;
  following: boolean;
  onToggle: () => void;
}) {
  return (
    <Tooltip
      label={peer.name}
      description={
        following
          ? "Нажмите, чтобы перестать следовать"
          : "Нажмите, чтобы следовать"
      }
      side="bottom"
    >
      <button
        type="button"
        aria-label={peer.name}
        aria-pressed={following}
        onClick={onToggle}
        // За кем следим, обведён его цветом, как в Figma.
        style={
          following
            ? {
                boxShadow: `0 0 0 2px var(--color-background), 0 0 0 4px ${peer.color}`,
              }
            : undefined
        }
        className="flex cursor-pointer rounded-full border-0 bg-transparent p-0 shadow-[0_0_0_2px_var(--color-background)] focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <Avatar
          name={peer.name}
          fallback={peer.fallback}
          color={peer.color}
          decorative
        />
      </button>
    </Tooltip>
  );
}

function toParticipant(peer: PresencePeer) {
  return {
    id: peer.id,
    name: peer.name,
    role: peer.role ? roleLabels[peer.role] : "Участник",
    avatarFallback: peer.fallback,
    color: peer.color || undefined,
    isCurrentUser: peer.isCurrentUser,
    selectable: !peer.isCurrentUser,
  };
}
