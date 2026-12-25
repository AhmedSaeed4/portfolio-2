import { createJourney } from "./axisJourney"
import * as T from "three"

import cottage from "../public/axis/flight/cottage.json"
import lodge from "../public/axis/flight/lodge.json"

export type House = "cottage" | "lodge"
type Pose = [number,number,number,number,number,number,number,number]
const overscan = .86
// Blender XYZ coordinates, pitch, yaw, focal length / sensor width, lens shifts.
// Use the same shifted frustum as Blender, including the off-axis sunset.
function poseCamera(cam:T.PerspectiveCamera, pose:Pose, w:number, h:number, x=0, y=0) {
  const [px,py,pz,pitch,yaw,f,sx,sy]=pose
  cam.position.set(px,py,pz)
  cam.rotation.set(pitch,0,yaw,"ZXY")
  const n=cam.near
  cam.projectionMatrix.makePerspective(
    (sx+x-w/2)*n/f,(sx+x+w/2)*n/f,(sy+y+h/2)*n/f,(sy+y-h/2)*n/f,n,cam.far
  )
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
}

// The Blender camera tracks share their first key. Only the opening gate
// needs conversion from the full sensor to the overscanned path.
function track(keys:number[][]) {
  const first=keys[0].slice()
  for(const k of [5,6,7]) first[k]*=overscan
  return [first,...keys.slice(1)]
}
const paths={ cottage:track(cottage), lodge:track(lodge) }

