// Pages serves whole files. Each section starts on an IDR and retains the
// timestamps of the original movie. No frame is scaled or encoded again.
type Index = { version: string, codec: string, starts: number[], sizes: number[] }
type Part = { data: ArrayBuffer, started: number, finished: number }
type Warmup = { controller: AbortController, parts: Map<number, Promise<Part>>, index: Promise<Index> }
const warm = new Map<string, Warmup>()

async function readIndex(base: string, signal: AbortSignal) {
  const manifest = await fetch(base + "-segments.json", {signal})
  if (!manifest.ok) throw new Error("No flight index")
  const index: Index = await manifest.json()
  const {version, codec, starts, sizes} = index
  if (!/^[a-f0-9]{12}$/.test(version) || !MediaSource.isTypeSupported('video/mp4; codecs="' + codec + '"') ||
      !Array.isArray(starts) || starts[0] !== 0 || !Array.isArray(sizes) || sizes.length !== starts.length ||
      !starts.every((n,i) => Number.isInteger(n) && n < 354 && (!i || n > starts[i-1]) && sizes[i] > 0)) {
    throw new Error("Unsupported flight index")
  }
  return index
}

async function readPart(base: string, index: Index, i: number, signal: AbortSignal, priority: RequestPriority) {
  const start = performance.now()
  const path = base + "-" + index.version + "-" + index.starts[i] + ".m4s"
  const res = await fetch(path, {signal, priority, cache:"force-cache"})
  if (!res.ok) throw new Error("Missing flight group")
  const data = await res.arrayBuffer()
  if (data.byteLength !== index.sizes[i]) throw new Error("Incomplete flight group")
  return {data, started: start, finished: performance.now()}
}

export function stopPreparing() {
  for (const item of warm.values()) item.controller.abort()
  warm.clear()
}

// Only while actually in the valley. Share the in-flight request with a
// selection and stop the other house immediately. No second video decoder.
export function prepareReturns() {
  const connection = (navigator as Navigator & {connection?: {saveData?: boolean}}).connection
  if (warm.size || connection?.saveData || typeof MediaSource === "undefined" || !MediaSource.isTypeSupported) return
  for (const name of ["cottage","lodge"]) {
    const base = "/axis/flight/" + name
    const controller = new AbortController()
    const index = readIndex(base, controller.signal)
    const item: Warmup = {controller, index, parts:new Map()}
    warm.set(base, item)
    void index.then(async info => {
      // Bound speculative traffic to the two earliest pairs (about 10 MB
      // per house). Do not compete with the chosen route after a click.
      for (const pair of [0, 1]) {
        if (warm.get(base) !== item) return
        await Promise.all([pair, info.starts.length-1-pair].map(i => {
          const part = readPart(base, info, i, controller.signal, "low")
          item.parts.set(i, part)
          return part
        }))
      }
    }).catch(() => {
      if (warm.get(base) === item) {
        controller.abort()
        warm.delete(base)
      }
    })
  }
}

