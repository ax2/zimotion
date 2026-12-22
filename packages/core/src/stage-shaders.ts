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
layout(location=3) in vec4 aTangent;
out vec4 localAxis;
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
  localAxis=vec4(rotation*(aTangent.xyz*size3),aTangent.w);
  vec3 view=(point-eye)*cameraAxes;
  gl_Position=vec4(view.xy*projection.xy,view.z*projection.z+projection.w,view.z);
  projectedShadow=0.5+0.5*lightSpace(point);
}
`;

const displayEncoding = `
vec3 encode(vec3 v){
  return mix(12.92*v,1.055*pow(v,vec3(1./2.4))-0.055,greaterThan(v,vec3(0.0031308)));
}
`;

export const surfaceFragment =
  `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 point;
in vec3 normal;
in vec2 uv;
in vec4 localAxis;
uniform bool smoothAxes;
in vec3 projectedShadow;
uniform vec3 eye;
uniform vec3 startColor;
uniform vec3 endColor;
uniform vec4 properties; // metalness, perceptual roughness, iridescence, emission
uniform vec4 finish; // anisotropy, axis angle, clearcoat, coat roughness
uniform highp sampler2D inlayMask;
uniform float inlayAmount;
uniform float inlayRelief;
uniform vec4 inlayTransform;
uniform vec3 inlayStart;
uniform vec3 inlayEnd;
uniform vec4 inlayProperties;
uniform vec4 inlayFinish;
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
uniform int bandCount;
uniform vec4 bandAxis[8]; // normalized world axis and signed height
uniform vec4 bandLight[8]; // linear power and half-width at half maximum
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

` +
  displayEncoding +
  `

// Recover the UV frame in world space, after nonuniform scale. Keep the
// sign of V on mirrored or back-facing charts. Degenerate UVs have no axis.
vec3 highlightAxis(vec3 n,float angle){
  vec3 t=localAxis.xyz;
  vec3 b=vec3(0.);
  float orientation=sign(localAxis.w);
  if(!smoothAxes){
    vec3 dx=dFdx(point),dy=dFdy(point);
    vec2 sx=dFdx(uv),sy=dFdy(uv);
    float det=sx.x*sy.y-sx.y*sy.x;
    if(det*det<=1.e-12*dot(sx,sx)*dot(sy,sy))return vec3(0.);
    t=(dx*sy.y-dy*sx.y)*sign(det);
    b=(dy*sx.x-dx*sy.x)*sign(det);
  }
  t-=n*dot(n,t);
  float len2=dot(t,t);
  if(len2<=1.e-28)return vec3(0.);
  t*=inversesqrt(len2);
  vec3 ortho=cross(n,t);
  if(!smoothAxes)orientation=sign(dot(ortho,b));
  if(orientation==0.)return vec3(0.);
  return t*cos(angle)+ortho*(orientation*sin(angle));
}

// D times height-correlated visibility. The ordinary and top coat lobes
// both use circular microfacets. Angular light spread widens the lobe.
float circularGGX(float nv,float nl,float nh,float alpha,float spread){
  float a2=max(0.00008,alpha*alpha+spread*spread);
  float den=1.+nh*nh*(a2-1.);
  float d=a2/(pi*den*den);
  float lambdaV=nl*sqrt(nv*nv*(1.-a2)+a2);
  float lambdaL=nv*sqrt(nl*nl*(1.-a2)+a2);
  float smith=0.5/max(0.000001,lambdaV+lambdaL);
  return smith*d;
}

float brushedGGX(vec3 n,vec3 t,vec3 v,vec3 l,vec3 h,
                 float nv,float nl,float nh,vec2 alpha,float spread){
  vec3 b=cross(n,t);
  vec2 widths=sqrt(max(vec2(0.00008),alpha*alpha+spread*spread));
  vec2 slope=vec2(dot(h,t),dot(h,b))/widths;
  float den=dot(slope,slope)+nh*nh;
  float d=1./(pi*widths.x*widths.y*den*den);
  vec2 vt=vec2(dot(v,t),dot(v,b))*widths;
  vec2 lt=vec2(dot(l,t),dot(l,b))*widths;
  float lambdaV=nl*sqrt(nv*nv+dot(vt,vt));
  float lambdaL=nv*sqrt(nl*nl+dot(lt,lt));
  return d*0.5/max(0.000001,lambdaV+lambdaL);
}

float cardFilter(vec2 at,vec2 extent,vec2 footprint,vec2 blur){
  vec2 aa=footprint+blur;
  vec2 cover=1.-smoothstep(extent-aa,extent+aa,abs(at));
  vec2 gain=extent/(extent+blur);
  return cover.x*cover.y*gain.x*gain.y;
}

