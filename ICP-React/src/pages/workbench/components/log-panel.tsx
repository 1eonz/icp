/** 分类型查看请求、回执和持续事件。按记录唯一序号选中，查看历史时不被新到的事件抢走焦点。 */
import { useState } from 'react';
import { ClearOutlined, CodeOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import type { LogEntry } from '@/diagnostics/safe-log';
import styles from '../index.module.less';

const kinds: Record<string, string> = {
  all: '全部',
  request: '请求',
  callback: '回执',
  event: '事件',
  error: '错误',
  info: '提示',
};

export default function LogPanel({ logs, onClear }: { logs: LogEntry[]; onClear: () => void }) {
  const [kind, setKind] = useState('all');
  const [pinned, setPinned] = useState<number>();
  const list = logs.filter((row) => kind === 'all' || row.phase === kind);
  const current = list.find((row) => row.key === pinned) ?? list[0];
  return (
    <aside id="debug-log" tabIndex={-1} className={styles.logPanel} aria-label="调试记录">
      <div className={styles.heading}>
        <h2>
          调试记录 <span>{logs.length}</span>
        </h2>
        <Button
          type="text"
          size="small"
          icon={<ClearOutlined />}
          onClick={() => {
            setPinned(undefined);
            onClear();
          }}
        >
          清空
        </Button>
      </div>
      <div className={styles.tabs}>
        {['all', 'request', 'callback', 'event', 'error'].map((tab) => (
          <button
            key={tab}
            aria-pressed={kind === tab}
            onClick={() => {
              setPinned(undefined);
              setKind(tab);
            }}
          >
            {kinds[tab]}
          </button>
        ))}
      </div>
      <div className={styles.feed} data-testid="event-feed">
        {list.map((row) => (
          <button
            key={row.key}
            data-phase={row.phase}
            aria-pressed={current === row}
            onClick={() => setPinned(row.key)}
          >
            <span>
              <time>{row.time}</time> <em>{kinds[row.phase]}</em> <small>{row.id}</small>
            </span>
            <b>{row.title}</b>
          </button>
        ))}
        {!list.length && <p className={styles.empty}>暂无{kind === 'all' ? '调试' : kinds[kind]}记录</p>}
      </div>
      <div className={styles.detailHeader}>
        <span>
          <CodeOutlined /> {current ? kinds[current.phase] + '详情' : '详情'}
        </span>
        {pinned !== undefined && <button onClick={() => setPinned(undefined)}>跟随最新</button>}
      </div>
      <pre className={styles.detail} data-testid="payload">
        {current?.content ?? '发起调用后，可选择一条记录查看详细内容。'}
      </pre>
    </aside>
  );
}
