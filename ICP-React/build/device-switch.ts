/**
 * 只在多窗口 .090 的采集组合中处理查询与切换声卡。两个原型方法共享一条历史设备摘要，
 * 不能把已删除的参数 cid 当成媒体连接的键，也不能改变旧查询单条设备结果的字段、顺序与省略规则。
 */
import { observeDevices } from '../src/sdk/bridge/device-switch.ts';
import { replaceOnce } from './replace-once.ts';

/** 输入先经 SHA-256 检查，再逐处核对已审阅的原语句。缺失、重复或方法边界变化均拒绝装配。 */
export function withDeviceSwitch(source: string) {
  const first = 'ICPSDK_Dispatch_NoPlugin.prototype.querySoundDevice_wrequst = function(param){';
  const after = 'ICPSDK_Dispatch_NoPlugin.prototype.stopAllRingtones_wrequst = function () {';
  const start = source.indexOf(first);
  const end = source.indexOf(after, start);
  if (start < 0 || end <= start || source.includes('icpSoundSnapshot')) throw new Error('声卡处理器边界不匹配');
  const original = source.slice(start, end);
  let body = original;
  /** 限制原样替换范围，不能碰到其它业务的延时任务、设备查询或共享线程消息。 */
  function replace(before: string, next: string) {
    body = replaceOnce(body, before, next);
  }

  // 锁定版会在清掉 param.cid 后才写入 undefined 键。该记录没有 number，且多路共用最后一次结果。
  // 保留这条查询摘要，屏蔽对真实媒体表的写入。不能改成一条连接一个设备，否则查询数量也会改变。
  replace('_mediaWssMap.forEach((value, key) => {', 'const appendDevice = (value) => {');
  const fallback = 'if (devices.length === 0 && cloudICP.config["devInfo"]) {';
  const target = body.indexOf(fallback);
  const tail = body.lastIndexOf('});', target);
  if (tail < 0 || body.slice(tail + 3, target).trim()) throw new Error('无法核对声卡查询的回退入口');
  replace(
    body.slice(tail, target + fallback.length),
    '};\n_mediaWssMap.forEach(appendDevice);\nif (icpSoundSnapshot) appendDevice(icpSoundSnapshot);\n' + fallback,
  );
  const enumerate = 'const deviceList = await VideoCapture.getDevices();';
  replace(enumerate, 'const isActive = observeDevices(_mediaWssMap, param["cid"]);\n' + enumerate);
  // 原回执先于定时器。挂断和同号重开都只取消过期的本地操作，不补发或推迟结果。
  const change = 'device[switchFunction](deviceId);';
  const check = 'if (!isActive(deviceType, device)) return;';
  replace(change, check + '\n' + change + '\n' + check);
  replace('const oldInfo = _mediaWssMap.get(param["cid"]) || {};', 'const oldInfo = icpSoundSnapshot || {};');
  replace('_mediaWssMap.set(param["cid"], {', 'icpSoundSnapshot = ({');
  // IIFE 将内部状态与检查函数限制在这两个方法内，避免给 window、SDK 实例或原型增加属性。
  return replaceOnce(
    source,
    original,
    ';(() => {\nlet icpSoundSnapshot;\n' + observeDevices.toString() + '\n' + body + '})();\n',
  );
}
