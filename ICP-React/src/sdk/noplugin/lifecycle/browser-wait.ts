/**
 * 页端经典脚本与播放器各自打入同一段本地能力查询逻辑，不新增加载路径。
 * 此上限仅面向无交互的浏览器查询和本地设备就绪等待，不改变服务器重试时钟，也不代替用户响应权限弹窗。
 */
const browserProbeMs = 3000;

/** 超时拒绝并丢弃迟到结果。对底层 Promise 同时登记失败分支，避免超时后浏览器再拒绝造成未处理异常。 */
export function browserProbe<T>(query: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DOMException('浏览器能力查询超时', 'TimeoutError')), browserProbeMs);
    Promise.resolve(query).then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
