/** 播放墙中每个窗口保持一个稳定 DOM 节点。原 SDK/UMP 负责它的子树，React 仅操作旁边的状态与工具。 */
import { useEffect, useRef, useState } from 'react';
import { AppstoreOutlined, BorderOutlined, VideoCameraOutlined, CloseOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { containers } from '@/services/monitor';
import { startPreview, type SampleStats } from '@/runtime/media/preview';
import { isActive, type Monitor, type Snapshot } from '@/session';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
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

/** 模拟通话接通后启动独立的软硬件能力实验。仅秒级摘要进入组件，退订时关闭编解码器和待绘帧。 */
function Sample({ slot, call, onFirstDraw }: { slot: number; call: Monitor; onFirstDraw: Props['onFirstDraw'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [stats, setStats] = useState<SampleStats>();
  const id = call.id;
  useEffect(() => {
    if (!ref.current) return;
    return startPreview(ref.current, slot, (time) => onFirstDraw(id, time), setStats);
  }, [slot, id, onFirstDraw]);
  return (
    <>
      <canvas ref={ref} aria-label={'窗口 ' + (slot + 1) + ' 本地测试画面'} />
      <small
        className={styles.stats}
        data-testid="draw-stats"
        title={
          stats
            ? '累计绘制 ' + stats.drawn + ' 帧，编解码排队任务峰值 ' + stats.peak + '。只统计本地测试源。'
            : undefined
        }
      >
        {stats
          ? stats.path + ' · ' + (stats.fps === null ? '采样中' : stats.fps + ' fps') + ' · 丢弃 ' + stats.dropped
          : '准备测试源'}
      </small>
    </>
  );
}

/** 窗口顺序固定。单路放大时只调整 CSS，已有播放容器和子节点全部保留。 */
export default function MonitorWall({ state, selected, onSelect, onStop, onFirstDraw }: Props) {
  const [single, setSingle] = useState(false);
  const active = state.calls.filter(isActive);
  const original = state.source === 'original';
  const current = state.calls.find((call) => call.container === containers[selected]);
  const flow = original && state.profile === 'sdk' && state.mode === 'wssflow';
  const windowMode = original && state.mode === 'window';
  return (
    <section className={styles.wall} aria-label="视频监控">
      <div className={styles.heading}>
        <h2>
          视频监控 <span>{active.length} / 4</span>
        </h2>
        <div className={styles.actions}>
          <Button
            size="small"
            type="text"
            aria-label="单画面"
            aria-pressed={single}
            onClick={() => setSingle(true)}
            icon={<BorderOutlined />}
          />
          <Button
            size="small"
            type="text"
            aria-label="四画面"
            aria-pressed={!single}
            onClick={() => setSingle(false)}
            icon={<AppstoreOutlined />}
          />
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
          return (
            <div key={id} className={styles.screen} data-selected={selected === i} data-testid={'window-' + i}>
              <button
                className={styles.selectWindow}
                type="button"
                aria-label={'选择窗口 ' + (i + 1)}
                aria-pressed={selected === i}
                onClick={() => onSelect(i)}
                onDoubleClick={() => setSingle(!single)}
              >
                <b>0{i + 1}</b> {running ? camera?.name || '监控设备' : '窗口 ' + (i + 1)}
              </button>
              {!draw && (
                <div className={styles.idle}>
                  <VideoCameraOutlined />
                  <span>{call ? labels[call.status] : '选择窗口'}</span>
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
              {draw && <Sample key={call.id} slot={i} call={call} onFirstDraw={onFirstDraw} />}
              <div id={id} className={styles.host} data-host-active={original && running ? 'true' : 'false'} />
              {!original && (
                <button
                  aria-label={'切换至窗口 ' + (i + 1)}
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
        <b>窗口 {selected + 1}</b>
        <span>{current ? labels[current.status] : '待调用'}</span>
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
