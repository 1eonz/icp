/**
 * 等原型全部登记后再安装建链与提前释放保护。只接管既有多窗口免插件模式，不替换其它模式的入口。
 * 1006 只有采集器时也可以建链成功，必须同时核对连接、采集器和当前通话表记录。
 */
icpMediaLifecycle.bindMediaOpening(
  ICPSDK_Dispatch_NoPlugin.prototype,
  icpMediaLifecycle.installOpeningRelease,
  releaseMediaSdkServerWs,
  () => typeof cloudICP !== 'undefined' && cloudICP?.config?.mode === 'explore_more',
  (cid, link, capture) => {
    const item = _mediaWssMap.get(cid);
    return (
      !!capture && item?.capture === capture && item.connect === link && link.readyState === 1 && !link.closedByRelease
    );
  },
);
