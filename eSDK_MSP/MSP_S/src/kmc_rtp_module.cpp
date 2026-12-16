// kmc_rtp_module.cpp — KMC 加密 RTP 模块实现
//
// 【生命周期设计】
//   KmcRtpModule 由通道类（VoiceChannelMS2/VideoChannelMS2）创建和持有，
//   RtpModule 由 oRTP 通过 rtp_session_add_module 和 ortp_module_free 管理。
//   OnDestroy 回调中仅清除 mod->data，不 delete this。
//   持有者在 UnregisterKmcModule 中 delete KmcRtpModule。

#include "kmc_rtp_module.h"
#include "media_log.h"
#include "mediasdk/include/lpconfig.h"
#include <cstring>
#include <climits>
#include <new>

// ============================================================================
// 桩/透传模式总开关（打桩测试用），是否启用由 MSP 配置文件控制
// 配置项：MSP_Config.ini -> [KMC] kmc_passthrough （与 KMC 客户端共用同一开关）
// 取值：true/1 启用打桩（RTP 回调跳过真实 KMC 加解密，原样透传）；
//       false/0 走真实 KMC 流程。默认 true（与历史常开行为一致），
//       生产环境请置为 false。读取一次后缓存，运行时修改需重启进程生效。
// 说明：透传模式下 加密=解密=原样返回，收发两端数据一致，媒体可正常互通。
// 注意：RTCP 回调未注册（NULL），RTCP 包不经 KMC 模块，始终保持明文透传。
// ============================================================================
// 打桩透传日志抽样间隔：首包打印一次，之后每 N 包打印一次。
// 音频 50pps/视频 ~100pps 场景下约 10~20 秒打印一条，既保留链路可观测性又不刷屏。
static const uint32_t KMC_STUB_LOG_INTERVAL = 1000;

static bool KmcPassthroughEnabled()
{
    static bool s_inited = false;
    static bool s_enabled = true;  // 默认与历史行为一致：打桩开启
    if (!s_inited) {
        const char *v = lp_config_get_string(get_cfg(), "KMC", "kmc_passthrough", "true");
        s_enabled = (v != NULL && (strcmp(v, "true") == 0 || strcmp(v, "1") == 0));
        s_inited = true;
    }
    return s_enabled;
}

// ============================================================================
// 辅助函数：整条 mblk_t 链（含 b_cont 后继块）的拼合与写回
//
// oRTP 发送一个 RTP 包时，典型结构是【头块（12 字节 RTP 头）+ 净荷块（b_cont 链）】：
//   - msg->b_wptr - msg->b_rptr 只量到第一个头块（=12 字节）
//   - 真正的 H.264 媒体净荷在 msg->b_cont 里
// 旧实现只处理了头块，导致 KMC 永远只收到 12 字节头、命中 "for nat" 短路，
// 净荷以明文透传且无 KMC 尾部。下述函数把整链拼成连续缓冲再送 KMC。
// ============================================================================

// 统计整链块数（含 b_cont 后继），仅用于测试日志观测链表拆分情况
static int CountMblkBlocks(const mblk_t *msg)
{
    int cnt = 0;
    const mblk_t *cur = msg;
    while (cur) {
        cnt++;
        cur = cur->b_cont;
    }
    return cnt;
}

// 将整条 mblk_t 链（含 b_cont 后继块）拼合为连续缓冲，不修改 msg。
// 返回拼合后的总字节数；若任一子块超出 outCap 返回 -1（缓冲不足）。
static int ConcatMblkChain(const mblk_t *msg, uint8_t *outBuf, int outCap)
{
    int offset = 0;
    const mblk_t *cur = msg;
    while (cur) {
        int blockLen = static_cast<int>(cur->b_wptr - cur->b_rptr);
        if (blockLen > 0) {
            if (offset + blockLen > outCap) {
                return -1;  // 缓冲不足
            }
            memcpy(outBuf + offset, cur->b_rptr, blockLen);
            offset += blockLen;
        }
        cur = cur->b_cont;
    }
    return offset;
}

