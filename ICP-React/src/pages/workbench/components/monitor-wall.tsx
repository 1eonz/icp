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
import { containers } from '@/services/monitor';
import { pollHosts } from '@/session/video-polling';
import { startPreview, type SampleStats } from '@/runtime/media/preview';
import { isActive, type Monitor, type Snapshot } from '@/session';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  /** 仅改变离线播放墙的展示区域。原组件管理的播放器不额外覆盖尺寸、快捷键或指针事件。 */
  expanded: boolean;
  onToggle?: (button: HTMLElement) => void;
  selected: number;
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

/** 窗口顺序固定。单路放大时保留挂载点和 SDK 子节点，隐藏的离线源单独停止生产。 */
function MonitorWall({ state, selected, onSelect, onStop, onFirstDraw, expanded, onToggle }: Props) {
  const [single, setSingle] = useState(false);
  // 普通监控墙和轮巡分别管理释放，避免误停轮巡或让计数超过四个常规挂载点。
  const active = state.calls.filter((call) => isActive(call) && !pollHosts.includes(call.container));
  const original = state.source === 'original';
  const current = state.calls.find((call) => call.container === containers[selected]);
  const flow = original && state.profile === 'sdk' && state.mode === 'wssflow';
  const windowMode = original && state.mode === 'window';
  return (
    <section id="monitor-wall" tabIndex={-1} className={styles.wall} aria-label="视频监控">
      <div className={styles.heading}>
        <h2>
          视频监控 <span>{active.length} / 4</span>
        </h2>
        <div className={styles.actions}>
          <Button
            size="small"
            type="text"
            aria-label="单画面"
            title="只查看选中窗口"
            aria-pressed={single}
            onClick={() => setSingle(true)}
            icon={<BorderOutlined />}
          />
          <Button
            size="small"
            type="text"
            aria-label="四画面"
            title="查看全部窗口"
            aria-pressed={!single}
            onClick={() => setSingle(false)}
            icon={<AppstoreOutlined />}
          />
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
            />
          )}
          <Button size="small" type="text" disabled={!active.length} onClick={() => active.forEach(onStop)}>
            全部释放
          </Button>
        </div>
      </div>
      <div className={styles.screens} data-single={single}>
        {containers.map((id, i) => {
          const call = state.calls.find((c) => c.container === id);
          const running = call && isActive(call);
          const draw = call?.status === 'connected' && !original && call.scenario !== 'no-frame';
          const camera = state.cameras.find((c) => c.target === call?.target);
          const label =
            call?.preview === 'conference'
              ? '视频会议'
              : call?.preview === 'video'
                ? '视频电话'
                : camera?.name || '监控设备';
          return (
            <div key={id} className={styles.screen} data-selected={selected === i} data-testid={'window-' + i}>
              <button
                className={styles.selectWindow}
                type="button"
                data-connected={call?.status === 'connected'}
                aria-label={'选择窗口 ' + (i + 1)}
                aria-pressed={selected === i}
                onClick={() => onSelect(i)}
                onDoubleClick={() => setSingle(!single)}
              >
                <b>0{i + 1}</b> <span>{running ? label : '窗口 ' + (i + 1)}</span>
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
              {draw && (
                <Sample
                  key={call.id}
                  slot={i}
                  visible={!single || selected === i}
                  call={call}
                  onFirstDraw={onFirstDraw}
                />
              )}
              <div id={id} className={styles.host} data-host-active={original && running ? 'true' : 'false'} />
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
                  <CloseOutlined /> 释放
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
        {/* 单画面时其它宿主仍在原位。用固定序号切换可见窗口，避免为查看第二路反复启动全部离线源。 */}
        {single && !original ? (
          <div className={styles.channelPicker} role="group" aria-label="单画面选路">
            {containers.map((id, index) => (
              <button
                type="button"
                key={id}
                aria-pressed={index === selected}
                aria-label={'查看窗口 ' + (index + 1)}
                onClick={() => onSelect(index)}
              >
                0{index + 1}
              </button>
            ))}
          </div>
        ) : (
          <b>窗口 {selected + 1}</b>
        )}
        <span data-status={current?.status}>{current ? labels[current.status] : '待调用'}</span>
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
