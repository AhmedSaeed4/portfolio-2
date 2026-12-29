import { createPowder } from "./axisPowder"
import { createSpinGesture } from "./axisSpin"
import { scenePointer } from "./axisViewport"
import { createIceSpray, freezeGarden } from "./axisReveal"
import { createFrost, createSpindrift, createWoodsmoke, frostShader } from "./axisWeather"
import { createSnow } from "./axisSnow"
import { createFocus } from "./axisFocus"
import { scanFront } from "./axisFocusShader"
import { createFlight, type House } from "./axisFlight"
import { prepareReturns, stopPreparing } from "./axisStream"
import * as T from "three"
import { createBeads } from "./axisPhysics"
import type { WinterAudio } from "./axisAudio"

// Blender V4 orthographic width, aspect and camera shift in world units.
const width = 23, height = width * 880 / 1920
const cx = -6.35, cy = -1.48
// V15 Blender rig. Project the scaled glass around the fixed post so the
// interactive silhouette and pointer target match the rendered mount.
const winterScale = .392
const axle = 2.18
const yaw = T.MathUtils.degToRad(-16)
const perspective = 43 / (43 + axle - axle * winterScale * Math.cos(yaw))
const winterZoom = winterScale * perspective
const winterDrop = .82 * perspective
// V17 has the same lens centre, with additional trees, sky and ground.
const gateWidth = width * 1.125, gateHeight = height * 1.8
const count = 589
const speed = Math.PI / 16

// Hit regions in the original Blender sensor gate.
const houses = [
  {x:1299,y:1164,halfWidth:65,halfHeight:36,depth:183},
  {x:1886,y:1231,halfWidth:67,halfHeight:37,depth:157},
]

const gardenShader = `
  uniform sampler2D garden, breeze, wide;
  uniform float travel, overscan, charge;
  ${freezeGarden}
  varying vec2 gardenUV;
  uniform float time;
  void main() {
    float phase = time*.72 + gardenUV.x*15.;
    float wind = smoothstep(0.,1.8,time);
    float sway = wind * smoothstep(.45,.8,gardenUV.y) * (.5+.5*sin(phase+sin(phase*.4)));
    // Keep the mullions, plinth and floor stationary.
    float x = gardenUV.x*23.-17.85;
    float mask = smoothstep(.09,.42,abs(mod(x,6.46556)-3.23278));
    vec2 uv = gardenUV + vec2(.0026*sin(phase)*mask*sway, .0015*cos(phase*.75)*sway);
    vec4 leaves = mix(texture2D(garden,uv),texture2D(breeze,uv),sway);
    if(travel<=0. && overscan<=0. && charge<=0.){ gl_FragColor=leaves; return; }
    // Use the overscan only outside the original close-up.
    vec2 edge = abs(gardenUV-.5);
    float border = smoothstep(.445,.499,max(edge.x,edge.y)) * max(overscan,smoothstep(0.,.035,travel));
    vec2 anchor = vec2(.776087,.5);
    leaves = mix(leaves,texture2D(wide,anchor+(uv-anchor)/1.76),border);
    gl_FragColor = freeze(leaves, (gardenUV-vec2(.776087,.640395))*vec2(23.,10.541667), travel, charge);
  }
`

