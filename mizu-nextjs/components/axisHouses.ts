import * as T from "three"
import type { House } from "./axisFlight"
import type { WinterAudio } from "./axisAudio"

// The measured openings in V55, in each building's local coordinates.
// Order is shared with the shader. Each lantern follows its own wall.
const fixtures = [
  [1.32, .66, .594, .371, .441, "Front window"],
  [-.55, -1.09, .533, .328, .418, "Library window"],
  [.58, -1.09, .533, .328, .418, "Side window"],
  [1.40, 0, 1.458, .211, .241, "Loft window"],
  [1.484, .063, .726, .103, .163, "Porch lantern"],
  [1.02, -.845, .554, .416, .46, "Left window"],
  [1.02, .815, .554, .416, .46, "Right window"],
  [0, 1.505, 1.396, .207, .238, "Loft window"],
  [1.184, .276, .726, .103, .163, "Porch lantern"],
] as const

const homes = {
  cottage: { first: 0, porch: 4, door: [1072, 890, 135, 310], anchor: [200, 320, 880, 680] },
  lodge: { first: 5, porch: 8, door: [1316, 920, 144, 310], anchor: [760, 320, 992, 688] },
}
const gate = new T.Vector2(2560, 1440)
const valley = new T.Vector2(3024, 2217)
// Maximum eye travel in arrival sensor pixels at unit inverse depth.
export const eyeTravel = new T.Vector2(11,6)

// Pinhole projection in top-left sensor pixels, with positive forward depth.
function sensorMatrix(pose:number[]) {
  const [,,,,,,,f,sx,sy]=pose
  return new T.Matrix3().set(
    f*gate.x,0,(sx-.5)*gate.x,
    0,-f*gate.x,-.5*gate.y-sy*gate.x,
    0,0,-1
  )
}

// A ray through the moving frame expressed in the arrival camera's sensor.
// The inverse-depth maps were rendered with these scales in Blender.
export function arrivalProjection(pose:number[], end:number[], house:House) {
  const rotation=(p:number[])=>new T.Quaternion(p[4],p[5],p[6],p[3]).normalize()
  const local=rotation(end).invert()
  const relative=local.clone().multiply(rotation(pose))
  const basis=new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(relative))
  const sensor=sensorMatrix(end)
  const offset=new T.Vector3().fromArray(pose).sub(new T.Vector3().fromArray(end))
    .applyQuaternion(local).applyMatrix3(sensor).divideScalar(house==="cottage"?10.8:7.2)
  return {rays:sensor.multiply(basis).multiply(sensorMatrix(pose).invert()),offset}
}

function local(east: boolean, x: number, y: number, z: number) {
  return east
    ? new T.Vector3(-116 + .7966*x + .7959*y, -11.5737 - .7959*x + .7966*y, -10.5201 + 1.1261*z)
    : new T.Vector3(-141 + .7906*x - 1.0319*y, -34.8487 + 1.0319*x + .7906*y, -9.8486 + 1.3*z)
}

const geometry = fixtures.map(([x,y,z,w,h],i) => {
  const side=i===1 || i===2 || i===7
  const east=i>=5
  return [local(east,x,y,z),local(east,x+(side?w/2:0),y+(side?0:w/2),z),local(east,x,y,z+h/2)]
})

