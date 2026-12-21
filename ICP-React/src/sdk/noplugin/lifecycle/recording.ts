/**
 * 只为 SDK 内部麦克风合并录音。采样回调由浏览器决定块长，编码器另按 160 样本封装，
 * 不能把两者当作同一个边界。旧 getRecordData() 仍可随时同步取回全部有符号 16 位样本。
 * 每个块最多保存约两秒的 8 kHz 单声道声音，所有采样严格为零时只记长度，不按听感丢弃弱声。
 */
const blockLimit = 2 * 8000;
// AudioWorklet 常用 128 样本渲染量子，旧 ScriptProcessor 主线程一次最多交付 4096 个样本。
// 只对核对过的采集范围启用合并。外部自定义块或不完整的尾包保留逐包数组。
const minInputSamples = 128;
const maxInputSamples = 4096;

interface RecordingBlock {
  capacity: number;
  samples: number;
  packets: number;
  firstSize: number;
  sizes?: number[];
  pcm?: Int16Array;
}

/** 以首个输入块的整数倍留出空间。即便是每次 4096 样本的回退录音，也不会在每块末尾留下大片空位。 */
function createBlock(firstSize: number): RecordingBlock {
  return {
    capacity: Math.floor(blockLimit / firstSize) * firstSize,
    samples: 0,
    packets: 0,
    firstSize,
  };
}

/** 仅在首次出现非零样本时申请 PCM 存储。不可复用播放端静音阈值，否则导出时弱音无法还原。 */
function containsAudio(packet: Int16Array) {
  for (let i = 0; i < packet.length; i++) if (packet[i] !== 0) return true;
  return false;
}

/** 每段录音独立持有。原回调、采样率、编码时机和设备生命周期不经过本类。 */
export class MicrophoneRecording {
  private readonly blocks: RecordingBlock[] = [];
  private packets = 0;
  private totalSamples = 0;

  /** 已存入的实际样本数。包含尚未凑满一帧的尾部，暂停期间不补静音。 */
  get samples() {
    return this.totalSamples;
  }

  /**
   * 追加一块浏览器采集结果，返回原回调从零开始的下标。返回 -1 时由调用者恢复逐包路径。
   * 同一块不跨分段，常见固定长度只记个数。降采样造成包长交替时才保存每个输入块的边界。
   */
  append(packet: Int16Array) {
    const size = packet.length;
    if (size < minInputSamples || size > maxInputSamples) return -1;
    let block = this.blocks.at(-1);
    if (!block || block.samples + size > block.capacity) {
      block = createBlock(size);
      this.blocks.push(block);
    }
    if (!block.sizes && block.firstSize !== size) block.sizes = Array(block.packets).fill(block.firstSize);
    block.sizes?.push(size);
    if (!block.pcm && containsAudio(packet)) block.pcm = new Int16Array(block.capacity);
    // 新数组在首次有声位置之前默认为零。保存副本后，当前采集包可直接用于本次同步编码。
    block.pcm?.set(packet, block.samples);
    block.samples += size;
    block.packets++;
    this.totalSamples += size;
    return this.packets++;
  }

  /** 与旧 getRecordData 一致，空录音返回 null，每次读取都得到独立、长度准确的副本。 */
  exportSamples() {
    if (this.packets === 0) return null;
    const output = new Int16Array(this.samples);
    let offset = 0;
    for (const block of this.blocks) {
      if (block.pcm) output.set(block.pcm.subarray(0, block.samples), offset);
      offset += block.samples;
    }
    return output;
  }

  /**
   * 上级读取 pcmBuffer、替换处理回调或输入不在已验证范围时，一次性恢复原始包边界。
   * 每包使用独立缓冲区，上级转移某包的 ArrayBuffer 不会分离其余录音。
   */
  expand() {
    const result: Int16Array[] = [];
    for (const block of this.blocks) {
      let offset = 0;
      for (let i = 0; i < block.packets; i++) {
        const size = block.sizes?.[i] ?? block.firstSize;
        result.push(block.pcm ? block.pcm.slice(offset, offset + size) : new Int16Array(size));
        offset += size;
      }
    }
    return result;
  }
}
