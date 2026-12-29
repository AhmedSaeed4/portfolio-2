import * as T from "three"
import type { House } from "./axisFlight"
import { streamJourney } from "./axisStream"

// Each movie contains the 174 Cycles frames, a short hold and their
// reverse. The return can start at any displayed frame, even mid-flight.
const fps = 24
export const arrival = 173
const holdFrames = 6
const last = 2 * arrival + 1 + holdFrames
const turnaround = last - arrival
const returnSpeed = arrival / (fps * 4.6)

// Firefox can take several hundred milliseconds to decode from the previous
// H.264 keyframe, even on a buffered seek. Replay a short history of the
// exact images already presented while it seeks to the end of that history.
class ReturnFrames {
  private images = new Map<number, VideoFrame>()
  private preview?: T.VideoFrameTexture
  private from = 0
  private started = 0
  private hiddenAt?: number
  private resume?: () => void
  private disabled = false
  private target = 0

  remember(video: HTMLVideoElement, frame: number) {
    if (this.disabled || typeof VideoFrame === "undefined" || !frame || frame >= arrival) return
    try {
      // One current image plus up to 16 previous frames. The decoder can
      // resume one frame past the oldest without skipping a camera pose.
      for (const [index, image] of this.images) {
        if (index >= frame-16) break
        image.close()
        this.images.delete(index)
      }
      if (!this.images.has(frame)) this.images.set(frame, new VideoFrame(video))
    } catch {
      this.disabled = true
      this.clear()
    }
  }

  begin(frame: number, nextKey: number) {
    if (!this.images.has(frame) || this.images.size < 2) return frame
    this.from = frame
    this.started = performance.now()
    this.target = Math.max(1, Math.min(...this.images.keys())-1, last-nextKey)
    if (this.target >= frame) return frame
    this.preview = new T.VideoFrameTexture()
    return this.target
  }

  get active() { return !!this.preview }
  get texture() { return this.preview && this.preview.image instanceof VideoFrame ? this.preview : undefined }
  ready(play: () => void) { this.resume = play }
  visible(show: boolean) {
    if (!this.preview) return
    if (!show) this.hiddenAt ??= performance.now()
    else if (this.hiddenAt !== undefined) {
      this.started += performance.now()-this.hiddenAt
      this.hiddenAt = undefined
    }
  }

  step(frame: number) {
    if (!this.preview || this.hiddenAt !== undefined) return frame
    const elapsed = (performance.now()-this.started)/1000
    const next = Math.max(this.target, this.from-Math.round(elapsed*fps*returnSpeed))
    if (next === this.target && this.resume) {
      const play = this.resume
      this.clear()
      play()
      return next
    }
    if (next < frame) {
      const index = next === this.target && !this.images.has(next) ? next+1 : next
      const image = this.images.get(index)
      if (image) {
        if (index !== frame) this.preview.setFrame(image)
        return index
      }
    }
    return frame
  }

  clear() {
    this.preview?.dispose()
    this.preview = undefined
    this.resume = undefined
    for (const image of this.images.values()) image.close()
    this.images.clear()
  }
}

// Keep drawing the last uploaded frame while a mid-flight seek resolves.
// A browser can report "seeked" at zero on a server without byte ranges.
class JourneyTexture extends T.VideoTexture {
  held = false
  useCounter = false
  override set needsUpdate(value: boolean) {
    if (!this.held && !this.useCounter) super.needsUpdate = value
  }
  present() {
    super.needsUpdate = true
  }
}