export function streamJourney(video: HTMLVideoElement, base: string, fps: number, split: number,
  frameCount: number, onAppend: () => void, onError: () => void) {
  if (typeof MediaSource === "undefined" || !MediaSource.isTypeSupported) return
  const prepared = warm.get(base)
  warm.delete(base)
  stopPreparing()
  const controller = new AbortController()
  const { signal } = controller
  let objectUrl: string | undefined
  let turnAt: number | undefined
  let keys: number[] = []
  const pending = new Map<number, AbortController>()
  let canStart = false
  let startTimer: number | undefined

  function stop() {
    clearTimeout(startTimer)
    controller.abort()
    prepared?.controller.abort()
    for (const request of pending.values()) request.abort()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }

  function append(buffer: SourceBuffer, bytes: ArrayBuffer) {
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        buffer.removeEventListener("updateend", finish)
        buffer.removeEventListener("error", fail)
        signal.removeEventListener("abort", fail)
      }
      const finish = () => { cleanup(); resolve() }
      const fail = () => { cleanup(); reject(new Error("Flight buffer unavailable")) }
      signal.addEventListener("abort", fail)
      buffer.addEventListener("error", fail)
      buffer.addEventListener("updateend", finish)
      buffer.appendBuffer(bytes)
    })
  }

  async function load() {
    const index = await (prepared?.index ?? readIndex(base, signal))
    if (signal.aborted) return
    const {version, codec, starts, sizes} = index
    keys = starts
    if (!starts.includes(split)) throw new Error("Missing return keyframe")
    const source = new MediaSource()
    objectUrl = URL.createObjectURL(source)
    const opened = new Promise<void>(resolve => {
      source.addEventListener("sourceopen", () => resolve(), {once:true, signal})
    })
    video.src = objectUrl
    const init = await fetch(base + "-" + version + "-init.mp4", {signal, cache:"force-cache"})
    if (!init.ok) throw new Error("Missing flight header")
    const [header] = await Promise.all([init.arrayBuffer(), opened])
    if (signal.aborted) return
    const buffer = source.addSourceBuffer('video/mp4; codecs="' + codec + '"')
    await append(buffer, header)
    if (signal.aborted) return
    source.duration = frameCount / fps

    // A forward group becomes necessary at its own start frame. A return
    // group becomes necessary when the approach passes its mirrored end.
    const deadline = (i:number) => starts[i] < split ? starts[i] : frameCount - (starts[i+1] ?? frameCount)
    const queue = starts.map((_,i) => i).sort((i,j) => deadline(i)-deadline(j))
    const needed = (i: number) => turnAt === undefined || (starts[i+1] ?? frameCount) > turnAt
    async function download(i: number) {
      if (!needed(i)) return
      const end = starts[i+1] ?? frameCount
      const request = new AbortController()
      pending.set(end, request)
      try {
        const cached = prepared?.parts.get(i)
        prepared?.parts.delete(i)
        return await (cached ?? readPart(base, index, i, request.signal, "high"))
      } catch (error) {
        if (!request.signal.aborted && !signal.aborted) throw error
      } finally {
        pending.delete(end)
      }
    }

    // Download the next two deadlines together, then serialize writes to
    // the one decoder. Early Back cancels only groups before the target.
    while (!signal.aborted && queue.length) {
      const pair = queue.splice(0,2)
      const parts = await Promise.all(pair.map(download))
      let first = Infinity, finished = 0, bytes = 0
      for (const [k, part] of parts.entries()) {
        if (signal.aborted) return
        if (!part || !needed(pair[k])) continue
        first = Math.min(first, part.started)
        finished = Math.max(finished, part.finished)
        bytes += part.data.byteLength
        await append(buffer, part.data)
      }
      if (signal.aborted) return
      if (canStart) continue
      // Measure aggregate bandwidth, including overlapping requests. Both
      // groups must be appended before the earlier of their two deadlines.
      // Start during the next download when the margin is sufficient.
      const perByte = (finished-first)/bytes
      let remaining = 0, delay = 0
      for (let j=0; j<queue.length; j+=2) {
        remaining += sizes[queue[j]] + (sizes[queue[j+1]] ?? 0)
        const due = deadline(queue[j]) * 1000 / fps
        delay = Math.max(delay, remaining * perByte * 1.06 + 100 - due)
      }
      clearTimeout(startTimer)
      const begin = () => {
        canStart = true
        onAppend()
      }
      if (delay === 0) begin()
      else if (delay < deadline(queue[0]) * 1000 / fps) startTimer = window.setTimeout(begin, delay)
    }
    if (!signal.aborted) source.endOfStream()
  }
  void load().catch(() => { if (!signal.aborted) onError() })
  return {
    stop,
    get canStart() { return canStart },
    nextKey(target: number) { return keys.find(n => n >= target) ?? frameCount },
    reverse(target: number) {
      turnAt = target
      for (const [end, request] of pending) if (end <= target) request.abort()
    }
  }
}
