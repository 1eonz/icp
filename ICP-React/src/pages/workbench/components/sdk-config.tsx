/** 多窗口 SDK 的本机配置编辑器。配置和登录分开，只有校验及存储都成功才刷新文档。 */
import { useState } from 'react';
import { Button, Input } from 'antd';
import type { Snapshot } from '@/session';
import { defaultConfigText, documentConfigText, readEnvironment, saveConfigText } from '@/runtime/sdk/config';
import styles from '../index.module.less';

interface Props {
  state: Snapshot;
  editing: boolean;
  onEdit: (editing: boolean) => void;
  onDns: () => void;
}

/** 解析错误与 IP 证书提示均就近展示，不让错误正文或服务器配置进入运行时日志。 */
function checkDraft(text: string) {
  try {
    const env = readEnvironment(text);
    return { address: env.serverAddress, error: '' };
  } catch (error) {
    return { address: '', error: (error as Error).message };
  }
}

/** 草稿只属于当前表单。恢复默认仅重填输入框，取消可回到当前文档的配置，保存后才会重新握手。 */
export default function SdkConfig({ state, editing, onEdit, onDns }: Props) {
  const [original] = useState(documentConfigText);
  const [draft, setDraft] = useState(original);
  const [storageError, setStorageError] = useState('');
  const { address, error } = checkDraft(draft);
  const ready = state.status === 'ready';
  const failed = state.status === 'failed';

  /** 输入有变化时清除上次存储错误，语法和类型错误根据当前内容重新判断。 */
  function change(text: string) {
    setDraft(text);
    setStorageError('');
  }

  /** 原 SDK 在构造时注册共享端口，重建文档可沿用其原注销路径，避免重复创建。 */
  function save() {
    try {
      saveConfigText(draft);
      location.reload();
    } catch (failure) {
      setStorageError((failure as Error).message);
    }
  }

  return (
    <section aria-label="SDK 配置" className={styles.sdkConfig}>
      <div className={styles.configActions}>
        <strong>SDK 配置</strong>
        <span role="status">
          {ready ? 'SDK 已就绪' : failed ? '初始化失败，请检查配置' : error ? '配置无效' : '正在连接 SDK…'}
        </span>
        {!editing && (
          <Button size="small" disabled={state.authBusy} onClick={() => onEdit(true)}>
            修改配置
          </Button>
        )}
        {failed && !editing && (
          <Button size="small" onClick={() => location.reload()}>
            重新进入
          </Button>
        )}
      </div>
      <Input.TextArea
        aria-label="SDK 配置 JSON"
        value={draft}
        readOnly={!editing}
        spellCheck={false}
        rows={editing ? 13 : 5}
        onChange={(e) => change(e.target.value)}
        className={styles.json}
      />
      {(error || storageError) && (
        <p role="alert" className={styles.warning}>
          {error || storageError}
        </p>
      )}
      {/^\d+(\.\d+){3}$/.test(address) && (
        <p className={styles.warning}>使用 IP 时证书可能与服务地址不匹配，请核对证书域名和本地 DNS。</p>
      )}
      <div className={styles.configActions}>
        {editing ? (
          <>
            <Button type="primary" disabled={!!error} onClick={save}>
              保存并重新连接
            </Button>
            <Button onClick={() => change(defaultConfigText)}>恢复默认配置</Button>
            <Button
              onClick={() => {
                change(original);
                onEdit(false);
              }}
            >
              取消
            </Button>
            <span>配置保存在本机浏览器，刷新后生效。请勿填写账号或密码。</span>
          </>
        ) : (
          <Button disabled={!ready || state.authBusy} onClick={onDns}>
            配置 sdkserver 本地 DNS
          </Button>
        )}
      </div>
    </section>
  );
}
