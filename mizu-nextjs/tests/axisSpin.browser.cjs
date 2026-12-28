// Run with Playwright and the dev server on localhost:3000.
const assert=require("node:assert/strict")
const {test}=require("node:test")
const {chromium}=require("playwright")

test("a repeated slash and a transient geometry failure do not strand the garden on its poster",async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==="win32"?["--enable-gpu","--use-angle=d3d11"]:["--enable-gpu"],
  })
  try{
    const page=await browser.newPage()
    const origin=process.env.PAGES_URL || "http://localhost:3000"
    // Pages serves the root HTML for // without changing the address bar.
    // Next dev normally redirects it, which masks the hydration bug.
    const html=await page.request.get(origin+"/")
    assert.equal(html.status(),200)
    let attempts=0
    await page.route("**/axis/axis.bin",route=>++attempts===1
      ? route.fulfill({status:503,body:"Temporary failure"}) : route.continue())
    await page.route(url=>url.pathname==="//",route=>route.fulfill({response:html}))
    await page.goto(origin+"//?path=a//b#test//scene",{waitUntil:"domcontentloaded"})
    await page.locator("[data-axis-live]").scrollIntoViewIfNeeded()
    await page.waitForSelector('[data-axis-live][style*="opacity: 1"]')
    assert.equal(page.url(),origin+"/?path=a//b#test//scene")
    assert.equal(attempts,2)
  }finally{await browser.close()}
})

test("garden spins by itself, a flick reveals winter, and only entry enables sound",async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==="win32"?["--enable-gpu","--use-angle=d3d11"]:["--enable-gpu"],
  })
  try{
    const page=await browser.newPage({viewport:{width:1600,height:900}})
    const winter=[],audio=[],errors=[]
    page.on("request",r=>{
      if(r.url().endsWith("/axis/winter.webp"))winter.push(r.url())
      if(r.url().includes("/axis/audio/"))audio.push(r.url())
    })
    page.on("pageerror",e=>errors.push(e.message))
    page.on("console",m=>{if(m.text().includes("Shader Error"))errors.push(m.text())})
    const canvas=page.locator("[data-axis-live]")
    const centre=()=>canvas.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}))
    const drag=async(x,y,slow=false)=>{
      await page.mouse.move(x,y)
      await page.mouse.down()
      if(slow){
        for(let i=1;i<=10;i++){
          await page.waitForTimeout(70)
          await page.mouse.move(x-9*i,y)
        }
      }else await page.mouse.move(x-130,y,{steps:2})
      await page.mouse.up()
    }
    await page.goto((process.env.PAGES_URL || "http://localhost:3000")+"/",{waitUntil:"domcontentloaded"})
    await centre()
    await page.waitForSelector('[data-axis-live][style*="opacity: 1"]')
    await page.mouse.wheel(0,130)
    await page.waitForTimeout(2000)
    await centre()
    await page.waitForTimeout(500)
    const box=await canvas.boundingBox()
    const scale=Math.max(box.width/23,box.height/(23*880/1920))
    const x=box.x+(box.width-23*scale)*.90+17.85*scale
    const y=box.y+(box.height-23*880/1920*scale)*.08+(23*880/1920*.5-1.48)*scale
    await page.mouse.click(x,y)
    await drag(x,y,true)
    assert.equal(winter.length,0)
    assert.equal(await page.locator("[data-immersed]").count(),0)
    await drag(x,y)
    await page.waitForSelector("[data-valley]")
    assert.equal(winter.length,1)
    assert.equal(audio.length,0)
    assert.equal(await page.locator("[data-immersed]").count(),0)
    const hint=page.getByText("Click to view the interactive scene",{exact:true})
    const right=box.x+box.width-12, middle=box.y+box.height*.32
    await page.mouse.move(right,middle)
    assert.equal(await hint.isVisible(),false)
    await hint.waitFor({state:"visible"})
    const bounds=await hint.boundingBox()
    assert.ok(bounds.x+bounds.width<right)
    await page.mouse.move(box.x+box.width*.4,middle)
    assert.equal(await hint.isVisible(),false)
    await hint.waitFor({state:"visible"})
    const wind=page.waitForRequest("**/axis/audio/valley.mp3")
    await canvas.press("Enter")
    await wind
    await page.waitForSelector("[data-immersed][data-valley]")
    assert.equal(await hint.isVisible(),false)
    await page.getByLabel("Exit fullscreen").click()
    await page.waitForSelector("[data-active][aria-label='MIZU interactive scene']",{state:"detached"})
    await page.waitForSelector("[data-valley]")
    await page.emulateMedia({reducedMotion:"reduce"})
    await page.reload({waitUntil:"domcontentloaded"})
    await centre()
    await page.getByText("Swipe to reveal winter").waitFor()
    const still=await canvas.boundingBox()
    await drag(still.x+still.width*.7,still.y+still.height*.32)
    await page.waitForSelector("[data-valley-still]")
    assert.equal(winter.length,1)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
