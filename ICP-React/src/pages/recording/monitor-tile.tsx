/** 回放页单路展示。SDK 持有画布子树，React 只更新外层路号、状态和脱敏数字，不接触帧内容。 */
import type { RecordingSummary } from '../../runtime/mock/recording/format';
import { recordingHost, type ReplayStats } from '../../runtime/mock/recording/sdk';
import { describeReplay } from './status';

interface TileProps {
  source: RecordingSummary;
  stats?: ReplayStats;
  paused: boolean;
  stopped: boolean;
  compact: boolean;
}

/** 一路一个宿主。统计刷新只能改动宿主外的文本，SDK 创建的画布和子节点由 SDK 自行销毁。 */
function MonitorTile({ source, stats, paused, stopped, compact }: TileProps) {
  const { route, pt, durationMs, packets, firstConfigMs } = source;
  const state = describeReplay(source, stats, paused, performance.now(), stopped);
  const first = stats?.firstMs;
  const compactFps = stopped ? stats?.meanFps : stats?.fps;
  return (
    <article
      data-route={route}
      data-packets={stats?.packets}
      data-decoder-packets={stats?.decoderPackets}
      data-pcmu-submitted={stats?.pcmuSubmitted}
      data-pcm-blocks={stats?.pcmBlocks}
      data-pcm-samples={stats?.pcmSamples}
      data-audio-gain={stats?.audioGain}
      data-decoded={stats?.decoded}
      data-drawn={stats?.drawn}
      data-sampled={stats?.sampled}
      data-canvas={stats && stats.canvasWidth + 'x' + stats.canvasHeight}
      data-received={stats?.received}
      data-wasm-frames={stats?.wasmFrames}
      data-web-codecs-frames={stats?.webCodecsFrames}
      data-dropped={stats?.dropped}
      data-drop-before5-ms={stats?.dropBefore5Ms}
      data-drop-at-least40-ms={stats?.dropAtLeast40Ms}
      data-restarts={stats?.restarts}
      data-first={first}
      data-render={stats?.renderMs}
      data-resolution={stats && stats.width + 'x' + stats.height}
      data-ack={stats?.ackMs.toFixed(2)}
      data-ack-max={stats?.ackMaxMs.toFixed(2)}
      data-ack-count={stats?.ackCount}
      data-ack-at-least40-ms={stats?.ackAtLeast40Ms}
      data-ack-at-least50-ms={stats?.ackAtLeast50Ms}
      data-gap={stats?.maxGapMs}
      data-fps={stats?.meanFps}
      data-codec={stats?.codec}
    >
      <header>
        <strong>
          第 {route} 路 · {pt === 102 ? 'H.264' : 'H.265'}
          {source.audioPackets ? ' + PCMU' : ''}
        </strong>
        <span className="compact-rate">
          {stopped ? '均值' : '实时'} {compactFps ?? '—'} fps
        </span>
        <span>{state}</span>
      </header>
      <div className="screen" id={recordingHost(route)} />
      {/* 16 格收起时不更新屏幕上不可见的逐项数字，减少测量本身引入的页面工作。 */}
      {!compact && (
        <div className="metrics">
          <span>
            收包 {stats?.packets ?? 0} / {packets}
          </span>
          <span>
            {((stats?.positionMs ?? 0) / 1000).toFixed(1)} / {(durationMs / 1000).toFixed(1)} 秒
          </span>
          <span>{stats?.codec || '待解码'}</span>
          {stats?.width ? (
            <span>
              {stats.width}×{stats.height}
            </span>
          ) : null}
          <span>解码入包 {stats?.decoderPackets ?? 0}</span>
          {/* 会议合成图和混音复用一条连接，音频按每包 20 ms 计量。静音不影响解码和页面送达。 */}
          {source.audioPackets && (
            <>
              <span>文件视频 {packets - source.audioPackets} 包</span>
              <span>文件混音 {source.audioPackets} 包</span>
              <span>PCMU 送解码 {stats?.pcmuSubmitted ?? 0} 包</span>
              <span>PCM 送达 {stats?.pcmBlocks ?? 0} 块</span>
              <span>同步源差异 {source.sourceMismatches} 轨</span>
              {stats?.audioGain != null && <span>{stats.audioGain === 0 ? '静音' : '已开启声音'}</span>}
            </>
          )}
          <span>解码 {stats?.decoded ?? 0}</span>
          <span>在途丢弃 {stats?.dropped ?? 0}</span>
          <span>等确认不足 5 ms 时丢弃 {stats?.dropBefore5Ms ?? 0}</span>
          <span>等确认至少 40 ms 时丢弃 {stats?.dropAtLeast40Ms ?? 0}</span>
          <span>送达 {stats?.received ?? 0}</span>
          <span>WASM 送达 {stats?.wasmFrames ?? 0}</span>
          <span>WebCodecs 送达 {stats?.webCodecsFrames ?? 0}</span>
          <span>绘制 {stats?.drawn ?? 0}</span>
          <span>小窗优化 {stats?.sampled ?? 0} 帧</span>
          {stats?.canvasWidth ? (
            <span>
              画布 {stats.canvasWidth}×{stats.canvasHeight}
            </span>
          ) : null}
          <span>
            {stopped ? '末次' : '实时'} {stats?.fps ?? 0} fps
          </span>
          <span>均值 {stats?.meanFps ?? 0} fps</span>
          <span>最长间隔 {stats?.maxGapMs ?? 0} ms</span>
          <span>绘制均耗 {stats?.drawn ? (stats.renderMs / stats.drawn).toFixed(2) : '—'} ms</span>
          <span>确认往返 {stats?.ackCount ? stats.ackMs.toFixed(2) : '—'} ms</span>
          <span>
            确认 ≥40 ms {stats?.ackAtLeast40Ms ?? 0} / {stats?.ackCount ?? 0} 次
          </span>
          <span>
            确认 ≥50 ms {stats?.ackAtLeast50Ms ?? 0} / {stats?.ackCount ?? 0} 次
          </span>
          <span>首画 {first == null ? '—' : first + ' ms'}</span>
          <span>换解码线程 {stats?.restarts ?? 0}</span>
          <span>
            首个{pt === 102 ? ' SPS' : ' VPS'} 单包 {firstConfigMs === null ? '未见' : firstConfigMs + ' ms'}
          </span>
        </div>
      )}
    </article>
  );
}

export default MonitorTile;
