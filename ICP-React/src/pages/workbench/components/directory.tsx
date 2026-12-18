/** 查询结果与接口目录共用侧栏，筛选只改变列表，不干扰通话与消息订阅。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Select, type InputRef } from 'antd';
import { SearchOutlined, VideoCameraOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons';
import type { ApiEntry } from '@/contracts/mock';
import { filterCatalog, findDuplicates } from '@/runtime/mock/catalog';
import type { Snapshot } from '@/session';
import { containers } from '@/services/monitor';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  catalog: ApiEntry[];
  selected: string;
  onSelect: (entry: ApiEntry) => void;
  onTarget: (target: string) => void;
  onQuery: () => void;
  target: string;
}
const domains: Record<string, string> = {
  auth: '认证',
  query: '查询',
  video: '视频',
  voice: '语音',
  conf: '会议',
  group: '群组',
  device: '设备',
  sms: '短信',
  gis: '定位',
  ai: 'AI',
};

/** 目录按真实 dispatch 域筛选。不可调用的样例保留可读，方便核对模式差异和原页面功能。 */
export default function Directory({ state, catalog, selected, onSelect, onTarget, onQuery, target }: Props) {
  const [api, setApi] = useState(false);
  const [search, setSearch] = useState('');
  const [domain, setDomain] = useState('');
  const searchRef = useRef<InputRef>(null);
  // 使用带修饰键的组合，避免输入中文、编辑 JSON 或操作原 UMP 组件时被单字符快捷键抢焦点。
  useEffect(() => {
    if (state.source !== 'mock') return;
    const focusSearch = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || event.altKey || event.shiftKey) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // 放大监控墙后目录只隐藏不卸载。此时不拦截浏览器快捷键，也不把焦点移到不可见的输入框。
      if (!searchRef.current?.input?.getClientRects().length) return;
      event.preventDefault();
      searchRef.current.focus({ cursor: 'all' });
    };
    document.addEventListener('keydown', focusSearch);
    return () => document.removeEventListener('keydown', focusSearch);
  }, [state.source]);
  const rows = useMemo(() => {
    const matches = filterCatalog(catalog, search);
    return domain ? matches.filter((row) => row.domain === domain) : matches;
  }, [catalog, search, domain]);
  const matches = useMemo(() => findDuplicates(catalog), [catalog]);
  const cameras = state.cameras.filter((row) => row.name.includes(search) || row.target.includes(search));
  // 只标记本页普通监控的接通窗口。不能用设备列表推断在线状态，也不能把视频电话和轮巡算进来。
  const watching = new Map<string, number>();
  for (const call of state.calls) {
    const index = containers.findIndex((name) => name === call.container);
    if (!call.preview && call.status === 'connected' && index >= 0) watching.set(call.target, index + 1);
  }
  return (
    <aside id="device-directory" tabIndex={-1} className={styles.directory} aria-label="目录">
      <div className={styles.tabs}>
        <button
          aria-pressed={!api}
          onClick={() => {
            setApi(false);
            setSearch('');
          }}
        >
          设备目录
        </button>
        <button
          aria-pressed={api}
          onClick={() => {
            setApi(true);
            setSearch('');
          }}
        >
          接口目录
        </button>
      </div>
      <div className={styles.search}>
        <Input
          ref={searchRef}
          aria-label="目录搜索"
          aria-keyshortcuts={state.source === 'mock' ? 'Control+k Meta+k' : undefined}
          suffix={state.source === 'mock' ? <kbd>Ctrl K</kbd> : undefined}
          prefix={<SearchOutlined />}
          placeholder={api ? '方法名、用途' : '名称、号码'}
          allowClear
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {api ? (
        <>
          <div className={styles.directoryMeta}>
            <Select
              aria-label="业务域"
              size="small"
              value={domain}
              onChange={setDomain}
              options={[
                { label: '全部业务', value: '' },
                ...Object.entries(domains).map(([value, label]) => ({ label, value })),
              ]}
            />
            <span>
              {rows.length} / {catalog.length} 条
            </span>
          </div>
          <div className={styles.directoryRows} data-testid="api-list">
            {rows.map((row) => {
              const count = matches.get(row.domain + '.' + row.method)?.length;
              return (
                <button
                  key={row.id}
                  data-testid={'api-' + row.id}
                  aria-pressed={selected === row.id}
                  onClick={() => onSelect(row)}
                >
                  <span>
                    <b>{row.method}</b>
                    <small>
                      {domains[row.domain] ?? row.domain} {count ? row.occurrence + '/' + count : ''}
                      {row.method === 'videoPoll'
                        ? ' · 页面功能'
                        : !row.sample.modes.includes(state.mode)
                          ? ' · 模式不适用'
                          : ''}
                    </small>
                  </span>
                  <RightOutlined />
                </button>
              );
            })}
            {!rows.length && <p className={styles.empty}>没有匹配的接口</p>}
          </div>
        </>
      ) : (
        <>
          <div className={styles.directoryMeta}>
            <span>{state.cameras.length ? '明细 ' + state.cameras.length + ' / 总数 ' + state.total : '摄像头'}</span>
            <Button
              icon={<ReloadOutlined />}
              size="small"
              type="link"
              loading={state.queryStatus === 'loading'}
              disabled={!state.isLoggedIn}
              onClick={onQuery}
            >
              查询摄像头
            </Button>
          </div>
          <div className={styles.directoryRows} data-testid="camera-list">
            {cameras.map((device, i) => (
              <button
                key={device.target + '-' + i}
                aria-pressed={device.target === target}
                onClick={() => onTarget(device.target)}
              >
                <VideoCameraOutlined />
                <span>
                  <b>{device.name}</b>
                  <small>{device.target}</small>
                </span>
                {watching.has(device.target) ? (
                  <span className={styles.watching}>窗口 {watching.get(device.target)}</span>
                ) : (
                  <RightOutlined />
                )}
              </button>
            ))}
            {!cameras.length && (
              <p className={styles.empty}>
                {!state.isLoggedIn
                  ? '登录后可查询摄像头。'
                  : search
                    ? '没有匹配的设备'
                    : state.queryStatus === 'complete'
                      ? '本次查询没有返回摄像头。'
                      : '点击「查询摄像头」加载设备。'}
              </p>
            )}
          </div>
        </>
      )}
      <p className={styles.directoryFoot}>
        {state.source === 'mock' ? '样例已使用虚构的账号和设备名。' : '仅在已授权环境中执行真实调用。'}
      </p>
    </aside>
  );
}
