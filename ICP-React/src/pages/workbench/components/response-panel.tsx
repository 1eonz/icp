/**
 * 对应旧版 Input 下方的 Response 区。常规接口直接展示结果，监控等有画面的业务
 * 先展示结果摘要，展开查看完整的脱敏回执，保持首屏能看见播放器和释放入口。
 */
import { useState, useSyncExternalStore } from 'react';
import { CheckCircleOutlined, CloseCircleOutlined, DownOutlined } from '@ant-design/icons';
import type { ApiEntry } from '@/contracts/mock';
import { methodOf } from '@/services/monitor';
import type { PageSession } from '@/session';
import { outputRow } from '../read-output';
import styles from '../index.module.less';

interface Props {
  session: PageSession;
  entry: ApiEntry;
  compact: boolean;
  onInspect: (id: string) => void;
}

/** 展开状态按当前接口保存，迟到的事件不抢焦点，只有用户点击“查看记录”才定位右栏。 */
function ResponsePanel({ session, entry, compact, onInspect }: Props) {
  // 只在当前操作的请求、回执或历史淘汰时重绘。其他事件不会改写该行的不可变引用。
  const result = useSyncExternalStore(session.subscribe, () => outputRow(session.getSnapshot(), entry.id));
  const state = session.getView();
  const [open, setOpen] = useState(!compact);
  const row = result?.phase === 'request' ? undefined : result;
  // 原 UMP 的 dial、dialCloseAll、logout 没有传入单次回调。只说明本页记录了请求，不能伪造成功或一直等待。
  const eventOnly =
    state.profile === 'ump' &&
    state.source === 'original' &&
    ['video.monitorVideo', 'video.release', 'auth.unifiedLogout'].includes(methodOf(entry));
  let status = '暂无回执';
  let hint = '这里显示本接口最近一次的回执，后续通知请看事件日志。';
  if (row) status = row.rejected ? '调用失败' : '已收到回执';
  else if (result) {
    status = eventOnly ? '请求已记录' : '等待回执';
    hint = eventOnly ? '此操作由 UMP 组件处理，请核对组件状态和事件日志。' : '已发出请求，尚未收到接口回执。';
  }
  return (
    <section aria-label="输出" className={styles.response} data-testid="response">
      <div className={styles.responseBar}>
        <button type="button" aria-controls="api-response" aria-expanded={open} onClick={() => setOpen(!open)}>
          <DownOutlined aria-hidden="true" />
          输出
        </button>
        <span aria-live="polite" data-outcome={row ? (row.rejected ? 'failed' : 'received') : 'idle'}>
          {row &&
            (row.rejected ? <CloseCircleOutlined aria-hidden="true" /> : <CheckCircleOutlined aria-hidden="true" />)}
          {status}
          {result && <code>{result.id}</code>}
        </span>
        {result && (
          <button type="button" onClick={() => onInspect(result.id)}>
            查看记录
          </button>
        )}
      </div>
      <div id="api-response" hidden={!open}>
        {row ? (
          <pre tabIndex={0} aria-label="脱敏输出">
            {row.content}
          </pre>
        ) : (
          <p>{hint}</p>
        )}
      </div>
    </section>
  );
}

export default ResponsePanel;
