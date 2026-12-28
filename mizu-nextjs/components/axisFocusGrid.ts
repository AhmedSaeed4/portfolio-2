import * as T from "three"
import { scanFront, scanOcclusion, type ScanProjection } from "./axisFocusShader"

// A sparse volume between the eye and the far ridge, in Blender world units.
// Each crossing has an actual XYZ position. Fragments behind the first
// visible surface are discarded, including gaps between individual branches.
export function createScanGrid(uniforms:ScanProjection) {
  const vertices:number[]=[], nodes:number[]=[]
  function world(x:number,y:number,z:number) {
    // Slightly off-axis so both sets of horizontal edges converge.
    return [43-z*.995-x*.1, x*.995-z*.1, y]
  }
  const add=(a:number[],b:number[])=>vertices.push(...a,...b)
  // Keep the middle clear and converge the edges towards the open pass.
  for(let i=-5;i<=4;i++){
    const x=i*3.8-1.26
    for(let j=-3;j<=3;j++){
      const y=j*2.65-.95
      const side=Math.abs(x)>2
      if(side || Math.abs(y)>3.1)add(world(x,y,15),world(x,y,121))
      for(const z of [25,45,75]){
        if(j===-3 && side)add(world(x,-11,z),world(x,12,z))
        if(i===-5 && Math.abs(y)>1.1)add(world(-26,y,z),world(21,y,z))
        if(side || Math.abs(y)>3.1)nodes.push(...world(x,y,z))
      }
    }
  }
  const group=new T.Group()
  function layer(points:boolean){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute("position",new T.Float32BufferAttribute(points?nodes:vertices,3))
    const material=new T.ShaderMaterial({
      uniforms, transparent:true, depthWrite:false, blending:T.AdditiveBlending,
      vertexShader:`
        varying vec3 eye;
        void main(){
          eye=(modelViewMatrix*vec4(position,1.)).xyz;
          gl_Position=projectionMatrix*vec4(eye,1.);
          gl_PointSize=clamp(135./-eye.z,2.,5.);
        }`,
      fragmentShader:`
        uniform float scan;
        varying vec3 eye;
        ${scanOcclusion}
        ${scanFront}
        void main(){
          float z=-eye.z;
          float visible=scanVisibility(eye);
          float t=scan-max(.13,sweepTime(eye));
          float strength=smoothstep(-.016,.07,t)*(.17+.83*(1.-smoothstep(18.,96.,z)));
          float crest=scanBand(t,.057);
          float alpha=${points ? "(1.-smoothstep(.08,.5,length(gl_PointCoord-.5)))*(.50*strength+.47*crest)" : ".105*strength+.14*crest"};
          gl_FragColor=vec4(.90,.91,.93,alpha*visible);
        }`,
    })
    return points?new T.Points(geometry,material):new T.LineSegments(geometry,material)
  }
  const lines=layer(false), points=layer(true)
  group.add(lines,points)
  function dispose(){
    for(const item of [lines,points]){
      item.geometry.dispose()
      item.material.dispose()
    }
  }
  return {group,dispose}
}