// Project using the actual decoded Blender pose, independent of CSS clipping.
// Store centre and two half-axes, so glass stays registered through the bank.
export function projectFixtures(pose:number[], size:T.Vector2, start=0, end=fixtures.length) {
  const [x,y,z,qw,qx,qy,qz,f,sx,sy]=pose
  const rotation=new T.Quaternion(qx,qy,qz,qw).normalize().invert()
  const eye=new T.Vector3(x,y,z)
  const points:T.Vector4[]=[]
  for(let i=start;i<end;i++) {
    const [a,b,c]=geometry[i].map(world=>{
      const v=world.clone().sub(eye).applyQuaternion(rotation)
      return new T.Vector2((.5-sx-f*v.x/v.z)*size.x,.5*size.y+(sy+f*v.y/v.z)*size.x)
    })
    b.sub(a)
    c.sub(a)
    // The opposite house crosses the camera plane during the turn. Its
    // projected axes can grow larger than the entire screen there. Cull
    // before applying any light, leaving room for spill beyond the frame.
    const pad=size.x*.25
    const visible=geometry[i][0].clone().sub(eye).applyQuaternion(rotation).z<-.5 &&
      a.x>=-pad && a.x<=size.x+pad && a.y>=-pad && a.y<=size.y+pad
    if(visible) points.push(new T.Vector4(a.x,a.y,b.x,b.y),new T.Vector4(c.x,c.y,0,0))
    else points.push(new T.Vector4(0,0,0,0),new T.Vector4(0,0,0,0))
  }
  return points
}

// Match the conservative fixture cutoffs in lightTrack. Compute the
// rectangles once per camera pose instead of testing nine fixtures per
// pixel across the entire sky, tree line and foreground.
function fixtureBounds(points:T.Vector4[],first:number,porch:number){
  const windows=new T.Vector4(Infinity,Infinity,-Infinity,-Infinity)
  const all=new T.Vector4()
  for(let i=first;i<=porch;i++){
    const box=i===porch ? all.copy(windows) : windows
    const {x,y,z,w}=points[2*i],vertical=points[2*i+1]
    const r=Math.max(Math.hypot(z,w),Math.hypot(vertical.x,vertical.y))
    if(!r)continue
    // One extra sensor pixel protects the float32 rounding boundary.
    const reach=r*(i===porch?34:1.85)+10
    box.x=Math.min(box.x,x-reach)
    box.y=Math.min(box.y,y-reach)
    box.z=Math.max(box.z,x+reach)
    box.w=Math.max(box.w,y+reach)
  }
  if(!Number.isFinite(windows.x))windows.set(1,1,0,0)
  if(!Number.isFinite(all.x))all.set(1,1,0,0)
  return [windows,all]
}

const storeKey="mizu.winter.lights.v1"
export function readSwitches() {
  try {
    const text=sessionStorage.getItem(storeKey)
    if(text && /^[01]{9}$/.test(text)) return Array.from(text,Number)
  } catch { /* Memory still works when storage is unavailable. */ }
  return fixtures.map(()=>1)
}

type HousePixels={data:Uint8Array,width:number,height:number}

// Firefox can spend several frames decoding a large bitmap on the calling
// thread. Keep one worker per visit and fall back to the same decoder if
// workers are unavailable. The fetch stays on the page with low priority.
function bitmapDecoder(signal:AbortSignal) {
  let worker:Worker|undefined
  const pending=new Map<number,(decoded?:HousePixels)=>void>()
  let next=0
  function stop(){
    worker?.terminate()
    worker=undefined
    for(const resolve of pending.values())resolve()
    pending.clear()
  }
  if(typeof Worker!=="undefined" && typeof createImageBitmap==="function"){
    try{
      worker=new Worker("/axis/house-maps.js")
      worker.onmessage=({data:{index,decoded}})=>{
        const resolve=pending.get(index)
        pending.delete(index)
        resolve?.(decoded)
      }
      worker.onerror=e=>{e.preventDefault();stop()}
      worker.onmessageerror=stop
      signal.addEventListener("abort",stop,{once:true})
    }catch{stop()}
  }
  return async (blob:Blob)=>{
    if(worker){
      const index=next++
      const decoded=await new Promise<HousePixels|undefined>(resolve=>{
        pending.set(index,resolve)
        try{worker!.postMessage({index,blob})}catch{stop()}
      })
      if(decoded)return decoded
    }
    signal.throwIfAborted()
    return createImageBitmap(blob,{imageOrientation:"flipY",premultiplyAlpha:"none",colorSpaceConversion:"none"})
  }
}

