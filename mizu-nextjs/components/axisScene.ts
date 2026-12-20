import * as T from "three"
import { createBeads } from "./axisPhysics"

// Blender V4 orthographic width, aspect and camera shift in world units.
const width = 23, height = width * 880 / 1920
const cx = -6.35, cy = -1.48
const count = 589
const speed = Math.PI / 16

const gardenShader = `
  uniform sampler2D garden, breeze;
  uniform float time;
  varying vec2 tex;
  void main() {
    float phase = time*.72 + tex.x*15.;
    float wind = smoothstep(0.,1.8,time);
    float sway = wind * smoothstep(.45,.8,tex.y) * (.5+.5*sin(phase+sin(phase*.4)));
    // Keep the mullions, plinth and floor stationary.
    float x = tex.x*23.-17.85;
    float mask = smoothstep(.09,.42,abs(mod(x,6.46556)-3.23278));
    vec2 uv = tex + vec2(.0026*sin(phase)*mask*sway, .0015*cos(phase*.75)*sway);
    gl_FragColor = mix(texture2D(garden,uv),texture2D(breeze,uv),sway);
  }
`

// The baked face includes foreshortened glass edges and the print. Correct its
// broad green cast in world space so the daylight stays above the moving arms.
const glassShader = `
  uniform sampler2D shell, beads;
  uniform vec2 pointer;
  uniform float hover;
  varying vec3 local, world, surface;
  vec3 daylight(float y) {
    return vec3(.85,.88,.88) - vec3(.51,.45,.54)*smoothstep(-1.35,3.25,y);
  }
  void main() {
    vec2 uv = .5 + local.xy * (1920./(23.*600.));
    vec3 color = texture2D(shell,uv).rgb;
    vec2 q = local.xy/6.4+.5;
    vec4 balls = texture2D(beads,q)*.2;
    for(int i=0; i<12; i++) {
      float a = float(i)*2.4;
      balls += texture2D(beads,q+vec2(cos(a),sin(a))*sqrt(float(i)+1.)*.0027)*(.8/12.);
    }
    float radius = length(local.xy);
    float rim = 1.-abs(normalize(surface).z);
    color *= mix(vec3(1.),daylight(world.y)/daylight(local.y),smoothstep(.75,1.,radius)*.86);
    float weight = smoothstep(.72,.88,radius)*(1.-rim*.8);
    color = mix(color,balls.rgb/max(.001,balls.a),balls.a*weight*.98);
    // Glint follows the cursor across the front surface and catches the bevel.
    vec2 d = world.xy - pointer;
    float sheen = exp(-dot(d,d)*.48);
    float glint = pow(max(0.,dot(normalize(surface),normalize(vec3(-d*.36,1.)))),16.);
    color += vec3(.87,.97,1.) * hover * (sheen*(.105+.22*rim)+glint*.065);
    gl_FragColor=vec4(color,1.);
  }
`

