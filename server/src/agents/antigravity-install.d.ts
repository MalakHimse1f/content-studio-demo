export function antigravityInstall(env?: NodeJS.ProcessEnv, home?: string): {
  command: { file: string; prefixArgs: string[]; path?: string } | null;
  path: string | null; version: string | null; args: string[]; baseEnv: Record<string, string>;
  env: Record<string, string>; authMethod: string; signInHint: string; note: string;
};
