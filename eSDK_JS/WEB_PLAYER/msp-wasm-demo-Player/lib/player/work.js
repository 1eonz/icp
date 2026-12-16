// worker.js
let wasmExports;

// 接收来自主线程的消息
self.onmessage = function (event) {
  const { type, wasmExports: exports, yuvData, ssrcVideo } = event.data;

  if (type === "INIT_WASM") {
    wasmExports = exports;
    console.log("WebAssembly 初始化成功");
  }

  if (type === "PROCESS_YUV" && wasmExports) {
    try {
      // 处理 YUV 数据
      const yuvDataPtr = wasmExports._malloc(yuvData.length);
      wasmExports.HEAP8.set(new Int8Array(yuvData), yuvDataPtr);
      console.log("调用了 _YUVToRTP", Date.now());

      wasmExports._YUVToRTP(yuvDataPtr, yuvData.length, ssrcVideo);

      // 释放分配的内存
      wasmExports._free(yuvDataPtr);

      // 向主线程发送处理结果
      postMessage("YUV 转 RTP 处理成功");
    } catch (error) {
      console.error("Worker WebAssembly 执行失败:", error);
      postMessage("YUV 转 RTP 处理失败");
    }
  }
};