export async function startAxis(canvas: HTMLCanvasElement, signal: AbortSignal) {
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
  const poster = canvas.parentElement!.querySelector('img')!
  let entering = true
  function syncCamera() {
    const transform = getComputedStyle(poster).transform
    entering = transform !== 'none'
    camera.zoom = entering ? new DOMMatrixReadOnly(transform).a : 1
    const {width:w,height:h} = canvas.getBoundingClientRect()
    const scale = Math.max(w/width,h/height)
    const [px,py] = getComputedStyle(canvas).objectPosition.split(' ').map(v=>parseFloat(v)/100)
    const shift = 1-1/camera.zoom
    camera.position.x = (px-.5)*(width-w/scale)*shift
    camera.position.y = (.5-py)*(height-h/scale)*shift
    camera.updateProjectionMatrix()
  }
  const time = {value:0}
  const background = new T.Mesh(new T.PlaneGeometry(width,height),new T.ShaderMaterial({
    uniforms:{garden:{value:garden},breeze:{value:breeze},time},
    vertexShader:`varying vec2 tex; void main(){tex=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:gardenShader
  }))
  background.position.set(cx,cy,-8)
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
  const body = new T.Mesh(geo,new T.ShaderMaterial({
    uniforms:{shell:{value:shell},beads:{value:target.texture},hover,pointer:{value:pointer}},
    vertexShader:`varying vec3 local, world, surface;
      void main(){
        local=position; world=(modelMatrix*vec4(position,1.)).xyz;
        surface=normalMatrix*normal;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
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
  scene.add(body)
  renderer.setClearColor(0,0)
  const matrix=new T.Matrix4()
  const mouse=new T.Vector2()
  const origin=new T.Vector2()
  const fine=matchMedia('(hover:hover) and (pointer:fine)')
  let angle=0, direction=-1, active=-1, hoverTarget=0, moved=false
  let lastAngle=0, downX=0, downY=0, lastX=0, central=false
  let paused=false, visible=false, frame=0, last=0, accumulator=0
  let tracking=false

  // Match the fallback image's object-fit:cover crop, including phone framing.
  function point(e:PointerEvent) {
    const box=canvas.getBoundingClientRect()
    const scale=Math.max(box.width/width,box.height/height)
    const [px,py]=getComputedStyle(canvas).objectPosition.split(' ').map(v=>parseFloat(v)/100)
    const x=(e.clientX-box.left-(box.width-width*scale)*px)/scale
    const y=(e.clientY-box.top-(box.height-height*scale)*py)/scale
    aim.set(cx+camera.position.x+(x-width/2)/camera.zoom,cy+camera.position.y+(height/2-y)/camera.zoom)
    return onGlass()
  }
  function onGlass(){
    // The camera is orthographic. Test in pivot coordinates without
    // traversing 25,344 triangles on every pointer movement.
    mouse.copy(aim).rotateAround(origin,-angle)
    const ax=Math.abs(mouse.x), ay=Math.abs(mouse.y)
    return Math.max(ax,ay)<3.1 && Math.min(ax,ay)<1.1
  }
  const options={signal}
  canvas.addEventListener('pointerdown',e=>{
    if(active!==-1 || !e.isPrimary || e.button!==0 || !point(e)) return
    active=e.pointerId
    canvas.setPointerCapture(active)
    downX=lastX=e.clientX
    downY=e.clientY
    lastAngle=aim.angle()
    central=aim.length()<.68 || e.pointerType==='touch'
    hoverTarget=1
    moved=false
  },options)
  canvas.addEventListener('pointermove',e=>{
    if(active===-1){
      tracking=e.pointerType==='mouse' && fine.matches
      if(tracking) point(e)
      return
    }
    if(active!==e.pointerId) return
    point(e)
    if(!moved && Math.hypot(e.clientX-downX,e.clientY-downY)<4) return
    moved=true
    const delta=aim.angle()-lastAngle
    const change=central ? (lastX-e.clientX)*.012 : Math.atan2(Math.sin(delta),Math.cos(delta))
    if(Math.abs(change)>.0005 && (central || aim.length()>.3)){
      direction=Math.sign(change)
      angle+=change
    }
    lastAngle=aim.angle()
    lastX=e.clientX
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
  canvas.addEventListener('keydown',e=>{
    if(e.key==='ArrowRight') direction=-1
    else if(e.key==='ArrowLeft') direction=1
    else if(e.key===' ' || e.key==='Enter') paused=!paused
    else return
    e.preventDefault()
  },options)
  // Hold the Blender pose during the short canvas fade, even on a cold load.
  let handoff = .2
  function draw(now:number){
    const dt=last?Math.min(.05,(now-last)/1000):0
    last=now
    if(entering) syncCamera()
    handoff = active!==-1 ? 0 : Math.max(0,handoff-dt)
    const running = !paused && handoff===0
    if(running) time.value+=dt
    if(active===-1 && running) angle+=direction*speed*dt*T.MathUtils.smoothstep(time.value,0,1.4)
    hoverTarget=active!==-1 || (tracking && onGlass()) ? 1 : 0
    const blend=1-Math.exp(-dt*9)
    hover.value+=(hoverTarget-hover.value)*blend
    pointer.lerp(aim,blend)
    body.rotation.set(-T.MathUtils.clamp(pointer.y,-3,3)*hover.value*.009,T.MathUtils.clamp(pointer.x,-3,3)*hover.value*.009,angle)
    if(running || active!==-1) accumulator+=dt
    while(accumulator>=1/60){step(angle,1/60);accumulator-=1/60}
    spheres.material.uniforms.up.value.set(Math.sin(angle),Math.cos(angle))
    for(let i=0;i<count;i++) spheres.setMatrixAt(i,matrix.makeTranslation(positions[3*i],positions[3*i+1],positions[3*i+2]))
    spheres.instanceMatrix.needsUpdate=true
    renderer.setRenderTarget(target)
    renderer.render(inner,innerCamera)
    renderer.setRenderTarget(null)
    renderer.render(scene,camera)
    if(canvas.style.opacity!=='1') canvas.style.opacity='1'
    frame=requestAnimationFrame(draw)
  }
  function playback(){
    cancelAnimationFrame(frame)
    last=0
    if(visible && !document.hidden && !renderer.getContext().isContextLost()) frame=requestAnimationFrame(draw)
  }
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting; playback()})
  const resize=new ResizeObserver(()=>{
    const density=Math.min(2,devicePixelRatio)
    const w=Math.min(1920,Math.round(Math.max(canvas.clientWidth,canvas.clientHeight*width/height)*density))
    if(w>0) renderer.setSize(w,Math.round(w*height/width),false)
  })
  resize.observe(canvas)
  observer.observe(canvas)
  document.addEventListener('visibilitychange',playback,options)
  canvas.addEventListener('webglcontextlost',()=>{canvas.style.opacity='0';canvas.tabIndex=-1;playback()},options)
  canvas.addEventListener('webglcontextrestored',()=>{canvas.tabIndex=0;playback()},options)
  signal.addEventListener('abort',()=>{
    cancelAnimationFrame(frame)
    observer.disconnect()
    resize.disconnect()
    for(const mesh of [background,body,spheres]){mesh.geometry.dispose();mesh.material.dispose()}
    spheres.dispose()
    for(const texture of [garden,breeze,shell,target]) texture.dispose()
    renderer.dispose()
  },{once:true})
}
