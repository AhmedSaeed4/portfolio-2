import * as T from "three"
import { scanFront, scanOcclusion, type ScanProjection } from "./axisFocusShader"

const fieldCount=28500
const fineCount=18000
const farLimit=54

// World-space snow recycles outside the frustum. The camera overtakes the
// flakes during a flight, with the far limit tracking the approaching facade.
export function createSnow(time:T.IUniform<number>, winter:T.IUniform<number>, projection:ScanProjection) {
  const count=fieldCount + fineCount
  const positions=new Float32Array(count*3)
  for(let i=0;i<positions.length;i++) positions[i]=Math.random()
  const geometry=new T.BufferGeometry()
  geometry.setAttribute("position",new T.BufferAttribute(positions,3))
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms:{time,winter,...projection,range:{value:54},pixels:{value:1}},
    vertexShader:`
      uniform float time,pixels,range,scan;
      ${scanOcclusion}
      ${scanFront}
      varying float flash;
      varying vec2 streak;
      varying float opacity, softness, radius, rotation, shape;
      void main() {
        vec2 seed=fract(position.xy*vec2(247.3,153.62));
        float wave=seed.y*6.283+time*(.75+seed.x);
        // Use a second, finer field near the cabins. Both fields stay in
        // world space as the camera advances, so the flakes don't stretch.
        float approach=1.-smoothstep(10.,${farLimit}.,range);
        bool fine=gl_VertexID>=${fieldCount};
        vec3 span=vec3(58.,66.,38.)*(fine ? .36 : 1.);
        vec3 drift=vec3(.14*time,.22*time+.28*sin(wave),-time*(.28+.53*seed.x)+.08*cos(wave));
        // Keep the recycling volume fixed during a scan. The view matrix
        // still projects every suspended flake at its own world depth.
        vec3 origin=cameraPosition-vec3(0.,scanEye)-span*vec3(.966,.591,.5);
        vec3 p=origin+mod(position*span+drift-origin,span);
        vec4 mv=viewMatrix*vec4(p,1.);
        // Retain parallax as the snow comes to rest. The short movement
        // across the frozen flakes is strongest just in front of the lens.
        mv.xyz+=scanTravel(scan);
        gl_Position=projectionMatrix*mv;
        float d=max(1.,-mv.z);
        flash=scan>0. ? scanBand(scan-max(.11,sweepTime(mv.xyz)),.062) : 0.;
        float limit=min(fine ? 18. : ${farLimit}.,range);
        if(d<=1. || d>=limit){
          // Both depth fades are exactly transparent beyond these bounds.
          gl_Position=vec4(2.,2.,2.,1.);
          gl_PointSize=1.;
          return;
        }
        float density=.5*pixels*projectionMatrix[0][0]/d;
        float nearLens=1.-smoothstep(2.,10.,d);
        vec2 motion=vec2(.2+.22*cos(wave),.3+.52*seed.x)*.012*density;
        float diameter=(.005+.014*seed.y)*density*(fine ? .5 : 1.);
        float held=smoothstep(.12,.66,scan);
        float focus=max(1.24+held*(.42+.34*seed.y),diameter)+pixels*.009*nearLens;
        gl_PointSize=min(42.,ceil(1.55*focus+length(motion)));
        streak=motion/gl_PointSize*(1.-smoothstep(0.,.23,scan));
        radius=focus/gl_PointSize;
        rotation=time*(seed.y*3.-1.5)+seed.x*41.;
        shape=seed.y;
        softness=nearLens+.25*smoothstep(20.,50.,d);
        opacity=(.37+.46*seed.x)*(1.-.81*nearLens)*clamp(diameter,.24,1.);
        opacity*=fine ? approach : 1.-.65*approach;
        opacity*=smoothstep(1.,3.,d)*(1.-smoothstep(.8*limit,limit,d));
        if(held>0.){
          float visible=scanVisibility(mv.xyz);
          opacity*=mix(1.,visible*(1.18+.26*nearLens),held);
        }
      }`,
    fragmentShader: `
      uniform float winter,scan;
      varying float flash;
      varying vec2 streak;
      varying float opacity, softness, radius, rotation, shape;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float t = clamp(dot(p,streak)/max(.0001,dot(streak,streak)), -1., 1.);
        vec2 q = (p - streak*t) / radius;
        float c = cos(rotation), s = sin(rotation);
        q = mat2(c,-s,s,c) * q;
        q.x *= 1. + (.18 + .64 * shape) * (1. - softness);
        float r = length(q) + .13 * (1. - softness) * sin(4. * q.x + 2. * q.y) * cos(5. * q.y);
        float coverage = 1. - smoothstep(.28 - .26 * softness,1.,r);
        vec3 tint=mix(vec3(.89,.936,1.),vec3(.91),smoothstep(0.,.32,scan));
        gl_FragColor = vec4(tint+flash*.3,coverage * opacity * winter * (1. - .24 * t*t)*(1.+1.7*flash));
      }`,
  })
  const snow = new T.Points(geometry, material)
  snow.frustumCulled = false
  // Fine flakes have zero opacity until the camera reaches the houses.
  snow.onBeforeRender=()=>{
    geometry.setDrawRange(0,material.uniforms.range.value>=farLimit?fieldCount:count)
  }
  return snow
}
