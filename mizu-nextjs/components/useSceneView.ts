import { useEffect, useRef } from "react"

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
    const events = new AbortController()
    const options = {signal: events.signal}
    let animation: Animation | undefined
    let active = false, closing = false, ownsScreen = false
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
      // Notify audio during the entry gesture, including viewport-only fullscreen.
      stage.dispatchEvent(new Event("immersionchange"))
    }
    function bounds(box: DOMRect) {
      return {
        top: box.top + "px", left: box.left + "px",
        width: box.width + "px", height: box.height + "px",
        borderRadius: getComputedStyle(slot).borderRadius,
      }
    }
    function release() {
      animation?.cancel()
      animation = undefined
      active = closing = false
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
    function transition(from: Keyframe, to: Keyframe) {
      animation?.cancel()
      stage.dataset.moving = ""
      animation = stage.animate([from, to], {
        duration: reduced.matches ? 0 : closing ? 760 : 1100,
        easing: "cubic-bezier(.65,0,.16,1)", fill: "both",
      })
      animation.onfinish = () => {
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
    }
    function enter() {
      if (active) return
      hideHint()
      const from = bounds(slot.getBoundingClientRect())
      active = true
      stage.dataset.active = ""
      setImmersed(true)
      stage.dataset.lenisPrevent = ""
      stage.setAttribute("role", "dialog")
      stage.setAttribute("aria-modal", "true")
      canvas.focus({preventScroll:true})
      // Disable page controls outside the scene, including the chat launcher.
      for (let node: HTMLElement = stage; node.parentElement && node !== document.body; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
          if (sibling instanceof HTMLElement && sibling !== node && !sibling.inert && !sibling.matches("script,style,link")) {
            sibling.inert = true
            inert.push(sibling)
          }
        }
      }
      transition(from, {top:"0px",left:"0px",width:"100%",height:"100%",borderRadius:"0px"})
      // Some mobile browsers only support video fullscreen. In that case
      // the same animation still fills the visible browser viewport.
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        ownsScreen = true
        document.documentElement.requestFullscreen().then(() => {
          if ((!active || closing) && document.fullscreenElement === document.documentElement) {
            void document.exitFullscreen().catch(() => {})
          }
        }).catch(() => { ownsScreen = false })
      }
    }
    function leave() {
      if (!active || closing) return
      closing = true
      setImmersed(false)
      const from = bounds(stage.getBoundingClientRect())
      from.borderRadius = getComputedStyle(stage).borderRadius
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
    return () => { events.abort(); hideHint(); release() }
  }, [])
  return {stage: ref, enterHint}
}
