// Run with Playwright and npm run dev, or set PAGES_URL to the local Pages export.
const {test} = require("node:test")
const assert = require("node:assert/strict")
const {chromium} = require("playwright")

function observeFlight() {
  const play = HTMLMediaElement.prototype.play
  window.turns = []
  document.addEventListener("click", event => {
    if (!event.target.closest("[data-visit]")) return
    const movie = window.movie
    const turn = {time:performance.now(), frame:movie.currentTime*24}
    window.turns.push(turn)
    movie.addEventListener("seeked", () => {
      turn.destination = movie.currentTime*24
      turn.delay = performance.now()-turn.time
      movie.requestVideoFrameCallback((now, frame) => {
        turn.presented = now-turn.time
        turn.image = frame.mediaTime*24
      })
    }, {once:true})
  }, true)
  HTMLMediaElement.prototype.play = function() {
    if (this instanceof HTMLVideoElement && document.querySelector("[data-visit]")) window.movie=this
    return play.apply(this,arguments)
  }
}

test("both flights can reverse early, midway and near arrival without a new media request", async () => {
  const browser = await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==="win32"?["--enable-gpu","--use-angle=d3d11"]:["--enable-gpu"],
  })
  try {
    const page = await browser.newPage({viewport:{width:1366,height:768}})
    const errors = [], transfers = []
    page.on("pageerror", e => errors.push(e.message))
    page.on("request", req => {
      if (/\/axis\/flight\/.*\.(mp4|m4s)$/.test(req.url())) transfers.push(req.url().split("/").pop())
    })
    await page.addInitScript(observeFlight)
    await page.goto((process.env.PAGES_URL || "http://localhost:3000")+"/",{waitUntil:"domcontentloaded"})
    const canvas = page.locator("[data-axis-live]")
    await canvas.scrollIntoViewIfNeeded()
    await page.waitForSelector('[data-axis-live][style*="opacity: 1"]')
    await canvas.press("w")
    await page.waitForSelector("[data-valley]")
    assert.deepEqual(transfers, [], "the embedded preview must not preload movies")
    await canvas.press("Enter")
    const valley = "[data-immersed][data-valley]:not([data-moving])"
    await page.waitForSelector(valley)
    for (const name of ["cottage","lodge"]) {
      for (const target of [17,43,86,130,164]) {
        await page.evaluate(() => {window.movie = null})
        await page.locator("[data-house="+name+"]").click()
        await page.waitForFunction(frame => window.movie?.currentTime*24>=frame,target)
        const before = await page.evaluate(() => {
          const v=window.movie, t=353/24-v.currentTime
          return {w:v.videoWidth,h:v.videoHeight,seconds:v.duration,
            ready:Array.from({length:v.buffered.length},(_,i)=>v.buffered.start(i)<=t && v.buffered.end(i)>t).some(Boolean)}
        })
        assert.equal(before.w,1920)
        assert.equal(before.h,1080)
        assert(Math.abs(before.seconds-354/24)<.001)
        assert(before.ready,"matching return must already be buffered")
        const count = transfers.length
        await page.getByLabel("Back to valley").click()
        await page.waitForFunction(()=>window.turns.at(-1)?.presented!==undefined,null,{timeout:2500})
        const turn = await page.evaluate(()=>window.turns.at(-1))
        console.log(name, Math.round(turn.frame), "seek", Math.round(turn.delay), "ms, displayed", Math.round(turn.presented),"ms")
        assert(Math.abs(turn.frame+turn.destination-353)<4,"must reverse at the presented frame")
        assert(Math.abs(turn.image-turn.destination)<4,"the decoder must show the correct return frame")
        assert(turn.presented<500,"unexpected stall during reversal")
        assert.equal(transfers.length,count,"Back must use the existing buffer")
        await page.waitForSelector(valley)
      }
    }
    assert(transfers.some(name=>name.endsWith(".m4s")))
    assert(!transfers.some(name=>name.endsWith(".mp4") && !name.endsWith("-init.mp4")))
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
})
