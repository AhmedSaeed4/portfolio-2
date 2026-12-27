import * as T from "three"
import { iceNoise } from "./axisWeather"

// The ice grows from the glass axle. Sample the texture in garden space
// so its crystals stay on the scenery throughout the camera pullback.
export const freezeGarden = `
  ${iceNoise}
  vec4 freeze(vec4 leaves, vec2 p, float travel, float charge) {
    if(travel<=0. && charge<=0.)return leaves;
    float luma=dot(leaves.rgb,vec3(.23,.69,.08));
    vec3 cold=vec3(.10,.155,.215)+luma*vec3(.62,.68,.74);
    vec3 base=mix(leaves.rgb,cold,clamp(.28*charge+travel*2.4,0.,1.));
    if(travel<=0.)return vec4(base,1.);
    mat2 twist=mat2(.8,.6,-.6,.8);
    float cloud=grain(p*.52);
    float detail=grain(twist*p*1.46+cloud*.87);
    float mist=.63*cloud+.37*detail;
    // Compensate for the retreating lens. Carry the leading edge past
    // the wide garden's corners before retiring the garden pass.
    float radius=length(p*vec2(.86,1.14))*(1.-.62*travel);
    float front=radius+3.6*(mist-.5)+.6*(detail-.5)-(travel*38.-2.);
    float veil=1.-smoothstep(.5,6.8,abs(front));
    float scatter=veil*smoothstep(.01,.14,travel);
    vec3 vapour=mix(vec3(.54,.65,.76),vec3(.87,.93,.99),mist);
    base=mix(base,vapour,scatter*(.48+.44*detail));
    if(scatter>.01){
      vec2 streak=twist*p*vec2(12.,5.4)+vec2(1.,2.)*(cloud+detail);
      float needles=abs(grain(streak)-.5);
      float flakes=grain(p*52.);
      float rime=smoothstep(.33,.64,needles+.21*flakes);
      base+=vec3(.125,.16,.19)*scatter*(rime+flakes*.19);
    }
    float cover=smoothstep(-4.,2.,front);
    return vec4(base,mix(1.,cover,smoothstep(.02,.17,travel)));
  }
`

// Snow leaves all four rotating tips. Capture the angle once per emission
// instead of rotating airborne flakes along with the sculpture.
export function createIceSpray(mobile:boolean) {
  const count=mobile?360:880
  const seeds=new Float32Array(count*3)
  for(let i=0;i<seeds.length;i++)seeds[i]=Math.random()
  const geometry=new T.BufferGeometry()
  const releases=new T.BufferAttribute(new Float32Array(count*2),2).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute("release",releases)
  geometry.setAttribute("position",new T.BufferAttribute(seeds,3))
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{age:{value:0},pixels:{value:1}},
    vertexShader:`
      uniform float age,pixels;
      attribute vec2 release;
      varying float opacity;
      void main(){
        float delay=float(gl_VertexID)*1.14/${count}.;
        float t=max(0.,age-delay);
        float arm=mod(float(gl_VertexID),4.)*1.5707963;
        float a=arm+release.x+position.x*.6-.3;
        vec2 radial=vec2(cos(a),sin(a));
        vec2 tangent=vec2(-radial.y,radial.x)*release.y;
        vec3 p=vec3(radial*(2.92+.17*position.z),position.z*2.-1.);
        float push=1.-exp(-t*1.7);
        p.xy+=push*(radial*(1.1+position.y*4.)+tangent*(1.4+position.z*3.));
        p.z+=push*(position.z-.4)*10.;
        p.y-=1.9*t*t;
        p.x-=1.4*t*t;
        float size=fract(position.y*183.);
        float focus=smoothstep(2.5,6.,p.z);
        gl_PointSize=clamp(pixels*(.018+.055*size*size+focus*.11),1.5,14.);
        opacity=smoothstep(0.,.08,t)*(1.-smoothstep(.42,1.46,t))
            *(.42+.50*size)*(1.-.64*focus);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      varying float opacity;
      void main(){
        float r=length(gl_PointCoord-.5)*2.;
        gl_FragColor=vec4(.91,.967,1.,opacity*(1.-smoothstep(.08,1.,r)));
      }
    `
  })
  const spray=new T.Points(geometry,material)
  spray.frustumCulled=false
  spray.renderOrder=1
  let emitted=0
  function emit(age:number,angle:number,spin:number,pixels:number){
    const end=Math.min(count,Math.ceil(age*count/1.14))
    if(end>emitted){
      for(let i=emitted;i<end;i++) releases.setXY(i,angle,spin)
      releases.needsUpdate=true
      emitted=end
    }
    material.uniforms.age.value=age
    material.uniforms.pixels.value=pixels
  }
  return {spray,emit}
}
