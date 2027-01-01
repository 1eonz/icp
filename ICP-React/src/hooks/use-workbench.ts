/**
 * 组件只订阅页面快照。加载接口样例与共享会话各自管理就绪状态，
 * 重试或卸载时忽略过期的目录请求，不登出也不重建正在使用的播放器。
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ApiEntry } from '@/contracts/mock';
import type { PageSession } from '@/session';
import { loadCatalog } from '@/runtime/mock/catalog';
import { createServices } from '@/services';

export function useWorkbench(session: PageSession) {
  // 纯事件由日志和输出区消费，只有业务变化才更新目录和播放墙。
  const state = useSyncExternalStore(session.subscribe, session.getView);
  const [catalog, setCatalog] = useState<ApiEntry[]>([]);
  const [error, setError] = useState('');
  const [revision, retry] = useState(0);
  useEffect(() => {
    let current = true;
    loadCatalog(state.profile)
      .then((entries) => {
        if (current) {
          setCatalog(entries);
          setError('');
        }
      })
      .catch(() => {
        if (current) setError('接口样例加载失败，请检查站点的 mock/data 目录。');
      });
    return () => {
      current = false;
    };
  }, [state.profile, revision]);
  const services = useMemo(() => (catalog.length ? createServices(session, catalog) : undefined), [session, catalog]);
  return { state, services, catalog, error, retry: () => retry((value) => value + 1) };
}
