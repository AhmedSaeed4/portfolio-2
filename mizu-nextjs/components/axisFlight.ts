import { arrival, createJourney } from "./axisJourney"
import { createLensSnow } from "./axisLensSnow"
import type { WinterAudio } from "./axisAudio"
import { createHouseControls, eyeTravel } from "./axisHouses"
import { houseShader } from "./axisHouseShader"
import { valleyScan } from "./axisFocusShader"
import { createScanGrid } from "./axisFocusGrid"
import type { createFocus } from "./axisFocus"
import * as T from "three"

import cottage from "../public/axis/flight/cottage.json"
import lodge from "../public/axis/flight/lodge.json"

export type House = "cottage" | "lodge"
const paths = { cottage, lodge }
// One sample per rendered frame, including the bank, lens shifts and easing.
// Blender stores quaternions as WXYZ and Three.js expects XYZW.
// Use the same shifted frustum as Blender, including the off-axis sunset.
function poseCamera(cam:T.PerspectiveCamera, pose:number[], w:number, h:number, x=0, y=0) {
  const [px,py,pz,qw,qx,qy,qz,f,sx,sy]=pose
  cam.position.set(px,py,pz)
  cam.quaternion.set(qx,qy,qz,qw).normalize()
  const n=cam.near
  cam.projectionMatrix.makePerspective(
    (sx+x-w/2)*n/f,(sx+x+w/2)*n/f,(sy+y+h/2)*n/f,(sy+y-h/2)*n/f,n,cam.far
  )
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
}

// The overlook and the film share the same lens crop as the live geometry.
function createBackdrop(lights:T.Vector2, rooms:ReturnType<typeof createHouseControls>, focus:ReturnType<typeof createFocus>,scanEye:T.Vector2) {
  const material=new T.ShaderMaterial({
    depthWrite:false, depthTest:false,
    uniforms:{
      ...rooms.uniforms,
      scan:focus.scan, chosen:focus.selected, entryKick:focus.kick, exitPull:focus.recoil,
      scanEye:{value:scanEye},beyond:{value:null as T.Texture|null},hasBeyond:{value:false},
      terrain:{value:null as T.Texture|null}, hasTerrain:{value:false},
      normals:{value:null as T.Texture|null}, hasNormals:{value:false},
      valleyLighting:{value:null as T.Texture|null},
      image:{value:null as T.Texture|null},
      crop:{value:new T.Vector4()},
      lights:{value:lights}, valley:{value:true}, extend:{value:0}
    },
    vertexShader:`
      varying vec2 tex;
      uniform vec4 crop;
      void main(){
        tex=.5+crop.zw+(uv-.5)*crop.xy;
        gl_Position=vec4(position.xy,1.,1.);
      }`,
    fragmentShader:`
      varying vec2 tex;
      uniform sampler2D image;
      uniform vec2 lights;
      uniform bool valley;
      uniform float extend;
      vec3 pane(vec2 p,vec2 position,vec2 halfSize) {
        vec2 d=p-position;
        vec2 aa=max(vec2(.65),.65*fwidth(p));
        vec2 glass=1.-smoothstep(-aa,aa,abs(d)-halfSize);
        float r=dot(d,d);
        return vec3(.38,.205,.047)*glass.x*glass.y
          +vec3(1.,.54,.16)*(.23*exp(-r/58.)+.066*exp(-r/350.));
      }
      ${houseShader}
      ${valleyScan}
      void main(){
        // On very tall phones reserve the extra height for sky and ground.
        // Keep the middle of the gate, including the glass and hits, linear.
        vec2 sampleUV=tex;
        if(extend>0.) {
          float d=abs(tex.y-.5);
          float edge=.5-extend;
          if(d>edge) sampleUV.y=.5+sign(tex.y-.5)*(edge+extend*(1.-exp(-(d-edge)/extend)));
        }
        // Keep one sampling path even when the pointer crosses the lens centre.
        if(valley && scan>0. && hasTerrain && hasBeyond){
          gl_FragColor=vec4(movingOverlook(sampleUV),1.);
          return;
        }
        vec3 color=visitColor(sampleUV);
        if(valley && scan>0.) {
          color=scanValley(rackFocus(color,sampleUV),sampleUV,rangeAt(sampleUV),false);
        }
        gl_FragColor=vec4(color,1.);
      }`
  })
  const screen=new T.Mesh(new T.PlaneGeometry(2,2),material)
  screen.frustumCulled=false
  screen.renderOrder=-10
  return screen
}

