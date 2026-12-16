declare module 'msp-player' {
  export interface AudioConfig {
    inputCodec: string;
    channels: number;
    sampleRate: number;
    flushTime: number;
    audioVolume?: number;
  }

  export interface PlayConfig {
    forceWasm: boolean;
    renderMode: 'CANVAS' | 'VIDEO';
  }

  export interface PlayerConfig {
    lang?: string;
    audioConfig?: AudioConfig;
    playConfig?: PlayConfig;
  }

  export interface RtpConfig {
    cid?: number;
  }

  export interface MspPlayerParams {
    onLoadingSuccess?: () => void;
    onLoadingFailed?: () => void;
    onPlay?: () => void;
    onPause?: () => void;
    onStop?: () => void;
    isMock?: boolean;
    canvasWidth?: number;
    canvasHeight?: number;
    containerBox: HTMLElement | string;
    showControls?: boolean;
    rtpConfig?: RtpConfig;
    videoFormat?: string;
    playerConfig?: PlayerConfig;
  }

  export function loadWasm(): Promise<any>;

  export class MspPlayer {
    static i18n: Record<string, Record<string, string>>;
    static RENDER_MODE: {
      CANVAS: 'CANVAS';
      VIDEO: 'VIDEO';
    };
    static PROMISE_KEY_FRAME_TYPE: number;

    constructor(params?: MspPlayerParams);

    rtpCID: number;
    videoFormat: string;
    wasmInstance: any;
    playConfig: PlayConfig;
    lang: string;
    audioConfig: AudioConfig;
    wasmLoadingStatus: boolean;
    onLoadingSuccess: () => void;
    onLoadingFailed: () => void;
    onPlay: () => void;
    onPause: () => void;
    onStop: () => void;
    wsManager: any;
    isMock: boolean;
    showControls: boolean;
    glWidth: number;
    glHeight: number;
    pauseStatus: boolean;
    canvas: HTMLCanvasElement | null;
    video: HTMLVideoElement | null;
    canvasCtx: CanvasRenderingContext2D | null;
    gl: any;
    pcmPlayer: any;
    containerBox: HTMLElement | null;
    canvasId: string | null;
    videoId: string | null;
    webVideoCodecsDecoder: any;
    resizeObserver: ResizeObserver | null;

    getWasmLoadingStatus(): boolean;
    mount(): void;
    play(videoOriginData: ArrayBuffer): void | Error;
    volume(audioVolume: number): void | Error;
    pause(): void | Error;
    stop(): void | Error;
    createControlButtons(): void;

    protected handleYUVData(
      start: number,
      size: number,
      pts: number,
      width: number,
      height: number
    ): void;
    protected handleAudioData(start: number, size: number, pts: number): void;
    protected handleDemuxData(
      start: number,
      size: number,
      frametype: number
    ): void;
    protected handleFrame(videoFrame: VideoFrame): void;
  }
}
