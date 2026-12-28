import { useId, type ReactNode } from "react";

import { SectionTitle } from "@/shared/ui/section-title";

export function SettingsCard({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children?: ReactNode;
}) {
  const headingId = useId();

  return (
    <section
      aria-labelledby={title ? headingId : undefined}
      className="border-border bg-background grid min-w-0 grid-cols-1 gap-[var(--space-32)] rounded-[var(--radius-lg)] border p-[var(--space-24)] md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]"
    >
      <div className="flex min-w-0 flex-col gap-[var(--space-4)]">
        {title && (
          <div id={headingId}>
            <SectionTitle
              as="h2"
              title={title}
              adaptiveSize="[font:var(--type-label)]"
            />
          </div>
        )}
        {description && (
          <p className="text-muted-foreground [font:var(--type-body-s)]">
            {description}
          </p>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
