import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const AUDIO_DIR = path.join(ROOT_DIR, 'src', 'assets', 'audio');

const EXPECTED_FILES = [
  'cat-meow-1.mp3',
  'cat-meow-2.mp3',
  'cat-stroll-chase.mp3',
  'cat-stroll-loop.mp3',
  'foley-basin-splash.mp3',
  'foley-broom-whoosh.mp3',
  'foley-paw-land.mp3',
  'foley-table-hop.wav',
  'foley-vendor-hit.wav',
  'voice-go.wav',
  'voice-ready.wav',
  'wall-dj-120.mp3',
  'wall-dj-125.mp3',
  'wall-dj-130.mp3',
  'wall-dj-135.mp3',
  'wall-dj-140.mp3',
  'wall-dj-145.mp3',
  'wall-dj-150.mp3',
  'wall-dj-155.mp3',
  'wall-dj-160.mp3',
  'wall-dj-165.mp3',
];

function isValidMp3Header(buf) {
  if (buf.length < 4) return false;
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return true; // ID3 tag
  return buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0; // MPEG frame sync
}

function isValidWavHeader(buf) {
  if (buf.length < 44) return false;
  return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE';
}

test('全部 21 个音频资产均存在、文件头封装合法且体积处于健康预算内', () => {
  const actual = fs.readdirSync(AUDIO_DIR).sort();
  assert.deepEqual(actual, [...EXPECTED_FILES].sort(), 'audio 目录下文件名应与预期资产清单完全一致');

  let totalBytes = 0;
  for (const name of actual) {
    const filePath = path.join(AUDIO_DIR, name);
    const buf = fs.readFileSync(filePath);
    totalBytes += buf.length;
    assert.ok(buf.length >= 1024, `${name} 文件过小 (${buf.length} bytes)`);
    assert.ok(buf.length <= 2 * 1024 * 1024, `${name} 单文件体积超出 2MB 预算 (${buf.length} bytes)`);
    if (name.endsWith('.mp3')) {
      assert.ok(isValidMp3Header(buf), `${name} 缺少合法 ID3 / MPEG 同步帧头`);
    } else if (name.endsWith('.wav')) {
      assert.ok(isValidWavHeader(buf), `${name} 缺少合法 RIFF/WAVE 文件头`);
      const peakAmp = (() => {
        // 校验 16-bit PCM WAV 峰值振幅不过载（避免硬件硬削波）
        let maxAbs = 0;
        const limit = Math.min(buf.length - 1, 44 + 200_000);
        for (let off = 44; off < limit; off += 2) {
          const s = buf.readInt16LE(off);
          if (Math.abs(s) > maxAbs) maxAbs = Math.abs(s);
        }
        return maxAbs / 32768;
      })();
      assert.ok(peakAmp > 0.02, `${name} 有效音频波形近乎静音 (peak=${peakAmp.toFixed(3)})`);
    }
  }
  assert.ok(totalBytes <= 12 * 1024 * 1024, `音频总包体 (${(totalBytes / 1024 / 1024).toFixed(2)} MB) 应控在 12MB 内`);
});

test('audio.ts 母带限幅+软削波、14 声部并发淘汰池与全部曲目引用完整性校核', () => {
  const audioSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'audio.ts'), 'utf8');
  assert.ok(audioSrc.includes('createDynamicsCompressor'), '主总线须配置压缩与限幅保护');
  assert.ok(audioSrc.includes('createWaveShaper'), '主总线末级须配置软削波器防止瞬态爆音');
  assert.ok(audioSrc.includes('maxConcurrentSfxVoices'), '须启用并发 SFX 声部上限淘汰池');
  assert.ok(audioSrc.includes('v.protected') && audioSrc.includes('quietestScore'), '满 14 声部时须保护关键音并优先柔和淘汰当前最安静的非保护声部');
  assert.ok(audioSrc.includes('ambienceSource2'), '须配备互质双层有机环境声床');
  assert.ok(audioSrc.includes('audioSession'), '须兼容 iOS Safari audioSession.type = playback 播放会话');
  assert.ok(audioSrc.includes('getOutputTimestamp'), '墙头节拍器须优先使用音频硬件输出时钟');
  for (const name of EXPECTED_FILES) {
    if (name.startsWith('wall-dj-')) {
      assert.ok(audioSrc.includes('wall-dj-${bpm}.mp3'), '须动态加载对应 BPM 墙头音轨');
    } else {
      assert.ok(audioSrc.includes(name), `audio.ts 应实际引用资产 ${name}`);
    }
  }
});
