/**
 * 可选的会议合成流复核。独立使用现有 JS 组帧器和本机 FFmpeg，绕开 SDK 的原生组帧、解码及画布。
 * 只向子进程的匿名管道写 H.264，禁止传原始文件名、混音、索引或包头。标准输出只保留计数。
 */
import { spawnSync } from 'node:child_process';
import { recordingFiles } from '../../build/recording.ts';
import { createH264Assembler } from '../../src/runtime/media/h264-assembler.ts';
import { readRecording, RecordingError } from '../../src/runtime/mock/recording/format.ts';

/**
 * 输入为 readRecording 校验且去头后的单路会议包体。按 90 kHz 视频时标切换提交上一组，
 * 忽略中间穿插的音频和首个 SPS 前的预测片。文件末组可能没录完整，和 RtpFrame.push 一样不补尾。
 * 组帧器依赖 Marker，故仅在本次私有副本按下一视频包的时标设置结束位，保留原 RTP 序号。
 */
export function conferenceAnnexB(body: ArrayBuffer) {
  const view = new DataView(body);
  const pictures: Buffer[] = [];
  let keyFrames = 0;
  let groups = 0;
  const assemble = createH264Assembler(
    (frame, key) => {
      // 下一组会复用组帧空间。只在本机核验进程持有压缩图像的独立副本，不能把视图延用到下一张。
      pictures.push(Buffer.from(frame));
      if (key) keyFrames++;
    },
    () => {
      throw new RecordingError('本次对照只支持固定头 H.264 单 NAL 与 FU-A，或组帧已超限');
    },
  );
  let previous: Uint8Array | undefined;
  let timestamp = 0;
  for (let offset = 0; offset < body.byteLength;) {
    const length = view.getUint32(offset, true);
    const packet = new Uint8Array(body, offset + 12, length);
    const current = view.getUint32(offset + 16);
    offset += 12 + length;
    if ((packet[1]! & 127) !== 102) continue;
    if (previous) {
      const complete = current !== timestamp;
      previous[1] = complete ? 102 | 128 : 102;
      assemble(previous);
      if (complete) groups++;
    } else if ((packet[12]! & 31) !== 7) continue;
    previous = packet;
    timestamp = current;
  }
  // 该对照要求从首组参数开始每个完整时标都得到一张图，不允许因组帧器自愈跳过损坏部分而误报通过。
  if (!keyFrames || groups !== pictures.length) throw new RecordingError('参数集后存在未成图的时标或缺少关键帧');
  return { bytes: Buffer.concat(pictures), groups, keyFrames };
}

/**
 * 仅接受一份会议录制。FFmpeg 只读管道，开启严格报错并解到空输出。任意输入缺失、解码报错、
 * 帧数不符和超时都以失败退出，避免在控制台泄漏第三方进程的原始诊断或落盘保存画面。
 */
async function verifyConference(directory: string) {
  const files = await recordingFiles(directory);
  const summaries = await readRecording(files, 'verify');
  if (summaries.length !== 1 || !summaries[0]!.summary.audioPackets || summaries[0]!.summary.sequenceBreaks)
    throw new RecordingError('请选择一份视频序号连续的单路会议录制');
  const [route] = await readRecording(files, 'preview');
  if (!route || JSON.stringify(route.summary) !== JSON.stringify(summaries[0]!.summary))
    throw new RecordingError('读入期间录制发生变化');
  const { bytes, groups, keyFrames } = conferenceAnnexB(await route.body.arrayBuffer());
  const env = { ...process.env };
  // 主机可能为命令行设置了自动日志。此次不写 FFmpeg 报告，也不经过 shell 解释路径。
  delete env.FFREPORT;
  const result = spawnSync(
    env.ICP_FFMPEG || 'ffmpeg',
    [
      '-hide_banner',
      '-nostdin',
      '-loglevel',
      'error',
      '-nostats',
      '-progress',
      'pipe:1',
      '-xerror',
      '-err_detect',
      'explode',
      '-threads',
      '1',
      '-protocol_whitelist',
      'pipe',
      '-f',
      'h264',
      '-i',
      'pipe:0',
      '-map',
      '0:v:0',
      '-an',
      '-f',
      'null',
      '-',
    ],
    { env, input: bytes, windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024 },
  );
  if (result.error) throw new RecordingError('请检查本机 FFmpeg 路径、执行权限或三分钟超时');
  const progress = result.stdout.toString('utf8');
  const frames = Number([...progress.matchAll(/^frame=(\d+)\r?$/gm)].at(-1)?.[1]);
  if (result.status !== 0 || result.stderr.length || !progress.includes('progress=end') || frames !== groups)
    throw new RecordingError('FFmpeg 报错、提前结束或解码帧数与时间戳分组数不符');
  console.log('FFmpeg 严格解码通过', JSON.stringify({ groups, frames, keyFrames }));
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3)
      throw new RecordingError('用法：node tests/baseline/conference-ffmpeg.ts <本机会议目录>');
    await verifyConference(process.argv[2]!);
  } catch (error) {
    console.error(error instanceof RecordingError ? error.message : '本机会议复核未完成');
    process.exitCode = 1;
  }
}