// 将加密/解密后的整包写回 mblk_t：
//   1. 释放后继链 b_cont（整包只保留单一 head 块，避免残留明文净荷块）
//   2. 若 head 块 datab 容量足够则原地覆盖，否则 allocb 换 datab（旧 datab 由 freeb 释放）
// 返回 true 成功；false 失败（newLen<=0 或 allocb 失败），msg 内容未改动。
static bool WriteBackWholeMsg(mblk_t *msg, const uint8_t *buf, int newLen)
{
    if (newLen <= 0 || !msg) {
        return false;
    }

    // 释放 b_cont 链：原始净荷在 b_cont 中，加解密后整包需合并到 head 块
    if (msg->b_cont) {
        freemsg(msg->b_cont);
        msg->b_cont = NULL;
    }

    int totalCap = static_cast<int>(msg->b_datap->db_lim - msg->b_datap->db_base);
    if (totalCap >= newLen) {
        memcpy(msg->b_datap->db_base, buf, newLen);
        msg->b_rptr = msg->b_datap->db_base;
        msg->b_wptr = msg->b_rptr + newLen;
        return true;
    }

    mblk_t *newMsg = allocb(newLen, 0);
    if (!newMsg) {
        return false;
    }

    memcpy(newMsg->b_datap->db_base, buf, newLen);
    msg->b_rptr = newMsg->b_datap->db_base;
    msg->b_wptr = msg->b_rptr + newLen;

    dblk_t *oldDb = msg->b_datap;
    msg->b_datap = newMsg->b_datap;
    newMsg->b_datap = oldDb;
    freeb(newMsg);

    return true;
}

// ============================================================================
// 构造 / 析构
// ============================================================================

KmcRtpModule::KmcRtpModule(uint64_t sessionId, bool isAudio, const char *channelTag)
    : m_pModule(nullptr), m_sessionId(sessionId), m_isAudio(isAudio)
{
    UBP_SAFE_MEMSET_S(m_channelTag, 0, sizeof(m_channelTag));
    if (channelTag) {
        UBP_SAFE_STRNCPY_S(m_channelTag, channelTag, sizeof(m_channelTag) - 1);
    }

    // 创建独立的 RtpModule（堆分配，生命周期由 oRTP 的 ortp_module_free 管理）
    m_pModule = static_cast<RtpModule *>(ortp_malloc(sizeof(RtpModule)));
    if (m_pModule) {
        UBP_SAFE_MEMSET_S(m_pModule, 0, sizeof(RtpModule));
        UBP_SAFE_STRNCPY_S(m_pModule->name, "KMC_Encryption", sizeof(m_pModule->name) - 1);
        m_pModule->data = this;
        m_pModule->t_rtp_sendto = OnRtpSend;
        m_pModule->t_rtp_recvfrom = OnRtpRecv;
        // RTCP 不加密/不解密，但必须注册透传回调（不能置 NULL）。
        // 定制版 oRTP 的 RTCP 收发路径均无条件调用 t_rtcp_sendto/t_rtcp_recvfrom，
        // 若为 NULL 将跳转到 0x0 触发 SOFTWARE_NX_FAULT_NULL 崩溃。
        // 透传回调必须返回数据长度（接收路径将返回值作为数据长度使用）。
        m_pModule->t_rtcp_sendto = OnRtcpPassthrough;
        m_pModule->t_rtcp_recvfrom = OnRtcpPassthrough;
        m_pModule->t_destroy = OnDestroy;
    }

    UBP_MEDIA_SDK_INFO("KmcRtpModule created, sessionId=" << m_sessionId << ", isAudio=" << m_isAudio
                                                          << ", tag=" << m_channelTag);
}

KmcRtpModule::~KmcRtpModule()
{
    // 注意：m_pModule 已由 oRTP 的 ortp_module_free 释放，不在此处 delete
    // 如果在 UnregisterKmcModule 之前析构（异常路径），RtpModule 可能尚未释放，
    // 此时由 rtp_session_remove_module 配合 OnDestroy 处理。
    m_pModule = nullptr;

    UBP_MEDIA_SDK_INFO("KmcRtpModule destroyed, tag=" << m_channelTag);
}

