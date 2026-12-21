"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { usePageNavigation } from "./PageLink";
import { GitHubIcon } from "@/components/icons";
import { GITHUB_URL } from "@/data/social";

type MobileMenuProps = {
  open: boolean;
  onClose: () => void;
  onOpenWork: () => void;
};

// Keep the original stagger on entry. Transitions reverse from the current
// position even if the visitor closes the menu before it finishes opening.
const delays = ["delay-[310ms]", "delay-[370ms]", "delay-[430ms]", "delay-[490ms]", "delay-[550ms]"];
const item = (delay: string, open: boolean) =>
  "transition-[opacity,translate] motion-reduce:transition-none " +
  (open ? "opacity-100 translate-y-0 ease-[cubic-bezier(0.22,0.61,0.36,1)] duration-[550ms] " + delay : "opacity-0 translate-y-[26px] [transition:opacity_var(--menu-motion),translate_var(--menu-motion)]");

/* underline-on-hover, same language as the desktop nav */
const menuLink =
  "relative py-1 text-[clamp(28px,7.5vw,36px)] font-medium leading-[1.15] tracking-[-0.02em] text-brand-ink no-underline " +
  "after:content-[''] after:absolute after:left-0 after:bottom-0 after:w-full after:h-px after:bg-current " +
  "after:scale-x-0 after:origin-right after:transition-transform after:duration-[380ms] after:ease-[cubic-bezier(0.4,0,0.2,1)] " +
  "hover:after:scale-x-100 hover:after:origin-left";

/* Mobile main menu: white sheet that slides down from the top with the
   primary links; the page below is dimmed. WORK hands over to the
   WorkMenu panel, which slides in from the left above this sheet (the
   sheet stays mounted underneath so "[+] Main menu" can hand back).
   Desktop hides the whole thing (min-[1025px]:hidden). */
export default function MobileMenu({ open, onClose, onOpenWork }: MobileMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const navigate = usePageNavigation();
  const pathname = usePathname();

  /* tap anywhere outside the sheet closes it — except taps inside the work
     panel: it sits above this sheet, and its own controls ("[+] Main menu",
     "Close [×]") bubble here; closing the sheet on their click would yank
     the floor out from under the hand-back */
  useEffect(() => {
    if (!open) return;

    const onDocClick = (e: MouseEvent) => {
      const root = rootRef.current;
      if (!root) return;
      const target = e.target as Node;
      if (root.contains(target) || root.ownerDocument.querySelector(".masthead")?.contains(target)) return;
      const workPanel = document.getElementById("work-menu");
      if (workPanel?.contains(target)) return;
      onClose();
    };

    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [open, onClose]);

  const links = [
    { label: "Work", action: onOpenWork },
    { label: "About", href: "/about" },
    { label: "Services", href: "#" },
    { label: "Contact", href: "/#pricing" },
  ];

  return (
    <>
      {/* dim the page below the sheet */}
      <div
        aria-hidden="true"
        data-open={open}
        className={`mobile-menu-backdrop fixed inset-0 z-[460] bg-black/45 min-[1025px]:hidden ${open ? "" : "invisible opacity-0"}`}
      />

      <div
        ref={rootRef}
        id="mobile-menu"
        data-lenis-prevent
        aria-hidden={!open}
        className={`fixed top-0 left-0 z-[520] w-full max-h-[100dvh] overflow-y-auto overscroll-contain min-[1025px]:hidden bg-white ${open ? "[transform:translateY(0)]" : "invisible [transform:translateY(-103%)]"}`}
      >
        <div className="px-[18px] pt-[62px] pb-9">
          <nav
            aria-label="Mobile"
            className="mt-[clamp(110px,calc(14.4vw_+_50px),180px)] flex flex-col items-start gap-2"
          >
            {links.map((link, i) => (
              <a
                key={link.label}
                hidden={link.label === "Services"}
                href={link.href ?? "#"}
                onClick={(e) => {
                  e.preventDefault();
                  if (link.action) link.action();
                  else if (link.href?.startsWith("/")) {
                    if (!navigate(link.href)) router.push(link.href);
                    if (link.href.split("#")[0] === pathname) onClose();
                  }
                  else onClose();
                }}
                className={`${menuLink} ${item(delays[i], open)}`}
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className={`mt-10 ${item(delays[4], open)}`}>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              aria-label="Visit AhmedSaeed4 on GitHub"
              className="inline-flex h-11 w-11 items-center justify-center border border-ink text-ink transition-colors duration-300 hover:bg-ink hover:text-white"
            >
              <GitHubIcon className="h-4 w-4" />
            </a>
          </div>
        </div>
      </div>
    </>
  );
}
