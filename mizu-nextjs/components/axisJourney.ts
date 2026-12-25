import * as T from "three"
import type { House } from "./axisFlight"

// Each movie contains the 174 Cycles frames, a short hold and their
// reverse. The return can start at any displayed frame, even mid-flight.
const fps = 24
const arrival = 173
const holdFrames = 6
const last = 2 * arrival + 1 + holdFrames

export function createJourney(name: House, complete: (error: boolean) => void) {
  const controller = new AbortController()
  const { signal } = controller
  const video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.preload = "auto"
  let film: T.VideoTexture | undefined
  let still: T.Texture | undefined
  let phase: "loading" | "in" | "arrived" | "seeking" | "out" = "loading"
  let frame = 0
  let callback: number | undefined
  let visible = true
  let timeout = window.setTimeout(fail, 45000)

  function dispose() {
    controller.abort()
    clearTimeout(timeout)
    if (callback !== undefined) video.cancelVideoFrameCallback(callback)
    video.pause()
    film?.dispose()
    still?.dispose()
    video.removeAttribute("src")
    video.load()
  }

  function fail() {
    if (!signal.aborted) complete(true)
  }

  function play() {
    if (!visible || (phase !== "in" && phase !== "out")) return
    video.play().catch(() => {
      if (visible && !video.seeking && (phase === "in" || phase === "out")) fail()
    })
  }

  function display(time: number) {
    if (phase === "in") {
      frame = Math.min(arrival, Math.round(time * fps))
      if (frame === arrival) {
        phase = "arrived"
        video.pause()
      }
    } else if (phase === "out") {
      frame = Math.max(0, Math.min(frame, last - Math.round(time * fps)))
    }
  }

  // Keep the real-time snow and glass on the frame the decoder actually
  // presented. Wall time would let them run ahead after a dropped frame.
  function watch() {
    if (!video.requestVideoFrameCallback) return
    callback = video.requestVideoFrameCallback((_, metadata) => {
      display(metadata.mediaTime)
      if (!signal.aborted) watch()
    })
  }

  async function load() {
    const base = "/axis/flight/" + name
    // The fast-start MP4 can stream directly from the same origin. Keep
    // the valley visible while the browser buffers the chosen route.
    video.src = base + ".mp4"
    const texture = await new T.TextureLoader().loadAsync(base + "-still.webp")
    if (signal.aborted) return texture.dispose()
    still = texture
    function ready() {
      if (phase !== "loading" || signal.aborted) return
      clearTimeout(timeout)
      film = new T.VideoTexture(video)
      phase = "in"
      watch()
      play()
    }
    if (video.readyState >= video.HAVE_FUTURE_DATA) ready()
    else video.addEventListener("canplay", ready, {once:true, signal})
  }
  video.addEventListener("error", fail, {signal})
  video.addEventListener("waiting", () => {
    if (phase !== "in" && phase !== "out") return
    clearTimeout(timeout)
    timeout = window.setTimeout(fail, 30000)
  }, {signal})
  video.addEventListener("playing", () => clearTimeout(timeout), {signal})
  video.addEventListener("ended", () => {
    if (phase === "out") complete(false)
    else if (phase === "in") display(arrival / fps)
  }, {signal})
  load().catch(fail)

  function back() {
    if (phase === "seeking" || phase === "out") return
    if (!frame) return complete(false)
    phase = "seeking"
    video.pause()
    clearTimeout(timeout)
    timeout = window.setTimeout(fail, 15000)
    video.addEventListener("seeked", () => {
      clearTimeout(timeout)
      phase = "out"
      video.playbackRate = arrival / (fps * 4.6)
      play()
    }, {once:true, signal})
    video.currentTime = (last - frame) / fps
  }

  return {
    back, dispose,
    setVisible(show: boolean) {
      visible = show
      if (show) play()
      else {
        if (phase === "in" || phase === "out") clearTimeout(timeout)
        video.pause()
      }
    },
    get loading() { return phase === "loading" },
    get clock() {
      if (!video.requestVideoFrameCallback) display(video.currentTime)
      return frame / arrival
    },
    get texture() { return frame === arrival ? still : frame ? film : undefined }
  }
}
