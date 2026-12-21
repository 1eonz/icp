/**
 * 通过 Vite 按原文引入独立处理器，仍在本地 Blob 中注册，不增加上级资源请求或服务配置。
 * 每次 addModule 一份地址，完成、失败、挂断或同实例重开都会撤销。过期的 finally 不能撤走新地址。
 */
import source from './pcm-worklet.js?raw';
const addresses = new WeakMap();

/** 仅撤销当前录音器仍持有的地址。关闭和加载完成可任意排序。 */
export function releaseWorklet(recorder) {
  const url = addresses.get(recorder);
  if (!url) return;
  addresses.delete(recorder);
  URL.revokeObjectURL(url);
}

/** 调用方在 await 返回后仍须核对采集代号。注册失败继续由原录音器回退到 ScriptProcessor。 */
export async function loadWorklet(recorder, worklet) {
  releaseWorklet(recorder);
  const url = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
  addresses.set(recorder, url);
  try {
    await worklet.addModule(url);
  } finally {
    if (addresses.get(recorder) === url) releaseWorklet(recorder);
  }
}
