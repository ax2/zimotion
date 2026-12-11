export const vertex = /* glsl */ `#version 300 es
layout(location=0) in vec3 aPoint;
layout(location=1) in vec3 aNormal;
uniform vec3 uEye, uRight, uUp, uForward;
uniform vec2 uShift;
uniform float uFocal, uAspect, uPointSize;
out vec3 world, normal;
void main(){
  world=aPoint;
  normal=aNormal;
  vec3 q=aPoint-uEye;
  float z=dot(q,uForward);
  gl_Position=vec4(dot(q,uRight)*uFocal/uAspect+uShift.x*z, dot(q,uUp)*uFocal+uShift.y*z, z*1.004-.201, z);
  gl_PointSize=clamp(uPointSize/max(.1,z),1.0,7.0);
}
`;

const transfer = /* glsl */ `
vec3 outputColor(vec3 color){
  vec3 x=max(color,vec3(0.));
  x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);
  return pow(clamp(x,vec3(0.),vec3(1.)),vec3(.454545));
}
float rand(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
`;

export const sky = /* glsl */ `#version 300 es
precision highp float;
out vec4 frag;
uniform vec2 uSize, uShift;
uniform float uLightAngle;
${transfer}
void main(){
  vec2 uv=gl_FragCoord.xy/uSize;
  vec2 q=(uv-(.5+uShift*.45))*vec2(uSize.x/uSize.y,1.);
  float amber=exp(-12.*dot(q+vec2(.36,-.31),q+vec2(.36,-.31)));
  float petrol=exp(-5.8*dot(q-vec2(.41,-.13),q-vec2(.41,-.13)));
  float seam=exp(-14.*abs(q.y+.28+.08*q.x))*exp(-2.1*abs(q.x-.1));
  float feather=exp(-19.*pow(abs(q.y+.23+.37*q.x),2.))*exp(-1.6*pow(abs(q.x+.51),2.));
  vec3 color=vec3(.0025,.0025,.006)
    +vec3(.081,.039,.014)*amber*(.88+.12*sin(uLightAngle))
    +vec3(.007,.036,.036)*petrol
    +vec3(.012,.016,.024)*seam
    +vec3(.027,.021,.044)*feather;
  color+=rand(gl_FragCoord.xy)*.00055;
  frag=vec4(outputColor(color),1.);
}
`;