export function createJourney(name: House, complete: (error: boolean) => void) {
  const controller = new AbortController()
  const { signal } = controller
  const video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.preload = "auto"
  const base = "/axis/flight/" + name
  const url = base + ".mp4"
  let stream: ReturnType<typeof streamJourney>
  let localUrl: string | undefined
  let firstFrame = 0
  let film: JourneyTexture | undefined
  const history = new ReturnFrames()
  let phase: "loading" | "in" | "arrived" | "seeking" | "out" = "loading"
  let frame = 0
  let presented = -1
  let parked = false
  let callback: number | undefined
  let visible = true
  let leaving = false
  let pendingSeek: (() => void) | undefined
  let bufferTimer: number | undefined
  let timeout = window.setTimeout(fail, 45000)

  function dispose() {
    controller.abort()
    stream?.stop()
    clearTimeout(bufferTimer)
    clearTimeout(timeout)
    if (callback !== undefined) video.cancelVideoFrameCallback(callback)
    video.pause()
    history.clear()
    film?.dispose()
    video.removeAttribute("src")
    video.load()
    if (localUrl) URL.revokeObjectURL(localUrl)
  }

  function fail() {
    if (!signal.aborted) complete(true)
  }

  function shouldPlay() {
    return visible && !signal.aborted &&
      (phase === "in" || phase === "out" || (phase === "arrived" && !parked))
  }

  function play() {
    if (!shouldPlay()) return
    video.play().catch(() => {
      if (shouldPlay() && !video.seeking && video.paused) fail()
    })
  }

  function display(time: number) {
    if (phase === "in") {
      frame = Math.min(arrival, Math.round(time * fps))
      if (frame === arrival) {
        phase = "arrived"
        history.clear()
      }
    } else if (phase === "out") {
      frame = Math.max(0, Math.min(frame, last - firstFrame - Math.round(time * fps)))
    }
    // The first return frame is already next in this movie. Let the decoder
    // coast through the identical frames while the house is interactive.
    if (phase === "arrived" && !parked && Math.round(time * fps) >= turnaround - 1) {
      parked = true
      video.pause()
    }
  }

  // Keep the real-time snow and glass on the frame the decoder actually
  // presented. Wall time would let them run ahead after a dropped frame.
  function watch() {
    if (!video.requestVideoFrameCallback) return
    callback = video.requestVideoFrameCallback((_, metadata) => {
      if (!film?.useCounter) display(metadata.mediaTime)
      if (!signal.aborted) watch()
    })
  }

  // In Firefox, a video callback can precede the new image or skip it
  // altogether. For our uninterrupted 24 fps file, its playback counter
  // tracks the source frame. Update the texture and pose together.
  function sampleFrame() {
    if (!film?.useCounter || !visible || video.paused || video.seeking) return
    const count = video.getVideoPlaybackQuality().totalVideoFrames
    // Some privacy settings mask the counter. A seek also breaks the
    // correspondence. Fall back to the normal media callbacks in either case.
    if (count < presented || Math.abs(count - video.currentTime * fps) > 2) {
      film.useCounter = false
      film.needsUpdate = true
      return
    }
    if (count === presented) return
    presented = count
    film.present()
    display(count / fps)
    if (phase === "in" && stream) history.remember(video, frame)
  }

  function ready() {
    if (phase !== "loading" || signal.aborted) return
    clearTimeout(bufferTimer)
    clearTimeout(timeout)
    film = new JourneyTexture(video)
    film.useCounter = "mozPresentedFrames" in video && !!video.requestVideoFrameCallback &&
      typeof video.getVideoPlaybackQuality === "function"
    phase = "in"
    watch()
    play()
  }
  // canplay can fire with only a few frames available. Give the selected
  // path a short head start while the valley and its snow keep animating.
  function buffer() {
    if (phase !== "loading" || video.readyState < video.HAVE_FUTURE_DATA) return
    if (stream) {
      if (stream.canStart) ready()
      return
    }
    if (video.buffered.length && video.buffered.end(0) >= 1.25) ready()
    else bufferTimer ??= window.setTimeout(ready, 1200)
  }
  function fallback() {
    if (signal.aborted) return
    if (!stream) return fail()
    stream.stop()
    stream = undefined
    history.clear()
    if (phase === "loading") {
      clearTimeout(bufferTimer)
      bufferTimer = undefined
      video.src = url
    } else {
      // A failed fragment must not restart the camera or leave a stale
      // seek handler on the replacement movie. The host may lack ranges.
      if (pendingSeek) video.removeEventListener("seeked", pendingSeek)
      holdFrame()
      void localSeek()
    }
  }
  video.addEventListener("error", fallback, {signal})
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
  // Stream only the selected path. Keep the last decoded frame on the GPU
  // while the live weather continues over the stationary camera.
  video.addEventListener("canplay", buffer, {signal})
  video.addEventListener("progress", buffer, {signal})
  stream = streamJourney(video, base, fps, turnaround, last+1, buffer, fallback)
  if (!stream) {
    video.src = url
    buffer()
  }

  function returnTrip() {
    clearTimeout(timeout)
    phase = "out"
    video.playbackRate = returnSpeed
    play()
  }

  // Pages builds contain lossless tails beginning at the return keyframes.
  // Keep the full film as a fallback for other static builds and dev.
  async function localSeek() {
    try {
      // Release the pending stream so it doesn't compete for bandwidth.
      video.removeAttribute("src")
      video.load()
      let data: Blob | undefined
      if (leaving) try {
        const manifest = await fetch(base + "-returns.json", {signal})
        if (manifest.ok) {
          const keys: number[] = await manifest.json()
          const start = keys.filter(k => Number.isInteger(k) && k >= turnaround && k <= last - frame).pop()
          if (start !== undefined) {
            const clip = await fetch(base + "-from-" + start + ".mp4", {signal})
            if (clip.ok && clip.headers.get("content-type")?.startsWith("video/")) {
              data = await clip.blob()
              firstFrame = start
            }
          }
        }
      } catch {
        if (signal.aborted) return
      }
      if (!data) {
        const response = await fetch(url, {signal, cache:"force-cache"})
        if (!response.ok) return fail()
        data = await response.blob()
      }
      if (signal.aborted) return
      localUrl = URL.createObjectURL(data)
      video.addEventListener("loadedmetadata", () => {
        seek(leaving ? (last-frame-firstFrame)/fps : frame/fps, !leaving)
      }, {once:true, signal})
      video.src = localUrl
    } catch { fail() }
  }

  function seek(target: number, resumeApproach = false) {
    pendingSeek = () => {
      pendingSeek = undefined
      if (Math.abs(video.currentTime - target) > 1 / fps) {
        if (localUrl) return fail()
        stream?.stop()
        stream = undefined
        history.clear()
        return void localSeek()
      }
      if (resumeApproach && leaving) return seek((last-frame)/fps)
      const resume = () => {
        film!.held = false
        film!.needsUpdate = true
        if (leaving) returnTrip()
        else {
          clearTimeout(timeout)
          phase = frame === arrival ? "arrived" : "in"
          parked = false
          play()
        }
      }
      if (history.active) history.ready(resume)
      else resume()
    }
    video.addEventListener("seeked", pendingSeek, {once:true, signal})
    video.currentTime = target
  }

  function holdFrame() {
    phase = "seeking"
    film!.useCounter = false
    film!.held = true
    video.pause()
    clearTimeout(timeout)
    timeout = window.setTimeout(fail, 45000)
  }

  function back() {
    leaving = true
    if (phase === "seeking" || phase === "out") return
    if (!frame) return complete(false)
    if (phase === "arrived") return returnTrip()
    holdFrame()
    const target = (last - frame) / fps
    if (stream) {
      const destination = last - history.begin(frame, stream.nextKey(last-frame))
      if (!history.active) history.clear()
      else if (!visible) history.visible(false)
      stream.reverse(destination)
      // Aim just inside the sample. Rounding a repeating fraction down to
      // microseconds can otherwise make Firefox decode the preceding GOP.
      return seek((destination + (history.active ? .05 : 0)) / fps)
    }
    const ranges = video.seekable
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= target && target <= ranges.end(i)) return seek(target)
    }
    void localSeek()
  }

  return {
    back, dispose,
    setVisible(show: boolean) {
      visible = show
      history.visible(show)
      if (show) play()
      else {
        if (phase === "in" || phase === "out") clearTimeout(timeout)
        video.pause()
      }
    },
    get loading() { return phase === "loading" || (phase === "seeking" && !history.active) },
    get approaching() { return phase === "in" },
    get arrived() { return phase === "arrived" },
    get clock() {
      if (history.active) frame = history.step(frame)
      else if (!video.requestVideoFrameCallback) display(video.currentTime)
      else sampleFrame()
      return frame / arrival
    },
    get texture() { return frame ? history.texture ?? film : undefined }
  }
}
