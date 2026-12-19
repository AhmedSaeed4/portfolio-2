"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLayoutEffect, type ComponentProps } from "react";

let finishCapture: (() => void) | undefined;

// Release the outgoing snapshot as soon as React commits the destination.
export function PageTransitionEnd() {
  const pathname = usePathname();
  useLayoutEffect(() => { finishCapture?.(); }, [pathname]);
  return null;
}

export function usePageNavigation() {
  const router = useRouter();
  return (href: string) => {
    if (finishCapture || !document.startViewTransition ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
        new URL(href, location.href).pathname === location.pathname) {
      return false;
    }

    const committed = new Promise<void>((resolve) => {
      finishCapture = () => {
        clearTimeout(timeout);
        finishCapture = undefined;
        resolve();
      };
    });
    const transition = document.startViewTransition(() => {
      router.push(href);
      return committed;
    });
    // Never freeze a slow route behind a snapshot while waiting for the server.
    const timeout = window.setTimeout(() => {
      transition.skipTransition();
      finishCapture?.();
    }, process.env.NODE_ENV === "development" ? 1800 : 550);
    // The browser rejects ready when a transition is skipped or superseded.
    transition.ready.catch(() => {});
    return true;
  };
}

export default function PageLink({ href, ...props }: ComponentProps<typeof Link>) {
  const navigate = usePageNavigation();
  return <Link {...props} href={href} onNavigate={(event) => {
    if (typeof href === "string" && navigate(href)) event.preventDefault();
  }} />;
}
