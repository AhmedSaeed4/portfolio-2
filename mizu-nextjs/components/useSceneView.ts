import { useEffect, useRef } from "react"
import styles from "./Showcase.module.css"

// Keep the original WebGL canvas mounted. The media wrapper reserves its
// place on the page while the stage expands into the viewport.
export function useSceneView() {
  const ref = useRef<HTMLDivElement>(null)
  const enterHint = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const stage = ref.current!
    const slot = stage.parentElement!
    const hint = enterHint.current!
    const canvas = stage.querySelector<HTMLCanvasElement>("canvas[data-axis-live]")!
    const close = stage.querySelector<HTMLButtonElement>("[data-exit]")!
    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    const phone = matchMedia("(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 600px)")
    const portrait = matchMedia("(orientation: portrait)")
    const orientation = screen.orientation as (ScreenOrientation & {
      lock?: (orientation: "landscape") => Promise<void>
    }) | undefined
    const events = new AbortController()
    const options = {signal: events.signal}
    let animation: Animation | undefined
    let curtain: HTMLDivElement | undefined
    let mobile = false
    let active = false, closing = false, ownsScreen = false
    let requestedLock = false
    let tap: PointerEvent | undefined
    const inert: HTMLElement[] = []

    // Measure and place the hint only after the mouse settles, outside the render loop.
    const desktop = matchMedia("(min-width: 1025px) and (hover: hover) and (pointer: fine)")
    let hintTimer: number | undefined
    function hideHint() {
      if (hintTimer === undefined) return
      window.clearTimeout(hintTimer)
      hintTimer = undefined
      hint.removeAttribute("data-visible")
    }
    canvas.addEventListener("pointermove", e => {
      if (active || e.pointerType !== "mouse" || !desktop.matches) return
      hideHint()
      if (e.buttons) return
      const {clientX, clientY} = e
      hintTimer = window.setTimeout(() => {
        if (stage.querySelector("[data-visit]")) return
        const box = slot.getBoundingClientRect()
        const gap = 22, inset = 8
        const width = hint.offsetWidth, height = hint.offsetHeight
        const left = clientX + gap + width > Math.min(box.right, innerWidth) - inset
          ? clientX - gap - width : clientX + gap
        const top = Math.max(Math.max(box.top, 0) + inset,
          Math.min(clientY - height / 2, Math.min(box.bottom, innerHeight) - height - inset))
        hint.style.left = left - box.left + "px"
        hint.style.top = top - box.top + "px"
        hint.dataset.visible = ""
      }, 450)
    }, options)
    for (const type of ["pointerleave", "pointerdown", "pointercancel"] as const)
      canvas.addEventListener(type, hideHint, options)
    for (const type of ["scroll", "resize", "blur"] as const)
      window.addEventListener(type, hideHint, options)

    function setImmersed(value: boolean) {
      if (stage.hasAttribute("data-immersed") === value) return
      stage.toggleAttribute("data-immersed", value)
      // Audio and the renderer share the moment the scene takes over.
      stage.dispatchEvent(new Event("immersionchange"))
    }
    function bounds(box: DOMRect) {
      return {
        top: box.top + "px", left: box.left + "px",
        width: box.width + "px", height: box.height + "px",
        borderRadius: getComputedStyle(slot).borderRadius,
      }
    }
    // Keep the blackout outside the rotating stage and the inline preview's
    // mask. The layout changes only after the last opaque frame is reached.
    function fade(swap: () => void) {
      const opacity = curtain ? Number(getComputedStyle(curtain).opacity) : 0
      curtain?.remove()
      curtain = undefined
      if (reduced.matches) return swap()
      const cover = document.createElement("div")
      cover.className = styles.sceneFade
      cover.setAttribute("aria-hidden", "true")
      cover.dataset.sceneFade = ""
      document.body.appendChild(cover)
      curtain = cover
      const out = cover.animate([{opacity}, {opacity: 1}], {
        duration: 650 * (1 - opacity), easing: "ease-in-out", fill: "both",
      })
      out.onfinish = () => {
        if (curtain !== cover) return
        swap()
        // Give orientation, the canvas resize and the first WebGL paint
        // time to settle under black before bringing the scene back.
        const reveal = cover.animate([{opacity: 1}, {opacity: 0}], {
          delay: 130, duration: 900, easing: "ease-in-out", fill: "both",
        })
        reveal.onfinish = () => {
          if (curtain !== cover) return
          cover.remove()
          curtain = undefined
        }
      }
    }
    // Use a landscape stage even in browsers that don't offer fullscreen
    // or orientation lock. As soon as the viewport turns, remove the CSS turn.
    function orient() {
      if (!active || !stage.hasAttribute("data-phone")) return
      stage.toggleAttribute("data-turned", portrait.matches)
      canvas.dispatchEvent(new Event("viewresize"))
    }
    portrait.addEventListener("change", orient, options)
    function lockLandscape() {
      if (!active || closing || !stage.hasAttribute("data-phone") || requestedLock ||
          !ownsScreen || document.fullscreenElement !== document.documentElement || !orientation?.lock) return
      requestedLock = true
      void orientation.lock("landscape").catch(() => { requestedLock = false })
    }
    function unlock() {
      if (!requestedLock) return
      requestedLock = false
      try { orientation?.unlock() } catch { /* The browser already exited fullscreen. */ }
    }
    function release() {
      animation?.cancel()
      animation = undefined
      active = closing = mobile = false
      unlock()
      delete stage.dataset.turned
      delete stage.dataset.phone
      delete stage.dataset.active
      delete stage.dataset.moving
      setImmersed(false)
      delete stage.dataset.lenisPrevent
      stage.removeAttribute("role")
      stage.removeAttribute("aria-modal")
      for (const node of inert) node.inert = false
      inert.length = 0
      if (ownsScreen && document.fullscreenElement === document.documentElement) {
        void document.exitFullscreen().catch(() => {})
      }
      ownsScreen = false
    }
    function finishTransition() {
      if (closing) {
        release()
        canvas.focus({preventScroll:true})
      } else {
        animation?.cancel()
        animation = undefined
        delete stage.dataset.moving
      }
      canvas.dispatchEvent(new Event("viewresize"))
    }
    function transition(from: Keyframe, to: Keyframe) {
      animation?.cancel()
      stage.dataset.moving = ""
      animation = stage.animate([from, to], {
        duration: reduced.matches ? 0 : closing ? 760 : 1100,
        easing: "cubic-bezier(.65,0,.16,1)", fill: "both",
      })
      animation.onfinish = e => {
        if (e.target === animation) finishTransition()
      }
    }
    function expand() {
      stage.dataset.active = ""
      if (mobile) {
        stage.dataset.phone = ""
        stage.toggleAttribute("data-turned", portrait.matches)
      }
      setImmersed(true)
      stage.dataset.lenisPrevent = ""
      stage.setAttribute("role", "dialog")
      stage.setAttribute("aria-modal", "true")
      canvas.focus({preventScroll:true})
      // Disable page controls outside the scene, including the chat launcher.
      for (let node: HTMLElement = stage; node.parentElement && node !== document.body; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
          if (sibling instanceof HTMLElement && sibling !== node && sibling !== curtain && !sibling.inert && !sibling.matches("script,style,link")) {
            sibling.inert = true
            inert.push(sibling)
          }
        }
      }
    }
    function enter(house?: HTMLButtonElement) {
      if (active || curtain) return
      hideHint()
      active = true
      mobile = phone.matches
      if (mobile) {
        stage.dispatchEvent(new Event("sceneopening"))
        fade(() => {
          expand()
          lockLandscape()
          canvas.dispatchEvent(new Event("viewresize"))
          house?.click()
        })
      } else {
        const from = bounds(slot.getBoundingClientRect())
        expand()
        transition(from, {})
      }
      // Fullscreen needs the original gesture. Defer the orientation lock
      // until both fullscreen and the opaque cover are ready.
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        ownsScreen = true
        document.documentElement.requestFullscreen().then(() => {
          if ((!active || closing) && document.fullscreenElement === document.documentElement) {
            void document.exitFullscreen().catch(() => {})
          } else lockLandscape()
        }).catch(() => { ownsScreen = false })
      }
    }
    function leave() {
      if (!active || closing) return
      closing = true
      if (mobile) {
        // A system Back gesture can interrupt the first half of entry.
        // Suspend any silent audio primed by the tap in that case.
        if (!stage.hasAttribute("data-immersed")) stage.dispatchEvent(new Event("immersionchange"))
        fade(finishTransition)
        return
      }
      setImmersed(false)
      const style = getComputedStyle(stage)
      const from = animation ? {
        top: style.top, left: style.left, width: style.width, height: style.height,
        borderRadius: style.borderRadius, transform: style.transform,
      } : {}
      transition(from, bounds(slot.getBoundingClientRect()))
      if (ownsScreen && document.fullscreenElement === document.documentElement) {
        void document.exitFullscreen().catch(() => {})
      }
    }
    // Glass grabs are consumed on the canvas before bubbling to this stage.
    stage.addEventListener("pointerdown", e => {
      tap = !active && e.isPrimary && e.button === 0 && e.target === canvas && !e.defaultPrevented ? e : undefined
    }, options)
    stage.addEventListener("pointermove", e => {
      if (tap && Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)>7) tap = undefined
    }, options)
    stage.addEventListener("pointercancel", () => { tap = undefined }, options)
    stage.addEventListener("pointerup", e => {
      if (tap?.pointerId === e.pointerId && e.target === canvas &&
          Math.hypot(e.clientX-tap.clientX,e.clientY-tap.clientY)<=7) enter()
      tap = undefined
    }, options)
    // A phone can already be in winter after a flick on the inline preview.
    // Start the flight at blackout so it doesn't play beneath the outgoing page.
    stage.addEventListener("click", e => {
      if (active || !phone.matches || !(e.target instanceof Element)) return
      const house = e.target.closest<HTMLButtonElement>("[data-house]")
      if (house) {
        e.stopPropagation()
        enter(house)
      }
    }, options)
    canvas.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); enter() }
    }, options)
    close.addEventListener("click", leave, options)
    document.addEventListener("keydown", e => {
      if (active && e.key === "Escape") { e.preventDefault(); leave() }
    }, options)
    document.addEventListener("fullscreenchange", () => {
      if (ownsScreen && !document.fullscreenElement) leave()
    }, options)
    return () => {
      events.abort()
      curtain?.remove()
      curtain = undefined
      hideHint()
      release()
    }
  }, [])
  return {stage: ref, enterHint}
}
