// What a connected service's tool might cost, judged from its name. Reading is free; making media
// needs an approved estimate; anything the name does not settle is put to the person.
export type ToolCost = 'free' | 'paid' | 'unclear';

const READS = /(^|_)(get|list|search|show|read|find|inspect|describe|estimate|quote|preview|status|balance|wait|check|view|explore|lookup|count)(_|$)/;
/** Finishing an upload the person already allowed makes and spends nothing. */
const FINISHES = /^(confirm_upload|media_confirm|finalize_asset_upload|creative_finalize_asset_upload)$/;
/** Names that end like this report on money or settings rather than spend it. */
const ABOUT = /_(status|cost|costs|quote|price|prices)$/;
const SPENDS = [
  /(^|_)(generate|upscale|reframe|outpaint|animate|dub|train|rent|buy|transcribe|render)(_|$)/,
  /(^|_)(remove_background|motion_control|voice_change|separate_stems|execute_preset|apps?_invoke|run_flow\w*|run_app|canvas_run|job_start)(_|$)/,
  /(^|_)(create|edit|clone|design)(_[a-z0-9]+)*?_(image|video|voice|speech|music|audio|avatar|influencer|3d)(_|$)/,
];

const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_');

export function toolCost(name: string): ToolCost {
  const n = words(name);
  if (ABOUT.test(n) || FINISHES.test(n)) return 'free';
  const read = READS.exec(n)?.index ?? Infinity;
  const spend = Math.min(...SPENDS.map((pattern) => pattern.exec(n)?.index ?? Infinity));
  if (read < spend) return 'free';
  return spend === Infinity ? 'unclear' : 'paid';
}

/** One call that makes many things cannot be counted against an estimate. */
export const isBatchTool = (name: string) => /(^|_)batch(_|$)/.test(words(name));

/** "claude.ai Paid_Art" and "Paid Art" are the same service. */
export const sameName = (a: string, b: string) => words(a).replace(/_/g, '') === words(b).replace(/_/g, '');
/** The service a tool server stands for, without the prefix a harness adds in front of it. */
const service = (name: string) => words(name).replace(/^(claude_ai|plugin)_/, '').replace(/_/g, '');
export const coversServer = (named: string, server: string) => service(named) === service(server);

export function unclearAsk(server: string, tool: string) {
  const to = server.replace(/^claude_ai_/, '').replace(/_/g, ' ');
  if (/(^|_)upload(_|$)/.test(words(tool))) return { plain: true, title: `Send a file to ${to}?`, detail: `A copy of the file goes to ${to} so it can work from it. Uploading on its own makes nothing.` };
  return { title: `Use “${tool.replace(/_/g, ' ')}” from ${to}?`, detail: 'The studio can’t tell whether this is free. It may spend credits or change something in that service.' };
}
/** A tool's own name, without the "mcp__server__" a harness writes in front of it. */
export const bareName = (name: string) => name.replace(/^mcp__.+?__/, '');
