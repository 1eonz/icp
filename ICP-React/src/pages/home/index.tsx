/** 按真实任务选择入口，分清离线信令、原 SDK 联调和媒体解码。 */
import {
  RightOutlined,
  ExperimentOutlined,
  ApiOutlined,
  LayoutOutlined,
  PlayCircleFilled,
  DesktopOutlined,
} from '@ant-design/icons';
import Brand from '@/components/brand';
import styles from './index.module.less';

const entries = [
  {
    name: '多窗口 SDK',
    detail: '按旧版 Multi-Window 菜单调试接口',
    url: './sdk/multi/index.html',
    icon: ApiOutlined,
    label: '进入 SDK',
  },
  {
    name: '独立 UMP',
    detail: '单独调试 UMP 组件，支持四个监控窗口',
    url: './ump/standalone/index.html',
    icon: LayoutOutlined,
    label: '进入 UMP',
  },
  {
    name: '媒体实验',
    detail: '用本地 H.264 检查播放器与解码线程',
    url: './sdk/multi/mock-monitor.html',
    icon: ExperimentOutlined,
    label: '打开实验页',
  },
];

/** 校准卡与监控页实际播放的本地源一致，首页静态绘制，不占用解码器。 */
function TestChart() {
  return (
    <svg className={styles.chart} viewBox="0 0 480 270" role="img" aria-label="监控测试图示例">
      <defs>
        <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0V24" fill="none" stroke="#35505c" />
        </pattern>
      </defs>
      <rect width="480" height="270" fill="#12233c" />
      <rect width="480" height="270" fill="url(#grid)" />
      <g stroke="#829aa1" fill="none">
        <circle cx="240" cy="135" r="110" />
        <rect x="26" y="25" width="428" height="220" />
        <path d="M26 135h67m294 0h67M240 25v35m0 152v33" />
      </g>
      {/* 两侧细密线对和灰度条用于肉眼辨认缩放与对比度，首页不申请任何媒体资源。 */}
      {[43, 397].map((x) => (
        <g key={x} fill="#8da4bf">
          {Array.from({ length: 10 }, (_, i) => (
            <rect key={i} x={x + i * 4} y={108} width={2} height={54} />
          ))}
        </g>
      ))}
      {['#d2deda', '#f2ce6c', '#5ed7de', '#5bc09e', '#b684bd', '#d6756e', '#5379b5'].map((fill, i) => (
        <rect key={fill} fill={fill} x={100 + 40 * i} y="74" width="40" height="50" />
      ))}
      {Array.from({ length: 14 }, (_, i) => (
        <rect key={i} x={100 + 20 * i} y="124" width="20" height="13" fill={'hsl(0 0% ' + i * 7.5 + '%)'} />
      ))}
      <g fill="#dafff6" fontFamily="monospace" textAnchor="middle">
        <text x="240" y="170" fontSize="20" fontWeight="bold">
          ICP / CH 01
        </text>
        <text x="240" y="194" fontSize="12">
          640 × 360
        </text>
      </g>
    </svg>
  );
}

/** 默认先进入熟悉的多窗口接口目录。直接演示是独立选项，首页不会初始化或登录 SDK。 */
function HomePage() {
  return (
    <main className={styles.page}>
      <header>
        <Brand />
        <strong>ICP 联调台</strong>
        <span>
          <DesktopOutlined aria-hidden="true" /> 本地开发环境
        </span>
      </header>
      <section className={styles.hero} aria-labelledby="home-title">
        <div>
          <h1 id="home-title">接口与视频调试</h1>
          <p>进入多窗口 SDK 后，点「离线登录」。在接口目录选择业务，编辑参数并发送，再查看输出和事件日志。</p>
          <div className={styles.choices}>
            <a className={styles.start} href={entries[0]!.url}>
              进入多窗口 SDK
              <RightOutlined aria-hidden="true" />
            </a>
            <a className={styles.preview} href={entries[0]!.url + '?demo=1'}>
              <PlayCircleFilled aria-hidden="true" />
              运行监控演示
            </a>
          </div>
          <small>监控演示自动登录并打开一路本地测试画面，可补满 16 路。无需真实账号。</small>
        </div>
        <figure className={styles.demo}>
          <TestChart />
          <figcaption>
            <span>本地校准图</span>
            <span>640 × 360 · 目标 15 fps</span>
          </figcaption>
        </figure>
      </section>
      <nav className={styles.entries} aria-label="调试入口">
        {entries.map(({ name, detail, url, icon: Icon, label }) => (
          <a key={url} href={url}>
            <Icon aria-hidden="true" />
            <div>
              <h2>{name}</h2>
              <p>{detail}</p>
            </div>
            <RightOutlined aria-label={label} />
          </a>
        ))}
      </nav>
      <footer>SDK 和 UMP 默认离线运行，可在工作台切换到原版联调。本地样例覆盖 10 个业务域、209 条记录。</footer>
    </main>
  );
}

export default HomePage;
