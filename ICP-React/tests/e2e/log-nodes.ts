/**
 * 同页停止后的 Chromium 节点计数校准。原模拟器每行日志包含 div、class 和文本，
 * TreeWalker 不遍历属性。用相同数量的已知节点复核 CDP 实际计入的数量，不能假定一定每行两个。
 */
import type { CDPSession, Page } from '@playwright/test';

/** 只在最后一轮结束并保存常规样本后调用，不改 SDK、定时器、媒体帧或逐轮原始数据。 */
export async function measureLogNodes(page: Page, cdp: CDPSession) {
  const lines = await page.evaluate(() => document.getElementById('log')!.childElementCount);
  const samples = [];
  for (const phase of ['original', 'empty', 'plain', 'styled', 'released'] as const) {
    // 独立插入等量脱敏文本，不保留原 DOM 引用。比较 class 属性前后同一批节点的总数。
    const visible = await page.evaluate(
      ({ phase, lines }) => {
        const log = document.getElementById('log')!;
        if (phase === 'empty' || phase === 'released') log.replaceChildren();
        if (phase === 'plain') {
          for (let i = 0; i < lines; i++) {
            const line = document.createElement('div');
            line.textContent = '本地校准';
            log.appendChild(line);
          }
        }
        if (phase === 'styled') for (const line of log.children) line.className = 'm';
        // 读取布局与原日志滚动时一样触发一次样式更新。返回数值，避免控制台或测试端保留节点。
        void log.scrollHeight;
        const walker = document.createTreeWalker(document, NodeFilter.SHOW_ALL);
        let total = 0;
        while (walker.nextNode()) total++;
        return total;
      },
      { phase, lines },
    );
    await cdp.send('HeapProfiler.collectGarbage');
    const counters = await cdp.send('Memory.getDOMCounters');
    samples.push({ phase, visible, ...counters });
  }
  return { lines, samples };
}
