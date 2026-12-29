// Run with Playwright and the local Next.js server.
const {test}=require("node:test")
const assert=require("node:assert/strict")
const {chromium}=require("playwright")

async function phone(t,options={}) {
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==="win32"?["--enable-gpu","--use-angle=d3d11"]:["--enable-gpu"],
  })
  t.after(()=>browser.close())
  const page=await browser.newPage({
    viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,...options,
  })
  const errors=[]
  page.on("pageerror",e=>errors.push(e.message))
  const canvas=page.locator("[data-axis-live]")
  const stage=page.locator('[aria-label="MIZU interactive scene"]')
  async function enter(){
    await page.goto((process.env.PAGES_URL||"http://localhost:3000")+"/",{waitUntil:"domcontentloaded"})
    await canvas.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}))
    await page.getByText("Tap to explore").waitFor()
    if(options.reducedMotion!=="reduce")await page.waitForSelector('[data-axis-live][style*="opacity: 1"]')
    // Record the actual opacity at each layout change, independent of frame rate.
    await stage.evaluate(el=>{
      window.swaps=[]
      new MutationObserver(()=>{
        const cover=document.querySelector("[data-scene-fade]")
        window.swaps.push({
          expanded:el.hasAttribute("data-active"),
          opacity:cover?getComputedStyle(cover).opacity:null,
          moving:el.hasAttribute("data-moving"),
        })
      }).observe(el,{attributes:true,attributeFilter:["data-active"]})
    })
    await canvas.tap({position:{x:62,y:70}})
    await page.waitForSelector("[data-immersed]:not([data-moving])")
    await page.waitForSelector("[data-scene-fade]",{state:"detached"})
    assert.equal(await page.getByText("Press W for winter").isVisible(),false)
    assert.deepEqual(await canvas.evaluate(c=>[c.clientWidth,c.clientHeight]),[844,390])
  }
  async function exit(){
    await page.locator("[data-exit]").tap()
    await page.waitForSelector("[data-phone]",{state:"detached"})
    await page.waitForSelector("[data-scene-fade]",{state:"detached"})
    const opacity=options.reducedMotion==="reduce"?null:"1"
    assert.deepEqual(await page.evaluate(()=>window.swaps),[
      {expanded:true,opacity,moving:false},{expanded:false,opacity,moving:false},
    ])
    assert.equal(await stage.getAttribute("data-turned"),null)
    assert.equal(await stage.getAttribute("data-immersed"),null)
    assert.equal(await stage.evaluate(el=>el.clientWidth===el.parentElement.clientWidth),true)
    assert.deepEqual(errors,[])
  }
  return {page,canvas,stage,enter,exit}
}

test("portrait fallback keeps the live view, scan and both homes usable by touch",async t=>{
  const {page,canvas,stage,enter,exit}=await phone(t)
  await page.addInitScript(()=>Object.defineProperty(document,"fullscreenEnabled",{value:false}))
  await enter()
  assert.equal(await stage.getAttribute("data-turned"),"")
  const cdp=await page.context().newCDPSession(page)
  const touch=(type,x,y)=>cdp.send("Input.dispatchTouchEvent",{
    type:"touch"+type,touchPoints:type==="End"?[]:[{x,y,id:1}],
  })
  // Horizontal flick across the glass in the turned landscape frame.
  await touch("Start",248,646)
  await touch("Move",248,530)
  await touch("End")
  await page.waitForSelector("[data-valley]")
  const hold=await page.locator("[data-scan-toggle]").boundingBox()
  await touch("Start",hold.x+hold.width/2,hold.y+hold.height/2)
  await page.waitForSelector("[data-revealed]")
  await page.locator("[data-subject='2']").waitFor()
  await touch("End")
  await page.waitForSelector("[data-scan]",{state:"detached"})
  for(const name of ["cottage","lodge"]){
    await page.locator("[data-house="+name+"]").tap()
    await page.waitForSelector("[data-inside]")
    await page.setViewportSize({width:844,height:302})
    await page.waitForSelector("[data-turned]",{state:"detached"})
    assert.ok(await canvas.evaluate(c=>c.clientWidth/c.clientHeight<=2.21))
    await page.setViewportSize({width:320,height:568})
    await page.waitForSelector("[data-turned]")
    const door=page.locator('[data-fixture="door"]')
    await door.tap()
    assert.equal(await door.getAttribute("aria-expanded"),"true")
    await page.locator("[data-lantern]").tap()
    assert.equal(await page.locator("[data-lantern]").getAttribute("aria-pressed"),"false")
    await page.locator("[data-visit]").tap()
    await page.waitForSelector("[data-valley]")
  }
  await exit()
})

test("native fullscreen lock is scoped to the scene and survives a viewport turn",async t=>{
  const {page,stage,enter,exit}=await phone(t,{reducedMotion:"reduce"})
  await page.addInitScript(()=>{
    window.calls=[]
    screen.orientation.lock=async value=>window.calls.push([value,!!document.fullscreenElement])
    screen.orientation.unlock=()=>window.calls.push(["unlock"])
  })
  await enter()
  await page.waitForFunction(()=>window.calls.length>0)
  await page.setViewportSize({width:844,height:390})
  await page.waitForSelector("[data-turned]",{state:"detached"})
  assert.equal(await stage.evaluate(el=>getComputedStyle(el).transform),"none")
  await exit()
  assert.deepEqual(await page.evaluate(()=>window.calls),[["landscape",true],["unlock"]])
})
