import type { IUniform, Texture, Vector2 } from "three"

export type ScanProjection = {
  scan:IUniform<number>, terrain:IUniform<Texture|null>, hasTerrain:IUniform<boolean>,
  extend:IUniform<number>, scanEye:IUniform<Vector2>
}

// Share one time-of-arrival curve across the Blender Z pass and live geometry.
// Allocate more of the pulse to the first 30–60 m, where the rail and trees sit.
export const scanFront = `
  // Entry dolly through the foreground flakes while the lens pulls back.
  vec3 scanTravel(float phase){
    return vec3(.38,-.15,-1.22)*smoothstep(.035,.76,phase);
  }
  float arrivalTime(float metres){
    float nearField=.10+(metres-23.)*.0147;
    float farField=.49+.135*log2(max(metres,1.)/50.);
    return mix(nearField,farField,smoothstep(40.,57.,metres));
  }
  float sweepTime(vec3 viewPoint) {
    return arrivalTime(length(viewPoint)+.12*viewPoint.x+.06*viewPoint.y);
  }
  float scanBand(float age,float width){
    return smoothstep(-.65,-.48,age/width)*(1.-smoothstep(.38,.64,age/width));
  }
`

// The two Cycles passes share a 3024 x 2217 gate split at 64 m. R is the
// original Z code, GB are foreground disparity and coverage, A is the
// disparity of the valley behind it. Only the Z code needs nearest sampling.
export const scanDepth = `
  uniform sampler2D terrain;
  uniform bool hasTerrain;
  uniform vec2 scanEye;
  const vec2 scanGate=vec2(3024.,2217.);
  const vec2 focal=1.66183567*vec2(1.,3024./2217.);
  float rangeAt(vec2 uv){
    if(hasTerrain){
      ivec2 at=ivec2(clamp(uv*scanGate,vec2(0.),scanGate-1.));
      float code=texelFetch(terrain,at,0).r*255.;
      return code>254.5?1024.:25.+min(code,140.)*.25+max(code-140.,0.)*3.125;
    }
    return mix(43.,mix(35.,420.,pow(clamp((uv.y-.22)*3.7,0.,1.),2.)),
      smoothstep(.19,.31,min(uv.x,1.-uv.x)));
  }
  // Trace the same off-centre ray through both layers. One refinement
  // resolves slopes without smearing a distant tree across a near rail.
  vec4 scanLayers(vec2 uv){
    if(all(equal(scanEye,vec2(0.))))return vec4(uv,uv);
    vec2 shift=scanEye*focal;
    vec2 estimate=textureLod(terrain,uv,0.).ga/vec2(25.,64.);
    vec2 front=uv+shift*estimate.x;
    vec2 back=uv+shift*estimate.y;
    float nearD=textureLod(terrain,front,0.).g/25.;
    float farD=textureLod(terrain,back,0.).a/64.;
    return vec4(uv+shift*nearD,uv+shift*farD);
  }
`

// The snow and the grid use the same lens and foreground silhouettes.
// Read only the foreground layer for flakes (their far plane is at 54 m).
export const scanOcclusion = `
  uniform float extend;
  ${scanDepth}
  float scanVisibility(vec3 eye){
    float z=-eye.z;
    if(z<=25.)return 1.;
    vec2 uv=vec2(.5)+(vec2(.24541061,.0571981)+eye.xy/z*1.66183567)*vec2(1.,3024./2217.);
    if(extend>0.){
      float edge=.5-extend;
      float d=abs(uv.y-.5);
      if(d>edge)uv.y=.5+sign(uv.y-.5)*(edge+extend*(1.-exp(-(d-edge)/extend)));
    }
    if(!hasTerrain)return step(z,rangeAt(uv));
    vec4 layers=scanLayers(uv);
    vec4 f=textureLod(terrain,layers.xy,0.);
    if(z>64. && z*textureLod(terrain,layers.zw,0.).a>64.)return 0.;
    return 1.-f.b*smoothstep(24.87,25.13,z*f.g);
  }
`