// ============================================================================
// oRTP 静态回调 — RTP 发送（加密）
// ============================================================================
int KmcRtpModule::OnRtpSend(struct _RtpSession *s, struct _RtpModule *mod, mblk_t *msg)
{
    KmcRtpModule *self = static_cast<KmcRtpModule *>(mod->data);
    if (!self || self->m_sessionId == 0 || !msg)
        return -1;

    // === 桩/透传：跳过真实 KMC 加密，原样透传验证钩子链路 ===
    if (KmcPassthroughEnabled()) {
        // 打桩也执行整链拼合，验证 b_cont 净荷链能否正确拼成连续缓冲
        // （用于确认真实加密路径的输入长度，不影响后续逻辑，数据未改动）
        int chainLen = msgdsize(msg);
        int blockCnt = CountMblkBlocks(msg);
        uint8_t stackBuf[2048];
        uint8_t *workBuf = stackBuf;
        bool heap = false;
        if (chainLen + 32 > static_cast<int>(sizeof(stackBuf))) {
            workBuf = new (std::nothrow) uint8_t[chainLen + 32];
            if (!workBuf) {
                UBP_MEDIA_SDK_ERROR("KMC OnRtpSend[" << self->m_channelTag
                                                     << "] stub alloc workBuf failed, len=" << chainLen);
                return 0;
            }
            heap = true;
        }
        int concatLen = ConcatMblkChain(msg, workBuf, chainLen + 32);

        // 日志抽样：首包 + 每 KMC_STUB_LOG_INTERVAL 包打印一次，避免刷屏
        if ((self->m_sendLogCnt++ % KMC_STUB_LOG_INTERVAL) == 0) {
            UBP_MEDIA_SDK_INFO("KMC OnRtpSend[" << self->m_channelTag << "] passthrough(stub), concatLen=" << concatLen
                                                << ", msgLen=" << chainLen << ", blocks=" << blockCnt
                                                << ", pktCnt=" << self->m_sendLogCnt);
        }
        if (heap) delete[] workBuf;
        return 0;  // 发送端返回值不影响后续逻辑，数据未改动
    }

    // 拼合整条 mblk_t 链（含 b_cont 中的媒体净荷），
    // 避免只加密 12 字节 RTP 头而让净荷明文透传（触发 KMC "for nat" 短路）。
    int chainLen = msgdsize(msg);
    int blockCnt = CountMblkBlocks(msg);
    if (chainLen <= 0 || chainLen > INT_MAX)
        return -1;

    // 连续缓冲：优先栈上，超出则堆分配（RTP 通常 MTU 受限，2048 足够覆盖 ~1500 包 + 尾部）
    uint8_t stackBuf[2048];
    uint8_t *workBuf = stackBuf;
    bool heap = false;
    if (chainLen + 32 > static_cast<int>(sizeof(stackBuf))) {
        workBuf = new (std::nothrow) uint8_t[chainLen + 32];
        if (!workBuf) {
            UBP_MEDIA_SDK_ERROR("KMC OnRtpSend[" << self->m_channelTag
                                                 << "] alloc workBuf failed, len=" << chainLen);
            return -1;
        }
        heap = true;
    }

    int dataLen = ConcatMblkChain(msg, workBuf, chainLen + 32);
    if (dataLen < 0) {
        UBP_MEDIA_SDK_ERROR("KMC OnRtpSend[" << self->m_channelTag
                                             << "] concat chain failed, len=" << chainLen);
        if (heap) delete[] workBuf;
        return -1;
    }

    auto &service = KMC::IKmcService::GetInstance();

    int newLen = dataLen;
    auto result = service.EncryptRtp(workBuf, &newLen, 1, self->m_sessionId, self->m_isAudio);
    if (!result.success) {
        UBP_MEDIA_SDK_ERROR("KMC OnRtpSend[" << self->m_channelTag
                                             << "] EncryptRtp failed: " << result.errorMessage);
        if (heap) delete[] workBuf;
        return -1;  // 丢弃包
    }

    // === 测试日志：打印加密前负载长度（整链）与加密后长度 ===
    if ((self->m_sendLogCnt++ % KMC_STUB_LOG_INTERVAL) == 0) {
        UBP_MEDIA_SDK_INFO("KMC OnRtpSend[" << self->m_channelTag << "] encrypt ok, inLen=" << dataLen
                                            << ", outLen=" << newLen << ", blocks=" << blockCnt
                                            << ", pktCnt=" << self->m_sendLogCnt);
    }

    if (!WriteBackWholeMsg(msg, workBuf, newLen)) {
        UBP_MEDIA_SDK_ERROR("KMC OnRtpSend[" << self->m_channelTag
                                             << "] WriteBackWholeMsg failed, memory insufficient");
        if (heap) delete[] workBuf;
        return -1;
    }

    if (heap) delete[] workBuf;
    return static_cast<int>(msg->b_wptr - msg->b_rptr);
}

