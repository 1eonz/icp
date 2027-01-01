/** 分类型查看请求、回执和持续事件。按记录唯一序号选中，查看历史时不被新到的事件抢走焦点。 */
import { memo, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { PageSession } from '@/session';
import { ClearOutlined, CodeOutlined, CopyOutlined } from '@ant-design/icons';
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

interface Props {
  session: PageSession;
  operation?: string;
  onShowAll: () => void;
  onClear: () => void;
}

/** 仅复制当前一条已脱敏的可见正文。按钮保持挂载，跟随新事件时不抢键盘焦点，也不重新读取原请求。 */
function CopyDetail({ row, detail }: { row: LogEntry; detail: RefObject<HTMLPreElement | null> }) {
  const [label, setLabel] = useState('复制详情');
  // 同一条记录也可以连续点击，用对象身份区分两次请求，避免旧权限结果覆盖新的操作。
  const pending = useRef<object | null>(null);
  const reset = useRef<number>(undefined);

  // 浏览器可能在授权提示关闭后才回复。切换条目、清空或卸载时撤销旧提示，禁止迟到失败选中另一条记录。
  useLayoutEffect(() => {
    setLabel('复制详情');
    return () => {
      pending.current = null;
      window.clearTimeout(reset.current);
    };
  }, [row.key]);

  /** 只有明确点击才申请写入。API 不存在、同步抛错及异步拒绝均可退回手动复制，不读取系统剪贴板。 */
  function copy(button: HTMLButtonElement) {
    const attempt = {};
    pending.current = attempt;
    window.clearTimeout(reset.current);
    setLabel('复制中');

    /** 仅反馈最后一次点击。用户已回到输入框时不改变当前选区，原日志和播放器都保持原状。 */
    function finish(success: boolean) {
      if (pending.current !== attempt) return;
      pending.current = null;
      if (!success && document.activeElement === button && detail.current) {
        window.getSelection()?.selectAllChildren(detail.current);
      }
      setLabel(success ? '已复制' : '请手动复制');
      reset.current = window.setTimeout(() => setLabel('复制详情'), 2500);
    }

    try {
      navigator.clipboard.writeText(row.content).then(
        () => finish(true),
        () => finish(false),
      );
    } catch {
      finish(false);
    }
  }

  return (
    <button
      type="button"
      className={styles.copyDetail}
      aria-label="复制详情"
      title="复制当前显示的脱敏内容"
      onClick={(event) => copy(event.currentTarget)}
    >
      <CopyOutlined aria-hidden="true" />
      <span aria-live="polite">{label}</span>
    </button>
  );
}

/** 历史行不可变。追加日志只需要渲染新行和选中状态变化的行，选择记录仍用本地序号。 */
const LogRow = memo(function LogRow({
  row,
  selected,
  onSelect,
}: {
  row: LogEntry;
  selected: boolean;
  onSelect: (key: number) => void;
}) {
  return (
    <button type="button" data-phase={row.phase} aria-pressed={selected} onClick={() => onSelect(row.key)}>
      <span>
        <time>{row.time}</time> <em>{kinds[row.phase]}</em> <small>{row.id}</small>
      </span>
      <b>{row.title}</b>
    </button>
  );
});

/** 默认保留全部事件。按操作号查看时只筛选本地已有的关联记录，不为原 SDK 的全局事件补造编号。 */
export default function LogPanel({ session, operation, onShowAll, onClear }: Props) {
  const logs = useSyncExternalStore(session.subscribe, session.getLogs);
  const [kind, setKind] = useState('all');
  const [pinned, setPinned] = useState<number>();
  const detail = useRef<HTMLPreElement>(null);
  const scoped = operation ? logs.filter((row) => row.id === operation) : logs;
  const list = kind === 'all' ? scoped : scoped.filter((row) => row.phase === kind);
  const current = list.find((row) => row.key === pinned) ?? list[0];
  return (
    <aside id="debug-log" tabIndex={-1} className={styles.logPanel} aria-label="事件日志">
      <div className={styles.heading}>
        <h2>
          事件日志 <span>{scoped.length}</span>
        </h2>
        <Button
          type="text"
          size="small"
          icon={<ClearOutlined aria-hidden="true" />}
          onClick={() => {
            setPinned(undefined);
            onShowAll();
            onClear();
          }}
        >
          清空
        </Button>
      </div>
      {operation && (
        <div className={styles.logFilter}>
          <span>仅看 {operation}</span>
          <button type="button" onClick={onShowAll}>
            显示全部记录
          </button>
        </div>
      )}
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
          <LogRow key={row.key} row={row} selected={current === row} onSelect={setPinned} />
        ))}
        {!list.length && (
          <p className={styles.empty}>
            {operation && !scoped.length
              ? '该操作已超出日志保留范围。'
              : kind === 'all'
                ? '发起调用后，这里会按时间列出请求、回执和事件。'
                : '暂无' + kinds[kind] + '记录'}
          </p>
        )}
      </div>
      <div className={styles.detailHeader}>
        <span>
          <CodeOutlined /> {current ? kinds[current.phase] + '详情' : '详情'}
        </span>
        {pinned !== undefined && current?.key === pinned && (
          <button onClick={() => setPinned(undefined)}>跟随最新</button>
        )}
        {current && <CopyDetail row={current} detail={detail} />}
      </div>
      {/* 超过历史上限后旧记录会自然移除。详情只保留实际显示的一份文本，长内容可以用键盘滚动。 */}
      <pre ref={detail} className={styles.detail} data-testid="payload" tabIndex={current ? 0 : undefined}>
        {current?.content ?? '发起调用后，可选择一条记录查看详细内容。'}
      </pre>
    </aside>
  );
}
