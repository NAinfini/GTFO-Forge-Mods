import type {Material, Mesh, Object3D} from 'three';

const COMMON = '#include <common>',
    PROJECT = '#include <project_vertex>',
    ALPHA_TEST = '#include <alphatest_fragment>',
    EMISSIVE_MAP = '#include <emissivemap_fragment>';
const vertexCommon = `${COMMON}\nvarying vec3 forgeCrackPosition;`;
const fragmentCommon = `${COMMON}
uniform vec3 forgeCrackCenter;
uniform vec3 forgeCrackSize;
uniform float forgeCrackStage;
varying vec3 forgeCrackPosition;
float forgeCrackPath(vec2 p,float seed){
    float stem=abs(p.x-.1*sin((p.y+seed)*9.)-.035*sin((p.y-seed)*23.));
    float branchA=abs(p.y-(.17+.5*p.x+.045*sin(p.x*19.+seed)));
    float branchB=abs(p.y-(-.16-.55*p.x+.04*sin(p.x*17.-seed)));
    branchA=mix(1.,branchA,step(0.,p.x)*step(p.x,.42));
    branchB=mix(1.,branchB,step(-.4,p.x)*step(p.x,0.));
    float distanceToCrack=min(stem,min(branchA,branchB));
    return 1.-smoothstep(.011,.024,distanceToCrack);
}
float forgeCrackLayer(vec3 p,float seed){
    return max(forgeCrackPath(p.xy,seed),max(forgeCrackPath(p.yz,seed+.31),forgeCrackPath(p.zx,seed-.27)));
}`;
const crackFragment = `${ALPHA_TEST}
vec3 forgeCrackPoint=(forgeCrackPosition-forgeCrackCenter)/forgeCrackSize;
float forgeCrack=forgeCrackLayer(forgeCrackPoint,.13);
if(forgeCrackStage>1.5)forgeCrack=max(forgeCrack,forgeCrackLayer(forgeCrackPoint*1.17+vec3(.11,-.08,.06),.39));
if(forgeCrackStage>2.5)forgeCrack=max(forgeCrack,forgeCrackLayer(forgeCrackPoint*1.31+vec3(-.07,.13,-.09),-.24));
if(forgeCrackStage>3.5)forgeCrack=max(forgeCrack,forgeCrackLayer(forgeCrackPoint*1.49+vec3(.16,.04,-.12),.61));
float forgeCrackStrength=mix(.68,.92,clamp((forgeCrackStage-1.)/3.,0.,1.));
diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.08,.045,.03),forgeCrack*forgeCrackStrength);`;

const isMesh = (node: Object3D): node is Mesh => 'isMesh' in node && node.isMesh === true;

/** 在模型表面画确定性的裂线；每档增加一层裂纹，不改底图 alpha、颜色或保存数据。 */
export function paintEnemyCracks(root: Object3D, stage: number): () => void {
    const level = Math.max(1, Math.min(4, Math.floor(stage))),
        restored: {mesh: Mesh; material: Mesh['material']}[] = [],
        copies: Material[] = [];
    root.traverse(node => {
        if (!isMesh(node)) return;
        node.geometry.computeBoundingBox();
        const box = node.geometry.boundingBox;
        if (!box || box.isEmpty()) return;
        const center = box.min.clone().add(box.max).multiplyScalar(0.5),
            size = box.max.clone().sub(box.min),
            longest = Math.max(size.x, size.y, size.z, 1e-4),
            minimum = longest * 0.08;
        size.set(Math.max(size.x, minimum), Math.max(size.y, minimum), Math.max(size.z, minimum));
        const paint = (source: Material) => {
            const material = source.clone(),
                compile = source.onBeforeCompile,
                cacheKey = source.customProgramCacheKey();
            copies.push(material);
            material.onBeforeCompile = function (shader, renderer) {
                compile.call(this, shader, renderer);
                shader.uniforms.forgeCrackCenter = {value: center};
                shader.uniforms.forgeCrackSize = {value: size};
                shader.uniforms.forgeCrackStage = {value: level};
                shader.vertexShader = shader.vertexShader.replace(COMMON, vertexCommon).replace(PROJECT, `${PROJECT}\nforgeCrackPosition=transformed;`);
                shader.fragmentShader = shader.fragmentShader.replace(COMMON, fragmentCommon).replace(ALPHA_TEST, crackFragment);
                if (shader.fragmentShader.includes(EMISSIVE_MAP))
                    shader.fragmentShader = shader.fragmentShader.replace(EMISSIVE_MAP, `${EMISSIVE_MAP}\ntotalEmissiveRadiance*=1.-forgeCrack*.88;`);
            };
            material.customProgramCacheKey = () => cacheKey + '|forge-enemy-cracks-v1';
            material.needsUpdate = true;
            return material;
        };
        restored.push({mesh: node, material: node.material});
        node.material = Array.isArray(node.material) ? node.material.map(paint) : paint(node.material);
    });
    return () => {
        for (const row of restored) row.mesh.material = row.material;
        for (const material of copies) material.dispose();
    };
}
