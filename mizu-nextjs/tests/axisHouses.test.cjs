const {test} = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const ts = require("typescript")
const js = ts.transpileModule(fs.readFileSync("components/axisHouses.ts","utf8"), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText
const paths = {
  cottage:require("../public/axis/flight/cottage.json"),
  lodge:require("../public/axis/flight/lodge.json"),
}

async function setup(initial,blocked=false,audio){
  const three=await import("three")
  const maps=[]
  const storage={
    value:initial,
    getItem(){if(blocked)throw Error("storage disabled");return this.value},
    setItem(_,v){if(blocked)throw Error("storage disabled");this.value=v},
  }
  class TextureLoader {
    async loadAsync(path){
      const texture={path,dispose(){this.disposed=true}}
      maps.push(texture)
      return texture
    }
  }
  class Node extends EventTarget {
    style={}
    dataset={}
    children=[]
    attrs={}
    clientWidth=1920
    clientHeight=1080
    querySelector(){return host}
    appendChild(child){this.children.push(child)}
    contains(child){return this.children.includes(child)}
    replaceChildren(){this.children=[]}
    setAttribute(k,v){this.attrs[k]=v}
    toggleAttribute(k,v){this.attrs[k]=v}
    getBoundingClientRect(){return {left:0,top:0,width:this.clientWidth,height:this.clientHeight}}
  }
  class Canvas extends Node {}
  // The test canvas doubles as the stage for bubbling pointer events.
  const api={},host=new Node(),stage=new Canvas()
  new Function("exports","require","document","sessionStorage","Element","HTMLCanvasElement",js)(
    api,()=>({...three,TextureLoader}),{createElement:()=>new Node()},storage,Node,Canvas
  )
  const controls=api.createHouseControls(stage,paths,audio)
  const button=id=>host.children.find(b=>b.dataset.fixture===String(id))
  const visit=async name=>{
    controls.visit(name,()=>assert.fail("texture error"))
    await new Promise(resolve=>setImmediate(resolve))
    // Four upload ticks and enough time for the texture fade to finish.
    for(let j=0;j<12;j++)controls.update(173,true,.05,1,0)
  }
  return {api,controls,button,visit,maps,storage,stage,host,three}
}

test("the light positions stay in the correct sensor coordinates through both camera paths",async()=>{
  const {api,three,controls}=await setup()
  const gate=new three.Vector2(2560,1440)
  const start=api.projectFixtures(paths.cottage[0],new three.Vector2(3024,2217))
  assert.equal(start.length,18)
  assert.equal(Math.round(start[0].x),1352)
  assert.equal(Math.round(start[10].x),1841)
  for(const track of Object.values(paths)){
    for(const pose of track){
      const projected=api.projectFixtures(pose,gate)
      assert.ok(projected.every(v=>v.toArray().every(Number.isFinite)))
      // An offscreen house crossing the lens must never cast a giant
      // porch mask across the other house (cottage frames 110–113).
      for(const lamp of [4,8]){
        const a=projected[2*lamp], b=projected[2*lamp+1]
        assert.ok(Math.hypot(a.z,a.w)<40 && Math.hypot(b.x,b.y)<40)
      }
    }
  }
  controls.dispose()
})

test("fixture culling retains every window and its full light spill on both routes",async()=>{
  const {controls,visit}=await setup()
  const {frames,fixtureRegions}=controls.uniforms
  for(const name of Object.keys(paths)){
    await visit(name)
    for(let i=1;i<paths[name].length;i++){
      controls.update(i,false,1/60,1,0)
      for(let id=0;id<9;id++){
        const a=frames.value[id*2],b=frames.value[id*2+1]
        const radius=Math.max(Math.hypot(a.z,a.w),Math.hypot(b.x,b.y))
        if(radius<.01)continue
        const lamp=id===4 || id===8
        const r=radius*(lamp?34:1.85)+9
        const first=id<5?0:2
        for(let k=first+Number(lamp);k<=first+1;k++){
          const box=fixtureRegions.value[k]
          assert.ok(box.x<=a.x-r && box.y<=a.y-r && box.z>=a.x+r && box.w>=a.y+r)
        }
      }
    }
    controls.reset()
  }
  controls.dispose()
})

test("atlas uploads preserve every byte and bound each draw, including the last partial strip",async()=>{
  const three=await import("three")
  const stageMap=new Function("exports","require",js+";return stageMap")({},()=>three)
  const width=2560,height=653
  const data=new Uint8Array(width*height*4)
  for(let y=0;y<height;y++)data.fill(y%251,4*y*width,4*(y+1)*width)
  const map=new three.DataTexture(data,width,height)
  let row=0,allocations=0
  const step=stageMap({
    initTexture(tex){
      assert.equal(tex,map)
      assert.equal(tex.source.dataReady,false)
      allocations++
    },
    copyTextureToTexture({image},dest,src,offset){
      assert.equal(dest,map)
      assert.equal(dest.source.dataReady,true)
      assert.deepEqual(offset.toArray(),[0,row])
      assert.equal(image.width,width)
      assert.ok(image.data.length<=2*1024*1024)
      assert.deepEqual(image.data,data.subarray(row*width*4,(row+image.height)*width*4))
      row+=image.height
    }
  },map,map.image)
  for(let n=0;n<4;n++)assert.equal(step(),n===3)
  assert.equal(row,height)
  assert.equal(allocations,1)
})

test("a quick departure uses the saved lantern state from the first frame in both directions",async()=>{
  const {controls,visit,button}=await setup()
  for(const [name,id] of [["cottage",4],["lodge",8]]){
    await visit(name)
    button(id).dispatchEvent(new Event("click"))
    controls.update(173,true,.016,1,0)
    assert.ok(controls.uniforms.power.value[id]>0)
    controls.leave(()=>{})
    for(let index=173;index>=0;index--){
      controls.update(index,false,.016,1,0)
      assert.equal(controls.uniforms.power.value[id],0)
    }
    controls.reset()
    controls.update(0,false,.016,1,0)
    assert.equal(controls.uniforms.power.value[id],0)
    controls.visit(name,()=>assert.fail("texture error"))
    for(let index=0;index<173;index++){
      controls.update(index,false,.016,1,0)
      assert.equal(controls.uniforms.power.value[id],0)
      assert.equal(controls.uniforms.power.value[id-1],1)
    }
  }
  controls.dispose()
})

test("the first frames prioritize the movie, then upload at most one house texture per draw",async()=>{
  const {controls,maps}=await setup()
  const {rooms,doors,depths,groundPass}=controls.uniforms
  const count=()=>[rooms,doors,depths,groundPass].filter(slot=>slot.value).length
  for(const name of ["lodge","cottage"]){
    controls.visit(name,()=>assert.fail("texture error"))
    await new Promise(resolve=>setImmediate(resolve))
    for(let frame=0;frame<12;frame++){
      controls.update(frame,false,1/60,1,0)
      assert.equal(count(),Math.max(0,frame-7))
      if(frame===8 && name==="lodge")break // Leave with uploads pending.
    }
    controls.reset()
    assert.equal(count(),0)
    assert.ok(maps.every(m=>m.disposed))
  }
  controls.dispose()
})

test("Back keeps the current eye through the seek and releases it with the decoded return frames",async()=>{
  for(const name of ["cottage","lodge"])for(const open of [false,true]){
    const {controls,visit,stage,button}=await setup()
    await visit(name)
    const aim=x=>stage.dispatchEvent(Object.assign(new Event("pointermove"),{
      pointerType:"mouse",clientX:x,clientY:84
    }))
    aim(70)
    if(open)button("door").dispatchEvent(new Event("click"))
    for(let i=0;i<24;i++)controls.update(173,true,.05,1,0)
    const eye=controls.uniforms.moveEye.value,start=eye.clone()
    assert.ok(start.x<-.85 && start.y<-.8)
    stage.closest=()=>button("door")
    aim(1600)
    controls.update(173,true,.05,1,0)
    assert.ok(eye.distanceTo(start)<.002)
    const click=eye.clone()
    let calls=0
    controls.leave(()=>calls++)
    assert.equal(calls,open?0:1)
    controls.leave(()=>calls++)
    for(let j=0;j<20;j++){
      controls.update(173,!calls,.05,1,0)
      assert.ok(eye.equals(click))
    }
    assert.equal(calls,1)
    for(const [index,expected] of [[172,1],[169,.981],[158,.5],[143,0],[0,0]]){
      controls.update(index,false,.016,1,0)
      assert.ok(eye.distanceTo(click.clone().multiplyScalar(expected))<.003)
    }
    controls.dispose()
  }
})

test("a portrait swipe holds its crop on Back and only recentres during the flight",async()=>{
  const {controls,visit,stage}=await setup()
  await visit("lodge")
  const touch=(type,x)=>stage.dispatchEvent(Object.assign(new Event(type),{
    pointerType:"touch",isPrimary:true,pointerId:1,clientX:x,clientY:460,
  }))
  stage.clientWidth=390
  stage.clientHeight=844
  touch("pointerdown",320)
  touch("pointermove",82)
  const step=index=>controls.update(index,index===173,.05,.26,.03)
  let pan=0
  for(let i=0;i<18;i++)pan=step(173)
  touch("pointerup",82)
  assert.ok(pan>.14)
  controls.leave(()=>{})
  assert.equal(step(173),pan)
  assert.ok(step(169)>.99*pan)
  assert.equal(step(137),pan/2)
  assert.equal(step(101),0)
  controls.dispose()
})

test("all 32 cottage and 16 lodge switch combinations survive the handoff in both directions",async()=>{
  for(const [name,offset,count] of [["cottage",0,5],["lodge",5,4]]){
    for(let state=0;state<2**count;state++){
      const bits=state.toString(2).padStart(count,"0")
      const saved="1".repeat(offset)+bits+"1".repeat(9-offset-count)
      const {controls,visit}=await setup(saved)
      const u=controls.uniforms
      await visit(name)
      controls.leave(()=>{})
      for(const index of [173,172,171,170,169,155,149,125,100,1,0,1,100,125,149,155,169,170,171,172,173]){
        controls.update(index,index===173,.016,1,0)
        assert.equal(u.power.value.join(""),saved)
        if(index>=151)assert.equal(u.nearPorch.value,1)
        if(index<=123)assert.equal(u.nearPorch.value,0)
        if(index>=142)assert.equal(u.blendIn.value,1)
        if(index===173)assert.equal(u.closeUp.value,1)
        if(index<=169)assert.equal(u.closeUp.value,0)
      }
      controls.dispose()
    }
  }
})

test("unlit entrances keep the same lighting on arrival and departure, including the first moving frames",async()=>{
  const {controls,visit,button,three}=await setup()
  const u=controls.uniforms
  for(const [name,lamp,depth] of [["cottage",4,10.8/13.968],["lodge",8,7.2/8.396]]){
    await visit(name)
    assert.equal(u.nearPorch.value,1)
    button(lamp).dispatchEvent(new Event("click"))
    controls.leave(()=>{})
    const last=u.restPose.value[2*lamp]
    const weights=[]
    for(let frame=173;frame>=0;frame--){
      controls.update(frame,false,.016,1,0)
      const amount=u.nearPorch.value
      weights[frame]=amount
      if(frame>=151)assert.equal(amount,1)
      if(frame<=123)assert.equal(amount,0)
      if(frame<173)assert.ok(amount<=weights[frame+1])
      if(!amount)continue
      const point=u.frames.value[2*lamp]
      const ray=new three.Vector3(point.x,point.y,1).applyMatrix3(u.toArrival.value)
      const offset=u.arrivalOffset.value
      ray.multiplyScalar((1-depth*offset.z)/ray.z).addScaledVector(offset,depth)
      assert.ok(Math.hypot(ray.x-last.x,ray.y-last.y)<.1)
    }
    controls.reset()
    await visit(name)
    for(let frame=0;frame<=173;frame++){
      controls.update(frame,frame===173,.016,1,0)
      assert.equal(u.nearPorch.value,weights[frame])
      assert.equal(u.power.value[lamp-1],1)
    }
    assert.equal(u.valleyPose.value[2*lamp].x|0,name==="cottage"?1340:1862)
    controls.reset()
    assert.equal(u.nearPorch.value,0)
  }
  controls.dispose()
})

test("opening, leaving, and revisiting a house preserves each switch and releases the texture sheets",async()=>{
  const {controls,button,visit,storage,maps}=await setup()
  assert.equal(maps.length,0)
  await visit("cottage")
  assert.equal(maps.length,4)
  button("door").dispatchEvent(new Event("click"))
  button(1).dispatchEvent(new Event("click"))
  button(4).dispatchEvent(new Event("click"))
  for(let j=0;j<24;j++)controls.update(173,true,.05,1,0)
  assert.equal(controls.uniforms.swing.value,20)
  assert.equal(storage.value,"101101111")
  let returns=0
  controls.leave(()=>returns++)
  assert.equal(returns,0)
  for(let j=0;j<14;j++)controls.update(173,!returns,.05,1,0)
  assert.equal(returns,1)
  assert.equal(controls.uniforms.swing.value,0)
  controls.reset()
  assert.ok(maps.every(m=>m.disposed))
  assert.equal(controls.uniforms.power.value.join(""),storage.value)
  await visit("lodge")
  button(8).dispatchEvent(new Event("click"))
  assert.equal(storage.value,"101101110")
  await visit("cottage")
  assert.equal(button("door").attrs["aria-expanded"],"false")
  assert.equal(button(4).attrs["aria-pressed"],"false")
  button(4).dispatchEvent(new Event("click"))
  assert.equal(storage.value,"101111110")
  controls.dispose()
})

test("both houses sound each switch once and only thump at a completed door close",async()=>{
  const sounds=[]
  const {controls,button,visit}=await setup(undefined,false,{play:cue=>sounds.push(cue)})
  const click=i=>button(i).dispatchEvent(new Event("click"))
  const advance=count=>{for(let i=0;i<count;i++)controls.update(173,true,.05,1,0)}
  for(const name of ["cottage","lodge"]){
    await visit(name)
    assert.deepEqual(sounds,[])
    for(const i of name==="cottage"?[0,1,2,3,4]:[5,6,7,8]){
      click(i)
      click(i)
      assert.deepEqual(sounds.splice(0),["off","on"])
    }
    click("door")
    advance(24)
    assert.deepEqual(sounds.splice(0),["latch","wood"])
    click("door")
    advance(8)
    click("door")
    advance(14)
    assert(!sounds.splice(0).includes("shut"))
    click("door")
    advance(18)
    assert.deepEqual(sounds.splice(0),["hinge"])
    advance(6)
    assert.deepEqual(sounds.splice(0),["shut"])
    click("door")
    advance(24)
    controls.leave(()=>sounds.push("depart"))
    advance(14)
    assert.deepEqual(sounds.splice(0),["latch","wood","hinge","shut","depart"])
    controls.reset()
  }
  controls.dispose()
})

test("switches survive a reload, reject invalid storage, and still work when storage is blocked",async()=>{
  assert.equal((await setup("001100011")).api.readSwitches().join(""),"001100011")
  assert.equal((await setup("111")).api.readSwitches().join(""),"111111111")
  const {controls,button,visit}=await setup("",true)
  await visit("lodge")
  button(6).dispatchEvent(new Event("click"))
  controls.reset()
  await visit("lodge")
  assert.equal(button(6).attrs["aria-pressed"],"false")
  controls.dispose()
})

test("hotspots align with the image in fullscreen and portrait, and a swipe does not toggle a light",async()=>{
  const {controls,button,visit,stage,three}=await setup()
  await visit("cottage")
  const checkCentre=(id,expectedX,expectedY)=>{
    const style=button(id).style
    const [x,y]=style.transform.match(/-?[0-9]+/g).map(Number)
    // Transforms round to CSS pixels while the touch target can be fractional.
    assert.ok(Math.abs(x+parseFloat(style.width)/2-expectedX)<1)
    assert.ok(Math.abs(y+parseFloat(style.height)/2-expectedY)<1)
  }
  const fx=880/1080, w=1/fx
  controls.place(new three.Vector4(w,1,-.36*(1-fx)*w,0),fx,1,.86,.5)
  checkCentre("door",804,667.5)
  checkCentre(4,907.4,591.6)
  stage.clientWidth=390
  stage.clientHeight=844
  const width=390/844*9/16, crop=390/844*880/1920
  const focus=-.076*(1-width)
  controls.place(new three.Vector4(width/crop,1,focus-.36*(1-crop)*width/crop,0),crop,1,.86,.5)
  checkCentre(4,238.3,462.3)
  const touch=(node,type,x)=>node.dispatchEvent(Object.assign(new Event(type),{
    pointerType:"touch",isPrimary:true,pointerId:1,clientX:x,clientY:462,
  }))
  touch(stage,"pointerdown",238)
  touch(button(4),"pointerup",238)
  button(4).dispatchEvent(Object.assign(new Event("click"),{detail:1}))
  assert.equal(button(4).attrs["aria-pressed"],"false")
  touch(stage,"pointerdown",238)
  touch(stage,"pointermove",302)
  touch(button(4),"pointerup",302)
  assert.equal(button(4).attrs["aria-pressed"],"false")
  controls.dispose()
})