// A single door atlas is over 35 MiB when decoded. Fill the texture a
// strip at a time without resizing, filtering or exposing partial maps.
// Retain the source pixels for context restoration, as for a normal upload.
function stageMap(renderer:T.WebGLRenderer,map:T.Texture,pixels:HousePixels) {
  const {width,height,data}=pixels
  const rows=Math.max(1,Math.floor(512*1024/width))
  const dst=new T.Vector2()
  let y=0
  return ()=>{
    if(!y){
      map.source.dataReady=false
      try{renderer.initTexture(map)}
      finally{map.source.dataReady=true}
    }
    const end=Math.min(y+rows,height)
    const strip=new T.DataTexture(data.subarray(4*width*y,4*width*end),width,end-y)
    renderer.copyTextureToTexture(strip,map,null,dst.set(0,y))
    y=end
    return y===height
  }
}

export function createHouseControls(stage:HTMLElement, paths: Record<House, number[][]>, audio?:WinterAudio,renderer?:T.WebGLRenderer) {
  const events=new AbortController()
  const options={signal:events.signal}
  const switches=readSwitches()
  const levels=new Float32Array(switches)
  const view=new T.Vector2(), target=new T.Vector2()
  const exitView=new T.Vector2()
  let leaving=false, exitPan=0
  const start=projectFixtures(paths.cottage[0],valley)
  const tracks = {
    cottage: paths.cottage.map(p=>projectFixtures(p,gate)),
    lodge: paths.lodge.map(p=>projectFixtures(p,gate)),
  }
  const bounds=(points:T.Vector4[])=>[...fixtureBounds(points,0,4),...fixtureBounds(points,5,8)]
  const regions={cottage:tracks.cottage.map(bounds),lodge:tracks.lodge.map(bounds)}
  const u={
    frames:{value:start}, restPose:{value:start}, valleyPose:{value:start},
    fixtureRegions:{value:bounds(start)},
    toArrival:{value:new T.Matrix3()}, arrivalOffset:{value:new T.Vector3()},
    nearPorch:{value:0},
    power:{value:levels}, pivot:{value:new T.Vector4()},
    rooms:{value:null as T.Texture|null}, doors:{value:null as T.Texture|null},
    depths:{value:null as T.Texture|null}, groundPass:{value:null as T.Texture|null},
    moveEye:{value:view}, eyeTravel:{value:eyeTravel}, leftHouse:{value:true},
    swing:{value:0}, blendIn:{value:0}, closeUp:{value:0},
    hovered:{value:-1},
  }

  let current:House|undefined
  let projectedFrame=-1
  let open=false, progress=0, available=false, enabled=false, fade=0
  let pan=0,panGoal=0
  let drag: {id:number,x:number,y:number,initial:number,width:number,moved:boolean}|undefined
  let generation=0
  let loading:AbortController|undefined
  const uploads:{slot:typeof u.rooms,map:T.Texture,step?:()=>boolean}[]=[]
  let departure:(()=>void)|undefined
  const buttons=new Map<number,HTMLButtonElement>()
  function position(i:number){
    const button=buttons.get(i)
    if(!button)return 0
    const rect=button.getBoundingClientRect(),bounds=stage.getBoundingClientRect()
    if(stage.dataset.turned!==undefined)return (rect.top+rect.height/2-bounds.top)/Math.max(1,bounds.height)*2-1
    return (rect.left+rect.width/2-bounds.left)/Math.max(1,bounds.width)*2-1
  }
  function swingDoor(opening:boolean){
    if(open===opening)return
    open=opening
    if(!audio)return
    const pitch=current==="cottage"?1.04:.91
    if(opening && !progress)audio.play("latch",position(-1),pitch)
    else if(progress>.25)audio.play("hinge",position(-1),pitch)
  }
  const host=stage.querySelector<HTMLElement>("[data-fixtures]")!
  const keys=(name:House)=> {
    const {first,porch}=homes[name]
    return [...fixtures.slice(first,porch+1).map((_,j)=>j+first),-1]
  }
  function updateLabel(button:HTMLButtonElement,i:number) {
    if(i<0) {
      button.setAttribute("aria-label",open?"Close front door":"Open front door")
      button.setAttribute("aria-expanded",String(open))
    } else {
      button.setAttribute("aria-label",fixtures[i][5])
      button.setAttribute("aria-pressed",String(!!switches[i]))
    }
  }
  function makeButton(i:number) {
    const el=document.createElement("button")
    el.type="button"
    el.dataset.fixture=i<0?"door":String(i)
    if(i===homes.cottage.porch || i===homes.lodge.porch) el.dataset.lantern=""
    const activate=()=>{
      if(!enabled)return
      if(i<0) swingDoor(!open)
      else {
        switches[i]=1-switches[i]
        const lantern=i===homes.cottage.porch || i===homes.lodge.porch
        audio?.play(switches[i]?"on":"off",position(i),lantern ? .79 : 1+(i%3)*.045)
        try {sessionStorage.setItem(storeKey,switches.join(""))} catch { /* In-memory fallback. */ }
      }
      updateLabel(el,i)
    }
    // Some browsers suppress the first click after a touch pan. Act on
    // pointer-up once and ignore the compatibility click for that gesture.
    let lastTouch=-Infinity
    el.addEventListener("pointerup",e=>{
      if(e.pointerType!=="touch")return
      lastTouch=e.timeStamp
      if(drag?.id===e.pointerId && !drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<9) activate()
    })
    el.addEventListener("click",e=>{
      if(e.detail && e.timeStamp-lastTouch<600)return
      activate()
    })
    el.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse")u.hovered.value=i})
    el.addEventListener("pointerleave",()=>{u.hovered.value=-1})
    updateLabel(el,i)
    host.appendChild(el)
    buttons.set(i,el)
  }
  function reset() {
    generation++
    loading?.abort()
    loading=undefined
    for(const {map} of uploads)map.dispose()
    uploads.length=0
    buttons.clear()
    host.replaceChildren()
    host.style.visibility="hidden"
    delete stage.dataset.inside
    for(const slot of [u.rooms,u.doors,u.depths,u.groundPass]){
      slot.value?.dispose()
      slot.value=null
    }
    current=undefined
    projectedFrame=-1
    u.nearPorch.value=0
    departure=undefined
    leaving=false
    enabled=available=open=false
    u.hovered.value=-1
    progress=fade=pan=panGoal=0
    drag=undefined
    target.set(0,0)
    view.set(0,0)
    levels.set(switches)
  }
  function visit(name:House,onError:()=>void) {
    reset()
    current=name
    u.restPose.value=tracks[name][tracks[name].length-1]
    u.leftHouse.value=name==="cottage"
    u.pivot.value.fromArray(homes[name].anchor)
    keys(name).forEach(makeButton)
    const request=generation
    const {signal}=loading=new AbortController()
    const maps=[["rooms",u.rooms],["projection",u.depths],["ground",u.groundPass],["door-v59",u.doors]] as const
    const decode=bitmapDecoder(signal)
    const load=async ([key,slot]:typeof maps[number])=>{
      const url="/axis/flight/"+name+"-"+key+".webp"
      let map:T.Texture
      let step:(()=>boolean)|undefined
      if(typeof createImageBitmap==="function"){
        const response=await fetch(url,{signal,priority:"low"})
        if(!response.ok)throw Error("Missing house texture "+key)
        const image=await decode(await response.blob())
        if("data" in image){
          map=new T.DataTexture(image.data,image.width,image.height)
          map.magFilter=T.LinearFilter
          if(renderer)step=stageMap(renderer,map,image)
        }else{
          map=new T.Texture(image)
          map.addEventListener("dispose",()=>image.close())
        }
        map.needsUpdate=true
      } else {
        map=await new T.TextureLoader().loadAsync(url)
      }
      if(request!==generation){map.dispose();return}
      map.generateMipmaps=false
      map.minFilter=T.LinearFilter
      uploads.push({slot,map,step})
    }
    Promise.all(maps.map(load)).catch(()=>{if(request===generation)onError()})
      .finally(()=>{if(request===generation)loading?.abort()})
  }
  function point(e:PointerEvent) {
    if(!enabled || leaving)return
    if(e.pointerType==="mouse"){
      // Hovering a navigation control shouldn't aim the camera at it.
      if(e.target instanceof Element && e.target.closest?.("[data-visit],[data-exit],[data-sound]"))return
      const box=stage.getBoundingClientRect()
      const x=2*(e.clientX-box.left)/box.width-1,y=2*(e.clientY-box.top)/box.height-1
      if(stage.dataset.turned!==undefined)target.set(y,-x).clampScalar(-1,1)
      else target.set(x,y).clampScalar(-1,1)
    } else if(drag?.id===e.pointerId) {
      if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>=9)drag.moved=true
      if(drag.moved)panGoal=drag.initial+(stage.dataset.turned!==undefined ? drag.y-e.clientY : drag.x-e.clientX)/drag.width
    }
  }
  stage.addEventListener("pointermove",point,options)
  stage.addEventListener("pointerdown",e=>{
    if(enabled && e.isPrimary && e.pointerType==="touch" && e.target instanceof Element &&
        (e.target instanceof HTMLCanvasElement || host.contains(e.target))){
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,initial:pan,width:stage.clientHeight*16/9,moved:false}
    }
  },options)
  for(const type of ["pointerup","pointercancel","pointerleave"] as const)
    stage.addEventListener(type,()=>{ drag=undefined; if(type==="pointerleave")target.set(0,0) },options)

  function update(index:number,arrived:boolean,dt:number,visibleWidth:number,focus:number) {
    u.frames.value=current && index ? tracks[current][index] : start
    if(!current) {u.blendIn.value=u.closeUp.value=0;return 0}
    u.fixtureRegions.value=regions[current][index]
    const {first,porch}=homes[current]
    // Reserve the first few frames for the video decoder. These maps only
    // become visible at frame 72. Keep processing even after a slow load.
    if(index>=8 && uploads.length && (uploads[0].step?.()??true)){
      const {slot,map}=uploads.shift()!
      slot.value=map
      available=!!(u.rooms.value && u.depths.value && u.doors.value && u.groundPass.value)
    }
    const ready=available && arrived && !leaving
    if(enabled!==ready) {
      enabled=ready
      host.style.visibility=enabled?"visible":"hidden"
      stage.toggleAttribute("data-inside",enabled)
    }
    for(let i=first;i<=porch;i++){
      levels[i]=T.MathUtils.damp(levels[i],switches[i],13,dt)
    }
    // The fade belongs to the switch interaction only. A quick return must
    // use the saved state even when the user leaves before it finishes.
    if(!arrived || leaving){
      levels.set(switches)
      target.set(0,0)
      panGoal=0
    }
    // Hold the exact click pose while seeking or closing the door. Ease it
    // out with the decoded return frames, even if playback is interrupted.
    if(leaving)view.copy(exitView).multiplyScalar(T.MathUtils.smootherstep(index,143,173))
    else view.lerp(target,1-Math.exp(-dt*4.8))
    const margin=(1-visibleWidth)/2
    if(enabled && margin>0 && host.contains(document.activeElement) && document.activeElement?.matches(":focus-visible")){
      const id=(document.activeElement as HTMLElement).dataset.fixture
      const x=id==="door"?homes[current].door[0]:u.restPose.value[2*Number(id)].x
      const centre=x/2560-.5-focus
      panGoal=centre-T.MathUtils.clamp(centre,-visibleWidth*.35,visibleWidth*.35)
    }
    panGoal=T.MathUtils.clamp(panGoal,-margin-focus,margin-focus)
    const offset=leaving ? exitPan*T.MathUtils.smootherstep(index,101,173) : T.MathUtils.damp(pan,panGoal,9,dt)
    pan=T.MathUtils.clamp(offset,-margin-focus,margin-focus)
    if(available)fade=Math.min(1,fade+dt*2.8)
    u.blendIn.value=T.MathUtils.smootherstep(fade,0,1)*T.MathUtils.smootherstep(index,72,142)
    // The facade is registered to the final camera. Wait until the projected
    // openings are within a pixel before handing off from the tracking shader.
    u.closeUp.value=u.blendIn.value*T.MathUtils.smootherstep(index,169,173)
    // Keep the porch and window materials in the same camera space for
    // every switch combination, including reflected light on dark glass.
    u.nearPorch.value=u.blendIn.value*T.MathUtils.smootherstep(index,123,151)
    if(u.nearPorch.value>0 && index!==projectedFrame){
      const path=paths[current]
      const {rays,offset}=arrivalProjection(path[index],path[path.length-1],current)
      u.toArrival.value.copy(rays)
      u.arrivalOffset.value.copy(offset)
      projectedFrame=index
    }
    const previous=progress
    progress=T.MathUtils.clamp(progress+(open?1:-1)*dt/(departure ? .54 : 1.05),0,1)
    // The animation determines the timing, including a reversal, a suspended
    // tab, and the shorter automatic close when leaving the house.
    if(open && previous<.13 && progress>=.13)audio?.play("wood",position(-1),current==="cottage"?1.08:.91)
    if(previous>0 && progress===0)audio?.play("shut",position(-1),current==="cottage"?1.08:.91)
    u.swing.value=20*T.MathUtils.smoothstep(progress,0,1)
    if(departure && !progress){
      const go=departure
      departure=undefined
      go()
    }
    return pan
  }
  function place(crop:T.Vector4,fx:number,fy:number,alignX:number,alignY:number) {
    if(!enabled || !current)return
    const W=stage.clientWidth,H=stage.clientHeight
    const xs=W/(fx*crop.x*2560),ys=H/(fy*crop.y*1440)
    // Sensor coordinates start at the top left. CSS cover and the shader
    // both shift the centre, with opposite conventions on the vertical axis.
    const x0=W/2-(.5+crop.z+(alignX-.5)*(1-fx)*crop.x)*2560*xs
    const y0=H/2-(.5-crop.w+(alignY-.5)*(1-fy)*crop.y)*1440*ys
    const cabin=homes[current]
    for(const [i,button] of buttons){
      let [x,y,w,h]=cabin.door
      if(i>=0) {
        const a=u.restPose.value[2*i],b=u.restPose.value[2*i+1]
        x=a.x;y=a.y;w=2*Math.abs(a.z);h=2*Math.abs(b.y)
      } else if(current==="lodge" && open) {x=1266;w=221}
      const width=Math.max(44,w*xs),height=Math.max(44,h*ys)
      const depth=current==="cottage"?.81:.89
      const cx=x0+(x-view.x*eyeTravel.x*depth)*xs,cy=y0+(y-view.y*eyeTravel.y*depth)*ys
      button.style.width=width+"px"
      button.style.height=height+"px"
      button.style.transform="translate("+Math.round(cx-width/2)+"px,"+Math.round(cy-height/2)+"px)"
    }
  }
  function leave(go:()=>void){
    if(leaving)return
    leaving=true
    exitView.copy(view)
    exitPan=pan
    u.hovered.value=-1
    swingDoor(false)
    if(!enabled || !progress)return go()
    departure=go
  }
  return {uniforms:u,update,place,visit,leave,reset,dispose(){reset();events.abort()}}
}
