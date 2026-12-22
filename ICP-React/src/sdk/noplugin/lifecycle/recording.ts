/**
 * 为 SDK 内部麦克风和循环广播保留完整录音。采样回调由浏览器决定块长，编码器另按 160 样本封装，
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

// 广播每包 4096 个样本。最多索引约 262 秒，不为不重复的长文件持续扩大查找表。
const maxIndexedPackets = 512;

/** 整包生成查找键，找到候选包后还要逐样本确认。键相同绝不能作为音频相同的证据。 */
function packetKey(packet: Int16Array) {
  let key = 0;
  for (let i = 0; i < packet.length; i++) key = (Math.imul(key, 31) + packet[i]!) | 0;
  return key;
}

/** 只合并完全相同的波形，单个量化单位的差异和边界零填充也保留。 */
function sameSamples(previous: Int16Array, packet: Int16Array) {
  for (let i = 0; i < packet.length; i++) if (previous[i] !== packet[i]) return false;
  return true;
}

/**
 * WAV 和 AMR 每轮都从浏览器采样节点重新交付。每段广播独立保存有序包引用，内部副本不对外借出。
 * 文件或分包偏移变化时按真实样本增加存储，不能按文件名、轮次或总时长推测内容相同。
 */
export class BroadcastRecording {
  private readonly packets: Int16Array[] = [];
  private readonly recent = new Map<number, Int16Array>();

  /** 广播节点固定输出 4096 样本，外部改用其它包长时由录音器展开原数组接管。 */
  get samples() {
    return this.packets.length * maxInputSamples;
  }

  /** 返回原包下标。索引淘汰仅影响后续查重，已保存的录音仍可完整同步读取。 */
  append(packet: Int16Array) {
    if (packet.length !== maxInputSamples) return -1;
    const key = packetKey(packet);
    const candidate = this.recent.get(key);
    if (candidate && sameSamples(candidate, packet)) return this.packets.push(candidate) - 1;
    if (!candidate && this.recent.size >= maxIndexedPackets) this.recent.delete(this.recent.keys().next().value!);
    const copy = packet.slice();
    this.recent.set(key, copy);
    return this.packets.push(copy) - 1;
  }

  /** 每次同步读取都构造一份完整的独立采样序列。 */
  exportSamples() {
    if (!this.samples) return null;
    const output = new Int16Array(this.samples);
    this.packets.forEach((packet, index) => output.set(packet, index * maxInputSamples));
    return output;
  }

  /** 还原外部可独立转移、原地修改的逐包数组。 */
  expand() {
    return this.packets.map((packet) => packet.slice());
  }
}
