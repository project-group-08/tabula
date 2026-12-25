import { useQuery } from "@tanstack/react-query";

import { authSessionQueryOptions } from "@/shared/api";
import { initial } from "@/shared/lib/initial";
import { Avatar } from "@/shared/ui/avatar";
import { Button } from "@/shared/ui/button";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { SectionTitle } from "@/shared/ui/section-title";

import { SettingsCard } from "./settings-card";

export function SettingsPage() {
  const { data: profile } = useQuery({
    ...authSessionQueryOptions(),
    enabled: false,
  });

  if (!profile) return null;

  const name = profile.username?.trim() || profile.email;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1184px] flex-col gap-6 p-8 sm:p-8">
      <SectionTitle
        as="h1"
        title="Личный кабинет"
        adaptiveSize="[font:var(--type-title)]"
      />
      <SettingsCard
        title="Профиль"
        description="Имя и фото видят участники досок рядом с вашим курсором"
      >
        <div className="flex flex-col items-start gap-(--space-16)">
          <div className="flex items-center gap-(--space-16)">
            <Avatar name={name} fallback={initial(name)} size="large" />
            <div className="flex flex-col gap-(--space-8)">
              <SectionTitle
                as="h2"
                title="Фото профиля"
                adaptiveSize="[font:var(--type-label)]"
              />
              <div className="flex flex-col gap-(--space-8)">
                <div>
                  <Button variant="outline">Загрузить</Button>
                  <Button variant="ghost">Удалить</Button>
                </div>
                <p className="text-muted-foreground [font:var(--type-body-s)]">
                  PNG или JPG. Без фото показываем инициалы
                </p>
              </div>
            </div>
          </div>
          <div className="w-full max-w-[400px]">
            <Field label="Имя">
              {(props) => (
                <Input {...props} defaultValue={profile.username ?? ""} />
              )}
            </Field>
            <Field label="Почта">
              {(props) => (
                <Input {...props} type="email" defaultValue={profile.email} />
              )}
            </Field>
          </div>
          <Button variant="accent">Сохранить</Button>
        </div>
      </SettingsCard>
      <SettingsCard
        title="Уведомления в Telegram"
        description="Приглашения на доски, упоминания в комментариях и ответы в обсуждениях"
      >
        <div className="flex flex-col items-start gap-(--space-16)">
          <p className="text-muted-foreground [font:var(--type-body-s)]">
            Telegram не подключён
          </p>
          <Button variant={"outline"}>Подключить Telegram</Button>
        </div>
      </SettingsCard>
      <SettingsCard
        title="Выход"
        description="Выйти из аккаунта на этом устройстве"
      >
        <Button variant={"outline"}>Выйти</Button>
      </SettingsCard>
    </main>
  );
}
