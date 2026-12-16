import wasm from '../wasm/sdk.js';
import log from '../utils/log';
import { ACTION_MSG_TYPE } from './constants';
import { returnCMDObj } from '../utils/common';

// 发送消息
const sendMessage = (...args) => self.postMessage(returnCMDObj(...args));

/**
 * Load the wasm module and send a message to the main thread when the wasm
 * module is loaded successfully or failed.
 * @returns {Promise<void>}
 */
const loadWasm = async () => {
  try {
    const instance = await wasm();
    sendMessage(ACTION_MSG_TYPE.LOADING.SUCCESS, ACTION_MSG_TYPE.LOADING.SUCCESS);
    log.success('MSP Wasm', 'loading successfully!');
    return instance;
  } catch (error) {
    sendMessage(error, ACTION_MSG_TYPE.LOADING.FAILED);
    log.error('MSP Wasm', 'loading failed!');
  }
};

const handleYUVData = (start, size, pts) => {
  console.info('pts', start, size, pts);
  const u8s = wasmInstance.HEAP8.subarray(start, start + size);
  const output = new Uint8Array(u8s);
  sendMessage({ data: output, pts }, ACTION_MSG_TYPE.DATA_TYPE.FRAME_DATA);
};

let wasmInstance = null;

self.onmessage = async event => {
  const { type, data: videoOriginData } = event.data;
  // console.log('event received from main', event.data);
  switch (type) {
    case ACTION_MSG_TYPE.LOADING.START:
      wasmInstance = await loadWasm();
      // ! 调用wasm暴露的方法
      // const num = wasmInstance._intTest(10);
      // log.success('num', num);
      // const stringTest = wasmInstance.cwrap('stringTest', 'string', ['string']);
      // log.success('stringTest', stringTest('你好'));
      console.log('wasmInstance: ', wasmInstance);
      // 1、调用_init_decoder函数传入回调
      const callbackPtr = wasmInstance.addFunction(handleYUVData, 'viii');
      wasmInstance._init_decoder(callbackPtr);
      // ----------------------------------------------------------------
      // const testBufferSize = 10;
      // const testPtr = wasmInstance._malloc(testBufferSize);
      // const testArray = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      // wasmInstance.HEAPU8.set(testArray, testPtr);

      // console.log('Testing _PushVideoRTPPacket with small buffer');
      // const testResult = wasmInstance._PushVideoRTPPacket(1, testPtr, testBufferSize);
      // console.log('Test result:', testResult);

      // wasmInstance._free(testPtr);
      // ----------------------------------------------------------------
      break;
    case ACTION_MSG_TYPE.DATA_TYPE.YUV_DATA:
      const isArraybuffer = videoOriginData instanceof ArrayBuffer;
      const temp = new Uint8Array(videoOriginData);
      if (wasmInstance && isArraybuffer) {
        const bufferLength = temp.byteLength;
        const bufferPtr = wasmInstance._malloc(bufferLength);
        wasmInstance.HEAP8.set(temp, bufferPtr);
        // 2、调用PushVideoRTPPacket函数传入数据
        const tempCID = 1;
        // 将数据传递给wasm函数
        wasmInstance._PushVideoRTPPacket(tempCID, bufferPtr, bufferLength);
        wasmInstance._free(bufferPtr);
      }
      break;
    case ACTION_MSG_TYPE.ACTION_TYPE.STOP_WASM:
      if (wasmInstance) {
        wasmInstance._StopRTPParse();
      }
      break;
    default:
      break;
  }
};
