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
    detail: '查设备、调接口，回放监控、会议与视频电话。',
    url: './sdk/multi/index.html',
    icon: ApiOutlined,
    label: '进入 SDK',
  },
  {
    name: '独立 UMP',
    detail: '回放接口样例，按需加载原 UMP 组件和样式。',
    url: './ump/standalone/index.html',
    icon: LayoutOutlined,
    label: '进入 UMP',
  },
  {
    name: '媒体实验',
    detail: '用本地 H.264 码流检查原播放器和解码线程。',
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

/** 左侧直接进入对应文档，右侧只展示离线演练的输入与步骤。点击主操作后才创建页面会话。 */
function HomePage() {
  return (
    <main className={styles.page}>
      <header>
        <Brand />
        <strong>ICP 联调台</strong>
        <span>
          <DesktopOutlined /> 本地开发环境
        </span>
      </header>
      <section className={styles.hero}>
        <div>
          <h1>接口与视频调试</h1>
          <p>选择调试入口。SDK 和 UMP 默认离线运行，可在工作台切换到原版联调。</p>
          <nav className={styles.entries} aria-label="调试入口">
            {entries.map(({ name, detail, url, icon: Icon, label }) => (
              <a key={url} href={url}>
                <Icon />
                <div>
                  <h2>{name}</h2>
                  <p>{detail}</p>
                </div>
                <RightOutlined aria-label={label} />
              </a>
            ))}
          </nav>
        </div>
        <section className={styles.demo} aria-label="离线监控演示">
          <div className={styles.monitor}>
            <span>本地校准图</span>
            <span>目标 15 fps</span>
          </div>
          <TestChart />
          <h2>第一次调试监控</h2>
          <p>自动登录离线账号、查询摄像头并开启第一路画面。可在调试记录中查看回执和接通事件。</p>
          <a className={styles.start} href={entries[0]!.url + '?demo=1'}>
            <PlayCircleFilled aria-hidden="true" />
            运行监控演示
          </a>
        </section>
      </section>
      <footer>本地样例覆盖 10 个业务域、209 条记录。离线演示不连接服务器或 MSP。</footer>
    </main>
  );
}

export default HomePage;
