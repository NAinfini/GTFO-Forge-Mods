import {Geometry, Mesh, Shader, type UniformGroup} from 'pixi.js';

// 动画层的 GPU 特效：一个四边形加一个着色器，画圆环、进度弧、方块边框脉动、扇形、对勾、流动虚线。
// 对象池在播放器创建时一次建好；每帧只改位置、尺寸与 uniform，不分配。

export const FxMode = {Ring: 0, RectGlow: 1, Check: 2, Wedge: 3, Sweep: 4, Dash: 5, Ticks: 6, Brackets: 7} as const;
export type FxMode = (typeof FxMode)[keyof typeof FxMode];

const vertex = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main(){
    mat3 mvp=uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix;
    gl_Position=vec4((mvp*vec3(aPosition,1.0)).xy,0.0,1.0);
    vUV=aUV;
}`;

// 坐标：p 是以四边形中心为原点的像素坐标（y 向下）。角度从正北顺时针。
const fragment = `
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform vec4 uFxColor;
uniform vec2 uHalf;
uniform float uMode;
uniform vec4 uA;
uniform vec4 uB;
const float PI=3.14159265;
float band(float d,float w){return 1.0-smoothstep(w*0.5-0.75,w*0.5+0.75,abs(d));}
float angleOf(vec2 p){float a=atan(p.x,-p.y);return a<0.0?a+2.0*PI:a;}
float segment(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/dot(ba,ba),0.0,1.0);return length(pa-ba*h);}
void main(){
    vec2 p=(vUV*2.0-1.0)*uHalf;
    float alpha=0.0;
    int mode=int(uMode+0.5);
    if(mode==0){
        // 圆环 / 进度弧：uA=(半径, 线宽, 起始角, 弧长 0..1)，uB.x=外发光宽度
        float r=length(p),a=angleOf(p);
        float start=uA.z,len=uA.w*2.0*PI;
        float rel=mod(a-start+2.0*PI,2.0*PI);
        float inArc=len>=2.0*PI-0.0001?1.0:step(rel,len);
        alpha=band(r-uA.x,uA.y)*inArc;
        // uB.y>0：虚线圈，一圈 uB.y 段。uB.z>0：圈内填色透明度。
        if(uB.y>0.0)alpha*=step(fract(a/(2.0*PI)*uB.y),0.55);
        if(uB.z>0.0)alpha=max(alpha,step(r,uA.x)*uB.z);
        if(uB.x>0.0)alpha=max(alpha,(1.0-smoothstep(0.0,uB.x,abs(r-uA.x)))*0.35*inArc);
    }else if(mode==1){
        // 方块边框脉动：uA=(半宽, 半高, 线宽, 发光宽度)
        vec2 d=abs(p)-uA.xy;
        float outside=length(max(d,0.0))+min(max(d.x,d.y),0.0);
        alpha=band(outside,uA.z);
        if(uA.w>0.0)alpha=max(alpha,(1.0-smoothstep(0.0,uA.w,max(outside,0.0)))*0.45*step(0.0,outside));
    }else if(mode==2){
        // 对勾：uA.x=描出进度，uA.y=线宽；对勾大小取四边形半宽
        float s=uHalf.x;
        vec2 a=vec2(-0.66,0.04)*s,b=vec2(-0.2,0.5)*s,c=vec2(0.7,-0.5)*s;
        float l1=length(b-a),l2=length(c-b),drawn=uA.x*(l1+l2);
        float d1=drawn>0.0?segment(p,a,a+(b-a)*min(1.0,drawn/l1)):1e5;
        float d2=drawn>l1?segment(p,b,b+(c-b)*min(1.0,(drawn-l1)/l2)):1e5;
        alpha=band(min(d1,d2),uA.y);
    }else if(mode==3){
        // 扇形（手电、警戒弧）：uA=(朝向, 半角, 半径, 线宽)；uB.x=填充透明度
        float r=length(p),a=angleOf(p);
        float rel=abs(mod(a-uA.x+3.0*PI,2.0*PI)-PI);
        float inside=step(rel,uA.y)*step(r,uA.z);
        float edge=band(r-uA.z,uA.w)*step(rel,uA.y);
        alpha=max(edge,inside*uB.x*(r/uA.z));
    }else if(mode==4){
        // 扫描线：uA=(扫描角, 半径)；扫描线后方渐隐
        float r=length(p),a=angleOf(p);
        float behind=mod(uA.x-a+2.0*PI,2.0*PI);
        alpha=step(r,uA.y)*(1.0-smoothstep(0.0,1.1,behind))*0.5;
    }else if(mode==5){
        // 流动虚线（沿 x 轴）：uA=(段长, 间隔, 相位, 线宽)
        float period=uA.x+uA.y,phase=mod(p.x+uHalf.x-uA.z,period);
        alpha=step(phase,uA.x)*band(p.y,uA.w);
    }else if(mode==6){
        // 刻度环：uA=(半径, 线宽, 格数, 已亮格数（可带小数，表示当前格进度）)
        float r=length(p),a=angleOf(p),n=uA.z;
        float cell=a/(2.0*PI)*n,index=floor(cell),frac=cell-index;
        float gap=step(0.12,frac)*step(frac,0.88);
        float lit=step(index+1.0,uA.w+0.0001)+step(index,uA.w)*step(uA.w,index+1.0)*step((frac-0.12)/0.76,uA.w-index);
        alpha=band(r-uA.x,uA.y)*gap*mix(0.25,1.0,clamp(lit,0.0,1.0));
    }else if(mode==7){
        // 四角括号（瞄准框）：uA=(半宽, 半高, 线宽, 角臂长)
        vec2 q=abs(p),d=q-uA.xy;
        float outside=length(max(d,0.0))+min(max(d.x,d.y),0.0);
        float corner=step(uA.x-uA.w,q.x)*step(uA.y-uA.w,q.y);
        alpha=band(outside,uA.z)*corner;
    }
    finalColor=vec4(uFxColor.rgb,1.0)*uFxColor.a*alpha;
}`;

let geometry: Geometry | null = null;
const quad = () =>
    (geometry ??= new Geometry({
        attributes: {aPosition: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), aUV: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1])},
        indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3])
    }));

export interface FxQuad {
    mesh: Mesh<Geometry, Shader>;
    color: Float32Array;
    half: Float32Array;
    a: Float32Array;
    b: Float32Array;
    group: UniformGroup;
    set(mode: FxMode, x: number, y: number, halfW: number, halfH: number, rotation?: number): void;
    tint(color: number, alpha: number): void;
}

export function createFx(): FxQuad {
    const color = new Float32Array(4),
        half = new Float32Array(2),
        a = new Float32Array(4),
        b = new Float32Array(4);
    const shader = Shader.from({
        gl: {vertex, fragment},
        resources: {
            fx: {
                uFxColor: {value: color, type: 'vec4<f32>'},
                uHalf: {value: half, type: 'vec2<f32>'},
                uMode: {value: 0, type: 'f32'},
                uA: {value: a, type: 'vec4<f32>'},
                uB: {value: b, type: 'vec4<f32>'}
            }
        }
    });
    const mesh = new Mesh({geometry: quad(), shader});
    const group = shader.resources.fx as UniformGroup;
    mesh.visible = false;
    return {
        mesh,
        color,
        half,
        a,
        b,
        group,
        set(mode, x, y, halfW, halfH, rotation = 0) {
            group.uniforms.uMode = mode;
            half[0] = halfW;
            half[1] = halfH;
            mesh.position.set(x, y);
            mesh.scale.set(halfW, halfH);
            mesh.rotation = rotation;
            mesh.visible = true;
            group.update();
        },
        tint(value, alpha) {
            color[0] = ((value >> 16) & 255) / 255;
            color[1] = ((value >> 8) & 255) / 255;
            color[2] = (value & 255) / 255;
            color[3] = alpha;
            group.update();
        }
    };
}
