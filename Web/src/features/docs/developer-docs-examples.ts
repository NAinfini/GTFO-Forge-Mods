import moduleSource from './developer-docs-example.cs?raw';
import nativeGraph from './native-heal.graph.json?raw';
import nativeOptions from './native-heal.options.json?raw';
// 示例清单就是发行集里的运行清单：读者拿到的是网站随页面基础数据取来的那一份，而不是测试夹具快照。
import {forgeEngineManifest} from '../../forge/runtime-manifest.ts';
import {formatVersion} from '../../forge/forge-version.ts';

export const registrationSource = moduleSource;
export const nativeExample = {
    graph: nativeGraph,
    options: nativeOptions,
    get manifest() {
        return JSON.stringify(forgeEngineManifest());
    }
};
export const moduleGraph = {
    schemaVersion: formatVersion,
    domain: 'logic',
    authority: 'host',
    nodes: [
        {id: 'EntitySignal', capabilityId: 'yourname.hello.signal', capabilityVersion: '1.0.0', bindingId: 'yourname.hello.binding.signal', parameters: {}},
        {
            id: 'Message',
            capabilityId: 'yourname.hello.write_message',
            capabilityVersion: '1.0.0',
            bindingId: 'yourname.hello.binding.write_message',
            parameters: {message: 'Hello from Forge'}
        }
    ],
    edges: [
        {from: {node: 'EntitySignal', port: 'next'}, to: {node: 'Message', port: 'in'}},
        {from: {node: 'EntitySignal', port: 'subject'}, to: {node: 'Message', port: 'subject'}}
    ],
    entrypoints: ['EntitySignal']
};
export const moduleOptions = {
    planId: 'yourname.hello.greeting',
    resource: {id: 'yourname.hello.greeting', revision: '1.0.0'},
    limits: {maxEventsPerTick: 4, maxCommandsPerTick: 8, maxQueuedEvents: 16, maxCausalDepth: 2},
    // ForgeEngine supplies the level entry point. This is vanilla R7A1 from Rundown block 31:
    // <Rundown persistentID>:<tier A-E>:<zero-based index>. Use your target level's real ID.
    attachments: [{kind: 'level', reference: '31:A:0'}]
};
export const compileSource = `// The compileForgeEnginePlan implementation lives in Web/src/forge/runtime-compiler.ts,
// and this signature is the whole compiler entry. It is not a standalone npm SDK yet.

// runtimeManifest is the trusted runtime-manifest.json exported by your target runtime.
const result = compileForgeEnginePlan(graph, runtimeManifest, {
  planId: 'yourname.hello.greeting',
  resource: {id: 'yourname.hello.greeting', revision: '1.0.0'},
  limits: {maxEventsPerTick: 4, maxCommandsPerTick: 8, maxQueuedEvents: 16, maxCausalDepth: 2},
  // ForgeEngine owns the level entry point; the extension must not register a level matcher.
  // Vanilla R7A1 is Rundown block 31, tier A, index 0. Replace it with your target level's ID.
  attachments: [{kind: 'level', reference: '31:A:0'}],
});
// Save result.semanticJson as an offline plan. Keep the binding verification state visible.
const offlinePlan = result.semanticJson;`;
export const configurationSource = `[Runtime]
Mode = Play

[Logging]
Level = error`;
