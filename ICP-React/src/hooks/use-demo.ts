/**
 * 只有从首页点“运行监控演示”或在离线工作台主动启动时，才顺序登录、查询、监控。
 * 每步由对应的状态变化推进，避免基于固定延迟猜测登录完成或 StrictMode 重复发起。
 */
import { useEffect, useRef, useState } from 'react';
import type { Snapshot } from '@/session';
import type { Services } from '@/services';

export function useDemo(state: Snapshot, services: Services | undefined, auto: boolean) {
  const phase = useRef(auto ? 'start' : 'idle');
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
      services.query.cameras();
      return;
    }
    if (phase.current === 'query' && state.isLoggedIn && state.queryStatus === 'complete') {
      phase.current = 'idle';
      if (state.cameras[0]) services.video.monitor(state.cameras[0].target, 0, '1080P', 'normal');
      setRunning(false);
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
