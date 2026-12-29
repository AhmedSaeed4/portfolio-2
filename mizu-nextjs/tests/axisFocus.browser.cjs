// Run with Playwright and the local Next.js server.
const {test}=require("node:test")
const assert=require("node:assert/strict")
const {chromium}=require("playwright")

// Read the clock consumed by the actual flake draw, independent of wall time.
function observeSnow() {
  sessionStorage.setItem("mizu.winter.lights.v1","000000000")
  // Track the real decoded scan, including the native loop (no JS re-trigger).
  window.scanSounds=[]
  window.labelSounds=[]
  window.exitFrames=[]
  const audioStart=AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start=function(when,offset){
    const result=audioStart.apply(this,arguments)
    // The reveal is the only one-shot played from the start of its own buffer.
    if(this.buffer && !this.loop && offset===undefined){
      const samples=this.buffer.getChannelData(0), rate=this.buffer.sampleRate
      const audible=(start,end)=>samples.subarray(Math.round(start*rate),Math.round(end*rate))
        .some(sample=>Math.abs(sample)>.05)
      window.labelSounds.push({
        revealed:!!document.querySelector("[data-focus-ui][data-revealed]"),
        delay:when-this.context.currentTime,
        // Confirm all three parts decoded, including the sweep after the click.
        audible:audible(0,.4) && audible(.56,.63) && audible(.64,.83),
      })
    }
    if(this.loopStart===1.6 || offset===7.5){
      const sound={loop:this.loop,offset,ended:false}
      if (!this.loop) {
        // The old, shorter cut ended before the last part of the sweep.
        const tail=this.buffer.getChannelData(0).subarray(Math.round((offset+.52)*this.buffer.sampleRate))
        sound.hasTail=tail.some(sample=>Math.abs(sample)>.01)
      }
      this.addEventListener("ended",()=>sound.ended=true)
      window.scanSounds.push(sound)
    }
    return result
  }
  const play=HTMLMediaElement.prototype.play
  window.departures=[]
  HTMLMediaElement.prototype.play=function(){
    if(this instanceof HTMLVideoElement && document.querySelector("[data-visit]")){
      window.departures.push(window.snow?.scan)
    }
    return play.apply(this,arguments)
  }
  const gl=WebGL2RenderingContext.prototype, draw=gl.drawArrays
  gl.drawArrays=function(mode,first,count){
    draw.apply(this,arguments)
    if(mode!==this.LINES && (mode!==this.POINTS || count<28500))return
    const program=this.getParameter(this.CURRENT_PROGRAM)
    const read=name=>this.getUniform(program,this.getUniformLocation(program,name))
    if(mode===this.LINES){
      if(!this.getUniformLocation(program,"terrain"))return
      const lens=read("projectionMatrix"),view=read("modelViewMatrix")
      // Project the same three world points through the real grid camera.
      const projected=depth=>{
        const x=43-depth,z=-(view[2]*x+view[14])
        return [lens[0]*(view[0]*x+view[12])/z-lens[8],lens[5]*(view[1]*x+view[13])/z-lens[9]]
      }
      const eye=read("scanEye")
      window.grid={eye:[...eye],near:projected(25),post:projected(44.36),far:projected(75),
        spotlight:!!this.getUniformLocation(program,"beam")}
      return
    }
    window.snow={scan:read("scan"),time:read("time"),view:[...read("viewMatrix")],
      eye:[...read("scanEye")],terrain:read("hasTerrain"),lens:read("projectionMatrix")[0]}
    if(window.recordExit)window.exitFrames.push([window.snow.scan,window.snow.lens])
  }
}

