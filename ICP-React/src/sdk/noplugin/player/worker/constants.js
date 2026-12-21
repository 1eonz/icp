/** 播放器工具方法使用的基础消息号，保持旧常量与返回对象兼容。 */
/**
 * @description 消息类型
 */
export const ACTION_MSG_TYPE = {
  LOADING: {
    START: 'LOADING_START',
    SUCCESS: 'LOADING_SUCCESS',
    FAILED: 'LOADING_FAILED',
  },
  DATA_TYPE: {
    CMD: 'CMD',
    YUV_DATA: 'YUV_DATA',
    FRAME_DATA: 'FRAME_DATA',
  },
  ACTION_TYPE: {
    STOP_WASM: 'STOP_WASM',
  },
};
