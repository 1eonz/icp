function getDecodeTypeByArch() {
    const ua = navigator.userAgent.toLowerCase();
    const platform = navigator.platform.toLowerCase();
  
    // 判断是否为 ARM 架构（包含 aarch64/arm64）      
    const isARM =
      ua.includes("aarch64") ||
      ua.includes("arm64") ||
      platform.includes("aarch64") ||
      ua.includes("arm") ||
      platform.includes("arm");
  
    return isARM ? 1 : 0; // 1:软解码（ARM），0:硬解码（x86/x64）        
}

var Config = {
    serverAddress: "sdkserver.cloudicp.huawei.com",
    serverHttpPort: "8002",
    serverWSPort: '8002',
    debugMode: "true",
    ringFlag: "0",
    mode: "explore_more",               //explore_more:免插件版本（多窗口）  window:插件版本（多窗口-弹窗模式） wssflow:插件版本（多窗口-推流模式）
    ssl_enable: true,
    HDVideoMode: false,
    videoConfLocalWindow: true,
    demo_wssflow_enable: true,          // 仅demo页面使用 
    isOpenEventHandle: true, 
    decodeType: 0,                      //免插件版本时配置 0-使用webcodecs技术编解码（自动适配系统软/硬解码能力） 1-使用wasm技术编解码（只支持软编码、软解码）
    isDownloadMediaData: false,         // 是否需要下透传接口的媒体数据，用于确认媒体透传接口上传的数据是否正确
    websocketLinkCheckEnable: false,    // webscoket连接是否启动心跳检测，无心跳响应20s超时

    // 免插件静默保活：无麦克风发静默音、无摄像头发静默帧；不配置时默认 enable=true、silence、5fps
    silentConfig: {
        enable: true,                   // 音视频统一开关
        audio: {
            type: "silence",            // silence-内置零PCM | file-WAV
            content: null               // file：相对页面路径（调用方约定，勿用绝对路径/file://）
        },
        video: {
            image: null,                // 空则黑屏；相对页面路径（调用方约定，勿用绝对路径/file://），跨域需 CORS；失败/3s 超时回退黑屏
            fps: 5                      // 静默帧率，默认 5，有效范围 1~25
        }
    },

    // 加密相关配置
    encryptType: "",                    // 加密类型: "E2EE"/"SRTP"/""，默认非加密
    encryptServer: "",                  // 加密服务器 URL，格式: https://ip:port
}
//多窗口demo配置文件