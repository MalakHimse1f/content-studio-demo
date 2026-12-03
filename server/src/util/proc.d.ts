export type Command = { file: string; prefixArgs: string[]; path?: string; viaCmd?: boolean };
export function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined;
export function findOnPath(name: string, env?: NodeJS.ProcessEnv): string | null;
export function resolveCommand(name: string, env?: NodeJS.ProcessEnv): Command | null;
export function spawnCommand(command: Command, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }): import('node:child_process').ChildProcessWithoutNullStreams;
export function killTree(child: import('node:child_process').ChildProcess): Promise<void>;
export function readLines(stream: NodeJS.ReadableStream, onLine: (line: string) => void, onOverflow: () => void, maxBytes?: number): void;
export function runProcess(options: { command: Command; args: string[]; cwd: string; env?: NodeJS.ProcessEnv; input?: string; signal?: AbortSignal; onLine?: (line: string) => void; maxLineBytes?: number }): Promise<{ code: number | null; stderr: string; overflow: boolean; spawnError: string | null }>;
