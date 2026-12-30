/**
 * 原 SDK 可以每秒通知几十次音视频，原始字节、账号和外部错误文本都只能在调用栈内借用。
 * 工作台按页面合计一秒内各格式的通知次数。失败单独即时显示，不代替平台通话释放或开关回执。
 */
import { fields, type Fields } from '@/contracts/runtime';

// 日志允许展示 summary 短文本，只认可本工程固定的本机提示。未知插件错误不可带入设备名或网络地址。
const reasons = new Set([
  '用户拒绝访问媒体设备',
  '未找到指定的媒体设备',
  '无法满足指定的媒体约束',
  '浏览器不支持 getUserMedia API',
  '资源文件加载失败',
  '语音采集初始化失败',
  '视频采集初始化失败',
  '解码线程恢复失败',
  // 监控三次重建都没有首画时提示上级，保留用户按原号释放的入口，不将此摘要当成通话结束。
  '监控媒体连接恢复失败',
  '媒体收包线程异常退出',
  '媒体收包线程加载失败',
  'playerContainerID dom not found in 3000ms',
]);

/** 每次建立新计数，避免后续通知改写已投递的快照。typedBytes 只计可确定长度的二进制。 */
function newCounts() {
  return { count: 0, pcm: 0, h264: 0, h265: 0, other: 0, typedBytes: 0 };
}

/** 每个原 SDK 会话只持有一个计时器。登出清空旧批次，离页后即使旧 SDK 回调仍被调用也不再调度。 */
export function createMediaSummary(report: (summary: Fields) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let counts = newCounts();
  let closed = false;

  /** 先摘下旧批次再通知工作台，避免日志订阅同步重入时合并到已发布的记录。 */
  function flush() {
    timer = undefined;
    const batch = counts;
    counts = newCounts();
    if (!closed && batch.count) report({ rsp: '0', summary: '媒体透传统计', ...batch });
  }

  /** 登出后可以在同页重新登录，不保留任何上一会话的统计。 */
  function reset() {
    clearTimeout(timer);
    timer = undefined;
    counts = newCounts();
  }

  return {
    /** 只读取原回调的格式和有效长度。插件字符串不做解码，实际长度未知，仍计一次通知。 */
    receive(data: unknown) {
      if (closed) return;
      const event = fields(data);
      const value = fields(event.value);
      if (event.rsp !== '0' && event.rsp !== 0) {
        const desc = value.desc;
        const summary = typeof desc === 'string' && reasons.has(desc) ? desc : '媒体处理失败';
        report({ rsp: '-1', summary });
        return;
      }
      counts.count++;
      if (value.format === 'PCM') counts.pcm++;
      else if (value.format === 'H264') counts.h264++;
      else if (value.format === 'H265') counts.h265++;
      else counts.other++;
      const bytes = value.data;
      if (ArrayBuffer.isView(bytes) || bytes instanceof ArrayBuffer) counts.typedBytes += bytes.byteLength;
      if (timer === undefined) timer = setTimeout(flush, 1000);
    },
    reset,
    /** 关闭仅撤销页面自己的任务，不动原事件表和其它标签持有的共享端口。 */
    close() {
      closed = true;
      reset();
    },
  };
}
