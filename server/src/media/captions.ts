import type { Data } from '@studio/shared/domain';
import { atTime } from '@studio/shared/production';

type Caption = Data<'version'>['edit']['captions'][number];

const time = (seconds: number) => {
  const ticks = Math.round(seconds * 100);
  return [Math.floor(ticks / 360000), Math.floor(ticks / 6000) % 60, ('0' + (Math.floor(ticks / 100) % 60)).slice(-2)].join(':')
    + '.' + ('0' + ticks % 100).slice(-2);
};

const plain = (words: string) => words.replace(/\\/g, () => '\\\u200b').replace(/[{}]/g, (c) => '\\' + c).replace(/\s+/g, ' ');

export function captionFile(captions: Caption[], times: Parameters<typeof atTime>[1], width: number, height: number) {
  const size = Math.round(Math.min(width, height) * 0.049);
  const bottom = Math.round(height * 0.16);
  const margin = Math.round(width * 0.10);
  const lines = captions.flatMap((cue, i) => {
    const timing = atTime(cue, times);
    if (!timing) return [];
    const { start, end } = timing;
    const duration = Math.min(cue.seconds, end - start);
    const ms = Math.round(duration * 1000);
    const motion = cue.motion === 'pop' ? `{\\fscx84\\fscy84\\t(0,${Math.min(160, ms)},\\fscx100\\fscy100)}`
      : cue.motion === 'fade' ? `{\\fad(${Math.min(160, Math.floor(ms / 3))},${Math.min(110, Math.floor(ms / 3))})}` : '';
    return [`Dialogue: ${i},${time(start)},${time(start + duration)},Caption,,0,0,0,,${motion}${plain(cue.words)}`];
  });
  return { count: lines.length, contents: `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Caption,Arial,${size},&H00FFFFFF,&H00FFFFFF,&H0014181B,&H80000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(size * 0.07))},${Math.max(1, Math.round(size * 0.04))},2,${margin},${margin},${bottom},1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
${lines.join('\n')}
` };
}
