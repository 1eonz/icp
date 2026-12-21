/**
 * 旧播放器对外仍为单一 ES 模块。这里把已核验的内联字节交给 Emscripten 的原生实例化钩子。
 * 禁止 fetch(data:...)，以免浏览器为 WASM、调试堆栈和错误日志反复保留整段 Base64 地址。
 */
type Receive = (instance: WebAssembly.Instance, module: WebAssembly.Module) => void;
type Factory<T> = (options: {
  print: () => void;
  printErr: () => void;
  instantiateWasm?: (imports: WebAssembly.Imports, receive: Receive) => object;
}) => Promise<T>;

/** 新版浏览器直接生成字节，旧版只在首次加载时翻译一次。临时数组不写入模块或页面全局。 */
function decodeInline(source: string) {
  const bytes = Uint8Array as typeof Uint8Array & { fromBase64?: (input: string) => Uint8Array<ArrayBuffer> };
  if (bytes.fromBase64) return bytes.fromBase64(source);
  const raw = atob(source);
  const result = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) result[i] = raw.charCodeAt(i);
  return result;
}

/**
 * 同一轮编译只进行一次，原生加载与胶水启动都成功才返回。异步编译失败时胶水本身可能仍在等待 receive，
 * 所以独立接收失败信号，让外层清空本次预热 Promise。下次呼叫仍可照旧重试，不补发网络请求。
 */
export function instantiatePageCodec<T>(create: Factory<T>, source: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const options: Parameters<Factory<T>>[0] = {
      // 原生编解码输出可能频繁记录帧内容。保持原版只由外层报告加载结果的行为。
      print: () => {},
      printErr: () => {},
      instantiateWasm(imports, receive) {
        // 胶水用 options 作为返回模块。启动后不向宿主暴露私有钩子，也不让它长期持有输入。
        delete options.instantiateWasm;
        WebAssembly.instantiate(decodeInline(source).buffer, imports)
          .then(({ instance, module }) => receive(instance, module))
          .catch(reject);
        return {};
      },
    };
    create(options).then(resolve, reject);
  });
}
