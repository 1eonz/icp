/**
 * 文档是会话的生命周期边界。入口解析、选择适配器、创建会话均在 React 渲染外执行，
 * 进入原版多窗口时自动准备 SDK。独立 UMP 仍需手动加载，两个入口均不自动提交登录。
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { createMockRuntime } from '@/runtime/mock/mock-session';
import { resolveMockMode } from '@/contracts/mock';
import { createOriginalRuntime } from '@/runtime/sdk';
import { autoConnect, documentConfigText } from '@/runtime/sdk/config';
import { PageSession } from '@/session';
import Workbench from '@/pages/workbench';
import '@/styles/global.less';

const root = document.getElementById('root')!;
const profile = root.dataset.profile === 'ump' ? 'ump' : 'sdk';
const params = new URLSearchParams(location.search);
const original = params.get('runtime') === 'original';
const runtime = original
  ? createOriginalRuntime(profile)
  : createMockRuntime(profile, resolveMockMode(profile, params.get('mode')));
const session = new PageSession(profile, original ? 'original' : 'mock', runtime);
const application = createRoot(root);
session.start();
// React 严格模式会反复挂载组件，在文档入口只建立一次连接，不在组件副作用中重复注册。
if (original && profile === 'sdk') void autoConnect(runtime, documentConfigText());
/** 浏览器进入后退缓存时组件未必自然卸载。显式回收本地预览资源，原版播放器沿用 SDK 的离页流程。 */
function leave() {
  session.close();
  if (!original) application.unmount();
}
window.addEventListener('pagehide', leave, { once: true });
// 浏览器从后退缓存恢复时，此前的端口已注销，必须重新握手，不能复用旧登录态。
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    window.removeEventListener('pagehide', leave);
    leave();
  });

application.render(
  <StrictMode>
    {/* 禁用组件库默认的双汉字插空，保持屏幕阅读器读到的操作名称与界面文案一致。 */}
    <ConfigProvider
      locale={zhCN}
      button={{ autoInsertSpace: false }}
      theme={{
        token: {
          colorPrimary: '#2459d3',
          borderRadius: 5,
          colorText: '#18283c',
          fontFamily: '"Segoe UI", "Microsoft YaHei", sans-serif',
          controlHeight: 34,
        },
      }}
    >
      <Workbench session={session} runtime={runtime} demo={!original && params.get('demo') === '1'} />
    </ConfigProvider>
  </StrictMode>,
);
