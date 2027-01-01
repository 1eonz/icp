/** 播放墙中每个窗口保持一个稳定 DOM 节点。原 SDK/UMP 负责它的子树，React 仅操作旁边的状态与工具。 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  AppstoreOutlined,
  BorderOutlined,
  VideoCameraOutlined,
  CloseOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
} from '@ant-design/icons';
import { Button } from 'antd';
import { findCamera, monitorHosts } from '@/services/monitor';
import { pollHosts } from '@/session/video-polling';
import { startPreview, type SampleStats } from '@/runtime/media/preview';
import { isActive, type Monitor, type Snapshot } from '@/session';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  /** 由页面按登录状态和当前业务决定是否隐藏。始终保留全部播放器宿主。 */
  hidden: boolean;
  /** 仅改变离线播放墙的展示区域。原组件管理的播放器不额外覆盖尺寸、快捷键或指针事件。 */
  expanded: boolean;
  onToggle?: (button: HTMLElement) => void;
  /** 只能由可补位的多窗口离线页提供，真实环境与轮巡不显示这个入口。 */
  onFill?: () => void;
  selected: number;
  /** 与选中格一同切换，供设备目录显式定位画面，不能挂在原 SDK 或 UMP 的容器上。 */
  selectedButton: RefObject<HTMLButtonElement | null>;
  onSelect: (slot: number) => void;
  onStop: (call: Monitor) => void;
  onFirstDraw: (id: string, now: number) => void;
}
const labels = {
  calling: '等待回执',
  accepted: '等待接通',
  connected: '已接通',
  stopping: '等待释放',
  released: '已释放',
  failed: '调用失败',
};

/**
 * 普通监控和轮巡共用同一挂载约定。仅多窗口原 SDK 的网格允许播放器按档位缩小显示区域，
 * 旧包直接写固定像素时用最大尺寸限制越界，通话结束再恢复跟随网格。离线、插件及 UMP 保持原布局。
 */
export function PlayerHost({ id, active, state }: { id: string; active: boolean; state: Snapshot }) {
  const bounded = state.source === 'original' && state.profile === 'sdk' && state.mode === 'explore_more';
  // 运行中不由 React 写入宽高，以免回执更新时覆盖 SDK 在挂载点上设置的分辨率。
  const size = active ? undefined : '100%';
  return (
    <div
      id={id}
      className={styles.host}
      data-host-active={active}
      data-icp-resolution={bounded ? 'bounded' : undefined}
      style={bounded ? { maxWidth: '100%', maxHeight: '100%', width: size, height: size } : undefined}
    />
  );
}

