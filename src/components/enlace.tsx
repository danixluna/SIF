import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const Enlace = ({ className, ...props }: ComponentProps<typeof Link>) => (
  <Link className={cn("text-sm text-primary underline-offset-4 hover:underline", className)} {...props} />
);