// ============================================================================
// oRTP 静态回调 — RTP 接收（解密）
// ============================================================================
int KmcRtpModule::OnRtpRecv(struct _RtpSession *s, struct _RtpModule *mod, mblk_t *msg)
{
    KmcRtpModule *self = static_cast<KmcRtpModule *>(mod->data);
    if (!self || !msg)
        return -1;

    // KMC 未启用或 sessionId 无效时透传原数据（返回原长度）
    if (self->m_sessionId == 0) {
        return static_cast<int>(msgdsize(msg));
    }

    // === 桩/透传：跳过真实 KMC 解密，原样透传验证钩子链路 ===
    if (KmcPassthroughEnabled()) {
        // 打桩也执行整链拼合，验证 b_cont 净荷链能否正确拼成连续缓冲
        int chainLen = msgdsize(msg);
        int blockCnt = CountMblkBlocks(msg);
        uint8_t stackBuf[2048];
        uint8_t *workBuf = stackBuf;
        bool heap = false;
        if (chainLen + 32 > static_cast<int>(sizeof(stackBuf))) {
            workBuf = new (std::nothrow) uint8_t[chainLen + 32];
            if (!workBuf) {
                UBP_MEDIA_SDK_ERROR("KMC OnRtpRecv[" << self->m_channelTag
                                                     << "] stub alloc workBuf failed, len=" << chainLen);
                return static_cast<int>(msgdsize(msg));
            }
            heap = true;
        }
        int concatLen = ConcatMblkChain(msg, workBuf, chainLen + 32);

        // 日志抽样：首包 + 每 KMC_STUB_LOG_INTERVAL 包打印一次，避免刷屏
        if ((self->m_recvLogCnt++ % KMC_STUB_LOG_INTERVAL) == 0) {
            UBP_MEDIA_SDK_INFO("KMC OnRtpRecv[" << self->m_channelTag << "] passthrough(stub), concatLen=" << concatLen
                                                << ", msgLen=" << chainLen << ", blocks=" << blockCnt
                                                << ", pktCnt=" << self->m_recvLogCnt);
        }
        if (heap) delete[] workBuf;
        return static_cast<int>(msgdsize(msg));  // 接收端返回值即数据长度，原样返回
    }

    // 拼合整条 mblk_t 链后解密（接收侧通常已是单块连续数据报，统一处理更稳妥）
    int chainLen = msgdsize(msg);
    int blockCnt = CountMblkBlocks(msg);
    if (chainLen <= 0 || chainLen > INT_MAX)
        return -1;

    uint8_t stackBuf[2048];
    uint8_t *workBuf = stackBuf;
    bool heap = false;
    if (chainLen + 32 > static_cast<int>(sizeof(stackBuf))) {
        workBuf = new (std::nothrow) uint8_t[chainLen + 32];
        if (!workBuf) {
            UBP_MEDIA_SDK_ERROR("KMC OnRtpRecv[" << self->m_channelTag
                                                 << "] alloc workBuf failed, len=" << chainLen);
            return -1;
        }
        heap = true;
    }

    int dataLen = ConcatMblkChain(msg, workBuf, chainLen + 32);
    if (dataLen < 0) {
        UBP_MEDIA_SDK_ERROR("KMC OnRtpRecv[" << self->m_channelTag
                                             << "] concat chain failed, len=" << chainLen);
        if (heap) delete[] workBuf;
        return -1;
    }

    auto &service = KMC::IKmcService::GetInstance();

    int newLen = dataLen;
    auto result = service.DecryptSrtp(workBuf, &newLen, 1, self->m_sessionId, self->m_isAudio);
    if (!result.success) {
        UBP_MEDIA_SDK_ERROR("KMC OnRtpRecv[" << self->m_channelTag
                                             << "] DecryptSrtp failed: " << result.errorMessage
                                             << ", inLen=" << dataLen << ", msgLen=" << chainLen
                                             << ", blocks=" << blockCnt);
        if (heap) delete[] workBuf;
        return -1;  // 丢弃包
    }

    // === 测试日志：打印解密前的密文长度与解密后的明文长度 ===
    if ((self->m_recvLogCnt++ % KMC_STUB_LOG_INTERVAL) == 0) {
        UBP_MEDIA_SDK_INFO("KMC OnRtpRecv[" << self->m_channelTag << "] decrypt ok, inLen=" << dataLen
                                            << ", outLen=" << newLen << ", blocks=" << blockCnt
                                            << ", pktCnt=" << self->m_recvLogCnt);
    }

    if (!WriteBackWholeMsg(msg, workBuf, newLen)) {
        UBP_MEDIA_SDK_ERROR("KMC OnRtpRecv[" << self->m_channelTag
                                             << "] WriteBackWholeMsg failed, memory insufficient");
        if (heap) delete[] workBuf;
        return -1;
    }

    if (heap) delete[] workBuf;
    return static_cast<int>(msg->b_wptr - msg->b_rptr);
}

