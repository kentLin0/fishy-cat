// Node 24 以 --experimental-transform-types 运行。参数：bgm-synth 目录、新输出目录，以及可选关卡（如 1,10）。
// 只读取本机工具；谱、MIDI、母带和十档游戏音轨均写到输出目录，不修改剪辑工程。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { WALL_PHRASE_BEATS as slot, WALL_PHRASE_COUNT as count, wallPhrase, wallTickSeconds } from '../src/sfx.ts';
const [tools, dest, selected] = process.argv.slice(2);
const levels = selected ? selected.split(',').map(Number) : Array.from({ length: 10 }, (_, i) => 1 + i);
if (levels.some(l => !Number.isInteger(l) || l < 1 || l > 10)) throw Error('关卡范围为 1 到 10');
if (!tools || !dest) throw Error('请指定 bgm-synth 目录和新的输出目录');
fs.mkdirSync(dest); // 不覆盖上一次的母带。
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const pitch = { left: 65, right: 69, up: 72, down: 60 }; // F4、A4、C5，末拍回落到 C4
for (const level of levels) {
  const tick = wallTickSeconds(level), bpm = Math.round(30 / tick);
  const tracks = [];
  const instrument = (name, channel, program, volume, pan, reverb) => {
    const notes = []; tracks.push({ name, channel, program, volume, pan, reverb, notes });
    return (beat, note, length, velocity) => notes.push({ beat, note, length, velocity });
  };
  const kit = instrument('鼓机与手鼓', 9, 0, 105, 64, 8);
  const bass = instrument('指弹贝斯', 0, 33, 100, 64, 2);
  const keys = instrument('电钢切分', 1, 4, 77, 44, 22);
  const pluck = instrument('闷音电吉他', 2, 28, 82, 83, 10);
  const lead = instrument('箭头马林巴', 3, 12, 119, 61, 14);
  const hook = instrument('拨弦重音', 4, 45, 82, 72, 8);
  for (let visit = 0; visit < count; visit++) {
    const base = visit * slot;
    const notes = wallPhrase(visit, tick), finalBeat = notes.at(-1).tick / 2;
    if (finalBeat + 1 > slot) throw Error('乐句超出音轨分段');
    // 上墙两下木击作引子。低音从轻到重；切分的和弦避开箭头主旋律的起音。
    kit(base, 76, .075, 84); kit(base + .5, 77, .075, 73);
    bass(base, 41, .38, 86); pluck(base + .5, 60, .15, 65);
    for (let b = 1; b < finalBeat; b++) {
      const chord = b < 4 ? [53, 57, 62] : [50, 55, 58]; // F6 / Gm7
      const root = b < 4 ? 41 : 43;
      kit(base + b, 36, .12, b % 2 ? 103 : 92);
      if (b % 2 === 0) { kit(base + b, 38, .10, 82); kit(base + b + .014, 39, .09, 57); }
      bass(base + b, root, .35, 90); bass(base + b + .75, root + (b % 2 ? 7 : 12), .15, 72);
      for (const n of chord) keys(base + b + .5, n, .21, 69);
      pluck(base + b + .25, chord[2] + 12, .10, 57 + visit * 2);
      if (b % 2) kit(base + b + .75, 63, .085, 56);
    }
    for (const n of notes) {
      const beat = base + n.tick / 2, note = pitch[n.key];
      lead(beat, note, n.key === 'down' ? .54 : .32, n.key === 'up' ? 116 : 109);
      hook(beat, note, .20, n.key === 'down' ? 97 : 77);
    }
    kit(base + finalBeat, 36, .15, 106); bass(base + finalBeat, 41, .57, 98);
  }
  const stem = path.join(dest, `wall-dj-${bpm}`);
  fs.writeFileSync(stem + '.score.json', JSON.stringify({ bpm, bars: count * slot / 4, beatsPerBar: 4, tracks }));
  run(process.execPath, [path.resolve(tools, 'scripts/music.mjs'), '--score', stem + '.score.json', '--out', stem + '.wav']);
  // 无编码器填充；十关各用自身速度渲染，不靠播放倍率升调。
  run('ffmpeg', ['-nostdin', '-v', 'error', '-n', '-i', stem + '.wav', '-map_metadata', '-1', '-ar', '32000', '-sample_fmt', 's16', '-c:a', 'flac', stem + '.flac']);
}