// Approximate the reflected lobe and the pixel footprint as Gaussian filters.
// Conserve the line integral as a reflection gets broader.
float bandFilter(float distanceToBand,float width,float variance){
  float s2=width*width+variance;
  return (width*inversesqrt(s2))*exp2(-distanceToBand*distanceToBand/s2);
}

// Differentiate the filtered mask symmetrically in its own coordinates.
// Solve for the world-space slope in the tangent plane using the two
// pixel steps. This also covers mirrored UVs and non-uniform object scale.
vec3 reliefNormal(vec3 n,vec2 at,vec2 sx,vec2 sy){
  vec2 stepUV=max(1./vec2(textureSize(inlayMask,0)),0.5*(abs(sx)+abs(sy)));
  vec2 x=vec2(stepUV.x,0.),y=vec2(0.,stepUV.y);
  vec2 slope=vec2(
    textureGrad(inlayMask,at+x,sx,sy).r-textureGrad(inlayMask,at-x,sx,sy).r,
    textureGrad(inlayMask,at+y,sx,sy).r-textureGrad(inlayMask,at-y,sx,sy).r
  )*(0.5*inlayRelief*inlayAmount)/stepUV;
  vec3 dx=dFdx(point),dy=dFdy(point);
  vec3 rx=cross(dy,n),ry=cross(n,dx);
  float det=dot(dx,rx);
  if(det*det<=1.e-12*dot(dx,dx)*dot(dy,dy))return n;
  vec3 g=(dot(sx,slope)*rx+dot(sy,slope)*ry)/det;
  return normalize(n-g);
}