export const surface = /* glsl */ `#version 300 es
precision highp float;
in vec3 world, normal;
out vec4 frag;
uniform vec3 uEye, uBase;
uniform float uMetal, uRough, uLightAngle, uMode;
${transfer}

float softbox(vec3 d, vec3 center, float horizontal, float vertical){
  vec3 t=normalize(cross(center,vec3(0.,1.,0.)));
  vec3 b=cross(t,center);
  vec3 q=vec3(dot(d,t),dot(d,b),dot(d,center));
  return smoothstep(.38,.94,q.z) * exp(-pow(abs(q.x/horizontal),4.)-pow(abs(q.y/vertical),4.));
}
vec3 studio(vec3 ray,float width){
  vec3 key=normalize(vec3(-.60+.28*sin(uLightAngle),.76,.75));
  vec3 rim=normalize(vec3(.93,.27,-.24+.45*cos(uLightAngle)));
  vec3 bounce=normalize(vec3(-.22,-.65,.6));
  vec3 white=vec3(1.7,1.18,.80)*softbox(ray,key,.18+width*.62,.58+width*.20);
  vec3 blue=vec3(.40,1.40,1.48)*softbox(ray,rim,.18+width*.60,.46+width*.22);
  vec3 gold=vec3(.80,.26,.087)*softbox(ray,bounce,.68,.095+width*.38);
  return vec3(.019,.027,.035)+white+blue+gold;
}
void main(){
  if(uMode>1.5){
    vec2 p=world.xz;
    float shade=smoothstep(.008,1.,length((p-vec2(.02,.02))/vec2(.91,.85)));
    float amber=exp(-dot((p+vec2(1.2,-.62))/vec2(2.4,1.25),(p+vec2(1.2,-.62))/vec2(2.4,1.25)));
    float cyan=exp(-dot((p+vec2(-.85,1.7))/vec2(1.4,1.9),(p+vec2(-.85,1.7))/vec2(1.4,1.9)));
    float horizon=1.-smoothstep(3.5,13.,length(p));
    vec3 ground=vec3(.0030,.0055,.0085)+(.04*amber*vec3(1.,.36,.10)+.031*cyan*vec3(.09,.75,.86))*horizon*(.13+.87*shade);
    ground+=rand(gl_FragCoord.xy)*.0015*horizon;
    frag=vec4(outputColor(ground),1.-smoothstep(3.8,15.0,length(p)));return;
  }
  if(uMode>.5){
    float r=length(gl_PointCoord-.5);
    if(r>.5)discard;
    float a=exp(-r*r*23.);
    frag=vec4(outputColor(uBase*(1.0+2.*a)),a*.83);
    return;
  }
  vec3 n=normalize(normal), view=normalize(uEye-world);
  if(dot(n,view)<-.02) n=-n;
  float t=atan(world.y,world.x);
  float radial=length(world.xy);
  float wavelength=max(fwidth(radial)*330.,fwidth(world.z)*510.);
  float micro=1.-smoothstep(0.6,1.8,wavelength);
  float brush=(.65*sin(radial*630.+world.z*410.)+.35*sin(radial*301.-world.z*173.))*micro;
  float rough=clamp(uRough+brush*.043,.08,.6);
  vec3 refl=reflect(-view,n);
  float gain=.68+.32*clamp(dot(view,n),0.,1.);
  vec3 f0=mix(vec3(.047),uBase,uMetal);
  vec3 fresnel=f0+(1.-f0)*pow(1.-clamp(dot(view,n),0.,1.),5.);
  float key=max(dot(n,normalize(vec3(-.63,.72,.52))),0.);
  float rim=max(dot(n,normalize(vec3(.82,.22,.42))),0.);
  vec3 diffuse=uBase*(.13+.56*key+.20*rim)*(1.-uMetal);
  vec3 sheen=studio(refl,rough)*fresnel*gain;
  float grain=rand(gl_FragCoord.xy)*.3+micro*sin(t*392.+sin(world.z*156.))*sin(radial*458. +world.z*410.);
  float turn=0.89+0.11*smoothstep(-.3,.5,world.z);
  vec3 color=(diffuse+sheen*(1.+brush*.115+grain*.065))*turn;
  frag=vec4(outputColor(color),1.);
}
`;

export const glass = /* glsl */ `#version 300 es
precision highp float;
in vec3 world, normal;
out vec4 frag;
uniform vec2 uSize;
uniform vec3 uEye;
uniform sampler2D uColor, uDepth;
${transfer}
void main(){
  vec2 uv=gl_FragCoord.xy/uSize;
  if (gl_FragCoord.z>texture(uDepth,uv).r+.00001) discard;
  vec3 n=normalize(normal), v=normalize(uEye-world);
  if(dot(n,v)<0.) n=-n;
  float f=.041+.81*pow(1.-max(0.,dot(n,v)),3.6);
  vec3 direction=refract(-v,n,1./1.52);
  vec2 bend=(direction.xy+v.xy)*(.033+.015*length(world.xy));
  vec3 behind=vec3(texture(uColor,uv+1.13*bend).r,texture(uColor,uv+bend).g,texture(uColor,uv+.91*bend).b);
  vec3 r=reflect(-v,n);
  float key=pow(max(dot(r,normalize(vec3(-.62,.56,.61))),0.),12.);
  float rim=pow(max(dot(r,normalize(vec3(.75,.25,.60))),0.),19.);
  float line=pow(max(0.,1.-abs(r.x+.42)*8.),3.)*smoothstep(.18,.67,r.y);
  float radius=length(world.xy);
  float bevel=smoothstep(.84,.99,radius)*(1.-smoothstep(1.,1.1,radius));
  float coating=.5+.5*sin(radius*35.-dot(n,v)*12.);
  vec3 interference=mix(vec3(.052,.18,.21),vec3(.16,.05,.23),coating)*bevel;
  vec3 reflection=vec3(.009,.021,.030)+vec3(.67,.42,.19)*(key*.8+line*.25)+vec3(.15,.61,.72)*(rim*.60+bevel*.43)+interference;
  vec3 transmitted=pow(behind,vec3(2.2))*vec3(.74,.94,.99)+vec3(.002,.006,.011);
  frag=vec4(outputColor(transmitted*(1.-f)+reflection*(.11+f)),1.);
}
`;