export function createFlight(stage:HTMLElement,lights:T.Vector2,audio:WinterAudio,renderer:T.WebGLRenderer,
  focus:ReturnType<typeof createFocus>,scanEye:T.Vector2) {
  const camera=new T.PerspectiveCamera(50,1,.12,1800)
  const scene=new T.Scene()
  const rooms=createHouseControls(stage,paths,audio,renderer)
  const screen=createBackdrop(lights,rooms,focus,scanEye)
  const {terrain,hasTerrain,extend}=screen.material.uniforms
  const scanProjection={scan:focus.scan,terrain,hasTerrain,extend,scanEye:{value:scanEye}}
  const grid=createScanGrid(scanProjection)
  grid.group.visible=false
  scene.add(grid.group)
  const lens=createLensSnow()
  scene.add(screen,lens.mesh)
  let house:House|undefined
  let journey:ReturnType<typeof createJourney>|undefined
  function clear() {
    rooms.reset()
    lens.reset()
    journey?.dispose()
    journey=undefined
    house=undefined
    stage.removeAttribute("data-loading")
  }
  function visit(name:House,done:(failed:boolean)=>void) {
    house=name
    lens.prepare()
    journey=createJourney(name,failed=>{
      clear()
      done(failed)
    })
    rooms.visit(name,()=>{ clear(); done(true) })
  }

  function update(valley:T.Texture, startWidth:number, startX:number,startY:number,
                  aspect:number, alignX:number,alignY:number,dt:number) {
    const clock=journey?.clock ?? 0
    stage.toggleAttribute("data-loading",!!journey?.loading)
    const movie=journey?.texture
    const path=paths[house??"cottage"]
    const index=Math.round(clock*arrival)
    audio.flight(path,index,!!journey?.approaching,house==="cottage")
    const pose=path[index]
    // Only the responsive crop is eased here. Flight motion is baked in Blender.
    const p=T.MathUtils.smoothstep(clock,0,1)
    const canvasAspect=1920/880
    const fx=Math.min(1,aspect/canvasAspect), fy=Math.min(1,canvasAspect/aspect)
    lens.update(clock,!!journey?.approaching,dt,aspect,fx,fy,alignX,alignY)
    const settle=T.MathUtils.smootherstep(p,0,.34)
    const endWidth=Math.min(aspect*9/16,1)
    // Preserve the opening view on portrait displays and keep the entire
    // visible crop inside the narrower film gate during the journey.
    const w=T.MathUtils.lerp(startWidth,endWidth/fx,settle)
    const h=w/canvasAspect
    // Offset the lens for CSS cover cropping, especially on portrait screens.
    // Frame the selected roof on approach, then settle over the front door.
    const entrance=T.MathUtils.smootherstep(p,.55,1)
    const centre=house==="cottage" ? T.MathUtils.lerp(-.17,-.076,entrance)
                                   : T.MathUtils.lerp(.14,.04,entrance)
    const central=centre*(1-endWidth)
    const framing=central+rooms.update(index,!!journey?.arrived,dt,endWidth,central)
    const startCentre=startX+(alignX-.5)*(1-fx)*startWidth
    const x=T.MathUtils.lerp(startCentre,framing,settle)-(alignX-.5)*(1-fx)*w
    const y=T.MathUtils.lerp(startY,(alignY-.5)*(1-fy)*h,settle)
    const distance=Math.max(10,pose[0]+(house==="lodge" ? 116 : 141))
    // Use a parallel camera slide. All surfaces, including the projected
    // terrain and the glass mount, share the same inverse-depth falloff.
    poseCamera(camera,pose,w,h,x,y)
    const eye=rooms.uniforms.moveEye.value
    // The eye offset follows the actual return frame. The four-frame
    // lighting handoff must never reset the live smoke and snow camera.
    const movement=(house==="lodge"?7.2:10.8)/(pose[7]*2560)
    camera.translateX(eye.x*eyeTravel.x*movement+scanEye.x)
    camera.translateY(-eye.y*eyeTravel.y*movement+scanEye.y)
    camera.updateMatrixWorld()
    const gateHeight=movie ? 9/16 : 2217/3024
    const {uniforms}=screen.material
    uniforms.image.value=movie ?? valley
    uniforms.valley.value=!movie
    grid.group.visible=!movie && uniforms.scan.value>0
    uniforms.extend.value=T.MathUtils.clamp(h*fy/gateHeight-1,0,.16)
    uniforms.crop.value.set(w,h/gateHeight,x,y/gateHeight)
    rooms.place(uniforms.crop.value,fx,fy,alignX,alignY)
    return distance
  }
  function dispose() {
    clear()
    rooms.dispose()
    grid.dispose()
    lens.dispose()
    screen.material.uniforms.valleyLighting.value?.dispose()
    screen.material.uniforms.terrain.value?.dispose()
    screen.material.uniforms.beyond.value?.dispose()
    screen.material.uniforms.normals.value?.dispose()
    screen.geometry.dispose()
    screen.material.dispose()
  }
  return {
    camera,scene,visit,update,dispose,scanProjection,
    get hasLayers(){return hasTerrain.value && screen.material.uniforms.hasBeyond.value},
    setBeyond(map:T.Texture){
      screen.material.uniforms.beyond.value=map
      screen.material.uniforms.hasBeyond.value=true
    },
    setValleyLighting(map:T.Texture){screen.material.uniforms.valleyLighting.value=map},
    setNormals(map:T.Texture){
      screen.material.uniforms.normals.value=map
      screen.material.uniforms.hasNormals.value=true
    },
    setTerrain(map:T.Texture){
      map.minFilter=map.magFilter=T.LinearFilter
      map.generateMipmaps=false
      screen.material.uniforms.terrain.value=map
      screen.material.uniforms.hasTerrain.value=true
    },
    back:()=>rooms.leave(()=>journey?.back()),
    setVisible:(visible:boolean)=>journey?.setVisible(visible),
    get active(){return !!house}
  }
}
