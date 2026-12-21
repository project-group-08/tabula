"use client";

import { Globe } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/shared/ui/button";
import { SharePopover } from "@/shared/ui/share-popover";

import { useBoardUi } from "../../model/board-ui";

const labels = {
  title: "Поделиться доской",
  close: "Закрыть",
  copy: "Скопировать ссылку",
  copied: "Ссылка скопирована",
  inviteInput: "Адреса приглашённых",
  invitePlaceholder: "Почты через запятую",
  invite: "Пригласить",
  access: "Кто имеет доступ",
};

export function Share() {
  const open = useBoardUi((state) => state.shareOpen);
  const setOpen = useBoardUi((state) => state.setShareOpen);
  const [copied, setCopied] = useState(false);
  const [invite, setInvite] = useState("");

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyLink = () => {
    navigator.clipboard.writeText(window.location.href).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <SharePopover
      trigger={
        <Button variant="accent" className="h-[44px] px-[19px]">
          Поделиться
        </Button>
      }
      open={open}
      onOpenChange={setOpen}
      copied={copied}
      onCopyLink={copyLink}
      inviteValue={invite}
      onInviteValueChange={setInvite}
      inviteDisabled
      onInvite={() => undefined}
      labels={labels}
      // TODO(решение): доступ по ссылке и приглашения по почте ждут API; пока ссылку
      // откроют только участники пространства.
      accessContent={
        <div className="flex min-w-0 items-center gap-[12px]">
          <span className="flex size-[32px] shrink-0 items-center justify-center">
            <Globe aria-hidden="true" size={16} strokeWidth={1.5} />
          </span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere] [font:var(--type-body-s)]">
            Все, у кого есть ссылка
          </span>
          <span className="text-muted-foreground shrink-0 [font:var(--type-body-s)]">
            участники пространства
          </span>
        </div>
      }
    />
  );
}
