/**
 * mock-monitor.js —— 免插件模式本地Mock复现台
 *
 * 数据流（全部为真实生产代码，仅Mock网络对端）：
 *   主线程(本文件, 25fps喂RTP) → 壳worker(伪造WebSocket) → rtp.handle.worker.js(真实队列/追赶排水)
 *     → MessageChannel → video.play.worker.js(真实 wasm软解 / webcodecs硬解)
 *     → YUV_DATA / DEMUX_DATA 回主线程 → 本文件渲染+统计
 *
 * 不修改任何生产源码；rtp.handle.worker.js 通过 blob 壳 worker 预注入 MockWebSocket 后 importScripts 加载。
 */
(function () {
  'use strict';

  // ---------- 常量 ----------
  var FRAME_RATE = 25;
  var FRAME_MS = 1000 / FRAME_RATE;
  var RTP_TS_PER_FRAME = 3600;            // 90kHz / 25fps
  var PT_H264 = 102;
  var MOCK_VERSION = '20261207a';           // worker / msp-plugin 文件版本号（改动后递增，用于 cache-bust）
  var LOOP_FRAMES = 300;                  // 12s 循环源
  var GOP_SIZE = 50;                      // 2s 关键帧间隔（与生产一致）
  var MAX_PACKET = 1400;                  // 包长上限（wasm 侧硬限 1500）
  var RENDER_INTERVAL = 500;              // 每路渲染采样间隔 ms（避免渲染成为瓶颈污染解码测量）
  var SRC_W = 1920, SRC_H = 1080;
  // 源类型 rotate（横竖屏切换）：模拟监控对端终端转屏——同一路码流中途变分辨率。
  // 每段 3s，段首强制关键帧；循环边界（竖→横）也是一次切换
  var SWITCH_SEG_FRAMES = 75;
  var SWITCH_STEPS = [[1920, 1080], [720, 1280], [1920, 1080], [720, 1280]];
  var RESIDUE_WAIT_MS = 400;               // 切换后等这么久再开始采样（让新分辨率的帧先画上去）
  var RESIDUE_SAMPLE_MS = 500;             // 残留采样间隔

  // 与 worker 侧 ACTION_MSG_TYPE.DATA_TYPE 对齐
  var T_INIT_DECODER = 1, T_INIT_CHANNEL = 3, T_CREATE_WS = 4;
  var T_YUV_DATA = 112, T_DEMUX_DATA = 115, T_WS_OPEN = 5;

  // ---------- DOM ----------
  var $ = function (id) { return document.getElementById(id); };
  var elStreams = $('selStreams'), elMode = $('selMode'), elSys = $('selSys'), elBitrate = $('selBitrate'), elCores = $('selCores'), elPkg = $('selPkg');
  var elAudio = $('selAudio'), elDiag = $('selDiag'), elSrc = $('selSrc');
  var btnStart = $('btnStart'), btnStop = $('btnStop'), btnCsv = $('btnCsv');
  var elLog = $('log'), chkScroll = $('chkScroll');
  var grid = $('grid');
  var csvRows = [];

  // ---------- 状态 ----------
  var running = false;
  var streams = [];
  var source = null;          // { frames: [{key, data}], bytes }
  var feedTimer = null, statsTimer = null, rafId = null;
  var tStart = 0;
  var busyWorkers = [];      // CPU压力模拟：忙等worker占核，把x86可用算力压到ARM水平

  // ---------- CPU 压力（吃核模拟 ARM 弱算力） ----------
  function startCpuPressure() {
    var free = parseInt(elCores.value, 10);
    if (!(free > 0)) return;
    var total = navigator.hardwareConcurrency || 8;
    var busy = Math.max(0, total - free);
    if (!busy) { log('CPU压力：本机仅 ' + total + ' 逻辑核，无需吃核', 'w'); return; }
    var blob = new Blob(['while(true){}'], { type: 'application/javascript' });
    var url = URL.createObjectURL(blob);
    for (var i = 0; i < busy; i++) busyWorkers.push(new Worker(url));
    log('CPU压力已启动：本机 ' + total + ' 逻辑核，吃掉 ' + busy + ' 核，剩 ' + free + ' 核给解码链路（模拟ARM算力）', 'w');
  }
  function stopCpuPressure() {
    for (var i = 0; i < busyWorkers.length; i++) { try { busyWorkers[i].terminate(); } catch (e) {} }
    busyWorkers = [];
  }

  // ---------- 日志 ----------
  function log(msg, cls) {
    var line = document.createElement('div');
    var t = new Date();
    var ts = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2) + '.' + ('00' + t.getMilliseconds()).slice(-3);
    line.className = cls || 'm';
    line.textContent = '[' + ts + '] ' + msg;
    elLog.appendChild(line);
    while (elLog.childElementCount > 600) elLog.removeChild(elLog.firstChild);
    if (chkScroll.checked) elLog.scrollTop = elLog.scrollHeight;
  }

  // ================================================================
  // 零、音频组件主线程诊断（?adiag=1）：定位 pcmPlayer（每路一个 AudioContext + 20ms flush 定时器）拖慢主线程的耗时来源
  // ================================================================
  // 量的是"主线程被占用多少、占用在哪"：
  //   lag   事件循环停顿：20ms 探针定时器相邻两次触发的间隔超出 20ms 的部分（主线程被任务阻塞或未被调度都算）
  //   cb    被 wrap 的回调自身同步耗时（setTimeout/setInterval/rAF/ResizeObserver/MutationObserver/IntersectionObserver），按函数聚合
  //   long  Long Task API；loaf = Long Animation Frame API（>50ms 帧内的脚本归属：函数名@文件:字符位置、强制布局耗时）
  //   ctx   AudioContext 创建耗时、采样率、baseLatency、音频时钟推进（currentTime 增量 / 墙钟秒，≈1 表示音频线程在跑）
  // 变体（下拉 selDiag，拆分 pcmPlayer 的两个组成部分做对照）：
  //   base    原样        noflush 只去掉 20ms 定时器（保留 AudioContext）
  //   noctx   AudioContext 建完即 close（保留定时器）        suspend AudioContext 建完即 suspend
  //   ctx48k  AudioContext 用浏览器默认采样率（验证 8000Hz 非设备原生采样率的重采样/假输出流开销）
  function installAudioDiag() {
    var A = window.__adiag = {
      t0: performance.now(), ctxs: [], nodes: {},
      lag: { n: 0, overMs: 0, max: 0, hist: [0, 0, 0, 0, 0, 0], stalls: [] },
      long: { n: 0, ms: 0, max: 0 },
      loaf: { n: 0, ms: 0, max: 0, layoutMs: 0, scripts: {} },
      cb: {}, raf: { n: 0, maxGap: 0, gaps: [0, 0] }, bins: [], cbTotal: 0,
      zero: { n: 0, sum: 0, max: 0, hist: [0, 0, 0, 0, 0, 0] },
      cur: { over: 0, cb: 0, long: 0 }
    };
    var now = function () { return performance.now(); };

    // ---- 回调耗时聚合 ----
    function wrapFn(fn, tag) {
      if (typeof fn !== 'function') return fn;
      var src = fn.toString(), k = (tag || '') + (fn.name || src.replace(/\s+/g, ' ').slice(0, 56));
      var e = A.cb[k] || (A.cb[k] = { n: 0, ms: 0, max: 0 });
      return function () {
        var s = now();
        try { return fn.apply(this, arguments); }
        finally { var d = now() - s; e.n++; e.ms += d; if (d > e.max) e.max = d; A.cur.cb += d; }
      };
    }
    var st0 = window.setTimeout, si0 = window.setInterval;
    // zero：零延时定时器从 scheduling 到触发的延迟（生产每帧渲染门限就是 setTimeout(render, 0)，
    // 门限未回调期间到达的帧被 cutdown 丢弃，延迟越大丢帧越多）
    function wrapTimer(orig) {
      return function (fn) {
        if (typeof fn !== 'function') return orig.apply(window, arguments);
        var w = wrapFn(fn), args = [].slice.call(arguments, 1);
        if (!args[0]) {
          var w0 = w, sched = now();
          w = function () {
            var d = now() - sched;
            A.zero.n++; A.zero.sum += d; if (d > A.zero.max) A.zero.max = d;
            A.zero.hist[d <= 2 ? 0 : d <= 5 ? 1 : d <= 10 ? 2 : d <= 20 ? 3 : d <= 40 ? 4 : 5]++;
            return w0.apply(this, arguments);
          };
        }
        args.unshift(w);
        return orig.apply(window, args);
      };
    }
    window.setTimeout = wrapTimer(st0);
    window.setInterval = wrapTimer(si0);

    var raf0 = window.requestAnimationFrame.bind(window), lastRaf = 0;
    window.requestAnimationFrame = function (fn) {
      return raf0(function () {
        var t = now();
        if (lastRaf) {
          var g = t - lastRaf;
          if (g > A.raf.maxGap) A.raf.maxGap = g;
          if (g > 34) A.raf.gaps[0]++;
          if (g > 100) A.raf.gaps[1]++;
        }
        lastRaf = t;
        return wrapFn(fn, 'raf:').apply(this, arguments);
      });
    };
    ['ResizeObserver', 'MutationObserver', 'IntersectionObserver'].forEach(function (name) {
      var C = window[name];
      if (!C) return;
      var W = function (cb) {
        var o = null, w = wrapFn(cb, name + ':');
        o = new C(function () { return w.apply(o, arguments); });
        return o;
      };
      W.prototype = C.prototype;
      window[name] = W;
    });

    // ---- 事件循环停顿探针（用原始 setInterval，不计入 cb）----
    var last = now();
    si0(function () {
      var t = now(), gap = t - last; last = t;
      A.lag.n++;
      if (gap > A.lag.max) A.lag.max = gap;
      var over = gap - 20;
      if (over > 4) { A.lag.overMs += over; A.cur.over += over; }
      A.lag.hist[gap <= 25 ? 0 : gap <= 40 ? 1 : gap <= 80 ? 2 : gap <= 160 ? 3 : gap <= 400 ? 4 : 5]++;
      if (gap > 80) {
        A.lag.stalls.push([Math.round(t - A.t0), Math.round(gap)]);
        A.lag.stalls.sort(function (a, b) { return b[1] - a[1]; });
        if (A.lag.stalls.length > 8) A.lag.stalls.length = 8;
      }
    }, 20);

    // ---- Long Task / Long Animation Frame ----
    function observe(type, fn) {
      try { new PerformanceObserver(function (l) { l.getEntries().forEach(fn); }).observe({ entryTypes: [type] }); } catch (e) { /* 浏览器不支持 */ }
    }
    observe('longtask', function (en) {
      A.long.n++; A.long.ms += en.duration; A.cur.long += en.duration;
      if (en.duration > A.long.max) A.long.max = en.duration;
    });
    observe('long-animation-frame', function (en) {
      A.loaf.n++; A.loaf.ms += en.duration; A.loaf.layoutMs += Math.max(0, en.duration - (en.renderStart - en.startTime));
      if (en.duration > A.loaf.max) A.loaf.max = en.duration;
      (en.scripts || []).forEach(function (sc) {
        var k = (sc.sourceFunctionName || '(anon)') + ' @' + String(sc.sourceURL || '').split('/').pop().split('?')[0] + ':' + sc.sourceCharPosition;
        var e = A.loaf.scripts[k] || (A.loaf.scripts[k] = { n: 0, ms: 0 });
        e.n++; e.ms += sc.duration;
      });
    });

    // ---- AudioContext 构造与节点创建 ----
    var OrigAC = window.AudioContext || window.webkitAudioContext;
    function WrappedAC(opts) {
      var o = Object.assign({}, opts);
      if (elDiag.value === 'ctx48k') delete o.sampleRate;
      var s = now();
      var ctx = new OrigAC(o);
      A.ctxs.push({ req: (opts && opts.sampleRate) || 'default', rate: ctx.sampleRate, createMs: +(now() - s).toFixed(1),
        base: ctx.baseLatency, out: ctx.outputLatency, ctx: ctx, ct0: ctx.currentTime, t0: now() });
      if (elDiag.value === 'noctx') ctx.close().catch(function () { });
      if (elDiag.value === 'suspend') ctx.suspend().catch(function () { });
      return ctx;
    }
    WrappedAC.prototype = OrigAC.prototype;
    window.AudioContext = WrappedAC;
    ['createGain', 'createAnalyser', 'createBufferSource', 'createScriptProcessor', 'createBuffer'].forEach(function (m) {
      var f = OrigAC.prototype[m];
      if (!f) return;
      OrigAC.prototype[m] = function () {
        var s = now();
        try { return f.apply(this, arguments); }
        finally { var e = A.nodes[m] || (A.nodes[m] = { n: 0, ms: 0 }); e.n++; e.ms += now() - s; }
      };
    });

    function top(o, n) {
      return Object.keys(o).map(function (k) { return [k.slice(0, 60), o[k].n, Math.round(o[k].ms), Math.round(o[k].max || 0)]; })
        .sort(function (a, b) { return b[2] - a[2]; }).slice(0, n);
    }
    A.snapshot = function () {
      var t = now(), run = (t - A.t0) / 1000;
      // 1s 原始桶压成 5s 桶：[秒, 送入fps, 解码fps, 停顿ms/s, 回调ms/s, 长任务ms/s]
      var buckets = [], acc = null;
      A.bins.forEach(function (b, i) {
        if (i % 5 === 0) { acc = [b[0], 0, 0, 0, 0, 0]; buckets.push(acc); }
        acc[1] += b[1] / 5; acc[2] += b[2] / 5; acc[3] += b[3] / 5; acc[4] += b[4] / 5; acc[5] += b[5] / 5;
      });
      buckets.forEach(function (b) { for (var j = 1; j < 6; j++) b[j] = Math.round(b[j]); });
      return {
        run: Math.round(run), cfg: { audio: elAudio.value, variant: elDiag.value, cores: elCores.value, streams: streams.length, mode: streams[0] ? streams[0].resolvedMode : '-' },
        startup: A.startup,
        ctx: A.ctxs.map(function (r) { return [r.req, r.rate, r.createMs, r.base, r.ctx.state, +((r.ctx.currentTime - r.ct0) / Math.max(0.1, (t - r.t0) / 1000)).toFixed(2)]; }),
        nodes: A.nodes,
        lag: { n: A.lag.n, overMsPerS: +(A.lag.overMs / run).toFixed(0), max: Math.round(A.lag.max), hist: A.lag.hist, stalls: A.lag.stalls },
        long: { n: A.long.n, msPerS: +(A.long.ms / run).toFixed(1), max: Math.round(A.long.max) },
        loaf: { n: A.loaf.n, msPerS: +(A.loaf.ms / run).toFixed(1), layoutMs: Math.round(A.loaf.layoutMs), scripts: top(A.loaf.scripts, 8) },
        cbPerS: +(A.cbTotal / run).toFixed(1), cbTop: top(A.cb, 10),
        // cut=渲染门限丢弃帧数（每路）  ren=实际进入渲染的帧数（每路）
        cut: streams.map(function (s) { return s.ws ? s.ws.cutdownCount : -1; }), ren: streams.map(function (s) { return s.decCount; }),
        zero: { n: A.zero.n, avgMs: +(A.zero.sum / Math.max(1, A.zero.n)).toFixed(2), max: Math.round(A.zero.max), hist: A.zero.hist },
        raf: A.raf, buckets: buckets
      };
    };
    A.reset = function () {
      A.startup = { ctxCreateMs: A.ctxs.map(function (r) { return r.createMs; }), wiringLagMax: Math.round(A.lag.max), wiringCbTop: top(A.cb, 6) };
      A.t0 = now(); A.cbTotal = 0; A.nodes = {};
      A.lag = { n: 0, overMs: 0, max: 0, hist: [0, 0, 0, 0, 0, 0], stalls: [] };
      A.long = { n: 0, ms: 0, max: 0 };
      A.loaf = { n: 0, ms: 0, max: 0, layoutMs: 0, scripts: {} };
      A.cb = {}; A.bins = []; A.raf = { n: 0, maxGap: 0, gaps: [0, 0] };
      A.zero = { n: 0, sum: 0, max: 0, hist: [0, 0, 0, 0, 0, 0] };
      A.ctxs.forEach(function (r) { r.ct0 = r.ctx.currentTime; r.t0 = now(); });
    };
    A.bin = function (fed, dec) {   // 每秒由 statsTick 调用
      A.bins.push([Math.round((now() - A.t0) / 1000), fed, dec, Math.round(A.cur.over), Math.round(A.cur.cb), Math.round(A.cur.long)]);
      if (A.bins.length > 600) A.bins.shift();
      A.cbTotal += A.cur.cb; A.cur = { over: 0, cb: 0, long: 0 };
    };
  }

  // ================================================================
  // 一、视频源：WebCodecs VideoEncoder 预生成 12s 1080P@25 H264（Annex-B）
  // ================================================================
  function drawSourceFrame(ctx, i, bitrateLabel) {
    ctx.fillStyle = '#101216';
    ctx.fillRect(0, 0, SRC_W, SRC_H);
    // 移动彩条（运动量→真实码率形态）
    var barW = 90, gap = 30, span = barW + gap;
    var off = (i * 8) % span;
    for (var x = -span; x < SRC_W + span; x += span) {
      var hue = ((x / span) * 40 + i * 1.5) % 360;
      ctx.fillStyle = 'hsl(' + hue + ',70%,45%)';
      ctx.fillRect(x + off, 90, barW, SRC_H - 190);
    }
    // 旋转指针（卡顿肉眼可辨：指针应匀速旋转）
    var cx = SRC_W / 2, cy = SRC_H / 2 + 30, R = 330;
    var ang = (i % 100) / 100 * Math.PI * 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
    ctx.stroke();
    // 帧号（卡顿时数字停跳）
    ctx.font = '900 250px Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 18; ctx.strokeStyle = '#000';
    ctx.strokeText(String(i), cx, cy + 20);
    ctx.fillStyle = '#fff';
    ctx.fillText(String(i), cx, cy + 20);
    // 角标
    ctx.font = '700 46px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0ff';
    ctx.fillText('1080P25 H264 ' + bitrateLabel, 40, 62);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff0';
    ctx.fillText('t=' + (i * 40) + 'ms', SRC_W - 40, 62);
    // 底部进度条（循环位置）
    ctx.fillStyle = '#333';
    ctx.fillRect(0, SRC_H - 28, SRC_W, 28);
    ctx.fillStyle = '#3f6';
    ctx.fillRect(0, SRC_H - 28, SRC_W * (i / LOOP_FRAMES), 28);
  }

  /** 横竖屏切换源的单帧：竖屏=暗红底+橙黄横条，横屏=暗青底+绿青竖条。全画面无黑色，残留一眼可辨 */
  function drawSwitchFrame(ctx, i, w, h, portrait) {
    ctx.fillStyle = portrait ? '#5a1420' : '#103a4a';
    ctx.fillRect(0, 0, w, h);
    var m = Math.min(w, h), barW = m / 12, span = m / 4, off = (i * 10) % span;
    ctx.fillStyle = portrait ? '#ffb020' : '#40e0a0';
    if (portrait) { for (var y = -span; y < h + span; y += span) ctx.fillRect(0, y + off, w, barW); }
    else { for (var x = -span; x < w + span; x += span) ctx.fillRect(x + off, 0, barW, h); }
    // 旋转指针 + 帧号（确认画面在动）
    var cx = w / 2, cy = h / 2, R = m * 0.3, ang = (i % 100) / 100 * Math.PI * 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = m / 60;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
    ctx.stroke();
    ctx.font = '900 ' + Math.round(m / 5) + 'px Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = m / 50; ctx.strokeStyle = '#000';
    ctx.strokeText(String(i), cx, cy);
    ctx.fillStyle = '#fff';
    ctx.fillText(String(i), cx, cy);
    ctx.font = '700 ' + Math.round(m / 20) + 'px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = portrait ? '#ff8090' : '#80f0ff';
    ctx.fillText((portrait ? 'PORTRAIT ' : 'LANDSCAPE ') + w + 'x' + h, m * 0.04, m * 0.09);
  }

  async function buildSource(bitrate, srcType) {
    if (!('VideoEncoder' in window)) throw new Error('当前浏览器不支持 WebCodecs VideoEncoder，无法生成mock源（请用最新Chrome）');
    var codecs = ['avc1.640028', 'avc1.4D0028', 'avc1.42E01F'];
    // rotate 源要用同一 codec 编两种分辨率，逐个尺寸确认支持
    var sizes = srcType === 'rotate' ? SWITCH_STEPS : [[SRC_W, SRC_H]];
    var picked = null;
    for (var c = 0; c < codecs.length && !picked; c++) {
      var ok = true;
      for (var si = 0; si < sizes.length && ok; si++) {
        try {
          var sup = await VideoEncoder.isConfigSupported({
            codec: codecs[c], width: sizes[si][0], height: sizes[si][1], bitrate: bitrate, framerate: FRAME_RATE, avc: { format: 'annexb' }
          });
          if (!sup || !sup.supported) ok = false;
        } catch (e) { ok = false; }
      }
      if (ok) picked = codecs[c];
    }
    if (!picked) throw new Error('VideoEncoder 不支持所需的 H264 annexb 分辨率：' + JSON.stringify(sizes));

    var frames = [];
    var err = null;
    var encoder = new VideoEncoder({
      output: function (chunk) {
        var u8 = new Uint8Array(chunk.byteLength);
        chunk.copyTo(u8);
        frames.push({ key: chunk.type === 'key', data: u8 });
      },
      error: function (e) { err = e; }
    });
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');
    var total = srcType === 'rotate' ? SWITCH_SEG_FRAMES * SWITCH_STEPS.length : LOOP_FRAMES;
    log('开始生成源：' + total + ' 帧 @25 ' + (bitrate / 1e6) + 'Mbps codec=' + picked + (srcType === 'rotate' ? '（横竖屏切换）' : ''), 'i');

    // 用当前 encoder 配置编码 count 帧（帧号从 base 起，首帧强制关键帧）
    async function encodeSegment(w, h, count, base, draw) {
      canvas.width = w; canvas.height = h;
      encoder.configure({ codec: picked, width: w, height: h, bitrate: bitrate, framerate: FRAME_RATE, avc: { format: 'annexb' } });
      for (var j = 0; j < count; j++) {
        if (err) throw err;
        var i = base + j;
        draw(ctx, i);
        var vf = new VideoFrame(canvas, { timestamp: i * FRAME_MS * 1000, duration: FRAME_MS * 1000 });
        encoder.encode(vf, { keyFrame: j % GOP_SIZE === 0 });
        vf.close();
        if (encoder.encodeQueueSize > 16) await new Promise(function (r) { setTimeout(r, 0); });
        if (j % 25 === 0) {
          setProgress((i / total) * 0.9, '编码中 ' + i + '/' + total + ' 帧（' + frames.length + ' 已产出）');
          await new Promise(function (r) { setTimeout(r, 0); });
        }
      }
      await encoder.flush();
    }

    if (srcType === 'rotate') {
      for (var s = 0; s < SWITCH_STEPS.length; s++) {
        var size = SWITCH_STEPS[s];
        await encodeSegment(size[0], size[1], SWITCH_SEG_FRAMES, s * SWITCH_SEG_FRAMES, function (c, i) { drawSwitchFrame(c, i, c.canvas.width, c.canvas.height, c.canvas.height > c.canvas.width); });
      }
    } else {
      await encodeSegment(SRC_W, SRC_H, LOOP_FRAMES, 0, function (c, i) { drawSourceFrame(c, i, (bitrate / 1e6) + 'Mbps'); });
    }
    encoder.close();
    if (err) throw err;
    if (!frames.length || !frames[0].key) throw new Error('源生成异常：首帧不是关键帧');

    var bytes = 0;
    for (var k = 0; k < frames.length; k++) bytes += frames[k].data.length;
    if (srcType === 'rotate') {
      source = { frames: frames, bytes: bytes, codec: picked };
      log('源生成完成：' + frames.length + ' 帧（横屏3s→竖屏3s→横屏3s→竖屏3s 循环），共 ' + (bytes / 1048576).toFixed(1) + 'MB', 's');
    } else {
      // 找到第二个关键帧，截取 [0, 第二GOP起点) 作为循环段（保证循环边界整齐，可整段循环）
      var loopEnd = frames.length;
      for (var k2 = GOP_SIZE; k2 < frames.length; k2++) {
        if (frames[k2].key) { loopEnd = k2; break; }
      }
      source = { frames: frames.slice(0, loopEnd), bytes: bytes, codec: picked };
      log('源生成完成：' + source.frames.length + ' 帧循环段，共 ' + (bytes / 1048576).toFixed(1) + 'MB，GOP=' + GOP_SIZE, 's');
    }
  }

  // ---------- 转屏残留检测（仅 pkg 链：走生产 MspPlayer.handleFrame） ----------
  // 原理：按 contain 规则算出当前帧不该覆盖的黑边区，读黑边中线整行/整列像素，非黑像素数即"上一分辨率帧的残留"。
  // 返回 -1 表示无法测量。
  function countResidue(player, vw, vh) {
    var cw = player.renderCanvasWidth, ch = player.renderCanvasHeight;
    var ctx = player.canvasCtx;
    if (!cw || !ch || !ctx) return -1;
    var bw = player.canvas.width, bh = player.canvas.height;
    var ar = vw / vh, bandV = 0, bandH = 0;   // bandV：上下黑边高，bandH：左右黑边宽（CSS px）
    if (ar > cw / ch) bandV = (ch - cw / ar) / 2; else bandH = (cw - ch * ar) / 2;
    var bad = 0;
    function scan(img) {
      var d = img.data;
      for (var i = 0; i < d.length; i += 4) if (d[i] > 24 || d[i + 1] > 24 || d[i + 2] > 24) bad++;
    }
    try {
      if (bandV > 6) {
        var y = Math.round(bandV / 2 * bh / ch);
        scan(ctx.getImageData(0, y, bw, 1));
        scan(ctx.getImageData(0, bh - 1 - y, bw, 1));
      }
      if (bandH > 6) {
        var x = Math.round(bandH / 2 * bw / cw);
        scan(ctx.getImageData(x, 0, 1, bh));
        scan(ctx.getImageData(bw - 1 - x, 0, 1, bh));
      }
    } catch (e) { return -1; }
    return bad;
  }

  function checkResidue(st, player, vw, vh) {
    var now = performance.now(), portrait = vh > vw;
    var r = st.residue || (st.residue = { max: 0, last: 0, switches: 0, portrait: portrait, switchedAt: now, sampledAt: 0, logged: false });
    if (portrait !== r.portrait) {
      r.portrait = portrait; r.switches++; r.switchedAt = now; r.logged = false;
      log('流' + st.idx + ' [转屏] 码流切为 ' + vw + 'x' + vh + '（' + (portrait ? '竖屏' : '横屏') + '），第 ' + r.switches + ' 次切换', 'w');
    }
    if (now - r.switchedAt < RESIDUE_WAIT_MS || now - r.sampledAt < RESIDUE_SAMPLE_MS) return;
    r.sampledAt = now;
    r.last = countResidue(player, vw, vh);
    if (r.last > r.max) r.max = r.last;
    if (!r.logged) {
      r.logged = true;
      log('流' + st.idx + ' [转屏] 切换后黑边区非黑像素 = ' + r.last + '（应为 0；>0 即有上一分辨率的残留）', r.last > 0 ? 'e' : 's');
    }
  }

  function setProgress(pct, text) {
    $('progressWrap').style.display = 'block';
    $('progressFill').style.width = (pct * 100).toFixed(1) + '%';
    $('progressText').textContent = text || '';
  }

  // ================================================================
  // 二、RTP 打包（RFC6184：单NAL / FU-A，pt=102，90kHz）
  // ================================================================
  function splitAnnexb(u8) {
    var nals = [], i = 0, n = u8.length;
    while (i < n) {
      // 找起始码
      while (i < n && !(u8[i] === 0 && u8[i + 1] === 0 && (u8[i + 2] === 1 || (u8[i + 2] === 0 && u8[i + 3] === 1)))) i++;
      if (i >= n) break;
      i += (u8[i + 2] === 1) ? 3 : 4;
      var start = i;
      while (i < n && !(u8[i] === 0 && u8[i + 1] === 0 && (u8[i + 2] === 1 || (u8[i + 2] === 0 && u8[i + 3] === 1)))) i++;
      if (i > start) nals.push(u8.subarray(start, i));
    }
    return nals;
  }

  function writeRtpHeader(u8, seq, ts, ssrc, marker) {
    u8[0] = 0x80;
    u8[1] = (marker ? 0x80 : 0) | PT_H264;
    u8[2] = (seq >>> 8) & 0xFF; u8[3] = seq & 0xFF;
    u8[4] = (ts >>> 24) & 0xFF; u8[5] = (ts >>> 16) & 0xFF; u8[6] = (ts >>> 8) & 0xFF; u8[7] = ts & 0xFF;
    u8[8] = (ssrc >>> 24) & 0xFF; u8[9] = (ssrc >>> 16) & 0xFF; u8[10] = (ssrc >>> 8) & 0xFF; u8[11] = ssrc & 0xFF;
  }

  /** 把一帧 Annex-B 数据打包为 RTP 包组（ArrayBuffer[]），返回 {packets, seq} */
  function packetizeFrame(frameData, seq, ts, ssrc) {
    var nals = splitAnnexb(frameData);
    var packets = [];
    for (var ni = 0; ni < nals.length; ni++) {
      var nal = nals[ni];
      var isLastNal = ni === nals.length - 1;
      if (nal.length <= MAX_PACKET - 12) {
        var buf = new ArrayBuffer(12 + nal.length);
        var u8 = new Uint8Array(buf);
        writeRtpHeader(u8, seq++ & 0xFFFF, ts, ssrc, isLastNal);
        u8.set(nal, 12);
        packets.push(buf);
      } else {
        var nalHdr = nal[0];
        var fuInd = (nalHdr & 0xE0) | 28;
        var body = nal.subarray(1);
        var maxChunk = MAX_PACKET - 14;
        var off = 0, first = true;
        while (off < body.length) {
          var chunk = Math.min(maxChunk, body.length - off);
          var last = off + chunk >= body.length;
          var fbuf = new ArrayBuffer(14 + chunk);
          var f8 = new Uint8Array(fbuf);
          writeRtpHeader(f8, seq++ & 0xFFFF, ts, ssrc, isLastNal && last);
          f8[12] = fuInd;
          f8[13] = (first ? 0x80 : 0) | (last ? 0x40 : 0) | (nalHdr & 0x1F);
          f8.set(body.subarray(off, off + chunk), 14);
          off += chunk; first = false;
          packets.push(fbuf);
        }
      }
    }
    return { packets: packets, seq: seq };
  }

  // ---------- 打包产物链（pkg 模式） ----------
  // 走生产 ICPSDK_ALL.js 的 buildWebsocketCon：由生产代码 new Worker('js/worker/...')，mock 拦截
  // Worker 构造器把 rtp.handle.worker 包成注入 MockWebSocket 的壳 worker（video.play.worker 直通打包文件），
  // 信令面（SharedWorker/serverAddress）不初始化——手工拼 cloudICP 最小对象供生产代码引用。
  var pkgReady = null; // Promise<void>：打包产物已加载
  var origWorker = window.Worker;

  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = function () { rej(new Error('加载失败: ' + src)); };
      document.head.appendChild(s);
    });
  }

  function installPkgWorkerIntercept() {
    window.Worker = function (url, opts) {
      var u = String(url);
      if (u.indexOf('rtp.handle.worker') >= 0) {
        var rtpUrl = new URL('js/worker/rtp.handle.worker.js', location.href).href;
        rtpUrl += (rtpUrl.indexOf('?') < 0 ? '?' : '&') + 'v=' + MOCK_VERSION;
        var src = shellSrcTemplate.replace('__RTP_WORKER_URL__', JSON.stringify(rtpUrl));
        var blob = new Blob([src], { type: 'application/javascript' });
        return new origWorker(URL.createObjectURL(blob));
      }
      // video.play.worker.js（module）及其它 worker：直通（仍是打包落地文件）
      return new origWorker(url, opts);
    };
    window.Worker.prototype = origWorker.prototype;
  }

  function ensurePkgLoaded() {
    if (pkgReady) return pkgReady;
    pkgReady = (async function () {
      // msp-plugin.js 为 ESM：动态 import 后挂 window（与生产 index.html 一致）。
      // 注意：classic script 内动态 import() 的解析基址是脚本自身 URL（本文件在 html/js/ 下），故为 './msp-plugin.js'；
      // 而 loadScript 的 <script src> 以文档(html/)为基址，故带 './js/' 前缀。
      var mod = await import('./msp-plugin.js?v=' + MOCK_VERSION);
      window.MspPlayer = mod.MspPlayer;
      window.VideoCapture = mod.VideoCapture;
      try { window['MSP_GLOBAL_WASM_INSTANCE'] = await mod.loadWasm(); } catch (e) { /* VideoCapture 采集用，监控播放不需要 */ }
      await loadScript('./js/amrnb.min.js');
      await loadScript('./js/huaweiSDK/ICPSDK_ALL.js?v=' + MOCK_VERSION);
      if (!window.ICPSDK_Dispatch_NoPlugin) throw new Error('ICPSDK_ALL.js 未暴露 ICPSDK_Dispatch_NoPlugin');
      installPkgWorkerIntercept();
      // cloudICP 最小对象：buildWebsocketCon/hanndleData 引用的成员清单（见函数体）
      window.cloudICP = {
        config: {
          mode: 'explore_more',           // 只走 funcMap 回调路径，不依赖页面 DOM 日志
          systemType: 'window',
          decodeType: undefined            // start() 每次按 systemType 刷新为生产 init 缺省值
        },
        userInfo: {},
        util: { getCurrentDate: function () { return new Date().toISOString(); }, log: function () { } },
        dispatch: {
          device: { videoDevices: [], audioDevices: [], width: 1280, height: 720, frameRate: 25 },
          event: { EVENT_LIST: { MSPNotify: { onMediaNotify: function () { } } } },
          util: { log: function () { }, restfulRequest: function () { } }
        }
      };
      window.cloudICP.dispatch.noplugin = new window.ICPSDK_Dispatch_NoPlugin();
      log('打包产物链就绪：ICPSDK_ALL.js + msp-plugin.js 已加载，Worker 拦截已安装', 's');
    })();
    return pkgReady;
  }

  // ================================================================
  // 三、壳 worker：预注入 MockWebSocket 后加载真实 rtp.handle.worker.js
  // ================================================================
  var shellSrcTemplate = [
    "'use strict';",
    'var mockWs = null;',
    'class MockWebSocket {',
    '  constructor(url) {',
    '    this.url = url; this.readyState = 1; this._bt = "blob";',
    '    this.onopen = null; this.onmessage = null; this.onclose = null; this.onerror = null;',
    '    mockWs = this;',
    '    var self0 = this;',
    '    setTimeout(function () { if (self0.onopen) self0.onopen({ type: "open" }); }, 0);',
    '  }',
    '  get binaryType() { return this._bt; }',
    '  set binaryType(v) { this._bt = v; }',
    '  send(data) { self.postMessage({ __mock: "ws-send", byteLength: (data && data.byteLength) || 0 }); }',
    '  close() { if (this.onclose) { try { this.onclose({ type: "close", code: 1000 }); } catch (e) {} } }',
    '  __feed(buf) { if (this.onmessage) { try { this.onmessage({ data: buf }); } catch (e) { console.error("[mockWs] onmessage handler error:", e); } } }',
    '}',
    'self.WebSocket = MockWebSocket;',
    'importScripts(__RTP_WORKER_URL__);',
    'var __rtpHandler = self.onmessage;',
    'self.onmessage = function (event) {',
    '  var d = event.data;',
    '  if (d && d.__mockFeed) {',
    '    if (!mockWs) { console.error("[mockWs] feed before WebSocket created"); return; }',
    '    var pkts = d.packets;',
    '    for (var i = 0; i < pkts.length; i++) mockWs.__feed(pkts[i]);',
    '    return;',
    '  }',
    '  if (__rtpHandler) return __rtpHandler(event);',
    '};'
  ].join('\n');

  function createRtpShellWorker() {
    var rtpUrl = new URL('js/worker/rtp.handle.worker.js', location.href).href;
    // cache-bust：避免 importScripts 命中 HTTP 缓存加载旧版 worker（修改 worker 后无需手动清缓存）
    rtpUrl += (rtpUrl.indexOf('?') < 0 ? '?' : '&') + 'v=' + MOCK_VERSION;
    var src = shellSrcTemplate.replace('__RTP_WORKER_URL__', JSON.stringify(rtpUrl));
    var blob = new Blob([src], { type: 'application/javascript' });
    return new Worker(URL.createObjectURL(blob));
  }

  // ================================================================
  // 四、YUV420P WebGL 渲染器（紧凑排列：Y[w*h] U[w*h/4] V[w*h/4]）
  // ================================================================
  function createYuvRenderer(canvas) {
    var gl = canvas.getContext('webgl', { antialias: false });
    var VS = 'attribute vec2 aPos; varying vec2 vUV; void main(){ vUV = vec2(aPos.x*0.5+0.5, 0.5-aPos.y*0.5); gl_Position = vec4(aPos, 0.0, 1.0); }';
    var FS = 'precision mediump float; varying vec2 vUV; uniform sampler2D yTex; uniform sampler2D uTex; uniform sampler2D vTex;' +
      'void main(){ float y = texture2D(yTex, vUV).r; float u = texture2D(uTex, vUV).r - 0.5; float v = texture2D(vTex, vUV).r - 0.5;' +
      'vec3 rgb = vec3(y + 1.402*v, y - 0.344*u - 0.714*v, y + 1.772*u); gl_FragColor = vec4(rgb, 1.0); }';
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    function tex(unit, name) {
      var t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.uniform1i(gl.getUniformLocation(prog, name), unit);
      return t;
    }
    var yT = tex(0, 'yTex'), uT = tex(1, 'uTex'), vT = tex(2, 'vTex');
    function upload(t, w, h, data) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w, h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, data);
    }
    return {
      draw: function (w, h, yuv) {
        var ySize = w * h, uvSize = (w >> 1) * (h >> 1);
        upload(yT, w, h, yuv.subarray(0, ySize));
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, uT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w >> 1, h >> 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, yuv.subarray(ySize, ySize + uvSize));
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, vT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w >> 1, h >> 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, yuv.subarray(ySize + uvSize, ySize + uvSize * 2));
        // contain 适配
        var cw = canvas.width, ch = canvas.height;
        var scale = Math.min(cw / w, ch / h);
        var vw = Math.round(w * scale), vh = Math.round(h * scale);
        gl.viewport(Math.round((cw - vw) / 2), Math.round((ch - vh) / 2), vw, vh);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };
  }

  function drawVideoFrameContain(ctx2d, vf) {
    var cw = ctx2d.canvas.width, ch = ctx2d.canvas.height;
    var scale = Math.min(cw / vf.displayWidth, ch / vf.displayHeight);
    var dw = vf.displayWidth * scale, dh = vf.displayHeight * scale;
    ctx2d.fillStyle = '#000';
    ctx2d.fillRect(0, 0, cw, ch);
    ctx2d.drawImage(vf, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
  }

  // ================================================================
  // 五、流管理：每路 = 壳rtp worker + module解码worker + MessageChannel
  // ================================================================
  function buildStream(idx) {
    var card = document.createElement('div');
    card.className = 'card';
    var canvas = document.createElement('canvas');
    canvas.width = 480; canvas.height = 270;
    var overlay = document.createElement('div');
    overlay.className = 'overlay';
    var badge = document.createElement('div');
    badge.className = 'badge wait';
    badge.textContent = '初始化';
    var metrics = document.createElement('div');
    metrics.className = 'metrics';
    metrics.innerHTML = '<span>送入 <b class="m-fed">0</b> fps</span>' +
      '<span>解码 <b class="m-dec">0</b> fps</span>' +
      '<span>积压 <b class="m-backlog">0</b> 帧</span>' +
      '<span>首帧 <b class="m-first">-</b> ms</span>' +
      '<span>延迟 <b class="m-lat">-</b></span>' +
      '<span>累计解码 <b class="m-total">0</b></span>' +
      '<span>渲染跳过 <b class="m-drop">0</b></span>' +
      '<span>pts <b class="m-pts">-</b></span>';
    card.appendChild(canvas);
    card.appendChild(overlay);
    card.appendChild(badge);
    card.appendChild(metrics);
    grid.appendChild(card);

    var st = {
      idx: idx,
      cid: 1000 + idx,
      ssrc: (0x51000000 + idx * 0x010101) >>> 0,
      seq: (Math.random() * 0xFFFF) | 0,
      rtpTs: (Math.random() * 0x00FFFFFF) | 0,
      frameIdx: 0,
      fedCount: 0, decCount: 0,
      fedFps: 0, decFps: 0,
      prevFed: 0, prevDec: 0,
      lastFrameTs: null,           // webcodecs: 最新已解码帧的RTP ts
      firstFrameMs: null,
      lastRenderAt: 0, renderDrops: 0,
      yuv: null, pendingFrame: null,
      canvas: canvas, overlay: overlay, badge: badge,
      q: { fed: metrics.querySelector('.m-fed'), dec: metrics.querySelector('.m-dec'), backlog: metrics.querySelector('.m-backlog'), first: metrics.querySelector('.m-first'), lat: metrics.querySelector('.m-lat'), total: metrics.querySelector('.m-total'), drop: metrics.querySelector('.m-drop'), pts: metrics.querySelector('.m-pts') },
      shell: null, decode: null, renderer: null, ctx2d: null,
      rendererFailed: false
    };
    return st;
  }

  async function wireStream(st, mode, systemType) {
    // auto：模拟修复后生产默认（decodeType 缺省 → checkVideoDecodeSupport 探测决策，与 ICPSDK_Dispatch_NoPlugin 同逻辑）
    var resolvedMode = mode;
    if (mode === 'auto') {
      try {
        var probe = await VideoDecoder.isConfigSupported({ codec: 'avc1.640028' });
        var hw = !!(probe && probe.supported);
        if (!hw) {
          try {
            var probe2 = await VideoDecoder.isConfigSupported({ codec: 'avc1.640028', hardwareAcceleration: 'prefer-hardware' });
            hw = !!(probe2 && probe2.supported);
          } catch (e) { hw = false; }
        }
        resolvedMode = hw ? 'webcodecs' : 'wasm';
      } catch (e) { resolvedMode = 'wasm'; }
    }
    mode = resolvedMode;
    st.resolvedMode = mode;
    // canvas 只能绑定一种 context 类型：wasm→WebGL(YUV渲染)，webcodecs→2D(VideoFrame渲染)
    if (mode === 'webcodecs') {
      st.ctx2d = st.canvas.getContext('2d');
    } else {
      try {
        st.renderer = createYuvRenderer(st.canvas);
      } catch (e) {
        st.rendererFailed = true;
        log('流' + st.idx + ' WebGL渲染器创建失败: ' + e.message, 'e');
      }
    }
    var shell = createRtpShellWorker();
    var decodeUrl = new URL('js/worker/video.play.worker.js', location.href).href;
    decodeUrl += (decodeUrl.indexOf('?') < 0 ? '?' : '&') + 'v=' + MOCK_VERSION; // cache-bust
    var decode = new Worker(decodeUrl, { type: 'module' });
    st.shell = shell; st.decode = decode;

    shell.onmessage = function (ev) {
      var d = ev.data;
      if (d && d.__mock === 'ws-send') return; // 首包握手，忽略
      if (d && d.type === T_WS_OPEN) {
        log('流' + st.idx + ' mock WebSocket open（rtp.handle.worker 已就绪）', 'i');
      }
    };
    shell.onerror = function (e) { log('流' + st.idx + ' rtp壳worker异常: ' + (e.message || e.filename), 'e'); };

    decode.onmessage = function (ev) {
      var d = ev.data;
      if (!d) return;
      if (d.type === T_YUV_DATA) { // wasm 软解输出
        st.decCount++;
        if (st.firstFrameMs === null) {
          st.firstFrameMs = performance.now() - tStart;
          st.badge.textContent = 'wasm 解码中'; st.badge.className = 'badge ok';
          log('流' + st.idx + ' wasm首帧 YUV ' + d.width + 'x' + d.height + '，耗时 ' + st.firstFrameMs.toFixed(0) + 'ms', 's');
        }
        st.yuv = { data: d.data, w: d.width, h: d.height };
        st.q.pts.textContent = d.pts;
      } else if (d.type === T_DEMUX_DATA) { // webcodecs 输出 VideoFrame
        st.decCount++;
        var vf = d.frameDecData;
        if (vf) {
          st.lastFrameTs = vf.timestamp;
          if (st.firstFrameMs === null) {
            st.firstFrameMs = performance.now() - tStart;
            st.badge.textContent = 'webcodecs 解码中'; st.badge.className = 'badge ok';
            log('流' + st.idx + ' webcodecs首帧 ' + vf.displayWidth + 'x' + vf.displayHeight + '，耗时 ' + st.firstFrameMs.toFixed(0) + 'ms', 's');
          }
          var now = performance.now();
          if (now - st.lastRenderAt >= RENDER_INTERVAL) {
            if (st.pendingFrame) { st.pendingFrame.close(); st.renderDrops++; } // 真实渲染跳过：上一帧还没画就被替换
            st.pendingFrame = vf;
          } else {
            vf.close(); // 采样节流丢弃（非异常，不计数）
          }
        }
      } else if (d.type === 126) { // 诊断上报（RealtimeGuard 压测观测）
        window.__diag = window.__diag || [];
        d.at = performance.now() - tStart;
        d.streamIdx = st.idx;
        window.__diag.push(d);
        if (window.__diag.length > 240) window.__diag.shift();
      }
      // 其它消息（RSP_MSG 等）忽略
    };
    decode.onerror = function (e) { log('流' + st.idx + ' 解码worker异常: ' + (e.message || ''), 'e'); };

    // 与生产 buildWebsocketCon 相同的接线顺序
    var channel = new MessageChannel();
    shell.postMessage({ type: T_INIT_CHANNEL, port: channel.port1 }, [channel.port1]);
    decode.postMessage({ type: T_INIT_CHANNEL, port: channel.port2 }, [channel.port2]);

    var useWebcodecs = (mode === 'webcodecs');
    var mspPlayConfig = {
      decodeMode: useWebcodecs ? 1 : 0,   // 生产语义：1=webcodecs 0=wasm
      useWebcodecs: useWebcodecs,
      videoPtType: PT_H264,
      systemType: systemType,
      canvasWidth: SRC_W,
      canvasHeight: SRC_H
    };
    decode.postMessage({
      type: T_INIT_DECODER,
      mspPlayConfig: mspPlayConfig,
      cid: st.cid,
      debug: false
    });

    shell.postMessage({
      type: T_CREATE_WS,
      websocketParam: {
        wssUrl: 'wss://mock.local/stream/' + st.idx,
        cid: st.cid,
        videoSsrc: st.ssrc,
        audioSsrc: (st.ssrc + 1) >>> 0,
        type: 'audioAndVideo'
      }
    });
    log('流' + st.idx + ' 已创建（cid=' + st.cid + ', ssrc=0x' + st.ssrc.toString(16) + ', mode=' + mode + ', sys=' + systemType + '）', 'i');
  }

  /**
   * pkg 模式每路接线：完全复用生产链路 buildWebsocketCon → MockWebSocket open(GET_ONPEN)
   * → hanndleData_3003_3006（监控/点呼播放 rsp 3003，与 5 路监控同路径）→ MspPlayer(渲染+解码worker接线)
   * mock 仅两件事：拦截 rtp.handle.worker 为注入 MockWebSocket 的壳 worker（喂包），hook 生产渲染入口统计解码帧。
   */
  async function wireStreamPkg(st, mode, sys) {
    // MspPlayer 渲染目标 windowInfos.playerContainerID（id 字符串）：mock 卡片加专用容器，隐藏 js 模式 canvas
    var box = document.createElement('div');
    box.id = 'pkg-box-' + st.idx;
    // 横竖屏切换源：容器固定 740x480，与真机现场（日志里的画布尺寸）一致
    var isRotate = source && source.srcType === 'rotate';
    box.style.cssText = isRotate ? 'width:740px;height:480px;background:#000;' : 'width:100%;aspect-ratio:16/9;background:#000;';
    st.canvas.style.display = 'none';
    st.canvas.parentNode.appendChild(box);
    st.pkgBox = box;

    var param = {
      rsp: 3003,
      cid: st.cid,
      video_ssrc: st.ssrc,
      audio_ssrc: (st.ssrc + 1) >>> 0,
      server_video: '10.66.66.66,8443',   // 仅用于拼 wssUrl，MockWebSocket 接受任意地址
      websocketType: 'audioAndVideo',
      fmt: '4',                           // getFmt('4') → 1920x1080
      videopttype: '102',                 // h264
      // selAudio=1 / ?audio=1：按会议媒体形态建流（每路带 pcmPlayer），默认纯视频监控
      audio: (elAudio.value === '1' || /audio=1/.test(location.search)) ? '1' : '0',
      windowInfos: { playerContainerID: box.id, videoResizeMode: '0' }
    };
    var ws = window.cloudICP.dispatch.noplugin.buildWebsocketCon(
      param, 'audioAndVideo', window.cloudICP.dispatch.noplugin.hanndleData_3003_3006);
    if (!ws || !ws.rtpHandleWorker) throw new Error('buildWebsocketCon 未建立媒体面链路（cid=' + st.cid + '）');
    st.ws = ws;
    st.shell = ws.rtpHandleWorker;         // 壳 worker（__mockFeed 喂包机制沿用）
    st.decode = ws.videoDecodeWorker;

    // 主线程耗时诊断：生产 videoDecodeWorker.onmessage（ICPSDK_ALL.js 渲染调度+cutdown日志）每帧必跑，
    // ?norender=1 只跳过 MspPlayer 内部渲染、跳不过这个 handler 本身——分别计时定位 pkg 链主线程占用来源。
    // 口径：__tdiag.onmsg=生产onmessage同步段；__tdiag.render=MspPlayer渲染内部（handleFrame/handleYUVData 原始实现）；
    //      __tdiag.flush=pcmPlayer 20ms setInterval 空转；__tdiag.feed=mock 自身 packetize+postMessage（对照组）
    // （命名避开既有 window.__diag 数组——js 链 type126 诊断收集器，撞名曾致 feedTick 崩溃）
    window.__tdiag = window.__tdiag || { onmsg: { ms: 0, n: 0 }, render: { ms: 0, n: 0 }, flush: { ms: 0, n: 0 }, feed: { ms: 0, n: 0 } };
    if (typeof st.decode.onmessage === 'function') {
      var origOnmsg = st.decode.onmessage;
      st.decode.onmessage = function (evt) {
        var s = performance.now();
        try { return origOnmsg.call(this, evt); }
        finally { window.__tdiag.onmsg.ms += performance.now() - s; window.__tdiag.onmsg.n++; }
      };
    }

    // 等生产链路就绪：MockWebSocket onopen → hanndleData → videoPlayers[0]（MspPlayer）创建
    var player = null;
    var t0 = performance.now();
    while (performance.now() - t0 < 15000) {
      if (ws.videoPlayers && ws.videoPlayers.length) { player = ws.videoPlayers[0]; break; }
      await new Promise(function (r) { setTimeout(r, 50); });
    }
    if (!player) throw new Error('流' + st.idx + ' MspPlayer 未创建（15s 内无 GET_ONPEN 回调）');
    st.resolvedMode = player.useWebcodecs ? 'webcodecs' : 'wasm';
    log('流' + st.idx + ' 媒体形态：pcmPlayer=' + (player.pcmPlayer ? '有(每路20ms音频定时器)' : '无'), 'i');

    // pcmPlayer 20ms 主线程 setInterval：audio='1' 时每路建 pcmPlayer（含 AudioContext）。
    // 构造时 setInterval 已 bind 原始 flush，实例/原型补丁拦不到既有 interval——只能重接 interval 计时。
    // 诊断变体 noflush：只摘掉 20ms 定时器（AudioContext 保留），与 noctx 对照拆分耗时来源
    if (elDiag.value === 'noflush' && player.pcmPlayer) {
      clearInterval(player.pcmPlayer.interval);
      player.pcmPlayer.interval = null;
      log('流' + st.idx + ' 诊断：pcmPlayer 20ms 定时器已摘除（noflush）', 'w');
    }
    if (player.pcmPlayer && player.pcmPlayer.interval) {
      var pp = player.pcmPlayer;
      clearInterval(pp.interval);
      pp.interval = setInterval(function () {
        var s = performance.now();
        try { pp.flush(); } catch (e) { }
        window.__tdiag.flush.ms += performance.now() - s;
        window.__tdiag.flush.n++;
      }, pp.option.flushTime);
    }
    // ?noaudio=1 诊断开关：直接销毁 pcmPlayer（interval+AudioContext），A/B 验证音频组件是否为节拍拖慢根因
    if (/noaudio=1/.test(location.search) && player.pcmPlayer) {
      try { player.pcmPlayer.destroy(); } catch (e) { }
      player.pcmPlayer = null;
      log('流' + st.idx + ' 诊断：pcmPlayer 已销毁（noaudio）', 'w');
    }

    // 解码统计：hook 生产渲染入口 handleFrame(webcodecs)/handleYUVData(wasm)，不改行为只计数
    // ?norender=1 诊断开关：计数后直接 close 帧不渲染（MspPlayer 渲染路径禁用），用于隔离"主线程渲染瓶颈"
    var noRender = /norender=1/.test(location.search);
    var self = st;
    if (typeof player.handleFrame === 'function') {
      var origFrame = player.handleFrame.bind(player);
      player.handleFrame = function (vf, flag) {
        self.decCount++;
        if (vf) self.lastFrameTs = vf.timestamp;
        if (self.firstFrameMs === null) {
          self.firstFrameMs = performance.now() - tStart;
          self.badge.textContent = noRender ? 'webcodecs 解码中(pkg,禁渲染)' : 'webcodecs 解码中(pkg)';
          self.badge.className = 'badge ok';
          log('流' + self.idx + ' pkg webcodecs 首帧，耗时 ' + self.firstFrameMs.toFixed(0) + 'ms', 's');
        }
        if (noRender) { if (vf && vf.close) { try { vf.close(); } catch (e) {} } return; }
        var s0 = performance.now();
        try { return origFrame(vf, flag); }
        finally { window.__tdiag.render.ms += performance.now() - s0; window.__tdiag.render.n++; }
      };
      if (isRotate) {
        var wrappedFrame = player.handleFrame;
        player.handleFrame = function (vf, flag) {
          var vW = vf ? vf.displayWidth : 0, vH = vf ? vf.displayHeight : 0;
          var ret = wrappedFrame(vf, flag);
          if (vW) checkResidue(self, player, vW, vH);
          return ret;
        };
      }
    }
    if (typeof player.handleYUVData === 'function') {
      var origYuv = player.handleYUVData.bind(player);
      player.handleYUVData = function (data, size, pts, w, h, rotation, ratio) {
        self.decCount++;
        // wasm 解码链路的 pts 恒为 0（wasm 不产时戳），无效时戳不更新延迟锚点（statsTick 会回退为积压估算显示）
        if (pts) { self.lastFrameTs = pts; self.q.pts.textContent = pts; }
        if (self.firstFrameMs === null) {
          self.firstFrameMs = performance.now() - tStart;
          self.badge.textContent = 'wasm 解码中(pkg)'; self.badge.className = 'badge ok';
          log('流' + self.idx + ' pkg wasm 首帧 YUV ' + w + 'x' + h + '，耗时 ' + self.firstFrameMs.toFixed(0) + 'ms', 's');
        }
        if (noRender) return;
        var s1 = performance.now();
        try { return origYuv(data, size, pts, w, h, rotation, ratio); }
        finally { window.__tdiag.render.ms += performance.now() - s1; window.__tdiag.render.n++; }
      };
    }
    log('流' + st.idx + ' 已创建（pkg, cid=' + st.cid + ', ssrc=0x' + st.ssrc.toString(16) + ', mode=' + st.resolvedMode + ', sys=' + sys + '）', 'i');
  }

  // ---------- 喂流（25fps 统一节拍，漂移则丢弃该槽位） ----------
  var lastFeedTickAt = 0, feedSchedAt = 0;
  function feedTick() {
    if (!running) return;
    var now = performance.now();
    // 节拍诊断：记录 feedTick 实际触发间隔分布（判断 setTimeout 漂移/对齐节流，pkg 劣化定位用）
    // __late：实际触发时刻 - 上次计算的下一次绝对调度时刻（>0 即定时器被事件循环排队延迟）
    if (lastFeedTickAt) {
      window.__ticks = window.__ticks || [];
      window.__ticks.push(Math.round(now - lastFeedTickAt));
      if (window.__ticks.length > 400) window.__ticks.shift();
      if (feedSchedAt) {
        window.__late = window.__late || [];
        window.__late.push(Math.round(now - feedSchedAt));
        if (window.__late.length > 400) window.__late.shift();
      }
    }
    lastFeedTickAt = now;
    var s0 = performance.now();
    for (var i = 0; i < streams.length; i++) {
      var st = streams[i];
      var frame = source.frames[st.frameIdx % source.frames.length];
      st.frameIdx++;
      st.rtpTs = (st.rtpTs + RTP_TS_PER_FRAME) >>> 0;
      st.fedCount++;
      var r = packetizeFrame(frame.data, st.seq, st.rtpTs, st.ssrc);
      st.seq = r.seq;
      st.shell.postMessage({ __mockFeed: true, packets: r.packets });
    }
    if (window.__tdiag) { window.__tdiag.feed.ms += performance.now() - s0; window.__tdiag.feed.n++; }
    var next = tStart + (streams[0] ? streams[0].fedCount : 1) * FRAME_MS;
    var delay = next - performance.now();
    if (delay < -400) { // 主线程停摆过久：重新对齐（该槽位作废）
      next = performance.now() + FRAME_MS;
      delay = FRAME_MS;
    }
    feedSchedAt = next;
    feedTimer = setTimeout(feedTick, Math.max(0, delay));
  }

  // ---------- 渲染循环 ----------
  function renderLoop() {
    if (!running) return;
    var now = performance.now();
    for (var i = 0; i < streams.length; i++) {
      var st = streams[i];
      if (st.pendingFrame) {
        try { drawVideoFrameContain(st.ctx2d, st.pendingFrame); } catch (e) { }
        st.pendingFrame.close();
        st.pendingFrame = null;
        st.lastRenderAt = now;
      } else if (st.yuv && now - st.lastRenderAt >= RENDER_INTERVAL) {
        if (st.renderer) {
          try { st.renderer.draw(st.yuv.w, st.yuv.h, st.yuv.data); } catch (e) { }
          st.lastRenderAt = now;
        }
      }
    }
    rafId = requestAnimationFrame(renderLoop);
  }

  // ---------- 秒级统计 ----------
  function statsTick() {
    if (!running) return;
    var now = performance.now();
    var totalFed = 0, totalDec = 0, maxBacklog = 0;
    for (var i = 0; i < streams.length; i++) {
      var st = streams[i];
      st.fedFps = st.fedCount - st.prevFed; st.prevFed = st.fedCount;
      // pkg 链：生产渲染入口 renderingFlag 串行节流会把已解码帧 cutdown 掉（不进 handleFrame/handleYUVData），
      // 须计入解码数，否则"渲染丢帧"被误判为"解码积压"（口径：dec=解码worker实际输出=handleFrame/YUV+cutdown）
      var decTotal = st.decCount + (st.ws ? (st.ws.cutdownCount || 0) : 0);
      st.decFps = decTotal - st.prevDec; st.prevDec = decTotal;
      var backlog = st.fedCount - decTotal;
      if (backlog > maxBacklog) maxBacklog = backlog;
      totalFed += st.fedFps; totalDec += st.decFps;

      var latTxt;
      if (st.lastFrameTs !== null) {
        var latMs = ((st.rtpTs - st.lastFrameTs) >>> 0) / 90;
        latTxt = latMs.toFixed(0) + ' ms';
      } else {
        latTxt = '~' + (backlog * FRAME_MS).toFixed(0) + ' ms';
      }
      var q = st.q;
      q.fed.textContent = st.fedFps;
      q.fed.className = st.fedFps < FRAME_RATE - 2 ? 'warm' : '';
      q.dec.textContent = st.decFps;
      q.dec.className = st.decFps < FRAME_RATE - 3 ? 'hot' : '';
      q.backlog.textContent = backlog;
      q.backlog.className = backlog > 25 ? 'hot' : (backlog > 8 ? 'warm' : '');
      q.first.textContent = st.firstFrameMs === null ? '-' : st.firstFrameMs.toFixed(0);
      q.lat.textContent = latTxt;
      q.lat.className = (st.lastFrameTs === null && backlog > 25) ? 'hot' : '';
      q.total.textContent = decTotal;
      q.drop.textContent = st.renderDrops + (st.ws ? (st.ws.cutdownCount || 0) : 0);
      st.overlay.textContent = '流' + st.idx + '  ' + (st.fedFps) + '→' + st.decFps + 'fps  积压' + backlog + '帧';
      if (st.firstFrameMs === null && now - tStart > 20000) {
        st.badge.textContent = '无解码输出'; st.badge.className = 'badge bad';
      }
      csvRows.push([
        ((now - tStart) / 1000).toFixed(1), (st.resolvedMode === 'webcodecs' ? 'webcodecs' : 'wasm') + (elMode.value === 'auto' ? '(auto)' : ''), elSys.value,
        streams.length, elCores.value || '不限', st.idx, st.fedFps, st.decFps, backlog,
        st.lastFrameTs !== null ? ((((st.rtpTs - st.lastFrameTs) >>> 0) / 90).toFixed(0)) : '',
        st.renderDrops + (st.ws ? (st.ws.cutdownCount || 0) : 0)
      ].join(','));
    }
    if (window.__adiag) window.__adiag.bin(totalFed, totalDec);
    $('stRun').textContent = ((now - tStart) / 1000).toFixed(0);
    $('stFed').textContent = totalFed;
    $('stDec').textContent = totalDec;
    $('stBacklog').textContent = maxBacklog;
    // 转屏残留汇总：切换次数 / 黑边区非黑像素最大值（仅 rotate 源 + pkg 链有数据）
    var sw = 0, resMax = -1, resLast = -1;
    for (var j = 0; j < streams.length; j++) {
      var rs = streams[j].residue;
      if (!rs) continue;
      sw += rs.switches;
      if (rs.max > resMax) resMax = rs.max;
      resLast = rs.last;
    }
    var elRes = $('stResidue');
    if (sw === 0 && resMax < 0) {
      elRes.textContent = '-';
    } else if (resMax < 0) {
      elRes.textContent = '无法测量';
    } else {
      elRes.textContent = sw + ' 次切换 / 残留最大 ' + resMax + ' px（最近 ' + resLast + '）';
      elRes.style.color = resMax > 0 ? '#ff8a8a' : '#7ee29a';
    }
    window.__residue = { switches: sw, max: resMax, last: resLast };
    if (maxBacklog > 25) {
      log('⚠ 积压告警：最大 ' + maxBacklog + ' 帧（≈' + (maxBacklog * FRAME_MS / 1000).toFixed(1) + 's），解码吞吐不足特征', 'w');
    }
  }

  // ---------- 启动 / 停止 ----------
  async function start() {
    if (running) return;
    if (window.__adiag) window.__adiag.ctxs.length = 0; // 仅统计本次运行新建的 AudioContext
    grid.innerHTML = '';
    csvRows = [['运行s', '模式', 'systemType', '路数', 'CPU空闲核', '流idx', '送入fps', '解码fps', '积压帧', '延迟ms(webcodecs)', '渲染丢帧'].join(',')];
    btnStart.disabled = true;
    try {
      var bitrate = parseInt(elBitrate.value, 10);
      var srcType = elSrc.value;
      if (srcType === 'rotate' && elPkg.value !== 'pkg') {
        log('提示：横竖屏切换源在"源文件链"下用 mock 自带渲染（每帧清屏），复现不了残留；请选"打包产物链"', 'w');
      }
      setProgress(0, '准备生成源...');
      if (!source || source.bitrate !== bitrate || source.srcType !== srcType) {
        source = null;
        await buildSource(bitrate, srcType);
        source.bitrate = bitrate;
        source.srcType = srcType;
      }
      var mode = elMode.value, sys = elSys.value;
      var usePkg = elPkg.value === 'pkg';
      var n = parseInt(elStreams.value, 10);
      tStart = performance.now();
      startCpuPressure(); // 先吃核再建流（源生成已完成，不受影响）
      if (usePkg) {
        await ensurePkgLoaded();
        // 按本次运行参数刷新生产配置。resolveDecodeType 真值表（生产源码注释）：
        // 0→false(webcodecs 硬解)、1→true(wasm 软解)、undefined→undefined（checkVideoDecodeSupport 按路自动决策）
        window.cloudICP.config.systemType = sys;
        // 与生产 init 缺省一致：window→0(webcodecs)、arm→不赋值(建流时按浏览器能力自动决策)
        // 显式模式(webcodecs/wasm)覆盖为 0/1，用于对照
        var initDefault = (sys === 'window') ? 0 : undefined;
        window.cloudICP.config.decodeType = (mode === 'auto') ? initDefault : (mode === 'webcodecs' ? 0 : 1);
        log('pkg 链配置：decodeType=' + window.cloudICP.config.decodeType + '（auto 按 init 缺省：' + initDefault + '），systemType=' + sys
          + (/noprobe=1/.test(location.search) ? '，noprobe=1（模拟浏览器不支持 webcodecs）' : ''), 'i');
        // 诊断开关：让生产 checkVideoDecodeSupport 探测失败，验证回退 wasm
        if (/noprobe=1/.test(location.search) && !window.__noprobeInstalled) {
          window.__noprobeInstalled = true;
          VideoDecoder.isConfigSupported = async function () { return { supported: false }; };
        }
      }
      for (var i = 0; i < n; i++) {
        var st = buildStream(i);
        streams.push(st);
        if (usePkg) await wireStreamPkg(st, mode, sys);
        else await wireStream(st, mode, sys);
        if (i === 0 && mode === 'auto') log('auto 探测结果：H264 webcodecs ' + (st.resolvedMode === 'webcodecs' ? '可用 → 硬解' : '不可用 → 回退 wasm'), 'w');
      }
      running = true;
      btnStop.disabled = false;
      btnCsv.disabled = false;
      [elStreams, elMode, elSys, elBitrate, elPkg, elSrc].forEach(function (e) { e.disabled = true; });
      setProgress(1, '运行中：' + n + ' 路 ' + (streams[0].resolvedMode === 'webcodecs' ? 'webcodecs' : 'wasm') + ' 解码' + (mode === 'auto' ? '(auto)' : '') + (usePkg ? ' [打包链]' : ''));
      $('stMode').textContent = (streams[0].resolvedMode === 'webcodecs' ? 'webcodecs(' + sys + ')' : 'wasm软解') + (mode === 'auto' ? ' [auto]' : '') + (usePkg ? ' [pkg]' : '');
      if (window.__adiag) window.__adiag.reset(); // 建流阶段单独留档，运行期统计从喂流开始
      log('=== 启动：' + n + ' 路 1080P@25，' + mode + '，systemType=' + sys + ' ===', 's');
      feedTick();
      renderLoop();
      statsTimer = setInterval(statsTick, 1000);
    } catch (e) {
      log('启动失败：' + (e.message || e), 'e');
      btnStart.disabled = false;
      setProgress(0, '失败：' + (e.message || e));
    }
  }

  function stop() {
    running = false;
    if (feedTimer) { clearTimeout(feedTimer); feedTimer = null; }
    if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    stopCpuPressure();
    for (var i = 0; i < streams.length; i++) {
      var st = streams[i];
      if (st.pendingFrame) { try { st.pendingFrame.close(); } catch (e) {} }
      if (st.ws) {
        // pkg 链走生产清理：player.stop + releaseMediaSdkServerWs（内部 CMD_STOP + terminate 双 worker + 关 channel）
        try { window.cloudICP.dispatch.noplugin.closeMspPlayerAndDom(st.cid); } catch (e) {}
      }
      try { if (st.shell) st.shell.terminate(); } catch (e) {}
      try { if (st.decode) st.decode.terminate(); } catch (e) {}
    }
    streams = [];
    btnStop.disabled = true;
    btnStart.disabled = false;
    [elStreams, elMode, elSys, elBitrate, elPkg, elSrc].forEach(function (e) { e.disabled = false; });
    log('=== 已停止（worker 已 terminate）===', 's');
  }

  function exportCsv() {
    var blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'mock-monitor-' + elMode.value + '-' + elStreams.value + '路-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.csv';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    log('CSV 已导出（' + (csvRows.length - 1) + ' 行）', 'i');
  }

  if (/adiag=1/.test(location.search)) {
    installAudioDiag(); // 必须早于生产代码加载（msp-plugin/ICPSDK_ALL 均为动态加载，运行期才查全局构造器）
    log('音频诊断已启用：window.__adiag.snapshot()', 's');
  }

  // URL 预设（便于自动化）：?src=rotate&pkg=1&streams=1&autostart=1
  (function applyUrlPresets() {
    var q = location.search;
    if (/src=rotate/.test(q)) elSrc.value = 'rotate';
    if (/pkg=1/.test(q)) elPkg.value = 'pkg';
    var m = /[?&]streams=(\d+)/.exec(q);
    if (m) elStreams.value = m[1];
    if (/autostart=1/.test(q)) setTimeout(start, 100);
  })();

  btnStart.addEventListener('click', start);
  btnStop.addEventListener('click', stop);
  btnCsv.addEventListener('click', exportCsv);
  log('Mock复现台就绪。点击"生成源并启动"：首次会预编码 12s 1080P 源（约 3~8s），随后按真实链路喂 RTP。', 's');
})();
