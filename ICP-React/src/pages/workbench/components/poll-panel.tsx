/** 视频轮巡的参数、按路状态和稳定挂载点。播放与释放均由页面会话调度，组件不持有定时器或 SDK 资源。 */
import { useState } from 'react';
import { Button, Input } from 'antd';
import { CaretRightOutlined, StopOutlined, ReloadOutlined } from '@ant-design/icons';
import type { Services } from '@/services';
import type { Snapshot } from '@/session';
import { pollFormats, pollHosts } from '@/session/video-polling';
import { Sample } from './monitor-wall';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  services: Services;
  onFirstDraw: (id: string, time: number) => void;
}

const statusText = {
  calling: '呼叫中',
  accepted: '待接通',
  connected: '已接通',
  stopping: '释放中',
  released: '已释放',
  failed: '失败',
};

/** 离线可直接选用合成号码，真实入口始终留空。路数改变时沿用旧 Demo 的 60 秒默认间隔。 */
export default function PollPanel({ state, services, onFirstDraw }: Props) {
  const { poll, calls } = state;
  const [count, setCount] = useState('16');
  const [interval, setIntervalSeconds] = useState('60');
  const [format, setFormat] = useState('1080P');
  const [numbers, setNumbers] = useState('');
  const [error, setError] = useState('');
  const busy = poll.phase !== 'idle';
  const blocked = poll.phase === 'blocked';
  const mock = state.source === 'mock';
  const hosts = pollHosts.slice(0, Math.min(16, Math.max(1, Number(count))));
  const columns = hosts.length <= 2 ? hosts.length : hosts.length > 9 ? 4 : 3;

  /** 启动前校验完整输入。错误留在本面板，不把号码或整份计划写入诊断日志。 */
  function start() {
    try {
      setError('');
      services.video.startPolling({ numbers, format, intervalSeconds: Number(interval), count: Number(count) });
    } catch (issue) {
      setError((issue as Error).message);
    }
  }

  return (
    <section className={styles.wall} aria-label="视频轮巡">
      <div className={styles.heading}>
        <h2>
          视频轮巡 <span>{busy ? '第 ' + poll.cycle + ' 轮 · ' + poll.launched + ' / ' + count : '免插件'}</span>
        </h2>
        {mock && !busy && (
          <Button
            size="small"
            type="link"
            onClick={() => {
              setNumbers(hosts.map((_, i) => String(8801001 + i)).join(', '));
              setError('');
            }}
          >
            填入模拟号码
          </Button>
        )}
      </div>
      <div className={styles.pollForm}>
        <Input.TextArea
          aria-label="轮巡 ISDN"
          placeholder="ISDN，多个号码用逗号或换行分隔"
          rows={2}
          value={numbers}
          disabled={busy}
          onChange={(event) => setNumbers(event.target.value)}
        />
        <div className={styles.pollOptions}>
          <label>
            路数
            <Input
              type="number"
              min={1}
              max={16}
              disabled={busy}
              value={count}
              onChange={(event) => {
                setCount(event.target.value);
                setIntervalSeconds('60');
              }}
            />
          </label>
          <label>
            间隔（秒）
            <Input
              type="number"
              min={5}
              disabled={busy}
              value={interval}
              onChange={(event) => setIntervalSeconds(event.target.value)}
            />
          </label>
          <label>
            分辨率
            <select
              className={styles.mode}
              value={format}
              disabled={busy}
              onChange={(event) => setFormat(event.target.value)}
            >
              {pollFormats.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          {busy ? (
            <Button
              danger
              icon={blocked ? <ReloadOutlined /> : <StopOutlined />}
              onClick={services.video.stopPolling}
              disabled={poll.phase === 'releasing' && !poll.restart}
            >
              {blocked ? '复查释放' : '停止轮巡'}
            </Button>
          ) : (
            <Button
              type="primary"
              icon={<CaretRightOutlined />}
              onClick={start}
              disabled={!state.isLoggedIn || state.authBusy || state.status !== 'ready'}
            >
              开始轮巡
            </Button>
          )}
        </div>
        <p role="status" data-testid="poll-status" data-warning={!!error || blocked}>
          {error || poll.message}
          {poll.phase === 'running' && ' · ' + poll.remainingSeconds + ' 秒后整组释放'}
        </p>
      </div>
      {/* SDK 宿主没有 React 子节点，角标和校准图只更新同级节点。上一轮尚未重开的槽位不显示旧状态。 */}
      <div className={styles.screens + ' ' + styles.pollGrid} data-columns={columns}>
        {hosts.map((id, index) => {
          const call = index < poll.launched ? calls.find((item) => item.container === id) : undefined;
          const connected = call?.status === 'connected';
          return (
            <div key={id} className={styles.screen}>
              {mock && call && connected && (
                <Sample key={call.id} slot={index} visible call={call} onFirstDraw={onFirstDraw} />
              )}
              <div id={id} className={styles.host} data-host-active={!mock && connected} />
              <span className={styles.pollLabel}>
                <b>{String(index + 1).padStart(2, '0')}</b>
                {call && <span title={call.target}>{call.target}</span>}
                {call ? statusText[call.status] : busy ? '待启动' : '空闲'}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
