/** 查询结果与接口目录共用侧栏，筛选只改变列表，不干扰通话与消息订阅。 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, type InputRef } from 'antd';
import { SearchOutlined, VideoCameraOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons';
import type { ApiEntry } from '@/contracts/mock';
import ApiMenu from './api-menu';
import type { Snapshot } from '@/session';
import { containers } from '@/services/monitor';
import { canLocateCamera } from '../monitor-selection';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  catalog: ApiEntry[];
  selected?: ApiEntry;
  /** 一键演示和手动查询成功后可直接转到设备，其余情况保持操作者选择的目录。 */
  api: boolean;
  onChange: (api: boolean) => void;
  onSelect: (entry: ApiEntry) => void;
  /** 已接通且可定位时把焦点送到画面。其它设备仍回参数区，由用户确认后再发起监控。 */
  onTarget: (target: string, revealWindow: boolean, keyboard: boolean) => void;
  onQuery: () => void;
  target: string;
}
/** 两个目录分别保存关键字，查询摄像头时不能误用方法名把全部设备过滤掉。 */
export default function Directory({
  state,
  catalog,
  selected,
  api,
  onChange,
  onSelect,
  onTarget,
  onQuery,
  target,
}: Props) {
  const [apiSearch, setApiSearch] = useState('');
  const [deviceSearch, setDeviceSearch] = useState('');
  const search = api ? apiSearch : deviceSearch;
  const setSearch = api ? setApiSearch : setDeviceSearch;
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
  // 接口搜索和设备筛选相互独立。只有正在查看设备且输入了关键字才需要遍历当前结果。
  const cameras = useMemo(
    () =>
      api || !deviceSearch
        ? state.cameras
        : state.cameras.filter((row) => row.name.includes(deviceSearch) || row.target.includes(deviceSearch)),
    [api, deviceSearch, state.cameras],
  );
  // 查询后的默认号码还没有被用户选作监控目标，避免让第一行看起来像已经选中或已经在播。
  const choosingCamera = selected?.domain === 'video' && selected.method === 'monitorVideo';
  const locate = canLocateCamera(state);
  // 只标记本页普通监控的接通窗口。不能用设备列表推断在线状态，也不能把视频电话和轮巡算进来。
  const watching = new Map<string, number>();
  for (const call of state.calls) {
    const index = containers.findIndex((name) => name === call.container);
    if (!call.preview && call.status === 'connected' && index >= 0) watching.set(call.target, index + 1);
  }
  return (
    <aside id="device-directory" tabIndex={-1} className={styles.directory} aria-label="目录">
      <div className={styles.tabs}>
        <button type="button" aria-pressed={api} onClick={() => onChange(true)}>
          接口目录
        </button>
        <button type="button" aria-pressed={!api} onClick={() => onChange(false)}>
          设备目录
        </button>
      </div>
      <div className={styles.search}>
        <Input
          ref={searchRef}
          aria-label="目录搜索"
          aria-keyshortcuts={state.source === 'mock' ? 'Control+k Meta+k' : undefined}
          suffix={state.source === 'mock' ? <kbd>Ctrl K</kbd> : undefined}
          prefix={<SearchOutlined />}
          placeholder={api ? '接口名称或方法' : '设备名称或号码'}
          allowClear
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {api ? (
        <ApiMenu catalog={catalog} selected={selected} mode={state.mode} search={search} onSelect={onSelect} />
      ) : (
        <>
          <div className={styles.directoryMeta}>
            <span>{state.cameras.length ? '明细 ' + state.cameras.length + ' / 总数 ' + state.total : '摄像头'}</span>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              size="small"
              type="link"
              loading={state.queryStatus === 'loading'}
              disabled={!state.isLoggedIn || state.authBusy}
              onClick={onQuery}
            >
              查询摄像头
            </Button>
          </div>
          {/* 焦点仅从当前筛选的设备列表中选取。保留空列表的说明，避免将查询按钮当成第一台摄像头。 */}
          <div id="camera-options" className={styles.directoryRows} data-testid="camera-list">
            {cameras.map((device, i) => (
              <button
                key={device.target + '-' + i}
                aria-pressed={choosingCamera && device.target === target}
                title={locate && watching.has(device.target) ? '定位到窗口 ' + watching.get(device.target) : undefined}
                // 键盘及辅助技术合成的点击通常不含鼠标按下次数，允许父页优化这一路的焦点顺序。
                onClick={(event) => onTarget(device.target, locate && watching.has(device.target), event.detail === 0)}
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
                    ? '没有匹配的设备。清空搜索内容可查看全部查询结果。'
                    : state.queryStatus === 'loading'
                      ? '正在查询摄像头…'
                      : state.queryStatus === 'failed'
                        ? '查询失败，请检查日志后重新查询。'
                        : state.queryStatus === 'complete'
                          ? '本次查询没有返回摄像头。'
                          : '点击「查询摄像头」加载设备。'}
              </p>
            )}
          </div>
        </>
      )}
      <p className={styles.directoryFoot}>
        {api ? '选择接口，编辑参数后发送。' : '选设备后点「开始监控」。'}
        {!api && locate && watching.size > 0 && '点已接通的设备可回到对应窗口。'}
      </p>
    </aside>
  );
}
