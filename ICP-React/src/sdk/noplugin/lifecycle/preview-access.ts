/**
 * 本地 WebCodecs 预览的 Annex B 访问单元判断。旧 WASM 用首个 NAL 的编号汇报帧型，
 * 其中 H.264 的 SPS/PPS 与 H.265 的 VPS/SPS/PPS 也可能报告成独立画面。
 * 这里只读压缩字节，透传、录制仍使用原始视图、帧型和时标。每路各持有一份短暂的参数集。
 */
const maxParameterBytes = 64 * 1024;

/** 返回三或四字节起始码的首字节位置。正常预测帧的第一段就是图像，不扫描后续压缩数据。 */
function nextUnit(bytes: Uint8Array, offset: number) {
  for (let i = offset; i + 3 < bytes.length; i++) {
    if (bytes[i] !== 0 || bytes[i + 1] !== 0) continue;
    if (bytes[i + 2] === 1 || (bytes[i + 2] === 0 && bytes[i + 3] === 1 && i + 4 < bytes.length)) return i;
  }
  return -1;
}

/** 每个解码实例各自保存跨时标参数，解码线程恢复或独立播放器退出时清空。 */
export class PreviewAccess {
  private h264?: boolean;
  private pending?: Uint8Array<ArrayBuffer>;
  private used = 0;
  private prefixBytes = 0;
  hasRoot = false;

  /**
   * true 表示首个图像切片为独立访问点，false 表示依赖先前画面，undefined 表示本次没有可用图像头。
   * H.264 以 SPS、H.265 以 VPS 开始新一组参数，编码格式改变时自动清空。此处只识别头，
   * 图像是否完整及参数取值是否可用仍由组帧器和浏览器判断。不能把 WASM 堆视图留到下次回调。
   */
  inspect(bytes: Uint8Array, h264: boolean) {
    if (this.h264 !== h264) {
      this.reset();
      this.h264 = h264;
    }
    this.prefixBytes = 0;
    let start = nextUnit(bytes, 0);
    const headerBytes = h264 ? 1 : 2;
    let parameter = false;
    while (start !== -1) {
      const position = start + (bytes[start + 2] === 1 ? 3 : 4);
      const header = bytes[position]!;
      // 两种格式的首位都必须为 0。H.265 第二字节低三位为 temporal_id_plus1，0 为非法值。
      if (position + headerBytes >= bytes.length || header & 128 || (!h264 && !(bytes[position + 1]! & 7))) return;
      const type = h264 ? header & 31 : (header >>> 1) & 63;
      if (h264 ? type >= 1 && type <= 5 : type <= 31) {
        // 只有实际跳过这张图时才需要保存同包的前置参数，正常整帧不引入额外复制。
        if (parameter) this.prefixBytes = start;
        return h264 ? type === 5 : type >= 16 && type <= 21;
      }
      if (type === (h264 ? 7 : 32)) {
        this.hasRoot = true;
        this.pending = undefined;
        this.used = 0;
      }
      if (h264 ? type === 7 || type === 8 : type >= 32 && type <= 34) parameter = true;
      start = nextUnit(bytes, position + headerBytes);
    }
    if (parameter) this.append(bytes);
  }

  /** 当前预测帧确实被跳过时同步调用，只保留图像之前的参数，绝不重送已丢弃的预测切片。 */
  skipPicture(bytes: Uint8Array) {
    if (!this.prefixBytes) return;
    this.append(bytes.subarray(0, this.prefixBytes));
    this.prefixBytes = 0;
  }

  /** 小参数连续到达时按需倍增，避免每段都复制整个历史。总量超过上限则撤销整组，等待新的参数。 */
  private append(bytes: Uint8Array) {
    const required = this.used + bytes.length;
    if (required > maxParameterBytes) {
      this.reset();
      return;
    }
    const previous = this.pending;
    if (!previous || required > previous.length) {
      const capacity = Math.min(maxParameterBytes, Math.max(required, previous ? previous.length * 2 : 128));
      this.pending = new Uint8Array(capacity);
      if (previous) this.pending.set(previous.subarray(0, this.used));
    }
    this.pending!.set(bytes, this.used);
    this.used = required;
  }

  /**
   * 正常整帧原样借给 EncodedVideoChunk。只有独立参数组需要在下一张可解码画面前合并一次。
   * 等待期被跳过的预测帧不能取走这份参数。调用方同步使用返回视图，原参数副本此后可回收。
   */
  forDecode(bytes: Uint8Array) {
    this.prefixBytes = 0;
    if (!this.pending) return bytes;
    const input = new Uint8Array(this.used + bytes.length);
    input.set(this.pending.subarray(0, this.used));
    input.set(bytes, this.used);
    this.pending = undefined;
    this.used = 0;
    return input;
  }

  /** 换代、上游更换格式或显式退出时，不允许旧参数混入新画面。 */
  reset() {
    this.h264 = undefined;
    this.hasRoot = false;
    this.pending = undefined;
    this.used = 0;
    this.prefixBytes = 0;
  }
}
