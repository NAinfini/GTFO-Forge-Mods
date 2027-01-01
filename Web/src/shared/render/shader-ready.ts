import type {WebGLRenderer} from 'three';

/** 等 `renderer.compile` 交给显卡的着色器都编译完（浏览器在后台线程编译），再画就不会整页卡住等它们。
 *  不用 `compileAsync`：它按材质等，等的时候材质被释放（换房间、关视图）会在计时器里抛错。 */
export async function shadersReady(renderer: WebGLRenderer): Promise<void> {
    // three 的类型声明漏了 `isReady`。
    const programs = () => (renderer.info.programs ?? []) as unknown as {isReady(): boolean}[];
    while (!renderer.getContext().isContextLost() && !programs().every(program => program.isReady())) await new Promise(resolve => setTimeout(resolve, 10));
}
