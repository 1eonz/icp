/**
 * 仅调试开关打开并确实有内容时生成旧文件。Blob 直接接收每块有效视图，
 * 避免先在主线程再拼出一份和整场录音或视频一样大的连续数组。浏览器创建 Blob 时仍可能复制数据。
 */
export function downloadChunks(chunks, type, fileName) {
  if (!chunks?.length) return;
  const url = URL.createObjectURL(new Blob(chunks, { type }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 旧摄像头调试保留 Annex B 四字节起始码。只创建引用列表，历史数据本身只读。 */
export function captureNalParts(chunks) {
  if (!chunks?.length) return [];
  const prefix = new Uint8Array([0, 0, 0, 1]);
  return chunks.flatMap((chunk) => [prefix, chunk.data]);
}