// Sample the original stills and the Cycles frames through the same lens
// crop as the live geometry. All three sources are already display-referred.
function createBackdrop(lights:T.Vector2) {
  const material=new T.ShaderMaterial({
    depthWrite:false, depthTest:false,
    uniforms:{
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
      void main(){
        // On very tall phones reserve the extra height for sky and ground.
        // Keep the middle of the gate, including the glass and hits, linear.
        vec2 sampleUV=tex;
        if(extend>0.) {
          float d=abs(tex.y-.5);
          float edge=.5-extend;
          if(d>edge) sampleUV.y=.5+sign(tex.y-.5)*(edge+extend*(1.-exp(-(d-edge)/extend)));
        }
        vec3 base=texture2D(image,sampleUV).rgb;
        if(valley && (lights.x>0. || lights.y>0.)) {
          vec2 p=vec2(tex.x,1.-tex.y)*vec2(3024.,2217.);
          base+=lights.x*(pane(p,vec2(1259.,1184.),vec2(2.,4.))
                        +pane(p,vec2(1287.,1186.),vec2(2.,4.))
                        +pane(p,vec2(1339.,1180.),vec2(2.,4.))
                        +pane(p,vec2(1349.,1185.),vec2(2.,4.)));
          base+=lights.y*(pane(p,vec2(1842.,1245.),vec2(2.5,4.5))
                        +pane(p,vec2(1862.,1244.),vec2(1.7,3.))
                        +pane(p,vec2(1880.,1246.),vec2(2.5,4.5))
                        +pane(p,vec2(1925.,1220.),vec2(1.5,3.)));
        }
        gl_FragColor=vec4(base,1.);
      }`
  })
  const screen=new T.Mesh(new T.PlaneGeometry(2,2),material)
  screen.frustumCulled=false
  screen.renderOrder=-10
  return screen
}

export function createFlight(stage:HTMLElement,lights:T.Vector2) {
  const camera=new T.PerspectiveCamera(50,1,.12,1800)
  const scene=new T.Scene()
  const screen=createBackdrop(lights)
  scene.add(screen)
  const pose=Array(8).fill(0) as Pose
  let house:House|undefined
  let journey:ReturnType<typeof createJourney>|undefined
  function clear() {
    journey?.dispose()
    journey=undefined
    house=undefined
    stage.removeAttribute("data-loading")
  }
  function visit(name:House,done:(failed:boolean)=>void) {
    house=name
    journey=createJourney(name,failed=>{
      clear()
      done(failed)
    })
  }

  function update(valley:T.Texture, startWidth:number, startX:number,startY:number,
                  aspect:number, alignX:number,alignY:number) {
    const clock=journey?.clock ?? 0
    stage.toggleAttribute("data-loading",!!journey?.loading)
    const movie=journey?.texture
    const path=paths[house??"cottage"]
    // Build speed early, carry it through the crossing and brake on approach.
    const p=T.MathUtils.smoothstep(clock,0,1)
    const side=house==="cottage" ? 1 : -1
    const step=p*(path.length-1)
    const i=Math.min(path.length-2,Math.floor(step)), t=step-i
    for(let k=0;k<8;k++){
      const a=path[i][k], b=path[i+1][k]
      const da=i ? (b-path[i-1][k])*.5 : b-a
      const db=i+2<path.length ? (path[i+2][k]-a)*.5 : b-a
      pose[k]=a+(b-a)*t*t*(3-2*t)+t*(1-t)*((1-t)*da-t*db)
    }
    const canvasAspect=1920/880
    const fx=Math.min(1,aspect/canvasAspect), fy=Math.min(1,canvasAspect/aspect)
    const settle=T.MathUtils.smoothstep(p,0,.34)
    const endWidth=overscan*Math.min(aspect*9/16,1)
    // Preserve the opening view on portrait displays and keep the entire
    // visible crop inside the narrower film gate during the journey.
    const arc=Math.sin(Math.PI*p)**2
    const gate=overscan*(1-.155*arc)
    const w=T.MathUtils.lerp(startWidth,endWidth/(overscan*fx),settle)*gate
    const h=w/canvasAspect
    // Offset the lens for CSS cover cropping, especially on portrait screens.
    // Frame the selected roof on approach, then settle over the front door.
    const entrance=T.MathUtils.smoothstep(p,.55,1)
    const centre=house==="cottage" ? T.MathUtils.lerp(-.17,-.076,entrance)
                                   : T.MathUtils.lerp(.14,.04,entrance)
    const focus=centre*overscan*(1-endWidth/overscan)
    const startCentre=startX+(alignX-.5)*(1-fx)*startWidth
    const x=T.MathUtils.lerp(startCentre*overscan,focus,settle)-(alignX-.5)*(1-fx)*w
    const y=T.MathUtils.lerp(startY*overscan,(alignY-.5)*(1-fy)*h,settle)
    // Sweep around the post, dip towards the creek, then bank out around
    // the willows. The lateral offsets taper to zero at both saved cameras.
    const bend=arc*Math.sin(3*Math.PI*p)
    const dodge=side*1.65*bend
    pose[1]+=dodge
    pose[2]-=arc*(.55+.65*Math.sin(4*Math.PI*p))
    const distance=Math.max(10,pose[0]+(side===1 ? 141 : 116))
    pose[6]-=pose[5]*dodge/distance*.8+side*.048*bend
    pose[7]-=.022*arc*(1+.5*Math.sin(4*Math.PI*p))
    poseCamera(camera,pose,w,h,x,y)
    camera.rotateZ(side*.058*arc*Math.cos(3*Math.PI*p))
    camera.updateMatrixWorld()
    const gateHeight=gate*(movie ? 9/16 : 2217/3024)
    const {uniforms}=screen.material
    uniforms.image.value=movie ?? valley
    uniforms.valley.value=!movie
    uniforms.extend.value=T.MathUtils.clamp(h*fy/gateHeight-1,0,.16)
    uniforms.crop.value.set(w/gate,h/gateHeight,x/gate,y/gateHeight)
    return distance
  }
  function dispose() {
    clear()
    screen.geometry.dispose()
    screen.material.dispose()
  }
  return {
    camera,scene,visit,update,dispose,
    back:()=>journey?.back(),
    setVisible:(visible:boolean)=>journey?.setVisible(visible),
    get active(){return !!house}
  }
}
