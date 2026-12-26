// Run with Playwright and the dev server on localhost:3000.
const assert=require("node:assert/strict")
const {test}=require("node:test")
const {chromium}=require("playwright")
const sharp=require("sharp")

// Observe the actual swing before the snow pass. Otherwise a bright flake
// crossing a dark doorway can look like a single-frame light leak.
function observeDoors(){
  sessionStorage.setItem("mizu.winter.lights.v1","000010011")
  const api=WebGL2RenderingContext.prototype
  const draw=api.drawElements, link=api.linkProgram
  const backdrops=new WeakSet()
  api.linkProgram=function(program){
    link.call(this,program)
    if(this.getProgramParameter(program,this.LINK_STATUS) && this.getUniformLocation(program,"nearPorch"))backdrops.add(program)
  }
  api.drawElements=function(...args){
    draw.apply(this,args)
    if(!window.samples)return
    const gl=this,program=gl.getParameter(gl.CURRENT_PROGRAM)
    if(!backdrops.has(program))return
    const u=k=>gl.getUniform(program,gl.getUniformLocation(program,k))
    if(u("closeUp")<1)return
    const [w,h,x,y]=u("crop")
    const sx=a=>Math.round(gl.drawingBufferWidth*(.5+(a/2560-.5-x)/w))
    const sy=b=>Math.round(gl.drawingBufferHeight*(.5+(.5-b/1440-y)/h))
    const cottage=u("leftHouse")
    // Stay clear of the porch lantern and the snow on the steps.
    const [a,b,c,d]=cottage?[1022,765,1119,985]:[1246,773,1366,993]
    const width=sx(c)-sx(a),height=sy(b)-sy(d)
    const pixels=new Uint8Array(4*width*height)
    gl.readPixels(sx(a),sy(d),width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
    let bright=0
    for(let i=0;i<pixels.length;i+=4)if(pixels[i]>235 && pixels[i+1]>175)bright++
    window.samples.push({swing:u("swing"),bright})
  }
}

async function checkReturn(page,view){
  // Exercise both app blur and hidden-tab suspension. Suppress the live
  // surface for a screenshot to expose the one-frame compositor fallback.
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")))
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  await page.evaluate(()=>{
    Object.defineProperty(document,"hidden",{value:true,configurable:true})
    document.dispatchEvent(new Event("visibilitychange"))
  })
  const live=page.locator("[data-axis-live]")
  const grab=async()=>sharp(await page.screenshot()).resize(160,90).removeAlpha().raw().toBuffer()
  const before=await grab()
  await live.evaluate(el=>el.style.visibility="hidden")
  const exposed=await grab()
  const error=before.reduce((sum,x,i)=>sum+Math.abs(x-exposed[i]),0)/before.length
  console.log(view,"mean fallback error",error.toFixed(3))
  assert(error<2,view+" showed a stale frame")
  assert.equal(await page.locator("[data-garden-poster]").isVisible(),false)
  assert.equal(await page.locator("[data-winter-frame]").isVisible(),true)
  await live.evaluate(el=>{
    el.style.visibility=""
    delete document.hidden
    document.dispatchEvent(new Event("visibilitychange"))
  })
}

test("winter return preserves the view and unlit rooms stay dark through both door swings",async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==="win32"?["--enable-gpu","--use-angle=d3d11"]:["--enable-gpu"],
  })
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080}})
    const errors=[]
    page.on("pageerror",e=>errors.push(e.message))
    page.on("console",m=>{if(m.text().includes("Shader Error"))errors.push(m.text())})
    await page.addInitScript(observeDoors)
    await page.goto("http://localhost:3000/",{waitUntil:"domcontentloaded"})
    const canvas=page.locator("[data-axis-live]")
    await canvas.scrollIntoViewIfNeeded()
    await page.waitForSelector('[data-axis-live][style*="opacity: 1"]')
    await page.getByLabel("Switch to winter").click()
    await page.waitForSelector("[data-valley]")
    await canvas.press("Enter")
    await page.waitForSelector("[data-immersed][data-valley]")
    await checkReturn(page,"valley")
    const click=id=>page.locator('[data-fixture="'+id+'"]').evaluate(el=>el.click())
    const toggle=async id=>{await click(id);await page.waitForTimeout(850)}
    async function swing(end){
      await page.evaluate(()=>window.samples=[])
      await click("door")
      await page.waitForFunction(end=>window.samples.at(-1)?.swing===end,end,{timeout:6000})
      const frames=await page.evaluate(()=>{const list=window.samples;window.samples=null;return list})
      assert(frames.some(f=>f.swing>7 && f.swing<13),"missing mid-swing frames")
      return Math.max(...frames.map(f=>f.bright))
    }
    for(const name of ["cottage","lodge"]){
      const [room,porch]=name==="cottage"?[0,4]:[5,8]
      await page.locator("[data-house="+name+"]").click()
      await page.waitForSelector("[data-inside]")
      await page.mouse.move(960,540)
      await page.waitForTimeout(500)
      for(const lamp of [true,false]){
        if(!lamp)await toggle(porch)
        const opening=await swing(20)
        if(lamp)await checkReturn(page,name)
        const closing=await swing(0)
        console.log(name,"porch",lamp,"unlit peak bright pixels",opening,closing)
        assert.equal(Math.max(opening,closing),0,name+" exposed the interior light")
        await toggle(room)
        assert(await swing(20)>50,name+" lost the room light during opening")
        assert(await swing(0)>50,name+" lost the room light during closing")
        await toggle(room)
      }
      await swing(20)
      await page.getByLabel("Back to valley").click()
      await page.waitForSelector("[data-valley]")
    }
    await page.getByLabel("Switch to garden").click()
    await page.waitForSelector("[data-winter-painted]",{state:"detached"})
    assert.equal(await page.locator("[data-garden-poster]").isVisible(),true)
    assert.equal(await page.locator("[data-winter-frame]").evaluate(el=>el.width),1)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