void main(){
  vec3 v=normalize(eye-point);
  vec3 n=normalize(normal);
  if(dot(n,v)<0.)n=-n;
  vec3 base=mix(startColor,endColor,clamp(uv.x,0.,1.));
  vec4 surface=properties,layer=finish;
  vec3 emission=base*properties.w;
  if(inlayAmount>0.){
    vec2 at=uv*inlayTransform.xy+inlayTransform.zw;
    vec2 sx=dFdx(at),sy=dFdy(at);
    float cover=inlayAmount*textureGrad(inlayMask,at,sx,sy).r;
    vec3 tint=mix(inlayStart,inlayEnd,clamp(uv.x,0.,1.));
    emission=mix(emission,tint*inlayProperties.w,cover);
    base=mix(base,tint,cover);
    surface=mix(surface,inlayProperties,cover);
    layer=mix(layer,inlayFinish,cover);
    if(inlayRelief!=0.){
      n=reliefNormal(n,at,sx,sy);
      if(dot(n,v)<0.) n=normalize(n-dot(n,v)*v);
    }
  }
  float nv=max(0.0001,dot(n,v));
  float metal=surface.x;
  float rough=surface.y;
  vec3 t=vec3(0.);
  if(finish.x>0. || (inlayAmount>0. && inlayFinish.x>0.)){
    t=highlightAxis(normalize(normal),layer.y);
    if(inlayAmount>0. && inlayRelief!=0.){
      t-=n*dot(n,t);
      if(dot(t,t)>1.e-12)t=normalize(t);
    }
  }
  bool brushed=layer.x>0. && dot(t,t)>0.5;
  float alpha=rough*rough;
  float along=brushed?mix(alpha,1.,layer.x*layer.x):alpha;
  float coat=layer.z*fresnel(vec3(0.04),nv).x;
  float coatAlpha=layer.w*layer.w;
  vec3 f0=mix(vec3(0.04),base,metal);
  // Art-directed grazing tint, deliberately independent from the base hue.
  float phase=12.*(1.-nv)+1.6*cos(uv.y*2.*pi);
  vec3 film=0.5+0.5*cos(vec3(phase)+vec3(0.,-2.0944,2.0944));
  f0=mix(f0,0.08+0.92*film,surface.z*sqrt(1.-min(1.,nv)));
  vec3 diffuse=base*(1.-metal);
  vec3 reflected=reflect(-v,n);
  vec3 ambient=mix(ground,sky,0.5+0.5*n.y);
  vec3 env=mix(ground,sky,0.5+0.5*reflected.y);
  vec3 edge=fresnel(f0,nv);
  vec3 radiance=emission+ambient*diffuse*(1.-edge)+env*edge*(1.-0.55*rough);

  if(coat>0.)radiance=mix(radiance,env*(1.-0.55*layer.w),coat);

  // Analytic rectangular softbox reflections. Project the reflected ray
  // onto each card's plane, fading smaller highlights on rough surfaces.
  for(int i=0;i<4;i++){
    if(i>=cardCount)break;
    float facing=dot(reflected,cardDirection[i]);
    vec2 extent=vec2(cardRight[i].w,cardUp[i].w);
    vec2 at=vec2(dot(reflected,cardRight[i].xyz),dot(reflected,cardUp[i].xyz))/max(facing,0.001);
    vec2 footprint=clamp(0.5*fwidth(at),vec2(0.0005),vec2(0.1));
    vec2 blur=vec2(0.75*alpha);
    if(brushed){
      // Project a small normal tilt onto the card. Approximate the
      // resulting ellipse by its extents along the card's two axes.
      vec3 tilt=dot(v,t)*n+nv*t;
      vec2 axis=vec2(dot(tilt,cardRight[i].xyz),dot(tilt,cardUp[i].xyz))-at*dot(tilt,cardDirection[i]);
      vec2 fraction=axis*axis/max(dot(axis,axis),1.e-12);
      blur=0.75*sqrt(mix(vec2(alpha*alpha),vec2(along*along),fraction));
    }
    vec3 amount=edge*cardFilter(at,extent,footprint,blur);
    if(coat>0.)amount=mix(amount,vec3(cardFilter(at,extent,footprint,vec2(0.75*coatAlpha))),coat);
    if(facing>0.)radiance+=amount*cardPower[i];
  }

  for(int i=0;i<8;i++){
    if(i>=bandCount)break;
    vec3 axis=bandAxis[i].xyz;
    float height=dot(reflected,axis);
    float delta=height-bandAxis[i].w;
    float width=bandLight[i].w;
    float pixel=min(0.25,0.5*fwidth(height));
    // Tangent footprint on a unit sphere along the band axis.
    float slope2=max(0.,1.-height*height);
    float blur2=slope2*alpha*alpha;
    if(brushed){
      vec3 tangent=dot(v,t)*n+nv*t;
      float tilt=dot(tangent,axis);
      blur2+=min(slope2,tilt*tilt)*(along*along-alpha*alpha);
    }
    vec3 amount=edge*bandFilter(delta,width,pixel*pixel+blur2);
    if(coat>0.)amount=mix(amount,vec3(bandFilter(delta,width,pixel*pixel+slope2*coatAlpha*coatAlpha)),coat);
    radiance+=amount*bandLight[i].rgb;
  }

  for(int i=0;i<4;i++){
    if(i>=lampCount)break;
    vec3 l=directions[i].xyz;
    float nl=dot(n,l);
    if(nl<=0.)continue;
    vec3 h=normalize(v+l);
    float nh=max(0.,dot(n,h));
    float spread=directions[i].w;
    float specular=brushed
      ?brushedGGX(n,t,v,l,h,nv,nl,nh,vec2(along,alpha),spread)
      :circularGGX(nv,nl,nh,alpha,spread);
    vec3 f=fresnel(f0,dot(v,h));
    float lit=i==0?visibility(nl):1.;
    vec3 brdf=diffuse*(1.-f)/pi+f*specular;
    if(coat>0.)brdf=mix(brdf,vec3(circularGGX(nv,nl,nh,coatAlpha,spread)),coat);
    radiance+=brdf*power[i]*nl*lit;
  }
  vec3 display=1.-exp(-exposure*max(vec3(0.),radiance));
  outColor=vec4(encode(display),1.);
}
`;

// Resolve an exact N by N grid. Intermediate pixels are opaque sRGB or
// transparent black. Average display light, then premultiply for the canvas.
export const resolveVertex = `#version 300 es
void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
  gl_Position=vec4(p,0.,1.);
}
`;
export const resolveFragment =
  `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D sourceMap;
uniform int side;
out vec4 outColor;
` +
  displayEncoding +
  `
void main(){
  ivec2 origin=ivec2(gl_FragCoord.xy)*side;
  vec3 light=vec3(0.);
  float cover=0.;
  for(int y=0;y<side;y++)for(int x=0;x<side;x++){
    vec4 s=texelFetch(sourceMap,origin+ivec2(x,y),0);
    light+=mix(s.rgb/12.92,pow((s.rgb+0.055)/1.055,vec3(2.4)),greaterThan(s.rgb,vec3(0.04045)))*s.a;
    cover+=s.a;
  }
  float alpha=cover/float(side*side);
  outColor=vec4(encode(light/max(cover,1.))*alpha,alpha);
}
`;