test("fullscreen scan freezes live snow and releases into both original flights",async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==="win32"?["--enable-gpu","--use-angle=d3d11"]:["--enable-gpu"],
  })
  try{
    const page=await browser.newPage({viewport:{width:1366,height:768}})
    const errors=[]
    page.on("pageerror",e=>errors.push(e.message))
    page.on("console",m=>{if(m.text().includes("Shader Error"))errors.push(m.text())})
    await page.addInitScript(observeSnow)
    await page.goto((process.env.PAGES_URL || "http://localhost:3000")+"/",{waitUntil:"domcontentloaded"})
    const canvas=page.locator("[data-axis-live]"), hold=page.locator("[data-scan-toggle]")
    const ui=page.locator("[data-focus-ui]")
    const key=k=>page.keyboard.press(k)
    const down=()=>page.keyboard.down("q")
    const up=()=>page.keyboard.up("q")
    const corner=()=>page.waitForFunction(()=>{
      const button=document.querySelector("[data-scan-toggle]")
      return getComputedStyle(button).opacity==="1" && getComputedStyle(button).visibility==="visible"
    })
    const clock=()=>page.evaluate(()=>window.snow.time)
    const scanned=()=>page.waitForFunction(()=>window.snow.scan===1)
    const restored=()=>page.waitForFunction(()=>window.snow.scan===0)
    await canvas.scrollIntoViewIfNeeded()
    await page.waitForSelector('[data-axis-live][style*="opacity: 1"]')
    await canvas.press("w")
    await page.waitForSelector("[data-valley]")
    await key("q")
    assert.equal(await hold.isVisible(),false)
    assert.equal(await ui.getAttribute("data-scan"),null)
    await canvas.press("Enter")
    await corner()
    const button=await hold.boundingBox()
    assert(button.x+button.width>1320 && button.y+button.height>722)
    await down()
    await scanned()
    assert.equal(await hold.evaluate(el=>getComputedStyle(el).opacity),"0")
    await down() // OS key repeat must not toggle the scan
    assert.equal(await hold.getAttribute("aria-pressed"),"true")
    await page.waitForFunction(()=>window.scanSounds.length>0)
    const sounds=()=>page.evaluate(()=>window.scanSounds)
    assert.equal((await sounds())[0].loop,true)
    const grid=()=>page.evaluate(()=>{
      const canvas=document.querySelector("[data-axis-live]")
      const width=Math.max(canvas.clientWidth,canvas.clientHeight*1920/880)
      const pins=Array.from(document.querySelectorAll("[data-pin]"),pin=>{
        const m=new DOMMatrixReadOnly(pin.style.transform)
        return [m.m41,m.m42]
      })
      return {...window.grid,snow:window.snow,pins,scale:[width/2,-width*880/1920/2]}
    })
    assert(await grid())
    for(const pass of ["overlook-range","overlook-normal","overlook-beyond"]){
      assert(await page.evaluate(name=>performance.getEntriesByType("resource")
        .some(r=>r.name.endsWith("/"+name+".webp") && r.decodedBodySize>0), pass))
    }
    const frozen=await clock()
    await page.mouse.move(451,220)
    await page.waitForFunction(()=>window.grid.eye[0]<-.07 && window.grid.eye[1]>.05)
    const left=await grid()
    await page.mouse.move(1125,566,{steps:10})
    await page.waitForFunction(()=>window.grid.eye[0]>.14 && window.grid.eye[1]<-.05)
    const right=await grid()
    assert.equal(right.spotlight,false)
    for(const frame of [left,right]){
      assert.equal(frame.snow.terrain,true,"snow must share the terrain occlusion pass")
      assert.deepEqual(frame.snow.eye,frame.eye,"snow must follow the grid camera while time is held")
      assert.equal(frame.snow.time,frozen)
    }
    for(const i of [0,1]){
      const near=right.near[i]-left.near[i],far=right.far[i]-left.far[i]
      assert(Math.abs(near)>0 && Math.abs(near-3*far)<.00001,"the near grid must move three times as far")
      assert(Math.abs(right.post[i]-left.post[i]-near*25/44.36)<.00001,"the mount must follow the camera")
      // Compare the actual CSS anchors to the grid's measured projection.
      for(const [pin,depth] of [183,157,44.36].entries()){
        const expected=near*left.scale[i]*25/depth
        const actual=right.pins[pin][i]-left.pins[pin][i]
        assert(Math.abs(actual-expected)<1.5,`pin ${pin} axis ${i}: moved ${actual}, expected ${expected}`)
      }
    }
    assert.equal(await clock(),frozen)
    // Stay past the loop boundary. The exit cut must never play on its own.
    await page.waitForTimeout(7200)
    assert.equal((await sounds()).length,1)
    assert.equal((await sounds())[0].ended,false)
    const labels=()=>page.evaluate(()=>window.labelSounds)
    const [first]=await labels()
    assert.equal((await labels()).length,1)
    assert(first.revealed && first.audible && Math.abs(first.delay-.07)<.02)
    // Check the browser's actual CSS timings against the three audible pulses.
    const cues=await ui.locator("[data-pin]").evaluateAll(pins=>pins.map(pin=>{
      const delay=(selector,pseudo)=>parseFloat(getComputedStyle(pin.querySelector(selector),pseudo).transitionDelay)
      return {
        point:delay(":scope > span"),line:delay("svg path"),panel:delay("button","::before"),
        text:delay("button span"),icon:delay("button svg"),
        settled:pin.getAnimations({subtree:true}).length===0 &&
          getComputedStyle(pin.querySelector("button span")).opacity==="1",
      }
    }))
    for(const [index,offset] of [.234,.14,0].entries()){
      const {point,line,panel,text,icon,settled}=cues[index]
      assert(Math.abs(point-first.delay-offset)<.02)
      assert(point<line && line<panel && panel<text && text<icon)
      assert(Math.abs(icon-first.delay-.608)<.06 && settled,"icons settle on the click without looping")
    }
    const lens=await page.evaluate(()=>{window.recordExit=true;return window.snow.lens})
    await up()
    await restored()
    const frames=await page.evaluate(()=>{window.recordExit=false;return window.exitFrames})
    assert(frames.some(([scan,f])=>scan>0 && f<lens*.996),"the lens pulls back on release")
    assert(frames.at(-1)[1]>lens,"the camera settles back to its valley framing")
    assert(frames.every(([value],i)=>i===0 || value<=frames[i-1][0]),"the wave must never restart during release")
    await page.waitForFunction(()=>window.scanSounds.every(s=>s.ended))
    assert.deepEqual((await sounds()).map(s=>s.loop),[true,false])
    assert.equal((await sounds())[1].hasTail,true,"the full release sweep must be audible")
    const view=await page.evaluate(()=>window.snow.view)
    assert(Math.abs(view[12])<.0001 && Math.abs(view[13])<.0001,"exit must restore the original eye")
    assert((await clock())>frozen)
    await down()
    await scanned()
    await key("w")
    await key("w")
    assert.equal(await ui.getAttribute("data-scan"),"2")
    await key("e")
    await up()
    await restored()
    assert((await clock())>frozen)
    for(const name of ["lodge","cottage"]){
      await corner()
      await down()
      await scanned()
      if(name==="lodge"){
        await key("w")
        await key("e")
      } else await page.locator('[data-subject="0"]').click()
      await up()
      await page.waitForSelector("[data-visit="+name+"]")
      await restored()
      await key("q")
      assert.equal(await hold.isVisible(),false)
      await page.waitForSelector("[data-inside]")
      await page.getByLabel("Back to valley").click()
      await corner()
      assert.equal(await ui.getAttribute("data-scan"),null)
    }
    assert.equal(await page.evaluate(()=>sessionStorage.getItem("mizu.winter.lights.v1")),"000000000")
    const departures=await page.evaluate(()=>window.departures)
    assert(departures.length>=2)
    assert(departures.every(phase=>phase<.05))
    const beforeTap=(await labels()).length
    await down()
    await page.waitForTimeout(120)
    await up()
    await restored()
    assert.equal((await labels()).length,beforeTap)
    // Interrupt the first connector before the last label opens.
    await down()
    await page.waitForSelector("[data-focus-ui][data-revealed]",{state:"attached"})
    await page.waitForTimeout(150)
    await up()
    await restored()
    assert.equal(await ui.locator("[data-subject]:visible").count(),0)
    const beforePointer=(await labels()).length
    await corner()
    await hold.hover()
    await page.mouse.down()
    await scanned()
    assert.equal((await labels()).length,beforePointer+1)
    await page.mouse.move(410,125)
    await page.mouse.up()
    await restored()
    assert.deepEqual((await sounds()).slice(-2).map(s=>s.loop),[true,false])
    assert.equal(await hold.getAttribute("aria-pressed"),"false")
    await down()
    await scanned()
    await page.evaluate(()=>window.dispatchEvent(new Event("blur")))
    await restored()
    assert.equal((await sounds()).at(-1).loop,true)
    assert.equal((await sounds()).at(-1).ended,true)
    await up()
    await down()
    await scanned()
    await page.getByLabel("Exit fullscreen").click()
    await up()
    await restored()
    assert.equal(await hold.isVisible(),false)
    assert.equal((await sounds()).at(-1).ended,true)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
