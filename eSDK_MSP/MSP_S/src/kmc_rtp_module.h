// kmc_rtp_module.h — KMC 加密 RTP 模块
//
// 【关键设计 — 源码分析】ortp_module_free() 在 t_destroy 回调后会 ortp_free(module)，
//   因此 RtpModule 指针必须来自独立堆分配（ortp_malloc），不能作为 KmcRtpModule 的值成员。
//   否则 ortp_free 会释放 KmcRtpModule 对象内部的内存块，导致对象损坏。
//
//   生命周期设计：
//     new KmcRtpModule() → new RtpModule (堆，传入 oRTP)
//     remove_module() → ortp_module_free → t_destroy → ortp_free(RtpModule)
//     delete KmcRtpModule (析构函数不碰已被 ortp_free 的 m_pModule)
//
#ifndef ESDK_MSP_KMC_RTP_MODULE_H
#define ESDK_MSP_KMC_RTP_MODULE_H

#include <ortp/rtpsession.h>
#include <ortp/rtptransport.h>
// KMC SDK 头 IKmcService.h 内部将 unique_ptr/mutex 作为导出类的静态成员，
// 触发 C4251（dll 接口警告）。该问题属于 SDK 头自身，第三方不可改，
// 在此仅对 include 作用域抑制，避免污染其余编译单元。
#pragma warning(push)
#pragma warning(disable : 4251)
#include "IKmcService.h"
#pragma warning(pop)

class KmcRtpModule {
public:
    // 构造：指定 KMC 会话 ID 和媒体类型
    KmcRtpModule(uint64_t sessionId, bool isAudio, const char *channelTag);
    ~KmcRtpModule();

    // 获取底层 RtpModule 指针（用于 rtp_session_add_module）
    RtpModule *GetOrtpModule()
    {
        return m_pModule;
    }

    // 禁止拷贝和移动
    KmcRtpModule(const KmcRtpModule &) = delete;
    KmcRtpModule &operator=(const KmcRtpModule &) = delete;

private:
    RtpModule *m_pModule;       // oRTP 模块（堆分配，生命周期由 oRTP 的 ortp_module_free 管理）
    uint64_t m_sessionId;       // KMC 会话 ID
    bool m_isAudio;             // true=音频, false=视频
    char m_channelTag[64];      // 通道标识（用于日志）
    uint32_t m_sendLogCnt = 0;  // 发送透传日志抽样计数（仅回调线程访问，无需原子）
    uint32_t m_recvLogCnt = 0;  // 接收透传日志抽样计数（仅回调线程访问，无需原子）

    // === oRTP 模块回调（静态方法，通过 module->data 取回 this 指针） ===
    // KMC 仅处理 RTP：注册 t_rtp_sendto / t_rtp_recvfrom；
    // RTCP 不加密/不解密，但仍必须注册 t_rtcp_sendto / t_rtcp_recvfrom 为透传回调。
    // 【重要】本项目定制版 oRTP 在 rtp_session_rtcp_send() 中会无条件调用
    //   module->t_rtcp_sendto(...)（无 NULL 判空），若置 NULL 会跳转到 0x0 崩溃
    //   （SOFTWARE_NX_FAULT_NULL）。故此处提供透传回调，直接返回 0 交给 oRTP 默认收发。
    static int OnRtpSend(struct _RtpSession *s, struct _RtpModule *mod, mblk_t *msg);
    static int OnRtpRecv(struct _RtpSession *s, struct _RtpModule *mod, mblk_t *msg);
    static int OnRtcpPassthrough(struct _RtpSession *s, struct _RtpModule *mod, mblk_t *msg);
    static void OnDestroy(struct _RtpModule *mod);
};

#endif  // ESDK_MSP_KMC_RTP_MODULE_H
