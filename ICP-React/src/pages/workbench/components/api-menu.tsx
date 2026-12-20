/**
 * 还原旧多窗口 Demo 的折叠菜单。分组沿用资料所属业务，发送仍使用原始 ApiEntry。
 * 展开、收起或搜索只改变列表，不触发登录、请求、媒体切换或事件注册。
 */
import { useMemo, useState } from 'react';
import { RightOutlined } from '@ant-design/icons';
import type { ApiEntry } from '@/contracts/mock';
import { findDuplicates } from '@/runtime/mock/catalog';
import { methodOf } from '@/services/monitor';
import { menuGroups, menuTitle, searchMenu } from '../menu-titles';
import styles from '../index.module.less';

interface Props {
  catalog: ApiEntry[];
  selected?: ApiEntry;
  mode: string;
  search: string;
  onSelect: (entry: ApiEntry) => void;
}

/** 当前接口所在组默认展开。全局搜索会自动展开命中项，清空搜索后回到正常目录。 */
function ApiMenu({ catalog, selected, mode, search, onSelect }: Props) {
  // 默认只展开选中分组。用户明确收起全部时也允许折叠当前组，不能出现标题与内容相反的情况。
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const matches = useMemo(() => findDuplicates(catalog), [catalog]);
  const rows = useMemo(() => searchMenu(catalog, search), [catalog, search]);
  const groups = useMemo(
    () =>
      Object.entries(menuGroups).map(([key, name]) => ({
        key,
        name,
        items: rows.filter((entry) => entry.sourceDomain === key),
      })),
    [rows],
  );
  const searching = !!search.trim();
  const all = groups.every(({ key }) => toggled[key] ?? selected?.sourceDomain === key);

  /** 统一切换只处理可见性，清除之前单组的例外，避免标题状态和实际展开不一致。 */
  function toggleAll() {
    setToggled(Object.fromEntries(groups.map(({ key }) => [key, !all])));
  }
  return (
    <>
      <div className={styles.directoryMeta}>
        <span>{searching ? '找到 ' + rows.length + ' 条' : '共 ' + catalog.length + ' 条接口样例'}</span>
        {!searching && (
          <button type="button" onClick={toggleAll}>
            {all ? '收起全部' : '展开全部'}
          </button>
        )}
      </div>
      <div className={styles.apiList} data-testid="api-list">
        {groups.map(({ key, name, items }) => {
          if (!items.length) return null;
          const current = selected?.sourceDomain === key;
          const expanded = searching || (toggled[key] ?? current);
          const groupId = 'interfaces-' + key;
          return (
            <div key={key} data-current={current} className={styles.menuGroup}>
              {searching ? (
                <h3>{name}</h3>
              ) : (
                <button
                  type="button"
                  className={styles.groupTitle}
                  aria-controls={groupId}
                  aria-expanded={expanded}
                  onClick={() => setToggled({ ...toggled, [key]: !expanded })}
                >
                  <RightOutlined aria-hidden="true" />
                  {name}
                  <small aria-hidden="true">{items.length}</small>
                </button>
              )}
              <div id={groupId} hidden={!expanded}>
                {expanded &&
                  items.map((entry) => {
                    const count = matches.get(methodOf(entry))?.length;
                    const poll = entry.method === 'videoPoll';
                    return (
                      <button
                        type="button"
                        key={entry.id}
                        className={styles.menuItem}
                        data-testid={'api-' + entry.id}
                        aria-pressed={selected?.id === entry.id}
                        onClick={() => onSelect(entry)}
                      >
                        <span>
                          {menuTitle(entry)}
                          {count && (
                            <em>
                              {' '}
                              {entry.occurrence}/{count}
                            </em>
                          )}
                        </span>
                        <small>
                          {entry.domain !== key ? methodOf(entry) : entry.method}
                          {poll ? ' · 页面功能' : !entry.sample.modes.includes(mode) ? ' · 模式不适用' : ''}
                        </small>
                      </button>
                    );
                  })}
              </div>
            </div>
          );
        })}
        {!rows.length && (
          <p className={styles.empty}>
            {catalog.length ? '没有匹配的接口，请换个中文名称或方法名。' : '正在读取目录…'}
          </p>
        )}
      </div>
    </>
  );
}

export default ApiMenu;
