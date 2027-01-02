import type { ComponentProps, ReactNode } from "react";

export const Casilla = ({ children, ...input }: { children: ReactNode } & Omit<ComponentProps<"input">, "type">) => (
  <label className="flex items-start gap-2 text-sm">
    <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" {...input} />
    <span className="min-w-0">{children}</span>
  </label>
);