// The baked face includes foreshortened glass edges and the print. Correct its
// broad green cast in world space so the daylight stays above the moving arms.
const glassShader = `
  uniform sampler2D shell, beads, valley;
  ${frostShader}
  uniform vec2 pointer;
  uniform float hover, winter, bloom, scan, chosen;
  ${scanFront}
  varying vec3 viewPoint;
  varying vec3 local, world, surface;
  vec3 daylight(float y) {
    return vec3(.85,.88,.88) - vec3(.51,.45,.54)*smoothstep(-1.35,3.25,y);
  }
  void main() {
    vec2 uv = .5 + local.xy * (1920./(23.*600.));
    vec3 color = texture2D(shell,uv).rgb;
    vec2 q = local.xy/6.4+.5;
    float rim = 1.-abs(normalize(surface).z);
    float frost = winter>0. ? winter*rime(local,rim) : 0.;
    if(bloom>0.) {
      vec2 arms=abs(local.xy);
      float inset=min(3.1-max(arms.x,arms.y),1.1-min(arms.x,arms.y));
      float clumps=grain(local.xy*3.2)+.34*grain(local.xy*17.);
      float crystals=grain(local.xy*42.);
      float iceEdge=1.-smoothstep(-.05,.5,inset+.38-.56*clumps-.63*bloom);
      frost+=bloom*iceEdge*(.32+.34*crystals+.2*rim);
    }
    vec4 balls = texture2D(beads,q)*.2;
    for(int i=0; i<12; i++) {
      float a = float(i)*2.4;
      balls += texture2D(beads,q+vec2(cos(a),sin(a))*sqrt(float(i)+1.)*(.0027+.006*frost))*(.8/12.);
    }
    float radius = length(local.xy);
    color *= mix(vec3(1.),daylight(world.y)/daylight(local.y),smoothstep(.75,1.,radius)*.86);
    // Blue skylight and the low sun on the left-facing bevel.
    vec3 ice = vec3(dot(color,vec3(.24,.66,.10))) * vec3(.54,.66,.83);
    vec3 n = normalize(surface);
    vec2 reflectionUV = vec2(.737,.536) + world.xy / vec2(54.,39.6) + n.xy * .29;
    vec3 reflected = texture2D(valley,reflectionUV,2.4).rgb;
    ice = mix(ice,reflected, .20 + .47 * rim);
    // Broad sky reflection above, a narrower sunset line on the left.
    float sky = pow(max(0.,dot(n,normalize(vec3(-.17,.54,1.)))),18.);
    float sun = pow(max(0.,dot(n,normalize(vec3(-.87,.10,.48)))),32.);
    ice += vec3(.20,.235,.27) * sky + vec3(.40,.17,.065) * sun;
    // Sky and snow bounce catch the upper and lower lips of the glass.
    ice += vec3(.27,.32,.38) * pow(max(n.y,0.),3.) * max(n.z,0.);
    ice += vec3(.04,.06,.09) * max(-n.y,0.) * rim;
    ice *= 1. - .28 * rim * max(0.,-n.y);
    color = mix(color,ice,winter);
    float weight = smoothstep(.72,.88,radius)*(1.-rim*.8);
    color = mix(color,balls.rgb/max(.001,balls.a),balls.a*weight*(.98-.11*winter));
    // Diffuse light through the rime while preserving the centre and print.
    vec3 powderLight = vec3(.66,.745,.85)+.08*n.y+vec3(.10,.054,.02)*max(0.,-n.x);
    color = mix(color,powderLight,frost*(.55+.45*smoothstep(.55,1.15,radius)));
    // Glint follows the cursor across the front surface and catches the bevel.
    vec2 d = world.xy - pointer;
    float sheen = exp(-dot(d,d)*.48);
    float glint = pow(max(0.,dot(normalize(surface),normalize(vec3(-d*.36,1.)))),16.);
    color += vec3(.87,.97,1.) * hover * (1.-smoothstep(0.,.28,scan)) * (sheen*(.105+.22*rim)+glint*.065);
    if(scan>0.){
      float t=scan-sweepTime(viewPoint)+.023*world.y-.011*world.x;
      float level=smoothstep(-.022,.033,t);
      float picked=smoothstep(1.,2.,chosen);
      float bevel=smoothstep(.06,.6,rim);
      float l=dot(color,vec3(.24,.66,.1));
      float spec=.51*sky+.8*sun+bevel*(.20+.34*max(n.y,0.));
      float etched=pow(max(l-.13,0.),1.55)*(.71+picked*.64)+spec+.17*frost;
      vec3 silver=vec3(.98,.988,1.02)*etched+.08*reflected*bevel;
      color=mix(color,silver,level);
      color+=vec3(.97,.985,1.)*scanBand(t,.064)*(.08+.75*l+.42*bevel+spec);
    }
    gl_FragColor=vec4(color,1.);
  }
`

