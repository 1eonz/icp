/** 按真实任务选择入口，分清离线信令、原 SDK 联调和媒体解码。 */
import { ArrowRightOutlined, ExperimentOutlined, ApiOutlined, LayoutOutlined } from '@ant-design/icons';
import Brand from '@/components/brand';
import styles from './index.module.less';

const entries = [
  {
    name: '多窗口 SDK',
    detail: '登录、查询设备、发起监控，逐次核对接口回执和事件。',
    url: './sdk/multi/index.html',
    icon: ApiOutlined,
    label: '进入 SDK',
  },
  {
    name: '独立 UMP',
    detail: '查看底层接口样例，或单独加载原 UMP 组件和样式。',
    url: './ump/standalone/index.html',
    icon: LayoutOutlined,
    label: '进入 UMP',
  },
  {
    name: '媒体实验',
    detail: '本地生成 H.264 测试源，使用原 RTP Worker 和播放器检查解码。',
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
      <rect width="480" height="270" fill="#122832" />
      <rect width="480" height="270" fill="url(#grid)" />
      <g stroke="#829aa1" fill="none">
        <circle cx="240" cy="135" r="110" />
        <rect x="26" y="25" width="428" height="220" />
      </g>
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
          LOCAL TEST
        </text>
      </g>
    </svg>
  );
}

export default function HomePage() {
  return (
    <main className={styles.page}>
      <header>
        <Brand />
        <strong>ICP 联调台</strong>
        <span>本地开发环境</span>
      </header>
      <section className={styles.hero}>
        <div>
          <h1>接口与视频调试</h1>
          <p>用本地样例走通一次监控，从发起请求到绘制首帧，逐步查看每个环节。进入调试页后可手动切换到原 SDK 联调。</p>
          <a className={styles.start} href={entries[0]!.url + '?demo=1'}>
            运行监控演示 <ArrowRightOutlined />
          </a>
        </div>
        <TestChart />
      </section>
      <section className={styles.entries} aria-label="调试入口">
        {entries.map(({ name, detail, url, icon: Icon, label }) => (
          <a key={url} href={url}>
            <h2>
              <Icon />
              {name}
            </h2>
            <p>{detail}</p>
            <span>
              {label}
              <ArrowRightOutlined />
            </span>
          </a>
        ))}
      </section>
      <footer>本地样例覆盖 10 个业务域、209 条记录。离线演示不连接服务器或 MSP。</footer>
    </main>
  );
}
