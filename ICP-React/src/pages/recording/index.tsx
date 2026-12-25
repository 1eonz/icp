/**
 * 独立本地音视频 mock。React 仅负责选择、控制、稳定容器和低频摘要。
 * 文件内容只由校验与播放任务持有，换批、停止和离页分别撤销对应所有者。
 */
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { RecordingRoute, RecordingSummary } from '../../runtime/mock/recording/format';
import { loadReplaySdk, playRecording, type ReplayStats } from '../../runtime/mock/recording/sdk';
import MonitorTile from './monitor-tile';
import { replayTail, summarizeReplay } from './status';
import { replayReport, type ReplayConditions } from './report';
import './index.less';

// 只读由本地预览服务器写入的组合清单版本。文件名、链接和调用参数均不参与版本判断。
const sdkId = document.getElementById('root')?.dataset.sdk ?? '';

/** 文件选择与整批播放互斥。页面只展示索引中的路序和数字统计，不回显原文件名、号码或地址。 */
function RecordingPage() {
  const picker = useRef<HTMLInputElement>(null);
  const files = useRef<RecordingRoute[]>([]);
  const cancel = useRef<() => void>(() => undefined);
  const control = useRef<ReturnType<typeof playRecording> | null>(null);
  const conditions = useRef<ReplayConditions | null>(null);
  const nextStartMs = useRef(0);
  const [routes, setRoutes] = useState<RecordingSummary[]>([]);
  const [start, setStart] = useState(0);
  const [count, setCount] = useState(1);
  const [wasm, setWasm] = useState(true);
  const [repeat, setRepeat] = useState(false);
  // 现场混音可能包含谈话。每次换批都回到静音，播放过程中不更改本轮的测量条件。
  const [playAudio, setPlayAudio] = useState(false);
  const [tile, setTile] = useState(false);
  // 四格以上默认收起逐项读数。只改变同一批宿主的布局，展开详情不销毁或新建媒体会话。
  const [details, setDetails] = useState(false);
  const [fullTexture, setFullTexture] = useState(false);
  const [phase, setPhase] = useState<'empty' | 'reading' | 'ready' | 'loading' | 'playing' | 'paused'>('empty');
  const [message, setMessage] = useState('请选择 index.json 和本批一个或多个 .bin 文件');
  const [samples, setSamples] = useState<ReplayStats[]>([]);
  const [report, setReport] = useState('');
  const active = phase === 'playing' || phase === 'paused' || phase === 'loading';
  const selected = routes.slice(start, start + count);
  const overview = summarizeReplay(samples);
  const compact = count > 4 && !details;

  /** 每次只保留一个校验线程。主动清空选择框使同一批可以重新选取，也避免文件名滞留在控件中。 */
  function readFiles(input: HTMLInputElement) {
    const chosen = Array.from(input.files || []);
    input.value = '';
    if (!chosen.length) return;
    reset();
    setPhase('reading');
    setMessage('正在校验每一路的包边界、时序和同步源…');
    let reader: Worker;
    try {
      reader = new Worker(new URL('../../runtime/mock/recording/scan-worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      stop('无法创建校验线程，请检查浏览器资源和站点权限');
      return;
    }
    let live = true;
    cancel.current = () => {
      live = false;
      reader.terminate();
    };
    reader.onmessageerror = reader.onerror = () => {
      if (!live) return;
      reset();
      setMessage('校验线程加载失败，请重新启动组合预览');
    };
    reader.onmessage = ({ data }) => {
      if (!live) return;
      cancel.current();
      // 校验完成即断开对已终止 Worker 的引用，待播期间只需保留去头后的包体。
      cancel.current = () => undefined;
      if (data.error) {
        setPhase('empty');
        setMessage(data.error);
        return;
      }
      files.current = data.routes;
      const list = files.current.map((item) => item.summary);
      setRoutes(list);
      setPhase('ready');
      const h264 = list.filter((r) => r.pt === 102).length;
      const breaks = list.reduce((sum, r) => sum + r.sequenceBreaks, 0);
      const audio = list.reduce((sum, r) => sum + (r.audioPackets ?? 0), 0);
      const audioBreaks = list.reduce((sum, r) => sum + (r.audioSequenceBreaks ?? 0), 0);
      const mismatches = list.reduce((sum, r) => sum + (r.sourceMismatches ?? 0), 0);
      if (audio) {
        setMessage(
          `已校验 ${list.length} 路，PCMU 混音 ${audio} 包，视频序号断点 ${breaks} 处，音频序号断点 ${audioBreaks} 处。` +
            (mismatches ? `${mismatches} 条轨道与登记源不同，已按实收源分轨。` : ''),
        );
        return;
      }
      setMessage(
        '已校验 ' +
          list.length +
          ' 路，H.264 共 ' +
          h264 +
          ' 路，H.265 共 ' +
          (list.length - h264) +
          ' 路，序号断点 ' +
          breaks +
          ' 处',
      );
    };
    try {
      reader.postMessage(chosen);
    } catch {
      stop('无法读取所选文件，请重新选择');
    }
  }

  /** 停止保留最后一组数字，便于对照。清空或换批还要放弃已经去掉身份头的本地 Blob。 */
  function stop(text: string, rows: ReplayStats[] = [], completed = false) {
    const run = conditions.current;
    conditions.current = null;
    setReport(run && rows.length ? replayReport(rows, run, completed) : '');
    cancel.current();
    cancel.current = () => undefined;
    setPhase(files.current.length ? 'ready' : 'empty');
    setMessage(text);
  }

  /** 起始下标从零计。换路或扩大播放范围时，上一组的出声选择、数字和下载链接都不能带给新组。 */
  function selectRoutes(first: number, size: number) {
    setStart(first);
    setCount(size);
    setPlayAudio(false);
    setReport('');
    setSamples([]);
    // 只选部分文件时路号不必连续。按原索引显示第一路，避免把前一轮的结束或失败提示留给新选择。
    const source = files.current[first];
    if (source) setMessage('已选择 ' + size + ' 路，从第 ' + source.summary.route + ' 路开始');
  }

  /** 放弃本批文件和显示摘要，重新选择时从第一项和单路开始。 */
  function reset() {
    files.current = [];
    stop('请选择 index.json 和本批一个或多个 .bin 文件');
    setRoutes([]);
    selectRoutes(0, 1);
  }

  /** 每圈重新建链，避免把录制末尾与起点的时间戳、序号突变误当作连续的 RTP。 */
  function begin() {
    const sources = files.current.slice(start, start + count);
    if (active || sources.length !== count) return;
    let live = true;
    let cycle = 0;
    let timer: number | undefined;
    let reopen: number | undefined;
    let finishedAt = 0;
    setPhase('loading');
    setReport('');
    setSamples([]);
    setMessage('正在加载本地组合…');
    /** SDK 同步移除播放器，但旧 Worker 最长还有 500 ms 退出期。仅在 mock 跨轮或立即重开时错开这段时间。 */
    function closeBatch() {
      if (!control.current) return;
      control.current.close();
      control.current = null;
      nextStartMs.current = performance.now() + 500;
    }
    cancel.current = () => {
      live = false;
      clearInterval(timer);
      clearTimeout(reopen);
      closeBatch();
    };
    loadReplaySdk()
      .then((adapter) => {
        if (!live) return;
        /** 首次直接打开。快速重开和循环都须可取消，旧任务不能在清空文件后重新取得容器。 */
        function open() {
          if (!live) return;
          const delay = nextStartMs.current - performance.now();
          if (delay > 0) {
            setPhase('loading');
            setMessage('等待上一轮工作线程退出…');
            reopen = window.setTimeout(open, Math.ceil(delay));
            return;
          }
          try {
            control.current = playRecording(adapter, sources, wasm, fullTexture, playAudio);
            conditions.current = {
              sdkId,
              wasm,
              fullTexture,
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
              pixelRatio: window.devicePixelRatio,
              hidden: document.hidden,
              paused: false,
              layoutChanged: false,
            };
            finishedAt = 0;
            setSamples([]);
            setPhase('playing');
            setMessage('第 ' + ++cycle + ' 轮 · 按各路首包归零回放');
          } catch {
            stop('建链失败，已停止回放，请检查组合版本和浏览器资源');
          }
        }
        timer = window.setInterval(() => {
          if (!live || !control.current) return;
          const values = control.current.snapshot();
          setSamples(values);
          if (values.some((sample) => sample.failed)) {
            stop('媒体链路异常，已停止本轮，请检查组合版本和浏览器资源', values);
            return;
          }
          if (!values.every((sample) => sample.done)) return;
          // 最后一包发出后留出尾帧和低频统计送达时间，不能把输入结束直接当成最后一次绘制。
          const now = performance.now();
          finishedAt ||= now;
          const tail = replayTail(values, finishedAt, now);
          if (tail === 'waiting') return;
          if (tail === 'timeout') {
            stop('回放收尾超时，本轮统计不完整，已停止', values);
            return;
          }
          const drawn = values.filter((sample) => sample.drawn > 0).length;
          if (!repeat || drawn !== values.length) {
            stop('回放结束，' + drawn + ' / ' + values.length + ' 路有成功绘制', values, true);
            return;
          }
          closeBatch();
          open();
        }, 500);
        open();
      })
      .catch(() => {
        if (live) stop('无法建立本地回放，请确认组合预览完整后刷新页面');
      });
  }

  /** 暂停的是文件送入时钟，不发送真实业务暂停命令。继续时从上次未送出的包恢复。 */
  function togglePause() {
    const pause = phase !== 'paused';
    if (pause && conditions.current) conditions.current.paused = true;
    control.current?.pause(pause);
    setPhase(pause ? 'paused' : 'playing');
  }

  /** 改变画布或视口会改变实际上传量。只记录是否发生过变化，不收集屏幕坐标或其它设备信息。 */
  function markLayoutChange() {
    if (conditions.current) conditions.current.layoutChanged = true;
  }

  // 后退缓存可能保留整个文档。离页就释放文件和工作线程，不在后台恢复之前的隐私画面。
  useEffect(() => {
    const leave = () => {
      cancel.current();
      files.current = [];
      conditions.current = null;
    };
    const visibility = () => {
      if (document.hidden && conditions.current) conditions.current.hidden = true;
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', restore);
    window.addEventListener('resize', markLayoutChange);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      leave();
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('resize', markLayoutChange);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  return (
    <main className={compact ? 'icp-recording compact' : 'icp-recording'}>
      <header className="title">
        <h1>本地录制回放</h1>
        <small>{sdkId}</small>
        {document.getElementById('root')?.dataset.workbench === '1' && <a href="../multi/index.html">返回离线工作台</a>}
      </header>
      <p>仅在本机处理 ICPRTP01 监控和会议录制。画面和声音含原始内容，请在受控环境使用。会议声音默认静音。</p>
      <section className="controls" aria-label="回放设置">
        <input
          hidden
          ref={picker}
          type="file"
          multiple
          accept=".json,.bin"
          aria-label="录制文件"
          onChange={(event) => readFiles(event.currentTarget)}
        />
        <button disabled={active} onClick={() => picker.current?.click()}>
          选择录制文件
        </button>
        <label>
          起始路
          <select
            disabled={active || !routes.length}
            value={start}
            onChange={(event) => selectRoutes(Number(event.target.value), 1)}
          >
            {routes.map((row, i) => (
              <option key={row.route} value={i}>
                第 {row.route} 路
              </option>
            ))}
          </select>
        </label>
        <label>
          路数
          <select
            value={count}
            disabled={active || !routes.length}
            onChange={(event) => selectRoutes(start, Number(event.target.value))}
          >
            {Array.from({ length: Math.max(1, routes.length - start) }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1} 路
              </option>
            ))}
          </select>
        </label>
        <label>
          解码
          <select
            value={wasm ? 'wasm' : 'auto'}
            disabled={active}
            onChange={(event) => setWasm(event.target.value === 'wasm')}
          >
            <option value="wasm">WASM</option>
            <option value="auto">自动探测</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            disabled={active}
            checked={repeat}
            onChange={(event) => setRepeat(event.target.checked)}
          />
          循环重开
        </label>
        {selected.some((route) => route.audioPackets) && (
          <label>
            <input
              type="checkbox"
              disabled={active}
              checked={playAudio}
              onChange={(event) => setPlayAudio(event.target.checked)}
            />
            播放会议声音
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={tile}
            onChange={(event) => {
              markLayoutChange();
              setTile(event.target.checked);
            }}
          />
          384 像素小窗
        </label>
        {count > 4 && (
          <label>
            <input
              type="checkbox"
              checked={details}
              onChange={(event) => {
                markLayoutChange();
                setDetails(event.target.checked);
              }}
            />
            逐路详情
          </label>
        )}
        <label>
          <input
            type="checkbox"
            disabled={active}
            checked={fullTexture}
            onChange={(event) => setFullTexture(event.target.checked)}
          />
          原尺寸亮度纹理对照
        </label>
        <button className="primary" disabled={phase !== 'ready'} onClick={begin}>
          开始回放
        </button>
        <button
          disabled={!samples.some((sample) => sample.packets && !sample.done) || !active || phase === 'loading'}
          onClick={togglePause}
        >
          {phase === 'paused' ? '继续输入' : '暂停输入'}
        </button>
        <button disabled={!active} onClick={() => stop('已停止，保留末次采样', samples)}>
          停止
        </button>
        <button disabled={phase === 'empty'} onClick={reset}>
          清空
        </button>
        {/* 最多 16 条数字摘要。只在点击后由浏览器保存，不发请求，也没有需要跨轮回收的对象 URL。 */}
        {report && (
          <a
            href={'data:application/json;charset=utf-8,' + encodeURIComponent(report)}
            download="icp-replay-stats.json"
          >
            保存本轮统计
          </a>
        )}
      </section>
      <p role="status">{message}</p>
      {overview && (
        <p className="metrics" aria-label="本轮绘制统计">
          <strong>
            已出图 {overview.visible} / {overview.total} 路
          </strong>
          <span>各路均值 {overview.average} fps</span>
          <span>最低路均值 {overview.minimum} fps</span>
          <span>在途丢弃率 {overview.dropRate}</span>
          <span>小窗优化共 {overview.sampled} 帧</span>
        </p>
      )}
      <section
        className={tile ? 'wall tile' : 'wall'}
        aria-label="本地监控墙"
        style={{ '--columns': Math.ceil(Math.sqrt(count)) } as React.CSSProperties}
      >
        {selected.map((row, index) => (
          <MonitorTile
            key={row.route}
            source={row}
            compact={compact}
            stats={samples[index]}
            paused={phase === 'paused'}
            stopped={!active}
          />
        ))}
      </section>
      <p className="metric-help">
        收包按文件送入计，解码入包按解码线程收到的包计。解码包含等待确认时丢弃的帧。送达按页面收到的帧消息计，绘制按播放器同步成功返回计，未测屏幕刷新。各计数独立采样，可能短时错位，换代时旧线程末次上报后的尾数可能缺失。
        均值按首末绘制计算，含主动暂停。确认往返包含线程排队和同步绘制，只统计本代解码线程的匹配回执。40 ms 和 50 ms
        分别对应每秒 25 和 20 帧的理论间隔，两个计数有重叠。丢弃按上一张已等待确认的时长分组，等一次确认可能丢掉多张。
        同页多路 WASM 同时绘制且每边至少缩小三倍、视口不超过 480×270 像素量时才会优化。
        选中原尺寸对照会停用小窗优化，保持相同路数和窗口大小再跑一轮即可比较。
      </p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<RecordingPage />);
