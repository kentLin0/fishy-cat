// Node 24 以 --experimental-transform-types 运行。参数：bgm-synth 目录、新输出目录，以及可选关卡（如 1,10）。
// 只读取本机工具；谱、MIDI、母带和十档游戏音轨均写到输出目录，不修改剪辑工程。
//
// 乐句布局与游戏内谱面（sfx.ts 的 wallChartPhrase）保持一致：每段 14 拍，
// 第一箭在三个半拍格后，后续箭头间隔两拍。鼓、贝斯、电钢和吉他覆盖整段。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { WALL_PHRASE_BEATS as slot, WALL_PHRASE_COUNT as count, wallChartPhrase, wallTickSeconds } from '../src/sfx.ts';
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
  const pluck = instrument('闷音电吉他', 2, 28, 82, 72, 8);
  const lead = instrument('箭头马林巴', 3, 12, 119, 61, 14);
  const hook = instrument('拨弦重音', 4, 45, 82, 72, 8);
  for (let visit = 0; visit < count; visit++) {
    const base = visit * slot;
    const notes = wallChartPhrase(visit, tick), finalBeat = notes.at(-1).tick / 2;
    if (finalBeat + 1 > slot) throw Error('乐句超出音轨分段');
    // 上墙两下木击作引子。口令「Ready」与「GO」落在第 2、4 拍的重拍上。
    kit(base, 76, .075, 84); kit(base + .5, 77, .075, 73);
    bass(base, 41, .38, 86); pluck(base + .5, 60, .15, 65);
    for (let b = 1; b < finalBeat; b++) {
      const chord = b < 4 ? [53, 57, 62] : [50, 55, 58]; // F6 / Gm7
      const root = b < 4 ? 41 : 43;
      // 准备阶段（前四拍）鼓和贝斯收一点，把口令语音让出来；第一箭之后推满。
      const lift = b < 4 ? 0.8 : 1;
      kit(base + b, 36, .12, Math.round((b % 2 ? 103 : 92) * lift));
      if (b % 2 === 0) { kit(base + b, 38, .10, Math.round(82 * lift)); kit(base + b + .014, 39, .09, Math.round(57 * lift)); }
      bass(base + b, root, .35, Math.round(90 * lift)); bass(base + b + .75, root + (b % 2 ? 7 : 12), .15, Math.round(72 * lift));
      for (const n of chord) keys(base + b + .5, n, .21, Math.round(69 * lift));
      pluck(base + b + .25, chord[2] + 12, .10, 57 + visit * 2);
      if (b % 2) kit(base + b + .75, 63, .085, Math.round(56 * lift));
    }
    for (const n of notes) {
      const beat = base + n.tick / 2, note = pitch[n.key];
      lead(beat, note, n.key === 'down' ? .54 : .32, n.key === 'up' ? 116 : 109);
      hook(beat, note, .20, n.key === 'down' ? 97 : 77);
    }
    // 末拍 ↓ 落在第 12 拍：重鼓 + 贝斯落回 F；第 13 拍再补一下轻鼓和切分和弦，留两拍自然收住。
    kit(base + finalBeat, 36, .15, 106); bass(base + finalBeat, 41, .57, 98);
    kit(base + finalBeat + 1, 36, .12, 84); bass(base + finalBeat + 1, 41, .35, 78);
    for (const n of [53, 57, 62]) keys(base + finalBeat + 1.5, n, .21, 60);
  }
  const stem = path.join(dest, `wall-dj-${bpm}`);
  fs.writeFileSync(stem + '.score.json', JSON.stringify({ bpm, bars: count * slot / 4, beatsPerBar: 4, tracks }));
  run(process.execPath, [path.resolve(tools, 'scripts/music.mjs'), '--score', stem + '.score.json', '--out', stem + '.wav']);
  // 无编码器填充；十关各用自身速度渲染，不靠播放倍率升调。
  run('ffmpeg', ['-nostdin', '-v', 'error', '-n', '-i', stem + '.wav', '-map_metadata', '-1', '-ar', '32000', '-sample_fmt', 's16', '-c:a', 'flac', stem + '.flac']);
}
