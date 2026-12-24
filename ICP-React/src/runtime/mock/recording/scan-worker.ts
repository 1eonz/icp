/** 文件名和原始元数据只在校验期间有效。页面持有本线程，换批或结束时立即终止以撤销迟到的读取。 */
import { readRecording, RecordingError } from './format';

const reply = self as unknown as { postMessage: (data: unknown) => void };
self.onmessage = (event: MessageEvent<File[]>) => {
  readRecording(event.data, 'preview')
    .then((routes) => reply.postMessage({ routes }))
    .catch((error) => reply.postMessage({ error: error instanceof RecordingError ? error.message : '校验失败' }));
};
