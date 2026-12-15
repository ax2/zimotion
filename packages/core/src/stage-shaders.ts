// GLSL ES 3.00. Object matrices contain rotation only. Keeping scale
// separate lets the normal transform use the inverse scale exactly.
export const positionSource = `
layout(location=0) in vec3 aPoint;
uniform mat3 rotation;
uniform vec3 size3;
uniform vec3 offset;
uniform vec3 shadowOrigin;
uniform mat3 shadowAxes;
uniform float shadowRadius;
vec3 worldPoint(){return rotation*(aPoint*size3)+offset;}
vec3 lightSpace(vec3 p){return ((p-shadowOrigin)*shadowAxes)/shadowRadius;}
`;

export const depthVertex =
  "#version 300 es\n" +
  positionSource +
  `
void main(){ gl_Position=vec4(lightSpace(worldPoint()),1.); }
`;
export const depthFragment = `#version 300 es
precision highp float;
void main(){}
`;

export const surfaceVertex =
  "#version 300 es\n" +
  positionSource +
  `
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;
uniform mat3 cameraAxes;
uniform vec3 eye;
uniform vec4 projection;
out vec3 point;
out vec3 normal;
out vec2 uv;
out vec3 projectedShadow;

void main(){
  point=worldPoint();
  normal=normalize(rotation*(aNormal/size3));
  uv=aUV;
  vec3 view=(point-eye)*cameraAxes;
  gl_Position=vec4(view.xy*projection.xy,view.z*projection.z+projection.w,view.z);
  projectedShadow=0.5+0.5*lightSpace(point);
}
`;

export const surfaceFragment = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 point;
in vec3 normal;
in vec2 uv;
in vec3 projectedShadow;
uniform vec3 eye;
uniform vec3 startColor;
uniform vec3 endColor;
uniform vec4 properties; // metalness, perceptual roughness, iridescence, emission
uniform vec3 sky;
uniform vec3 ground;
uniform float exposure;
uniform int lampCount;
uniform vec4 directions[4]; // unit vectors toward the lights, angular spread
uniform vec3 power[4];
uniform bool shadows;
uniform sampler2DShadow depthMap;
uniform float spacing;
uniform int cardCount;
uniform vec3 cardDirection[4];
uniform vec4 cardRight[4];
uniform vec4 cardUp[4];
uniform vec3 cardPower[4];
out vec4 outColor;
const float pi=3.141592653589793;

float visibility(float facing){
  if(!shadows || any(lessThanEqual(projectedShadow,vec3(0.))) || any(greaterThanEqual(projectedShadow,vec3(1.)))) return 1.;
  vec2 stepSize=1./vec2(textureSize(depthMap,0));
  float depth=projectedShadow.z-(0.6+1.8*(1.-facing))*stepSize.x;
  float sum=0.;
  // A separable tent centered at the projected location. Bounds are
  // clamped by the depth texture, avoiding dark edges in the light volume.
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    float weight=float((2-abs(i))*(2-abs(j)));
    vec2 pos=projectedShadow.xy+spacing*stepSize*vec2(float(i),float(j));
    sum+=weight*texture(depthMap,vec3(pos,depth));
  }
  return sum/16.;
}

vec3 fresnel(vec3 f0,float h){
  float x=1.-clamp(h,0.,1.);
  return f0+(1.-f0)*x*x*x*x*x;
}

vec3 encode(vec3 v){
  return mix(12.92*v,1.055*pow(v,vec3(1./2.4))-0.055,greaterThan(v,vec3(0.0031308)));
}

void main(){
  vec3 v=normalize(eye-point);
  vec3 n=normalize(normal);
  if(dot(n,v)<0.)n=-n;
  float nv=max(0.0001,dot(n,v));
  vec3 base=mix(startColor,endColor,clamp(uv.x,0.,1.));
  float metal=properties.x;
  float rough=properties.y;
  vec3 f0=mix(vec3(0.04),base,metal);
  // Art-directed grazing tint, deliberately independent from the base hue.
  float phase=12.*(1.-nv)+1.6*cos(uv.y*2.*pi);
  vec3 film=0.5+0.5*cos(vec3(phase)+vec3(0.,-2.0944,2.0944));
  f0=mix(f0,0.08+0.92*film,properties.z*sqrt(1.-min(1.,nv)));
  vec3 diffuse=base*(1.-metal);
  vec3 reflected=reflect(-v,n);
  vec3 ambient=mix(ground,sky,0.5+0.5*n.y);
  vec3 env=mix(ground,sky,0.5+0.5*reflected.y);
  vec3 edge=fresnel(f0,nv);
  vec3 radiance=base*properties.w+ambient*diffuse*(1.-edge)+env*edge*(1.-0.55*rough);

  // Analytic rectangular softbox reflections. Project the reflected ray
  // onto each card's plane, fading smaller highlights on rough surfaces.
  for(int i=0;i<4;i++){
    if(i>=cardCount)break;
    float facing=dot(reflected,cardDirection[i]);
    vec2 extent=vec2(cardRight[i].w,cardUp[i].w);
    vec2 at=vec2(dot(reflected,cardRight[i].xyz),dot(reflected,cardUp[i].xyz))/max(facing,0.001);
    float blur=0.75*rough*rough;
    vec2 aa=clamp(0.5*fwidth(at),vec2(0.0005),vec2(0.1))+blur;
    vec2 cover=1.-smoothstep(extent-aa,extent+aa,abs(at));
    vec2 gain=extent/(extent+blur);
    if(facing>0.)radiance+=edge*cardPower[i]*(cover.x*cover.y*gain.x*gain.y);
  }

  for(int i=0;i<4;i++){
    if(i>=lampCount)break;
    vec3 l=directions[i].xyz;
    float nl=dot(n,l);
    if(nl<=0.)continue;
    vec3 h=normalize(v+l);
    float nh=max(0.,dot(n,h));
    float spread=directions[i].w;
    float alpha=rough*rough;
    float a2=max(0.00008,alpha*alpha+spread*spread);
    float den=1.+nh*nh*(a2-1.);
    float d=a2/(pi*den*den);
    float lambdaV=nl*sqrt(nv*nv*(1.-a2)+a2);
    float lambdaL=nv*sqrt(nl*nl*(1.-a2)+a2);
    float smith=0.5/max(0.000001,lambdaV+lambdaL);
    vec3 f=fresnel(f0,dot(v,h));
    float lit=i==0?visibility(nl):1.;
    vec3 brdf=diffuse*(1.-f)/pi+f*(smith*d);
    radiance+=brdf*power[i]*nl*lit;
  }
  vec3 display=1.-exp(-exposure*max(vec3(0.),radiance));
  outColor=vec4(encode(display),1.);
}
`;
