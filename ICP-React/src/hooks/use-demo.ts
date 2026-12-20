/**
 * 只有从首页点“运行监控演示”或在离线工作台主动启动时，才顺序登录、查询、监控。
 * 每步由对应的状态变化推进，避免基于固定延迟猜测登录完成或 StrictMode 重复发起。
 */
import { useEffect, useRef, useState } from 'react';
import type { Snapshot } from '@/session';
import type { Services } from '@/services';

export function useDemo(state: Snapshot, services: Services | undefined, auto: boolean) {
  const phase = useRef(auto ? 'start' : 'idle');
  // 一键演示只能使用它自己发起的那次查询。用户改查分页、登出或改换会话后不得代为打开新设备。
  const demoQuery = useRef<string | undefined>(undefined);
  const [running, setRunning] = useState(auto);
  useEffect(() => {
    if (!running || !services || state.source !== 'mock' || state.status !== 'ready') return;
    if (phase.current === 'start') {
      if (!state.isLoggedIn && state.pageRole !== 'main') {
        phase.current = 'idle';
        setRunning(false);
        return;
      }
      phase.current = 'login';
      if (!state.isLoggedIn) {
        services.auth.login('8800001', '');
        return;
      }
    }
    if (phase.current === 'login' && state.isLoggedIn) {
      phase.current = 'query';
      demoQuery.current = services.query.cameras();
      return;
    }
    if (phase.current === 'query') {
      const current = state.isLoggedIn && !!demoQuery.current && state.queryId === demoQuery.current;
      if (current && state.queryStatus === 'loading') return;
      phase.current = 'idle';
      if (current && state.queryStatus === 'complete' && state.cameras[0]) {
        services.video.monitor(state.cameras[0].target, 0, '1080P', 'normal');
      }
    }
    if (state.error || phase.current === 'idle') setRunning(false);
  }, [services, running, state]);
  return {
    running,
    begin: () => {
      phase.current = 'start';
      setRunning(true);
    },
  };
}
