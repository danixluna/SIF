import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Une clases de Tailwind; la última gana (convención de shadcn/ui). */
export function cn(...clases: ClassValue[]) {
  return twMerge(clsx(clases));
}
