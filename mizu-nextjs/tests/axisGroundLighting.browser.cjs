// Run with Playwright available to Node and the local dev server on port 3000.
// Capture the house backdrop before snowfall so particles cannot mask a light change.
const assert=require("node:assert/strict")
const {chromium}=require("playwright")
const {test}=require("node:test")

async function capture(page){
  await page.addInitScript(()=>{
    const api=WebGL2RenderingContext.prototype
    const draw=api.drawElements, link=api.linkProgram
    const backdrops=new WeakSet()
    api.linkProgram=function(program){
      link.call(this,program)
      if(this.getProgramParameter(program,this.LINK_STATUS) && this.getUniformLocation(program,"nearPorch"))backdrops.add(program)
    }
    const play=HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play=function(){
      if(this instanceof HTMLVideoElement)window.movie=this
      return play.call(this)
    }
    api.drawElements=function(...args){
      if(!window.probe)return draw.apply(this,args)
      const gl=this,program=gl.getParameter(gl.CURRENT_PROGRAM)
      if(!backdrops.has(program))return draw.apply(this,args)
      const loc=k=>gl.getUniformLocation(program,k),u=k=>gl.getUniform(program,loc(k))
      const phase=window.probe
      const cottage=u("leftHouse")
      if(u("valley") || u("blendIn")<.999 ||
        (phase==="stopped"?u("closeUp")<1:u("closeUp")>0))return draw.apply(this,args)
      const W=gl.drawingBufferWidth,H=gl.drawingBufferHeight
      const crop=u("crop")
      const sx=x=>Math.round(W*(.5+(x/2560-.5-crop[2])/crop[0]))
      const sy=y=>Math.round(H*(.5+(.5-y/1440-crop[3])/crop[1]))
      const start=cottage?0:5, count=cottage?5:4, lamp=1<<(count-1)
      const power=loc("power[0]"),swing=loc("swing")
      const previous=Float32Array.from({length:9},(_,i)=>u("power["+i+"]"))
      const savedSwing=u("swing")
      const [left,top,right,bottom]=[0,180,2560,1440]
      const x=sx(left),y=sy(bottom),w=sx(right)-x,h=sy(top)-y
      const pixels=new Uint8Array(w*h*4)
      const samples=[]
      // Include the snow beyond the old x=1736 and x=760 crop seams.
      // Use the red channel to detect warm spill even on blue snow.
      const regions=cottage?
        [[265,1030,471,1100],[517,1070,667,1111],[1077,1034,1220,1050],[1340,1100,1475,1140],[1745,1100,1888,1155]]:
        [[891,1103,996,1142],[1560,1120,1690,1160],[1200,1076,1365,1092],[1000,1175,1112,1192],[619,1156,730,1200]]
      // At frame 169 the travel shader has taken over, but the camera
      // has barely moved. Sample the porch gable and the long lodge eave
      // separately so a brief local change cannot average away.
      const eaves=cottage?
        [[1042,611,1108,637],[1100,587,1165,613],[1362,427,1427,453]]:
        [[936,640,1057,665],[1141,640,1251,664],[1378,640,1607,667]]
      // Compare the entire visible snowfield, in small tiles, with the
      // unlit and porch-only reference renders. An always-on patch would
      // otherwise incorrectly pass the indoor-switch independence check.
      const floor=[]
      for(let a=0;a<2560;a+=80)for(let b=1080;b<1440;b+=40)
        floor.push([a,b,a+80,b+40])
      function mean([a,b,c,d]){
        let sum=0,n=0
        for(let i=sy(d)-y;i<sy(b)-y;i++)for(let j=sx(a)-x;j<sx(c)-x;j++){
          sum+=pixels[(i*w+j)*4]
          n++
        }
        return sum/n
      }
      const frames=Array.from({length:count},(_,i)=>u("frames["+(2*(start+i))+"]"))
      const panes=frames.map(([a,b,z],i)=>{
        const halfWidth=Math.abs(z)*.9,halfHeight=Math.abs(u("frames["+(2*(start+i)+1)+"]")[1])*.9
        return [a-halfWidth,b-halfHeight,a+halfWidth,b+halfHeight]
      })
      for(let door of phase==="stopped"?[0,20]:[0]){
        gl.uniform1f(swing,door)
        for(let state=0;state<2*lamp;state++){
          const bits=new Float32Array(9)
          for(let i=0;i<count;i++)bits[start+i]=(state>>i)&1
          gl.uniform1fv(power,bits)
          draw.apply(gl,args)
          gl.readPixels(x,y,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
          samples.push({door,state,ground:regions.map(mean),roof:eaves.map(mean),lights:panes.map(mean),floor:floor.map(mean)})
        }
      }
      gl.uniform1fv(power,previous)
      gl.uniform1f(swing,savedSwing)
      window.probe=null
      window.output=samples
      return draw.apply(this,args)
    }
  })
}
async function check(page){
  const errors=[]
  page.on("pageerror",e=>errors.push(e.message))
  page.on("console",m=>{if(m.text().includes("Shader Error"))errors.push(m.text())})
  await capture(page)
  await page.goto("http://localhost:3000/",{waitUntil:"domcontentloaded"})
  const canvas=page.locator("canvas[aria-label^=MIZU]")
  await canvas.scrollIntoViewIfNeeded()
  await page.waitForSelector('canvas[style*="opacity: 1"]')
  await canvas.press("w")
  await page.waitForSelector("[data-valley]")
  await canvas.press("Enter")
  await page.waitForTimeout(1900)
  async function probe(phase){
    await page.evaluate(phase=>{window.output=null;window.probe=phase},phase)
    await page.waitForFunction(()=>window.output!==null,null,{timeout:18000})
    return page.evaluate(()=>window.output)
  }
  async function seek(frame){
    await page.evaluate(async frame=>{
      const v=window.movie
      v.pause()
      const seeked=new Promise(resolve=>v.addEventListener("seeked",resolve,{once:true}))
      v.currentTime=(frame+.2)/24
      await seeked
    },frame)
    await page.waitForTimeout(250)
  }
  for(const name of ["cottage","lodge"]){
    await page.locator("[data-house="+name+"]").click()
    await page.mouse.move(25,220)
    await page.waitForFunction(name=>document.querySelector("[data-visit="+name+"]") &&
      window.movie?.src && window.movie.currentTime>.5,name)
    await seek(169)
    const inbound=await probe("approach")
    await page.evaluate(()=>window.movie.play())
    await page.waitForSelector("[data-inside]")
    await page.waitForTimeout(260)
    const stopped=await probe("stopped")
    await page.getByLabel("Back to valley").click()
    await page.waitForFunction(()=>window.movie.currentTime>=7.51)
    await seek(353-169)
    const outbound=await probe("departure")
    await page.evaluate(()=>{window.movie.playbackRate=3;return window.movie.play()})
    const count=inbound.length,lamp=count/2
    const expected=await page.evaluate(async name=>{
      const image=new Image()
      image.src="/axis/flight/"+name+"-ground.webp"
      await image.decode()
      const canvas=document.createElement("canvas")
      canvas.width=2560
      canvas.height=1088
      const ctx=canvas.getContext("2d")
      ctx.drawImage(image,0,0)
      const data=ctx.getImageData(0,0,2560,1088).data
      return [0,1].map(row=>{
        const floor=[]
        for(let a=0;a<2560;a+=80)for(let b=1080;b<1440;b+=40){
          let sum=0
          for(let y=b;y<b+40;y++)for(let x=a;x<a+80;x++)sum+=data[4*((y-896+544*row)*2560+x)]
          floor.push(sum/3200)
        }
        return floor
      })
    },name)
    assert.equal(count,name==="cottage"?32:16)
    const ref=stopped
    for(const [phase,samples] of Object.entries({inbound,stopped,outbound})){
      let drift=0,roofDrift=0,spill=0,maxError=0
      for(const {state,ground,roof,lights,door,floor} of samples){
        for(const [i,value] of roof.entries()){
          roofDrift=Math.max(roofDrift,Math.abs(value-ref[state].roof[i]))
        }
        for(const [i,value] of floor.entries()){
          spill=Math.max(spill,Math.abs(value-samples[state&lamp].floor[i]))
          if(phase==="stopped")maxError=Math.max(maxError,Math.abs(value-expected[state&lamp?1:0][i]))
        }
        for(const [i,value] of ground.entries()){
          drift=Math.max(drift,Math.abs(value-ref[state].ground[i]))
          spill=Math.max(spill,Math.abs(value-samples[state&lamp].ground[i]))
        }
        if(!door)for(const [i,value] of lights.entries()){
          const bit=1<<i
          if(state&bit)assert(value>samples[state^bit].lights[i]+6,name+" "+phase+" light "+i)
        }
      }
      console.log(name,phase,"ground drift",drift.toFixed(2),"roof drift",roofDrift.toFixed(2),"indoor spill",spill.toFixed(2))
      assert(roofDrift<2.5,name+" "+phase+" roof lighting changed at the handoff")
      if(phase==="stopped"){
        console.log(name,"worst ground tile error",maxError.toFixed(2))
        assert(maxError<3,name+" snow diverged from the ground render")
      }
      assert(spill<1 && drift<6, name+" "+phase+" ground lighting changed")
      assert(samples[lamp].ground[4]>samples[0].ground[4]+8,name+" "+phase+" outer ground light missing")
      for(const i of [2,3])assert(samples[lamp].ground[i]>samples[0].ground[i]+20, name+" "+phase+" porch light missing")
    }
    await page.waitForSelector("[data-valley]",{timeout:18000})
  }
  assert.deepEqual(errors,[])
}

test("only the porch controls outdoor light through the camera stop",async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH,
    args:process.platform==="win32"?["--enable-gpu","--use-angle=d3d11"]:["--enable-gpu"],
  })
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080}})
    await check(page)
  } finally {
    await browser.close()
  }
})
