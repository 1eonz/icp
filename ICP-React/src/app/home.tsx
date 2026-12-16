/** 起始页没有 SDK 初始化和网络探测，用户选择具体入口后才装配相应的页面。 */
import { createRoot } from 'react-dom/client';
import HomePage from '@/pages/home';
import '@/styles/global.less';

createRoot(document.getElementById('root')!).render(<HomePage />);