// ============================================================================
// oRTP 静态回调 — RTCP 透传（不加密 / 不解密）
// KMC 模块对 RTCP 包（SR/RR/NACK/PLI 等）保持明文，不做任何处理，
// 返回当前数据长度，交给 oRTP 默认机制继续收发。
// 【为什么必须注册而不能置 NULL】
//   定制版 oRTP 的 rtp_session_rtcp_send() / rtp_session_rtcp_recv() 遍历
//   modules_tables 时会无条件执行 module->t_rtcp_sendto / t_rtcp_recvfrom，
//   没有 NULL 判空。若置 NULL，一旦触发 RTCP 收发（如 NAT 探测包）就会
//   跳转到地址 0x0，触发 SOFTWARE_NX_FAULT_NULL（0xc0000005）崩溃。
// 【为什么必须返回数据长度而不是 0】
//   接收路径（rtpsession_inet.c 的 rtp_session_rtcp_recv）会把回调返回值
//   当作"处理后的数据长度"（error）继续使用：仅当 error > 0 时才解析 RTCP
//   （mp->b_wptr += error）。若返回 0，RTCP 包会被静默丢弃，导致丢包统计、
//   码率自适应等功能失效。发送路径只要求返回值 >= 0，返回长度同样兼容。
// ============================================================================
int KmcRtpModule::OnRtcpPassthrough(struct _RtpSession *s, struct _RtpModule *mod, mblk_t *msg)
{
    (void)s;
    (void)mod;
    if (!msg)
        return -1;

    ptrdiff_t rawLen = msg->b_wptr - msg->b_rptr;
    if (rawLen < 0 || rawLen > INT_MAX)
        return -1;

    // RTCP 透传：不加密/不解密，数据未改动，返回原长度
    return static_cast<int>(rawLen);
}

// ============================================================================
// oRTP 静态回调 — 模块销毁
// ============================================================================
void KmcRtpModule::OnDestroy(struct _RtpModule *mod)
{
    if (mod && mod->data) {
        KmcRtpModule *self = static_cast<KmcRtpModule *>(mod->data);
        UBP_MEDIA_SDK_INFO("KMC OnDestroy, tag=" << self->m_channelTag);
        mod->data = nullptr;  // 清除 data 指针，防止后续回调误用
        // 注意：不 delete self。ortp_module_free 随后会 ortp_free(mod)。
        // KmcRtpModule 由持有者在 UnregisterKmcModule 中显式 delete。
    }
}