export const valleyScan = `
  uniform float scan, chosen, entryKick, exitPull;
  uniform sampler2D normals;
  uniform sampler2D beyond;
  uniform bool hasNormals, hasBeyond;
  ${scanDepth}
  ${scanFront}

  // A fast exposure and focus change precedes the moving front.
  vec3 rackFocus(vec3 base,vec2 uv){
    float kick=entryKick+.44*exitPull;
    if(kick<=0.)return base;
    vec2 axis=(uv-vec2(.5,.53))*vec2(1.,.734);
    float strength=kick*smoothstep(.025,.36,length(axis));
    vec2 v=axis*vec2(.082,.112)*kick;
    vec3 sum=vec3(0.);
    for(int i=0;i<9;i++){
      float t=float(i)/8.-.5;
      vec3 c=texture2D(image,uv+t*v).rgb;
      sum+=c*vec3(1.+.7*t,1.,1.-.7*t);
    }
    return mix(base,sum/9.,strength*.96)*(1.-entryKick*.27);
  }

  vec3 scanValley(vec3 base,vec2 uv,float depth,bool hidden) {
    vec2 p=sensor(uv)*vec2(3024.,2217.);
    vec3 ray=vec3(uv.x-.5-.24541061,(uv.y-.5)*(2217./3024.)-.0571981,-1.66183567);
    vec3 hit=ray*(depth/1.66183567);
    float sky=smoothstep(520.,750.,depth);
    float at=mix(sweepTime(hit),.797,sky);
    float age=scan-at;
    float width=mix(.054,.044,smoothstep(50.,230.,depth));
    float pulse=scanBand(age,width)*(1.-sky);
    float wake=mix(smoothstep(-.015,.031,age),smoothstep(-.21,.18,age),sky);
    float start=smoothstep(0.,.16,scan);
    float distanceFade=1.-smoothstep(145.,450.,depth);
    float halo=exp(-abs(age)*22.)*(1.-sky);
    float lum=dot(base,vec3(.23,.68,.09));
    float local=dot(hidden ? textureLod(beyond,uv,3.5).rgb : textureLod(image,uv,3.5).rgb,vec3(.23,.68,.09));
    float grain=lum-local;
    float textureEdge=min(.14,abs(dFdx(lum))+abs(dFdy(lum)));
    vec2 offset=(p-vec2(1525.,984.))/vec2(1340.,855.);
    float falloff=exp(-1.35*dot(offset,offset));
    vec3 n=hasNormals && !hidden ? textureLod(normals,uv,1.).rgb*2.-1. : vec3(.25,.13,.91);
    n=normalize(n+vec3(.0001));
    vec3 toEye=normalize(vec3(-ray.z,-ray.x,-ray.y));
    vec3 reflected=reflect(-toEye,n);
    float spec=pow(max(0.,dot(reflected,normalize(vec3(-.81,.02,.60)))),32.);
    float rim=pow(max(0.,1.-abs(dot(toEye,n))),2.);
    float snow=smoothstep(.08,.65,n.z)*smoothstep(.22,.42,lum);
    float detail=(.088*rim+.096*spec+.015*max(n.z,0.))*distanceFade;
    // Keep middle greys low, with silver in the snow and specular reflections.
    float luminance=pow(max(0.,lum-.105),1.65)*.78;
    luminance+=grain*.62+textureEdge*.22;
    luminance*=.18+falloff;
    luminance+=detail*(.35+.65*snow)*(.46+.54*falloff)*(1.-.83*smoothstep(67.,150.,depth));
    luminance*=mix(1.,.41,sky);
    float sun=length((p-vec2(1525.,984.))/vec2(215.,135.));
    luminance+=.15*exp(-sun*sun)*sky;
    luminance+=smoothstep(.57,.94,base.r)*sky*.56;
    vec3 night=vec3(.003)+vec3(.97,.982,1.035)*max(0.,luminance);
    // Isolate the actual geometry at each cabin's distance, including any
    // occluding branches. Only keep amber from windows which still have power.
    bool left=p.x<1512.;
    vec2 q=p-(left ? vec2(1299.,1164.) : vec2(1886.,1231.));
    float plane=left?183.:157.;
    float facade=1.-smoothstep(2.05,4.25,abs(depth-plane));
    facade*=1.-smoothstep(.88,1.,max(abs(q.x)/77.,abs(q.y+4.)/46.));
    facade*=1.-smoothstep(30.,37.,q.y);
    if(!hasTerrain)facade=0.;
    float picked=1.-step(.4,abs(chosen-(left?0.:1.)));
    float highlight=pow(smoothstep(.19,.45,lum),1.6);
    vec3 structure=vec3(.035+max(0.,lum-.20)*.72+highlight*(.22+.29*picked)+textureEdge*1.15);
    float warm=smoothstep(.012,.19,base.r-base.b);
    structure=mix(structure,base*vec3(1.48,1.31,1.1),warm);
    night=mix(night,structure,facade);
    // The far side stays in its original light until the scan reaches it.
    vec3 result=mix(base*(1.-.26*start),night,wake);
    // Reflect the narrow band on the geometry. Exclude open sky and
    // attenuate the scattering through the distant trees.
    float response=clamp((lum-.055)*1.65+grain*.7+textureEdge*.96,.02,.94);
    float gain=mix(.16,1.,distanceFade)*(1.-sky);
    float light=.46+.35*max(n.z,0.)+.21*spec+.22*rim;
    vec3 reflection=vec3(.95,.983,1.)*(.026+light*response*1.23+detail*.27);
    result=mix(result,reflection,pulse*gain*.95);
    result+=vec3(.95,.99,1.)*response*gain*(.132*halo+.14*scanBand(age+.019,width*.16));
    return result;
  }

  vec3 movingOverlook(vec2 uv){
    vec4 layers=scanLayers(uv);
    vec2 front=layers.xy, back=layers.zw;
    vec4 nearData=textureLod(terrain,front,0.);
    float a=nearData.b;
    // Both passes use the undistorted lens footprint. The depth jump at a
    // branch must never select a blurrier mip than the neighbouring sky.
    vec2 dx=dFdx(uv), dy=dFdy(uv);
    vec3 color=textureGrad(image,front,dx,dy).rgb;
    if(a<1. && any(notEqual(front,back))){
      // The original image already contains antialiased branches. Replace
      // only the light passing through the gaps with the newly exposed view.
      vec3 distant=textureGrad(image,back,dx,dy).rgb;
      float covered=textureLod(terrain,back,0.).b;
      if(covered>0.)distant=mix(distant,textureGrad(beyond,back,dx,dy).rgb,smoothstep(0.,.12,covered));
      if(a>0.){
        vec3 old=textureGrad(beyond,front,dx,dy).rgb;
        vec3 composite=mix(distant,color+(1.-a)*(distant-old),smoothstep(0.,.12,a));
        color=mix(color,composite,smoothstep(0.,1.,length((front-back)*scanGate)));
      }else color=distant;
    }
    bool nearSurface=a>.5;
    vec2 source=nearSurface ? front : back;
    float depth=rangeAt(source);
    bool hidden=!nearSurface && depth<64.;
    if(hidden)depth=64./max(.001,textureLod(terrain,back,0.).a);
    if(nearSurface && depth>64.)depth=25./max(.001,nearData.g);
    if(!nearSurface)color=overlook(color,sensor(back)*scanGate);
    return scanValley(rackFocus(max(color,vec3(0.)),source),source,depth,hidden);
  }
`
