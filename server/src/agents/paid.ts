// Which tools of a connected service cost money. Anything that makes media counts; reading does not.
const PAID = /(^|_)(generate|create_video|create_image|upscale|reframe|outpaint|remove_background|motion_control|voice_change|separate_stems|clone_voice|design_voice|create_voice|run_flow|run_app|execute_preset|edit_image|render|animate|dub|train|rent|buy|publish|send|post|delete)/i;
const FREE = /(^|_)(get|list|search|show|estimate|quote|preview|status|read|find|inspect|describe|balance|cost|wait)(_|$)/i;

export function isPaidTool(name: string): boolean {
  if (FREE.test(name) && !/^generate/i.test(name)) return false;
  return PAID.test(name);
}
