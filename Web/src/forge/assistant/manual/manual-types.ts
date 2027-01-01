import type {NativeGameData} from '../../map/map-native-types.ts';

// site_manual: what a script or the player's own AI reads to know how the game works and how a whole work is made with the commands.
// Every number in a topic is read from the vanilla data blocks when the topic is read, never typed in.

export interface ManualTopic {
    id: string;
    title: string;
    /** One sentence for the list of topics. */
    summary: string;
    /** The page as plain text (Markdown): how the game does it, the vanilla numbers, and the command for each part. */
    text(data: NativeGameData): string;
}

/** One call of an example, as forge.run takes it. `"$name"` anywhere in args stands for a value an earlier step kept. */
export interface ExampleStep {
    /** What the step is for, one sentence. */
    why: string;
    command: string;
    args: Readonly<Record<string, unknown>>;
    /** Values of the result later steps use: name -> path in the result (parts joined by /). */
    keep?: Readonly<Record<string, string>>;
}
/** A finished small work built from nothing, call by call. */
export interface ManualExample {
    id: string;
    title: string;
    summary: string;
    steps: readonly ExampleStep[];
}