/** 画布随通话存在，单画面切换只卸载本地播放任务，不重建画布或下方的原播放器容器。 */
export function Sample({
  slot,
  call,
  visible,
  onFirstDraw,
}: {
  slot: number;
  call: Monitor;
  visible: boolean;
  onFirstDraw: Props['onFirstDraw'];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  return (
    <>
      <canvas ref={ref} width={0} data-preview-active={visible} aria-label={'窗口 ' + (slot + 1) + ' 本地测试画面'} />
      {visible && <PreviewRun canvas={ref} slot={slot} id={call.id} onFirstDraw={onFirstDraw} />}
    </>
  );
}

/**
 * 每次恢复都从新的关键帧和空统计开始。上一轮的 fps 在卸载时一起丢弃，不能用旧角标表示本轮已经出图。
 * 只显示秒级摘要。编解码器、动画回调与待绘帧由 startPreview 返回的清理函数统一释放。
 */
function PreviewRun({
  canvas,
  slot,
  id,
  onFirstDraw,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  slot: number;
  id: string;
  onFirstDraw: Props['onFirstDraw'];
}) {
  const [stats, setStats] = useState<SampleStats>();
  useEffect(() => {
    if (!canvas.current) return;
    return startPreview(canvas.current, slot, (time) => onFirstDraw(id, time), setStats);
  }, [canvas, slot, id, onFirstDraw]);
  return (
    <small
      className={styles.stats}
      data-testid="draw-stats"
      title={
        stats ? '累计绘制 ' + stats.drawn + ' 帧，编解码排队任务峰值 ' + stats.peak + '。只统计本地测试源。' : undefined
      }
    >
      {stats
        ? stats.path + ' · ' + (stats.fps === null ? '采样中' : stats.fps + ' fps') + ' · 丢弃 ' + stats.dropped
        : '准备测试源'}
    </small>
  );
}

/** 标号最少两位，避免第十六路显示为 016。 */
function channel(slot: number) {
  return String(slot + 1).padStart(2, '0');
}

/** 窗口顺序固定。单路放大时保留挂载点和 SDK 子节点，隐藏的离线源单独停止生产。 */
function MonitorWall({
  state,
  hidden,
  selected,
  selectedButton,
  onSelect,
  onStop,
  onFirstDraw,
  expanded,
  onToggle,
  onFill,
}: Props) {
  const [single, setSingle] = useState(false);
  // 单画面只暂时覆盖当前布局，双击返回时恢复原四格或十六格。四格跟随选择所在的连续分组。
  const [grid, setGrid] = useState<4 | 16>(4);
  const containers = monitorHosts(state);
  const wide = containers.length === 16;
  const size = single ? 1 : wide ? grid : 4;
  const group = Math.floor(selected / 4) * 4;
  const start = Math.floor(selected / size) * size;
  function showGrid(next: 4 | 16) {
    setGrid(next);
    setSingle(false);
  }
  // 普通监控墙和轮巡分别管理释放，避免误停轮巡。计数覆盖所有组，包括未显示的活动通话。
  const active = state.calls.filter((call) => isActive(call) && !pollHosts.includes(call.container));
  const original = state.source === 'original';
  const current = state.calls.find((call) => call.container === containers[selected]);
  const flow = original && state.profile === 'sdk' && state.mode === 'wssflow';
  const windowMode = original && state.mode === 'window';
  return (
    <section id="monitor-wall" hidden={hidden} tabIndex={-1} className={styles.wall} aria-label="视频监控">
      <div className={styles.heading}>
        <h2>
          视频监控{' '}
          <span>
            {active.length} / {containers.length}
          </span>
        </h2>
        <div className={styles.actions}>
          {/* 补位与切换布局是两件事。普通布局也给出明确入口，只有点击此按钮才提交空窗口的模拟请求。 */}
          {wide && onFill && (
            <Button
              size="small"
              className={styles.fillDemo}
              onClick={() => {
                showGrid(16);
                onFill();
              }}
              title="切换至 4×4，并用本地模拟号码填入空闲窗口"
            >
              补满 16 路演示
            </Button>
          )}
          <Button
            size="small"
            type="text"
            aria-label="单画面"
            title="只查看选中窗口"
            aria-pressed={single}
            onClick={() => setSingle(true)}
            icon={<BorderOutlined />}
          >
            <span className={styles.layoutLabel}>单画面</span>
          </Button>
          <Button
            size="small"
            type="text"
            aria-label="四画面"
            title="查看当前组的四个窗口"
            aria-pressed={size === 4}
            onClick={() => showGrid(4)}
            icon={<AppstoreOutlined />}
          >
            <span className={styles.layoutLabel}>四画面</span>
          </Button>
          {wide && (
            <Button
              size="small"
              type="text"
              aria-label="十六画面"
              title={onFill ? '只切换为 4×4 布局。添加模拟画面请点「补满 16 路演示」' : '同时查看 16 路'}
              aria-pressed={size === 16}
              onClick={() => showGrid(16)}
            >
              4×4<span className={styles.layoutLabel}>十六画面</span>
            </Button>
          )}
          {onToggle && (
            <Button
              size="small"
              type="text"
              aria-pressed={expanded}
              aria-label={expanded ? '退出放大' : '放大监控墙'}
              aria-keyshortcuts={expanded ? 'Escape' : undefined}
              title={expanded ? '退出放大（Esc）' : '放大监控墙'}
              onClick={(event) => onToggle(event.currentTarget)}
              icon={expanded ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
            >
              {/* 仅靠对角箭头不容易发现退出入口。桌面显示动作名称，窄屏继续保留图标和无障碍名称。 */}
              <span className={styles.layoutLabel}>{expanded ? '退出放大' : '放大'}</span>
            </Button>
          )}
          <Button size="small" type="text" disabled={!active.length} onClick={() => active.forEach(onStop)}>
            全部释放
          </Button>
        </div>
      </div>
      <div className={styles.screens} data-single={single} data-size={size}>
        {containers.map((id, i) => {
          const visible = i >= start && i < start + size;
          const call = state.calls.find((c) => c.container === id);
          const running = call && isActive(call);
          const draw = call?.status === 'connected' && !original && call.scenario !== 'no-frame';
          // 未播放的格子和会议、电话都有独立标题，不查询设备目录。
          const camera = call && !call.preview ? findCamera(state.cameras, call.target) : undefined;
          const label =
            call?.preview === 'conference'
              ? '视频会议'
              : call?.preview === 'video'
                ? '视频电话'
                : camera?.name || '监控设备';
          return (
            <div
              key={id}
              hidden={!visible}
              className={styles.screen}
              data-selected={selected === i}
              data-testid={'window-' + i}
            >
              <button
                ref={selected === i ? selectedButton : undefined}
                className={styles.selectWindow}
                type="button"
                data-connected={call?.status === 'connected'}
                aria-label={'选择窗口 ' + (i + 1)}
                aria-pressed={selected === i}
                onClick={() => onSelect(i)}
                onDoubleClick={() => setSingle(!single)}
              >
                <b>{channel(i)}</b> <span>{running ? label : '窗口 ' + (i + 1)}</span>
              </button>
              {!draw && (
                <div className={styles.idle}>
                  <VideoCameraOutlined />
                  <span>{call ? labels[call.status] : selected === i ? '等待调用' : '选择窗口'}</span>
                  {call?.status === 'connected' && (
                    <small>
                      {windowMode
                        ? '请查看 MSP 弹窗'
                        : flow
                          ? '请查看下方 YUV 容器'
                          : original
                            ? '画面由原运行时管理'
                            : '模拟无首帧'}
                    </small>
                  )}
                </div>
              )}
              {draw && <Sample key={call.id} slot={i} visible={visible} call={call} onFirstDraw={onFirstDraw} />}
              <PlayerHost id={id} active={original && !!running} state={state} />
              {!original && (
                <button
                  aria-label={'切换至窗口 ' + (i + 1)}
                  tabIndex={-1}
                  className={styles.hit}
                  onClick={() => onSelect(i)}
                  onDoubleClick={() => setSingle(!single)}
                />
              )}
              {running && (
                <button
                  className={styles.close}
                  aria-label={'释放窗口 ' + (i + 1)}
                  onClick={() => onStop(call)}
                  disabled={call.stopRequested}
                >
                  <CloseOutlined />{' '}
                  <span>{call.preview === 'conference' ? '离会' : call.preview === 'video' ? '挂断' : '释放'}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
      {flow && (
        <div className={styles.flow}>
          {Array.from({ length: 16 }, (_, i) => (
            <div id={'yuv-player-00' + (i + 1)} key={i} />
          ))}
        </div>
      )}
      <div className={styles.timeline} data-testid="monitor-stage">
        {/* 其余组的宿主仍在原位。切到其它组不发起、挂断或重复登记任何业务请求。 */}
        {wide && size !== 16 && (
          <select
            className={styles.groupSelect}
            aria-label="监控窗口组"
            value={group}
            onChange={(event) => onSelect(Number(event.target.value) + (selected % 4))}
          >
            {[0, 4, 8, 12].map((offset) => (
              <option key={offset} value={offset}>
                {channel(offset)}–{channel(offset + 3)}
              </option>
            ))}
          </select>
        )}
        {single && !original ? (
          <div className={styles.channelPicker} role="group" aria-label="单画面选路">
            {containers.slice(group, group + 4).map((id, position) => {
              const index = group + position;
              return (
                <button
                  type="button"
                  key={id}
                  aria-pressed={index === selected}
                  aria-label={'查看窗口 ' + (index + 1)}
                  onClick={() => onSelect(index)}
                >
                  {channel(index)}
                </button>
              );
            })}
          </div>
        ) : (
          <b>窗口 {selected + 1}</b>
        )}
        <span data-status={current?.status}>{current ? labels[current.status] : '待调用'}</span>
        {current?.status === 'connected' && current.memberRows !== undefined && (
          <span>成员通知 {current.memberRows} 条</span>
        )}
        <span>
          接通 {current?.connected !== undefined ? Math.round(current.connected - current.started) + ' ms' : '—'}
        </span>
        <span>
          首绘 {current?.firstDraw !== undefined ? Math.round(current.firstDraw - current.started) + ' ms' : '—'}
        </span>
        <span>{original ? '原播放器' : '本地测试源'}</span>
      </div>
    </section>
  );
}

export default MonitorWall;
