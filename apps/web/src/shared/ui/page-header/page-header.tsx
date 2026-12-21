import type { ReactNode } from "react";

export type PageHeaderProps = {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
};

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="flex w-full min-w-0 shrink-0 flex-wrap items-center gap-[var(--space-8)]">
      <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-4)]">
        <h1 className="text-foreground min-w-0 [letter-spacing:var(--tracking-title)] [overflow-wrap:anywhere] [font:var(--type-title)]">
          {title}
        </h1>
        {description !== undefined && (
          <div className="text-muted-foreground flex min-h-[20px] min-w-0 items-center [overflow-wrap:anywhere] [font:var(--type-body-s)]">
            {description}
          </div>
        )}
      </div>
      {actions !== undefined && (
        <div className="flex flex-wrap items-center gap-[var(--space-8)]">
          {actions}
        </div>
      )}
    </header>
  );
}
