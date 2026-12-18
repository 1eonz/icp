/**
 * .090 免插件本地设备切换的有效期，供页面经典脚本的 100 ms 延时任务使用。
 * 只捕获原连接和两个设备的身份，枚举、匹配、上级回执、实际的设备调用仍由原方法负责。
 */
type DeviceType = 'capture' | 'player';
type MediaEntry = {
  connect?: { readyState?: number; closedByRelease?: boolean } | null;
  player?: object | null;
  capture?: object | null;
};

/**
 * 在异步枚举前记录原始 cid，保留字符串和数字的区别。返回的检查函数在每次操作前后读取当前登记。
 * 组呼换权可能只替换某个设备，不能只按号码、连接或整条记录的引用判断。
 */
export function observeDevices(map: ReadonlyMap<string | number, MediaEntry>, cid: string | number) {
  const entry = map.get(cid);
  const connection = entry?.connect;
  const devices = { capture: entry?.capture, player: entry?.player };
  return (kind: DeviceType, device: object) => {
    const current = map.get(cid);
    return !!(
      connection &&
      connection.readyState === 1 &&
      !connection.closedByRelease &&
      current?.connect === connection &&
      device &&
      devices[kind] === device &&
      current[kind] === device
    );
  };
}