export async function startAxis(canvas: HTMLCanvasElement, signal: AbortSignal, audio:WinterAudio, reveal:()=>void) {
  const loader = new T.TextureLoader()
  const [data, garden, breeze, shell] = await Promise.all([
    fetch('/axis/axis.bin',{signal}).then(r=>{if(!r.ok) throw Error("AXIS geometry unavailable"); return r.arrayBuffer()}),
    ...['garden','breeze','empty'].map(name=>loader.loadAsync('/axis/'+name+'.webp'))
  ])
  if(signal.aborted) return
  const renderer = new T.WebGLRenderer({ canvas, antialias:true, alpha:false })
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(cx-width/2,cx+width/2,cy+height/2,cy-height/2,.1,120)
  camera.position.z = 43
  // Sample the poster's entrance, which can start before Three.js downloads.
  // CSS scales about the visible crop centre, not the full render centre.
  const stage = canvas.parentElement!
  const poster = stage.querySelector<HTMLImageElement>('[data-garden-poster]')!
  const still = stage.querySelector<HTMLCanvasElement>('[data-winter-frame]')!
  // The compositor can briefly omit WebGL on an Alt+Tab. Keep a copy of
  // the actual view under it, including the current lights, crop and door.
  // Only copy immediately after rendering, before WebGL clears the buffer.
  let refreshStill=false
  let capturedView: "valley" | "house" | "flight" | undefined
  function rememberWinter(view:typeof capturedView){
    const ctx=still.getContext("2d",{alpha:false})
    if(!ctx || renderer.getContext().isContextLost())return
    if(still.width!==canvas.width)still.width=canvas.width
    if(still.height!==canvas.height)still.height=canvas.height
    ctx.drawImage(canvas,0,0)
    stage.setAttribute("data-winter-painted","")
    capturedView=view
    refreshStill=false
  }
  function releaseStill(){
    stage.removeAttribute("data-winter-painted")
    still.width=still.height=1
    capturedView=undefined
    refreshStill=false
  }
  const look = new T.Vector2(), gaze = new T.Vector2()
  const overscan = {value:0}
  let immersion=0, wideFailed=false, aspect=width/height
  let entering = true
  let entranceZoom=1, offsetX=0, offsetY=0
  function syncCamera() {
    const transform = getComputedStyle(poster).transform
    entering = transform !== 'none'
    entranceZoom = entering ? new DOMMatrixReadOnly(transform).a : 1
    const {clientWidth:w,clientHeight:h} = canvas
    const scale = Math.max(w/width,h/height)
    const [px,py] = getComputedStyle(canvas).objectPosition.split(' ').map(v=>parseFloat(v)/100)
    const shift = 1-1/entranceZoom
    offsetX = (px-.5)*(width-w/scale)*shift
    offsetY = (.5-py)*(height-h/scale)*shift
  }
  const time = {value:0}
  const winter = {value:0}
  const charge={value:0}, bloom={value:0}
  const frost = createFrost()
  const travel = {value:0}
  const wide = {value:garden}
  const valley:{value:T.Texture} = {value:garden}
  const lights = new T.Vector2()
  const stops=Array.from(stage.querySelectorAll<HTMLButtonElement>("[data-house]"))
  let impulse=0, active=-1, direction=-1
  const focus=createFocus(stage,canvas,stops,()=>{
    impulse=direction*3.8
    canvas.focus({preventScroll:true})
  },()=>active!==-1,signal,audio)
  const scanEye=new T.Vector2()
  let layerBlend=0
  const flight=createFlight(stage,lights,audio,renderer,focus,scanEye)
  function prepareFlights() {
    if (stage.hasAttribute("data-immersed") && winterRequested && !flight.active && !document.hidden) prepareReturns()
    else stopPreparing()
  }
  stage.addEventListener("immersionchange",prepareFlights,{signal})
  document.addEventListener("visibilitychange",prepareFlights,{signal})
  signal.addEventListener("abort",stopPreparing,{once:true})
  const snow = createSnow(time,winter,flight.scanProjection)
  const smoke = createWoodsmoke(time)
  let waitingForScan=false
  flight.scene.add(smoke,snow)
  let progress=0, winterRequested=false
  let loading: Promise<void> | undefined
  let loadingWide: Promise<void> | undefined
  let programs: Promise<unknown> | undefined
  function prepareShaders(){
    // Compile the house lighting and weather programs in parallel once
    // the garden has drawn. A fast first spin can still beat compilation.
    return programs ??= Promise.all([
      renderer.compileAsync(flight.scene,flight.camera),
      renderer.compileAsync(scene,camera)
    ])
  }
  async function loadValleyTexture(name:string){
    const url='/axis/'+name+'.webp'
    if(!window.createImageBitmap)return loader.loadAsync(url)
    // Decode and flip the large WebPs off the draw path. The bitmap
    // remains available for WebGL context restoration until disposal.
    const response=await fetch(url,{signal})
    if(!response.ok)throw Error('Missing '+name)
    const bitmap=await createImageBitmap(await response.blob(),{
      imageOrientation:"flipY",premultiplyAlpha:"none",colorSpaceConversion:"none"
    }).catch(()=>null)
    if(!bitmap)return loader.loadAsync(url)
    const texture=new T.Texture(bitmap)
    texture.needsUpdate=true
    texture.addEventListener("dispose",()=>bitmap.close())
    return texture
  }
  function loadWide() {
    return loadingWide ??= loader.loadAsync('/axis/garden-wide.webp').then(texture=>{
      if (signal.aborted) texture.dispose()
      else wide.value=texture
    }).catch(error=>{loadingWide=undefined;throw error})
  }
  // Keep the garden while the winter assets decode together. A gentle
  // drag never has to upload the valley texture in the middle of a turn.
  async function setWinter(enabled:boolean) {
    winterRequested=enabled
    prepareFlights()
    if(!enabled){
      highlighted=-1
      return
    }
    if(valley.value!==garden)return
    loading ??= Promise.allSettled([
      loadValleyTexture('winter'),loadWide(),loadValleyTexture('valley-lights'),
      fetch('/axis/drift.bin',{signal}).then(async response=>{
        if (!response.ok) throw Error('Missing snow surface')
        const heights=new Int16Array(await response.arrayBuffer())
        if (heights.length!==129*129) throw Error('Invalid snow surface')
        return heights
      }), prepareShaders()
    ]).then(([color,extra,lighting,ground,shaders])=>{
      if(signal.aborted || shaders.status==='rejected' || color.status==='rejected' || extra.status==='rejected' ||
          lighting.status==='rejected' || ground.status==='rejected'){
        if(color.status==='fulfilled') color.value.dispose()
        if(lighting.status==='fulfilled') lighting.value.dispose()
        if(!signal.aborted) throw Error('Winter environment unavailable')
        return
      }
      powder.setTerrain(ground.value)
      flight.setValleyLighting(lighting.value)
      valley.value=color.value
      // Only the scan uses the V52 sensor passes. Fail independently on
      // slow networks and keep the original winter entrance independent.
      for(const [name,apply] of [["overlook-range",flight.setTerrain],["overlook-normal",flight.setNormals],
        ["overlook-beyond",flight.setBeyond]] as const){
        void loadValleyTexture(name).then(map=>{
          if(signal.aborted)map.dispose()
          else apply(map)
        }).catch(()=>{})
      }
    }).finally(()=>{loading=undefined})
    await loading
  }
  // Reveal the perspective scene underneath the garden
  // during the season switch, then retire this pass completely in winter.
  const background = new T.Mesh(new T.PlaneGeometry(gateWidth,gateHeight),new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms:{garden:{value:garden},breeze:{value:breeze},time,wide,travel,overscan,charge},
    vertexShader:`
      varying vec2 gardenUV;
      void main(){
        gardenUV=((modelMatrix*vec4(position,1.)).xy-vec2(-6.35,-1.48))/vec2(23.,10.541667)+.5;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:gardenShader
  }))
  background.position.set(cx/winterZoom,(cy+winterDrop)/winterZoom,-8)
  background.scale.set(1/winterZoom,1/winterZoom,1)
  background.renderOrder=-10
  scene.add(background)

  // axis.bin: V4 bead centres, uint32 vertex count, xyz vertices and uint16 triangles.
  const positions = new Float32Array(data,0,count*3)
  const step = createBeads(positions)
  const offset = positions.byteLength
  const vertices = new DataView(data).getUint32(offset,true)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(data,offset+4,vertices*3),3))
  geo.setIndex(new T.BufferAttribute(new Uint16Array(data,offset+4+vertices*12),1))
  geo.computeVertexNormals()
  // Render all spheres in one draw, then diffuse their image through the etched glass.
  const target = new T.WebGLRenderTarget(512,512)
  const inner = new T.Scene()
  const innerCamera = new T.OrthographicCamera(-3.2,3.2,3.2,-3.2,.1,10)
  innerCamera.position.z=5
  const spheres = new T.InstancedMesh(new T.SphereGeometry(.122,10,8),new T.ShaderMaterial({
    vertexShader:`varying vec3 n; void main(){n=normal; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 n; uniform vec2 up;
    void main(){
      float shine=pow(max(0.,dot(normalize(n),normalize(vec3(up,.8)))),8.);
      gl_FragColor=vec4(vec3(.026,.048,.055)+shine*.102,1.);
    }`,
    uniforms:{up:{value:new T.Vector2()}}
  }),count)
  spheres.frustumCulled=false
  inner.add(spheres)
  const hover={value:0}
  const pointer=new T.Vector2()
  const aim=new T.Vector2()
  const bodyMatrix=new T.Matrix4()
  const body = new T.Mesh(geo,new T.ShaderMaterial({
    uniforms:{bodyMatrix:{value:bodyMatrix},shell:{value:shell},beads:{value:target.texture},valley,winter,bloom,chill:frost.chill,hover,pointer:{value:pointer},scan:focus.scan,chosen:focus.selected},
    vertexShader:`uniform mat4 bodyMatrix; varying vec3 local, world, surface, viewPoint;
      void main(){
        local=position; world=(bodyMatrix*vec4(position,1.)).xyz;
        surface=normalMatrix*normal;
        viewPoint=(modelViewMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*vec4(viewPoint,1.);
      }`,
    fragmentShader:glassShader
  }))
  // The exported surface is the inner wall. Account for the 0.1-unit glass
  // thickness along the normals without expanding the flat printed face.
  const vertex=geo.getAttribute('position')
  const normal=geo.getAttribute('normal')
  for(let i=0;i<vertex.count;i++) {
    vertex.setXYZ(i,vertex.getX(i)+.1*normal.getX(i),vertex.getY(i)+.1*normal.getY(i),vertex.getZ(i)+.1*normal.getZ(i))
  }
  const mobile = matchMedia("(pointer: coarse)").matches
  const {spray,emit}=createIceSpray(mobile)
  scene.add(spray)
  const powder = createPowder(geo, Math.random, mobile)
  const {wind,update:updateWind} = createSpindrift(time,winter,mobile)
  const sculpture=new T.Group()
  sculpture.add(body,powder.mesh,wind)
  scene.add(sculpture)
  let highlighted=-1
  const back=flight.back
  function visit(name:House,finish:(failed:boolean)=>void){
    if(flight.active || !winterRequested || valley.value===garden) return finish(true)
    highlighted=-1
    tracking=false
    focus.depart()
    flight.visit(name,failed=>{
      finish(failed)
      if (!failed) prepareFlights()
    })
    // Buffer immediately but hold frame zero until the valley has its natural colour.
    waitingForScan=focus.scan.value>0
    if(waitingForScan)flight.setVisible(false)
  }
  renderer.setClearColor(0,0)
  const mouse=new T.Vector2()
  const screenPoint=new T.Vector2()
  const pivotPoint=new T.Vector2()
  const origin=new T.Vector2()
  const fine=matchMedia('(hover:hover) and (pointer:fine)')
  let angle=0, hoverTarget=0, moved=false
  let lastAngle=0, downX=0, downY=0, lastX=0, central=false
  let paused=false, visible=false, frame=0, last=0, accumulator=0
  let tracking=false
  const spin=createSpinGesture()
  let effort=0, momentum=0

  // Match the fallback image's object-fit:cover crop, including phone framing.
  let clientX=0, clientY=0
  function point(e:PointerEvent) {
    const p=scenePointer(stage,e)
    clientX=p.x
    clientY=p.y
    projectPointer()
    return onGlass()
  }
  function projectPointer() {
    const rect=canvas.getBoundingClientRect()
    const box=stage.dataset.turned===undefined ? rect :
      {left:rect.top,top:-rect.right,width:rect.height,height:rect.width}
    const scale=Math.max(box.width/width,box.height/height)
    const [px,py]=getComputedStyle(canvas).objectPosition.split(' ').map(v=>parseFloat(v)/100)
    if (fine.matches && active===-1) gaze.set(
      2*(clientX-box.left)/box.width-1, 1-2*(clientY-box.top)/box.height
    ).clampScalar(-1,1)
    const x=(clientX-box.left-(box.width-width*scale)*px)/scale
    const y=(clientY-box.top-(box.height-height*scale)*py)/scale
    screenPoint.set(x-width/2,height/2-y)
    updateAim()
  }
  function updateAim() {
    aim.copy(screenPoint).divideScalar(camera.zoom)
    aim.x+=cx+camera.position.x
    aim.y+=cy+camera.position.y
    // Undo the eye translation at the mount before rotating into glass space.
    aim.x+=scanEye.x/winterScale
    aim.y+=scanEye.y/winterScale
    pivotPoint.copy(aim)
    const turn=yaw*travel.value
    // The front of the glass is 1.1 units forward of its spin axis.
    pivotPoint.x=(aim.x-body.position.x-1.1*Math.sin(turn))/Math.cos(turn)
  }
  function updateLights(dt:number) {
    if(travel.value<.61 || flight.active) {
      lights.setScalar(0)
      return
    }
    const hovering=tracking && active===-1 && !hoverTarget && fine.matches
    const x=(aim.x-scanEye.x/winterScale-background.position.x)*winterZoom
    const y=(aim.y-scanEye.y/winterScale-background.position.y)*winterZoom
    for(let i=0;i<houses.length;i++) {
      const house=houses[i]
      const px=(.5+(x+43*scanEye.x/house.depth)/gateWidth)*3024
      const py=(.5-(y+43*scanEye.y/house.depth)/gateHeight)*2217
      const over=highlighted===i || (hovering && Math.abs(px-house.x)<house.halfWidth && Math.abs(py-house.y)<house.halfHeight)
      const current=lights.getComponent(i)
      const level=T.MathUtils.damp(current,over ? 1 : 0,over ? 7 : 4.5,dt)
      lights.setComponent(i,!over && level<.001 ? 0 : level)
    }
  }
  function onGlass(){
    // The camera is orthographic. Test in pivot coordinates without
    // traversing 25,344 triangles on every pointer movement.
    mouse.copy(pivotPoint).rotateAround(origin,-angle)
    const ax=Math.abs(mouse.x), ay=Math.abs(mouse.y)
    return Math.max(ax,ay)<3.1 && Math.min(ax,ay)<1.1
  }
  const options={signal}
  const glassPin=new T.Vector3()
  stops.forEach((button,i)=>{
    button.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse") highlighted=i},options)
    button.addEventListener("pointerleave",()=>{highlighted=-1},options)
  })
  function positionStops(px:number,py:number){
    const w=canvas.clientWidth,h=canvas.clientHeight
    const scale=Math.max(w/width,h/height)
    for(const [i,button] of stops.entries()){
      const house=houses[i]
      const x=((house.x/3024-.5)*gateWidth-43*scanEye.x/house.depth)/winterZoom+background.position.x
      const y=((.5-house.y/2217)*gateHeight-43*scanEye.y/house.depth)/winterZoom+background.position.y
      const left=(w-width*scale)*px+scale*(width/2+(x-camera.position.x-cx)*camera.zoom)
      const top=(h-height*scale)*py+scale*(height/2-(y-camera.position.y-cy)*camera.zoom)
      button.toggleAttribute("data-edge",left<0 || left>w || top<0 || top>h)
      const projected=scale*camera.zoom/winterZoom
      const size=Math.max(44,projected*gateWidth*2*house.halfWidth/3024)
      const tall=Math.max(44,projected*gateHeight*2*house.halfHeight/2217)
      button.style.width=size+"px"
      button.style.height=tall+"px"
      button.style.transform="translate("+Math.round(left-size/2)+"px,"+Math.round(top-tall/2)+"px)"
      focus.position(i,left,top+(i===0 ? -1:1)*(tall*.52+9))
    }
    if(focus.active){
      glassPin.copy(body.position)
      sculpture.localToWorld(glassPin).project(flight.camera)
      const x=(w-width*scale)*px+scale*width*(glassPin.x+1)/2
      const y=(h-height*scale)*py+scale*height*(1-glassPin.y)/2
      focus.position(2,x-3.45*scale*camera.zoom,y)
    }
  }
  canvas.addEventListener('pointerdown',e=>{
    if(flight.active) return
    if(active!==-1 || !e.isPrimary || e.button!==0 || !point(e)) return
    focus.depart()
    impulse=0
    // Let mouse grabs focus the canvas natively without the keyboard ring.
    // Keep the grab out of the stage's tap-to-enter handler.
    if(e.pointerType==='mouse') e.stopPropagation()
    else e.preventDefault()
    active=e.pointerId
    canvas.setPointerCapture(active)
    downX=lastX=clientX
    downY=clientY
    lastAngle=pivotPoint.angle()
    central=pivotPoint.length()<.68 || e.pointerType==='touch'
    if(!winterRequested)spin.begin(e.timeStamp,clientX,clientY,e.pointerType==='touch')
    momentum=0
    hoverTarget=1
    moved=false
  },options)
  canvas.addEventListener('pointermove',e=>{
    if(flight.active) return
    if(active===-1){
      tracking=e.pointerType==='mouse' && fine.matches
      if(tracking) point(e)
      return
    }
    if(active!==e.pointerId) return
    point(e)
    if(!moved && Math.hypot(clientX-downX,clientY-downY)<4) return
    moved=true
    const delta=pivotPoint.angle()-lastAngle
    const change=central ? (lastX-clientX)*.012 : Math.atan2(Math.sin(delta),Math.cos(delta))
    if(Math.abs(change)>.0005 && (central || pivotPoint.length()>.3)){
      direction=Math.sign(change)
      angle+=change
      if(!winterRequested){
        const strength=spin.move(e.timeStamp,clientX,clientY,change)
        effort=Math.abs(strength)
        if(effort===1){
          momentum=strength*5.6
          winterRequested=true
          reveal()
        }
      }
    }
    lastAngle=pivotPoint.angle()
    lastX=clientX
  },options)
  function release(e:PointerEvent){
    if(active!==e.pointerId) return
    if(!moved && e.type==='pointerup') direction*=-1
    active=-1
    tracking=e.pointerType==='mouse' && fine.matches
    if(tracking) point(e)
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'] as const) canvas.addEventListener(name,release,options)
  canvas.addEventListener('pointerleave',()=>{tracking=false},options)
  // Continue tracking across labels and house targets above the canvas.
  let scanTracking=false
  stage.addEventListener("pointermove",e=>{
    scanTracking=focus.active && e.pointerType==="mouse" && fine.matches
    if(scanTracking && e.target!==canvas)point(e)
  },options)
  stage.addEventListener("pointerleave",()=>{scanTracking=false},options)
  canvas.addEventListener('keydown',e=>{
    if(flight.active) return
    if(e.key==='ArrowRight') direction=-1
    else if(e.key==='ArrowLeft') direction=1
    else if(e.key===' ') paused=!paused
    else return
    e.preventDefault()
  },options)
  // Hold the Blender pose during the short canvas fade, even on a cold load.
  let handoff = .2
  function draw(now:number,freeze=false){
    const elapsed=last?Math.min(.15,(now-last)/1000):0
    const dt=Math.min(.05,elapsed)
    last=now
    const previousScan=focus.scan.value
    const motion=focus.update(elapsed)
    if(previousScan!==focus.scan.value && (focus.scan.value===0 || focus.scan.value===1))refreshStill=true
    if(waitingForScan && !focus.scan.value && !freeze){
      waitingForScan=false
      flight.setVisible(true)
    }
    if(entering) syncCamera()
    handoff = active!==-1 ? 0 : Math.max(0,handoff-dt)
    const running = !paused && handoff===0
    const simulation=elapsed*motion
    if(running) time.value+=simulation
    const toWinter=winterRequested && valley.value!==garden
    const prior = travel.value
    progress=T.MathUtils.clamp(progress+(toWinter?elapsed:-elapsed)/3.25,0,1)
    travel.value=T.MathUtils.smootherstep(progress,0,1)
    winter.value=T.MathUtils.smoothstep(travel.value,.19,.59)
    effort*=Math.exp(-elapsed*5)
    const buildup=winterRequested ? 1-T.MathUtils.smoothstep(progress,.31,.68) : effort*.74
    charge.value+=(buildup-charge.value)*(1-Math.exp(-elapsed*9))
    if(charge.value<.001 && !buildup)charge.value=0
    const glimmer=(!winterRequested && running) ? Math.pow(Math.max(0,Math.sin(time.value*.77)),10) : 0
    bloom.value=Math.min(1,charge.value+.32*glimmer)
    // Pull back about the post, with a small downward reframe. Keep the
    // original orthographic entrance independent of the season switch.
    const immersed=stage.hasAttribute('data-immersed')
    if (stage.hasAttribute('data-moving')) aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight)
    immersion=T.MathUtils.clamp(immersion+(immersed ? elapsed/1.35 : -elapsed/.76),0,1)
    const view=T.MathUtils.smootherstep(immersion,0,1)
    const t=focus.scan.value
    const pull=T.MathUtils.smootherstep(t,.045,.61)
    const follow=1-Math.exp(-elapsed*(4+4*pull))
    if(!focus.active)scanTracking=false
    const weight=(tracking || scanTracking) && immersed ? view : 0
    look.x+=(gaze.x*weight-look.x)*follow
    look.y+=(gaze.y*weight-look.y)*follow
    if (!immersed && !view) look.set(0,0)
    // Cover normally crops the two sides. Counter that crop in the lens
    // and unproject the CSS offset, keeping the sunset centred in landscape.
    // On portrait screens keep the post in frame once we run out of sky.
    if (immersed && !loadingWide && !wideFailed) loadWide().catch(()=>{wideFailed=true})
    const available=wide.value!==garden ? view : 0
    const fraction=Math.min(1,aspect*height/width)
    // Fit both cabins and the post inside the portrait crop. Keep the garden
    // framing and the original camera transform on wider screens.
    const portrait=travel.value*(1-T.MathUtils.smoothstep(fraction,.22,.54))
    // The scan needs room to the left of the cottage for its pin on tall phones.
    const fit=T.MathUtils.lerp(Math.max(.595,fraction*.965),Math.max(.46-.1*pull,2.04*fraction),portrait)
    const framing=T.MathUtils.lerp(1,fit,available)
    overscan.value=T.MathUtils.smoothstep(1-framing,0,.025)
    const scale=T.MathUtils.lerp(1,winterZoom,travel.value)
    // Pull the lens back as the front crosses the fence. Hold the wider
    // composition until release. Reserve the outer 1.6% of the gate on
    // either side for the closest snowbank at full lateral camera travel.
    const kick=focus.kick.value
    const room=T.MathUtils.smoothstep(fraction,.45,.76)*(1-.26*T.MathUtils.smoothstep(fraction,.9,1))
    // The exit pulls back a little before the original lens settles.
    // The terrain, snow, sculpture and grid all use this same framing.
    const zoom=scale*framing*(1+(.032*kick-.049*pull-.015*focus.recoil.value)*room)
    const reframe=T.MathUtils.lerp(.268*(1-T.MathUtils.smoothstep(fraction,.205,.615)),.112,portrait)
    const shift=available*(reframe*framing-.36*(1-fraction))*width
    const baseY=cy+winterDrop*travel.value
    // Only slide once the clean valley and its depth layers are resident.
    // Keep the original crop if a slow connection delays either pass.
    if(flight.hasLayers)layerBlend=Math.min(1,layerBlend+elapsed*3)
    const lean=pull*T.MathUtils.smootherstep(layerBlend,0,1)
    scanEye.set(.24*look.x*lean,.135*look.y*lean)
    camera.position.x=cx*(1/scale-1)+(shift+offsetX+.18*look.x*(1-pull))/zoom
    camera.position.y=baseY/scale-cy+(offsetY+.085*look.y*(1-pull)-.13*pull*room)/zoom
    if(camera.zoom!==entranceZoom*zoom){
      camera.zoom=entranceZoom*zoom
      camera.updateProjectionMatrix()
    }
    const valleyReady=winterRequested && progress===1 && !flight.active && !stage.hasAttribute("data-moving")
    stage.toggleAttribute("data-valley",valleyReady)
    const inSnow=travel.value===1
    let cropFlight=false
    if(travel.value>0){
      const [px,py]=getComputedStyle(canvas).objectPosition.split(" ").map(v=>parseFloat(v)/100)
      snow.material.uniforms.range.value=flight.update(valley.value,width*winterZoom/(gateWidth*camera.zoom),
        (cx+camera.position.x-background.position.x)*winterZoom/gateWidth,
        (cy+camera.position.y-background.position.y)*winterZoom/gateWidth,aspect,px,py,dt)
      // The 1920:880 canvas is wider than a laptop screen. Keep the full
      // projection and resolution, but skip fragments clipped by CSS cover.
      // During resizes and captures the entire backing canvas must be valid.
      if(inSnow && flight.active && immersed && !freeze && !refreshStill && capturedView &&
         !stage.hasAttribute("data-moving") && !stage.hasAttribute("data-inside")){
        const hidden=canvas.width-canvas.height*aspect
        if(hidden>16){
          const left=Math.floor(hidden*px)-8
          renderer.setScissor(left,0,Math.ceil(canvas.width-hidden)+16,canvas.height)
          cropFlight=true
        }
      }
      if(inSnow && sculpture.parent!==flight.scene){
        sculpture.rotation.set(Math.PI/2,0,Math.PI/2,"ZXY")
        sculpture.scale.setScalar(winterScale)
        sculpture.position.set(-axle+axle*winterScale*Math.cos(yaw),0,-.82)
        flight.scene.add(sculpture)
      }
      if(valleyReady) positionStops(px,py)
    }
    if(winterRequested)audio.mix(progress,immersion)
    if(!inSnow && sculpture.parent!==scene){
      sculpture.rotation.set(0,0,0)
      sculpture.scale.setScalar(1)
      sculpture.position.setScalar(0)
      scene.add(sculpture)
    }
    snow.visible=winter.value>0
    smoke.visible=inSnow
    snow.material.uniforms.pixels.value=canvas.width
    body.position.x=axle*Math.sin(yaw*travel.value)
    wind.visible=snow.visible
    wind.position.x=body.position.x
    wind.material.uniforms.pixels.value=canvas.width*camera.zoom/width
    // Past the mount the glass, powder and bead pass are entirely behind
    // the camera. Leave the live snow running alone until the return.
    sculpture.visible=!inSnow || flight.camera.position.x>-5
    if(wind.visible && sculpture.visible) updateWind()
    if(tracking || active!==-1) {
      if(stage.hasAttribute('data-moving')) projectPointer()
      else updateAim()
      if(active!==-1 && (prior!==travel.value || immersion>0)) lastAngle=pivotPoint.angle()
    }
    if(inSnow)momentum=0
    // Spin is an explicit interaction, independent of the user's Space pause.
    if(impulse && simulation>0){
      const decay=Math.exp(-simulation*1.25)
      angle+=impulse*(1-decay)/1.25
      impulse=Math.abs(impulse)<.005 ? 0 : impulse*decay
    }
    if(sculpture.visible && active===-1 && running){
      angle+=direction*speed*(1-.82*winter.value)*simulation*T.MathUtils.smoothstep(time.value,0,1.4)
      if(momentum){
        const decay=Math.exp(-elapsed*2.6)
        angle+=momentum*(1-decay)/2.6
        momentum=Math.abs(momentum)<.01 ? 0 : momentum*decay
      }
    }
    spray.visible=progress>0 && progress<.86
    if(spray.visible)emit(progress*3.25,angle,direction,canvas.width*camera.zoom/width)
    hoverTarget=active!==-1 || (tracking && onGlass()) ? 1 : 0
    if(hoverTarget && !canvas.hasAttribute("data-glass"))focus.choose(2)
    updateLights(dt)
    if (canvas.hasAttribute("data-glass")!==!!hoverTarget) canvas.toggleAttribute("data-glass",!!hoverTarget)
    const blend=1-Math.exp(-dt*9)
    hover.value+=(hoverTarget-hover.value)*blend
    pointer.lerp(aim,blend)
    if(sculpture.visible) {
      const physics=active!==-1 ? elapsed : running || impulse ? simulation : 0
      frost.update(physics,winter.value,angle-body.rotation.z)
      // The mount turns, while the local Z axis keeps spinning.
      body.rotation.set(
        (-.021*look.y-T.MathUtils.clamp(pointer.y,-3,3)*hover.value*.009)*(1-pull),
        yaw*travel.value + (.032*look.x + T.MathUtils.clamp(pointer.x,-3,3)*hover.value*.009)*(1-pull),
        angle
      )
      body.updateMatrix()
      bodyMatrix.copy(body.matrix)
      powder.update(body,winter.value,physics)
      accumulator+=Math.min(.05,physics)
      while(accumulator>=1/60){step(angle,1/60);accumulator-=1/60}
      spheres.material.uniforms.up.value.set(Math.sin(angle),Math.cos(angle))
      // InstancedMesh initializes each matrix to identity. Only the last
      // column changes as the beads move inside the glass.
      const matrices=spheres.instanceMatrix.array
      for(let i=0;i<count;i++){
        matrices[16*i+12]=positions[3*i]
        matrices[16*i+13]=positions[3*i+1]
        matrices[16*i+14]=positions[3*i+2]
      }
      spheres.instanceMatrix.needsUpdate=true
      renderer.setRenderTarget(target)
      renderer.render(inner,innerCamera)
      renderer.setRenderTarget(null)
    }
    if(travel.value>0) {
      background.visible=travel.value<.78
      if(cropFlight)renderer.setScissorTest(true)
      renderer.render(flight.scene,flight.camera)
      if(cropFlight)renderer.setScissorTest(false)
      if(!inSnow){
        renderer.autoClear=false
        renderer.clearDepth()
        renderer.render(scene,camera)
        renderer.autoClear=true
      }
    }else {
      background.visible=true
      renderer.render(scene,camera)
    }
    // Save each landing even if the browser suspends the tab before blur
    // can request another frame. Avoid copying on every flight frame.
    if(inSnow){
      const location=valleyReady ? "valley" : stage.hasAttribute("data-inside") ? "house" : "flight"
      if(refreshStill || freeze || prior<1 || !capturedView || (location!=="flight" && location!==capturedView)){
        rememberWinter(location)
      }
    }else if(!progress && capturedView)releaseStill()
    if(canvas.style.opacity!=='1') canvas.style.opacity='1'
    if(!programs && !freeze) void prepareShaders().catch(()=>{programs=undefined})
    if(!freeze)frame=requestAnimationFrame(draw)
  }
  function playback(){
    cancelAnimationFrame(frame)
    last=0
    const enabled=visible && !document.hidden && !renderer.getContext().isContextLost()
    flight.setVisible(enabled && !waitingForScan)
    if(enabled) frame=requestAnimationFrame(draw)
  }
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting; playback()})
  function sizeCanvas(){
    if (stage.hasAttribute('data-moving')) return
    aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight)
    if (tracking || scanTracking) projectPointer()
    const density=Math.min(2,devicePixelRatio)
    // CSS cover crops the 1920:880 canvas on a 16:9 screen. Allow enough
    // pixels for the full 1080p film when expanded.
    const limit=stage.hasAttribute("data-immersed") ? 2560 : 1920
    const w=Math.min(limit,Math.round(Math.max(canvas.clientWidth,canvas.clientHeight*width/height)*density))
    if(w>0 && (canvas.width!==w || canvas.height!==Math.round(w*height/width))){
      renderer.setSize(w,Math.round(w*height/width),false)
      refreshStill=true
    }
  }
  const resize=new ResizeObserver(sizeCanvas)
  canvas.addEventListener('viewresize',sizeCanvas,options)
  resize.observe(canvas)
  observer.observe(canvas)
  // Switching applications can blur a fullscreen window without hiding it.
  // A hidden tab may receive no more RAFs, so capture one zero-time draw.
  window.addEventListener('blur',()=>{refreshStill=true;scanTracking=false;tracking=false},options)
  document.addEventListener('visibilitychange',()=>{
    playback()
    if(document.hidden && visible && travel.value===1 && !renderer.getContext().isContextLost())draw(0,true)
  },options)
  canvas.addEventListener('webglcontextlost',()=>{canvas.style.opacity='0';playback()},options)
  canvas.addEventListener('webglcontextrestored',playback,options)
  signal.addEventListener('abort',()=>{
    releaseStill()
    delete stage.dataset.valley

    for(const button of stops){
      button.removeAttribute("style")
      delete button.dataset.edge
    }
    cancelAnimationFrame(frame)
    observer.disconnect()
    resize.disconnect()
    for(const mesh of [background,body,spheres,spray]){mesh.geometry.dispose();mesh.material.dispose()}
    wind.geometry.dispose()
    wind.material.dispose()
    snow.geometry.dispose()
    snow.material.dispose()
    smoke.geometry.dispose()
    smoke.material.dispose()
    if(valley.value!==garden) valley.value.dispose()
    if(wide.value!==garden) wide.value.dispose()
    flight.dispose()
    powder.dispose()
    canvas.removeAttribute('data-glass')
    spheres.dispose()
    for(const texture of [garden,breeze,shell,target]) texture.dispose()
    renderer.dispose()
  },{once:true})
  return {setWinter,visit,back}
}
