// mpv_player.cpp
#include "mpv_player.h"
#include "json/include/json.h"
#include "common/log/logsrv.h"
#include "client.h"
#include "stream_cb.h"

#include <dirent.h>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>
#include <map>
#include <regex>
#include <sstream>
#include <iomanip>
#include <cstring>
#include <sys/time.h>

const char Data_Dec_Format[2][64] = {"H264", "H265"};
extern severity_level logLevel;

static const uint32_t kRtpClockRate = 90000;   // RFC 6184(H.264)/7798(H.265)

static std::string GetCurTimestamp() {
    struct timeval tv;
    gettimeofday(&tv, NULL);
    
    struct tm* tminfo = localtime(&tv.tv_sec);
    char date_buf[64];
    strftime(date_buf, sizeof(date_buf), "%Y-%m-%d_%H:%M:%S", tminfo);

    std::stringstream ss;
    // 拼接日期和微秒 (tv_usec)
    ss << date_buf << "." << std::setfill('0') << std::setw(6) << tv.tv_usec;
    return ss.str();
}

// 获取mpv接口调用的入参
static std::vector<std::string> getMpvCallParams(const std::string& str) {
    std::vector<std::string> tokens;
    size_t start = 0;
    size_t end;
    
    tokens.clear();
    while ((end = str.find(',', start)) != std::string::npos) {
        tokens.push_back(str.substr(start, end - start));
        start = end + 1;
    }
    // 添加最后一个子串
    tokens.push_back(str.substr(start));
    
    return tokens;
}

// 检查路径是否存在且是目录
static bool DirExists(const std::string& path) {
    DIR *dir = opendir(path.c_str());
    if (dir) {
        closedir(dir);
        return 1;  // 存在
    }
    return 0;  // 不存在
}

static void MakeDir(const std::string& path) {
    // 权限 0755: 所有者读写执行，其他用户读执行
    if (!DirExists(path)) {
        std::string cmd = "mkdir -p " + path;
        system(cmd.c_str());
    }
}

// 辅助函数：获取 int64 类型属性
static int64_t get_int_property(mpv_handle *mpv, const char *name) {
    int64_t value = 0;
    mpv_get_property(mpv, name, MPV_FORMAT_INT64, &value);
    return value;
}

// 辅助函数：获取 double 类型属性
static double get_double_property(mpv_handle *mpv, const char *name) {
    double value = 0;
    mpv_get_property(mpv, name, MPV_FORMAT_DOUBLE, &value);
    return value;
}

// URL解码（处理%20、%3D等编码）
static std::string urlDecode(const std::string& encoded) {
    std::string decoded;
    for (size_t i = 0; i < encoded.length(); ++i) {
        if (encoded[i] == '%' && i + 2 < encoded.length()) {
            int value;
            std::istringstream iss(encoded.substr(i + 1, 2));
            if (iss >> std::hex >> value) {
                decoded += static_cast<char>(value);
                i += 2;
            }
        } else if (encoded[i] == '+') {
            decoded += ' ';
        } else {
            decoded += encoded[i];
        }
    }
    return decoded;
}

// 获取整数属性
static long long get_property_int64(mpv_handle *mpv, const char *name, long long default_val)
{
    long long result = default_val;
    int ret = mpv_get_property(mpv, name, MPV_FORMAT_INT64, &result);
    
    if (ret < 0) {
        printf("get property: '%s' fail reason: %s\n", 
               name, mpv_error_string(ret));
    }
    
    return result;
}

// 尝试将字符串转换为合适的JSON值类型
static Json::Value convertToJsonValue(const std::string& value_str, bool only_string = true) {
    std::string trimmed = value_str;
    
    // 尝试解析为null
    if (trimmed == "null") {
        return Json::Value(nullptr);
    }
    
    // 默认为字符串
    if (only_string) {
        return Json::Value(trimmed);
    }

    // 尝试解析为整数
    try {
        size_t pos;
        int int_val = std::stoi(trimmed, &pos);
        if (pos == trimmed.length()) {
            return Json::Value(int_val);
        }
    } catch (...) {
        // 不是整数，继续尝试其他类型
    }
    
    // 尝试解析为长整数
    try {
        size_t pos;
        long long long_val = std::stoll(trimmed, &pos);
        if (pos == trimmed.length()) {
            return Json::Value(long_val);
        }
    } catch (...) {}
    
    // 尝试解析为浮点数
    try {
        size_t pos;
        float float_val = std::stof(trimmed, &pos);
        if (pos == trimmed.length()) {
            return Json::Value(float_val);
        }
    } catch (...) {}
    
    // 尝试解析为双精度浮点数
    try {
        size_t pos;
        double double_val = std::stod(trimmed, &pos);
        if (pos == trimmed.length()) {
            return Json::Value(double_val);
        }
    } catch (...) {}
    
    // 尝试解析为布尔值
    if (trimmed == "true" || trimmed == "false") {
        return Json::Value(trimmed == "true");
    }
    
    return Json::Value(trimmed);
}

// 解析单个键值对字符串 "key=value"
static bool parseKeyValue(const std::string& kv_pair, std::string& key, std::string& value) {
    size_t eq_pos = kv_pair.find('=');
    if (eq_pos == std::string::npos) {
        return false;  // 无效的键值对
    }
    
    key = kv_pair.substr(0, eq_pos);
    value = kv_pair.substr(eq_pos + 1);
    
    // URL解码
    key = urlDecode(key);
    value = urlDecode(value);
    
    return true;
}

// ---------------------------------------------------------------------------
// ARM2K/4K时延问题: 解析H.264 SPS帧的VUI获取真实帧率, 按统一步长重写 RTP 时间戳, 适配不同帧率的码流。
// 解决方案：解析 H.264 SPS 的 VUI timing，得到真实步长：
//          fps  = time_scale / (2 * num_units_in_tick)
//          step = 2 * 90000 * num_units_in_tick / time_scale   (90kHz per frame)
// 首帧沿用原始 ts, 之后每个新帧累加 step 并写回 RTP 头 (仅 H.264, H.265 透传);
// 解析失败或 step 超出 1800~7200（12.5~50fps）返回 0, 调用方保持默认 3600
// ---------------------------------------------------------------------------
namespace {
namespace h264sps {

struct BitReader {
    const uint8_t* buf;
    size_t bits;
    size_t pos;
    bool ok;
    BitReader(const uint8_t* b, size_t n) : buf(b), bits(n * 8), pos(0), ok(true) {}
    uint32_t u(int n) {
        uint32_t v = 0;
        for (int i = 0; i < n; ++i) {
            if (pos >= bits) { ok = false; return 0; }
            v = (v << 1) | ((buf[pos >> 3] >> (7 - (pos & 7))) & 1);
            ++pos;
        }
        return v;
    }
    uint32_t ue() {
        int zeros = 0;
        while (ok && u(1) == 0) {
            if (++zeros > 31) { ok = false; return 0; }
        }
        if (!ok || zeros == 0) return 0;
        return ((1u << zeros) - 1) + u(zeros);
    }
    int32_t se() {
        uint32_t k = ue();
        if (!ok) return 0;
        return (k & 1) ? (int32_t)((k + 1) / 2) : -(int32_t)(k / 2);
    }
};

// strip emulation prevention bytes: 00 00 03 -> 00 00
static size_t RemoveEpb(const uint8_t* src, size_t len, uint8_t* dst) {
    size_t n = 0;
    int zeros = 0;
    for (size_t i = 0; i < len; ++i) {
        if (zeros >= 2 && src[i] == 0x03) { zeros = 0; continue; }
        dst[n++] = src[i];
        zeros = (src[i] == 0x00) ? zeros + 1 : 0;
    }
    return n;
}

// nal points to the SPS payload right after the 1-byte NAL header
static uint32_t H264SpsStep(const uint8_t* nal, size_t len) {
    uint8_t rbsp[512];
    if (len < 4) return 0;
    if (len > sizeof(rbsp)) len = sizeof(rbsp);
    size_t n = RemoveEpb(nal, len, rbsp);
    BitReader br(rbsp, n);

    uint32_t profile_idc = br.u(8);
    br.u(8);                    // constraint flags + reserved
    br.u(8);                    // level_idc
    br.ue();                    // seq_parameter_set_id
    if (!br.ok) return 0;

    if (profile_idc == 100 || profile_idc == 110 || profile_idc == 122 ||
        profile_idc == 244 || profile_idc == 44  || profile_idc == 83  ||
        profile_idc == 86  || profile_idc == 118 || profile_idc == 128 ||
        profile_idc == 138 || profile_idc == 139 || profile_idc == 134) {
        uint32_t chroma_format_idc = br.ue();
        if (chroma_format_idc == 3) br.u(1);   // separate_colour_plane_flag
        br.ue();                               // bit_depth_luma_minus8
        br.ue();                               // bit_depth_chroma_minus8
        br.u(1);                               // qpprime_y_zero_transform_bypass_flag
        if (br.u(1)) {                         // seq_scaling_matrix_present_flag
            int lists = (chroma_format_idc != 3) ? 8 : 12;
            for (int i = 0; i < lists && br.ok; ++i) {
                if (br.u(1)) {
                    int size = (i < 6) ? 16 : 64;
                    int last = 8, next = 8;
                    for (int j = 0; j < size && br.ok; ++j) {
                        if (next != 0) next = (last + br.se() + 256) % 256;
                        if (next != 0) last = next;
                    }
                }
            }
        }
    }

    br.ue();                    // log2_max_frame_num_minus4
    uint32_t poc_type = br.ue();
    if (poc_type == 0) {
        br.ue();                // log2_max_pic_order_cnt_lsb_minus4
    } else if (poc_type == 1) {
        br.u(1);                // delta_pic_order_always_zero_flag
        br.se();                // offset_for_non_ref_pic
        br.se();                // offset_for_top_to_bottom_field
        uint32_t num = br.ue();
        if (num > 255) return 0;
        for (uint32_t i = 0; i < num && br.ok; ++i) br.se();
    } else if (poc_type > 2) {
        return 0;
    }
    br.ue();                    // max_num_ref_frames
    br.u(1);                    // gaps_in_frame_num_value_allowed_flag
    br.ue();                    // pic_width_in_mbs_minus1
    br.ue();                    // pic_height_in_map_units_minus1
    uint32_t frame_mbs_only = br.u(1);
    if (!frame_mbs_only) br.u(1);   // mb_adaptive_frame_field_flag
    br.u(1);                    // direct_8x8_inference_flag
    if (br.u(1)) {              // frame_cropping_flag
        br.ue(); br.ue(); br.ue(); br.ue();
    }
    if (!br.u(1)) return 0;     // vui_parameters_present_flag
    if (!br.ok) return 0;

    if (br.u(1)) {              // aspect_ratio_info_present_flag
        if (br.u(8) == 255) { br.u(16); br.u(16); }
    }
    if (br.u(1)) br.u(1);       // overscan_info_present_flag
    if (br.u(1)) {              // video_signal_type_present_flag
        br.u(3);                // video_format
        br.u(1);                // video_full_range_flag
        if (br.u(1)) { br.u(8); br.u(8); br.u(8); }
    }
    if (br.u(1)) {              // chroma_loc_info_present_flag
        br.ue(); br.ue();
    }
    if (!br.u(1)) return 0;     // timing_info_present_flag
    uint32_t num_units  = br.u(32);
    uint32_t time_scale = br.u(32);
    if (!br.ok || num_units == 0 || time_scale == 0) return 0;

    uint64_t step = (2ULL * kRtpClockRate * num_units + time_scale / 2) / time_scale;
    if (step < 1800 || step > 7200) return 0;   // accept 12.5 ~ 50 fps only
    return (uint32_t)step;
}

// p points to the RTP payload (12-byte RTP header skipped).
// Handles single NAL (type 7) and STAP-A (type 24), returns 0 if no SPS found.
static uint32_t SniffH264Sps(const uint8_t* p, size_t n) {
    if (n < 1) return 0;
    uint8_t type = p[0] & 0x1F;
    if (type == 7) {
        uint32_t step = H264SpsStep(p + 1, n - 1);
        return step;
    }
    if (type == 24) {
        size_t off = 1;
        while (off + 2 <= n) {
            size_t sz = ((size_t)p[off] << 8) | p[off + 1];
            off += 2;
            if (sz == 0 || off + sz > n) break;
            if ((p[off] & 0x1F) == 7) {
                uint32_t step = H264SpsStep(p + off + 1, sz - 1);
                if (step) return step;
            }
            off += sz;
        }
    }
    return 0;
}

}  // namespace h264sps
}  // namespace

// RTPPacket 构造函数和析构函数
RTPPacket::RTPPacket(uint8_t* d, size_t s, bool needRelease) : data(d), size(s), bNeedRelease(needRelease) {
    // timestamp = std::chrono::duration_cast<std::chrono::microseconds>(
      // std::chrono::steady_clock::now().time_since_epoch()).count();
    timestamp = 0;
}

RTPPacket::~RTPPacket() { 
    if (bNeedRelease) {
        delete[] data; 
    }
}
 
// 初始化UDP socket
bool RTPStreamer::init(const std::string& ip, uint16_t port) {
    // 创建UDP socket
    sockfd_ = socket(AF_INET, SOCK_DGRAM, 0);
    if (sockfd_ < 0) {
        MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Failed to create socket: " << strerror(errno);
        return false;
    }
    
    // 设置socket为非阻塞模式
    int flags = fcntl(sockfd_, F_GETFL, 0);
    if (flags < 0 || fcntl(sockfd_, F_SETFL, flags | O_NONBLOCK) < 0) {
        MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Failed to set non-blocking mode: " << strerror(errno);
        close(sockfd_);
        sockfd_ = -1;
        return false;
    }
    
    // 设置目标地址
    dest_addr_.sin_family = AF_INET;
    dest_addr_.sin_port = htons(port);
    if (inet_pton(AF_INET, ip.c_str(), &dest_addr_.sin_addr) <= 0) {
        MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Invalid IP address: " << ip;
        close(sockfd_);
        sockfd_ = -1;
        return false;
    }
    
    MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] RTP streamer initialized to " << ip << ":" << port;
    return true;
}
    
// 启动推流线程
bool RTPStreamer::start() {
    if (running_) {
        MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Streamer is already running";
        return false;
    }
    
    running_ = true;
    send_thread_ = std::thread(&RTPStreamer::sendLoop, this);
    
    MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] RTP streamer started";
    return true;
}

// 推送RTP包到队列
bool RTPStreamer::pushPacket(RTPPacket* packet) {
    if (!running_) {
        MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Streamer is not running";
        return false;
    }
    
    if (packet == nullptr || packet->data == nullptr || packet->size == 0) {
        MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Invalid packet";
        return false;
    }
    
    std::unique_lock<std::mutex> lock(queue_mutex_);
    
    // 检查队列大小限制
    if (packet_queue_.size() >= max_queue_size_) {
        MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Packet queue is full, dropping packet";
        return false;
    }
    
    packet_queue_.push(packet);
    queue_cv_.notify_one();
    
    return true;
}

// 发送单个RTP包
bool RTPStreamer::sendPacket(const RTPPacket* packet) {
    if (sockfd_ < 0 || packet == nullptr || packet->data == nullptr || packet->size == 0) {
        return false;
    }
    
    ssize_t sent = sendto(sockfd_, packet->data, packet->size, 0,
                            (struct sockaddr*)&dest_addr_, sizeof(dest_addr_));
    
    if (sent < 0) {
        if (errno != EAGAIN && errno != EWOULDBLOCK) {
            MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Failed to send packet: " << strerror(errno);
        }
        return false;
    }
    
    if (static_cast<size_t>(sent) != packet->size) {
        MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Partial packet sent: " << sent << "/" << packet->size;
        return false;
    }
    /*
    std::cout << "success to send packet, len: " << packet->size << " bytes." << std::endl;
    // 关键组合：hex(十六进制) + setw(2位) + setfill('0')(补零)
    std::cout << std::hex << std::setfill('0') << std::uppercase;
    std::cout << "packet data: "
    << std::setw(2) << (int)packet->data[0] << " "
    << std::setw(2) << (int)packet->data[1] << " "
    << std::setw(2) << (int)packet->data[2] << " "
    << std::setw(2) << (int)packet->data[3] << " "
    << std::setw(2) << (int)packet->data[4] << " "
    << std::setw(2) << (int)packet->data[5] << " "
    << std::setw(2) << (int)packet->data[6] << " "
    << std::setw(2) << (int)packet->data[7] << " "
    << std::setw(2) << (int)packet->data[8] << " "
    << std::setw(2) << (int)packet->data[9] << " "
    << std::setw(2) << (int)packet->data[10] << " "
    << std::setw(2) << (int)packet->data[11] << " " << std::endl;
    std::cout << std::dec << std::endl; 
    */
    
    return true;
}
    
// 发送循环（在独立线程中运行）
void RTPStreamer::sendLoop() {
    MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] Send loop started";
    
    RTPPacket* packet = nullptr;
    uint64_t last_timestamp = 0;
    uint64_t start_time = 0;
    bool has_first_packet = false;
    
    while (running_) {
        // 从队列中获取包
        {
            std::unique_lock<std::mutex> lock(queue_mutex_);
            
            // 等待直到有数据或停止
            queue_cv_.wait_for(lock, std::chrono::milliseconds(100), 
                                [this] { return !packet_queue_.empty() || !running_; });
            
            if (!running_ || packet_queue_.empty()) {
                continue;
            }
            
            packet = packet_queue_.front();
            packet_queue_.pop();
        }
        
        if (packet == nullptr) {
            continue;
        }
        
        // 处理时间戳控制
        if (packet->timestamp > 0) {
            uint64_t current_time = std::chrono::duration_cast<std::chrono::microseconds>(
                std::chrono::steady_clock::now().time_since_epoch()).count();
            
            if (!has_first_packet) {
                // 第一个包，记录开始时间
                has_first_packet = true;
                last_timestamp = packet->timestamp;
                start_time = current_time;
            } else if (packet->timestamp > last_timestamp) {
                // 计算时间差并等待
                uint64_t elapsed = packet->timestamp - last_timestamp;
                uint64_t target_time = start_time + elapsed;
                
                if (current_time < target_time) {
                    std::this_thread::sleep_for(std::chrono::microseconds(target_time - current_time));
                }
            }
        }
        
        // 发送包
        if (!sendPacket(packet)) {
            MSP_LOG_ERROR << "[" << __FUNCTION__ << "][" << peerUser << "] Failed to send packet, timestamp: " << packet->timestamp;
        }

        if (0 == m_sendTotalPacket++ % 1000) {
            MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] total send rtp packets: " << m_sendTotalPacket;
        }
        // 删除包
        delete packet;
        packet = nullptr;
    }
    
    // 线程退出前清空队列
    clearQueue();
    
    MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] Send loop ended";
}

// 停止推流线程
void RTPStreamer::stop() {
    if (!running_) {
        return;
    }
    
    running_ = false;
    queue_cv_.notify_all();
    
    if (send_thread_.joinable()) {
        send_thread_.join();
    }
    
    MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] RTP streamer stopped";
} 
    
// 清空队列
void RTPStreamer::clearQueue() {
    std::unique_lock<std::mutex> lock(queue_mutex_);
    while (!packet_queue_.empty()) {
        RTPPacket* packet = packet_queue_.front();
        packet_queue_.pop();
        delete packet;
    }
}  

// MPVPlayer 构造函数
MPVPlayer::MPVPlayer() 
{
    ;
}

// MPVPlayer 构造函数
MPVPlayer::MPVPlayer(int iCid, int iSessionID, const char* localIP, int rtpPort, int pt, long long callee, int disableHardDecode)
        : m_cid(iCid), 
        sessionId(iSessionID), 
        local_rtp_port(rtpPort), 
        payload_type(pt),
        peerUser(callee),
        is_running(false), 
        is_playing(false),
        total_packets_received(0), 
        total_packets_processed(0),
        m_Xpos(100),
        m_Ypos(100),
        m_width(1080),
        m_height(720),
        m_isfullscreen(false),
        mpv(nullptr)
{
    m_enableHardwareDecode = disableHardDecode == 0 ? true : false;
    cmd_map.clear();
    memset(str_local_ip,0,sizeof(str_local_ip));
    strncpy(str_local_ip,localIP,sizeof(str_local_ip) - 1);
    
    strFileName = std::to_string(m_cid) + "_" + std::to_string(local_rtp_port) + ".sdp";

    // 创建RTP推流器
    streamer = new RTPStreamer(peerUser);
}

void MPVPlayer::Init()
{    
    // 创建 mpv 实例
    mpv = mpv_create();
    if (!mpv) {
        throw std::runtime_error("无法创建 mpv 实例");
    }

    snprintf(cmd_cid, sizeof(cmd_cid), "script-message ptz-event-cid cid=%d", m_cid);
    snprintf(cmd_session_id, sizeof(cmd_session_id), "script-message ptz-event-session-id sessionid=%d", sessionId);
    MSP_LOG_INFO << "========== 启动实例 cid(" << m_cid << ") sessionId(" << sessionId << ") logLevel(" << logLevel << ")==========";
        
    // ========== 启用无边框模式（隐藏标题栏和自带按钮） ==========
    set_mpv_option(mpv, "no-border", "yes");        // 隐藏系统标题栏和边框
    set_mpv_option(mpv, "border", "no");            // 确保无边框生效    
    set_mpv_option(mpv, "window-dragging", "no");   // 禁止鼠标拖拽移动窗口
    set_mpv_option(mpv, "focus-on-open", "yes");
    set_mpv_option(mpv, "input-default-bindings", "yes");
    set_mpv_option(mpv, "input-vo-keyboard", "yes");

    
    std::string geometry_str_with_pos = std::to_string(m_width) + "x" + std::to_string(m_height) 
    + "+" + std::to_string(m_Xpos) + "+" + std::to_string(m_Ypos);
    MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] 初始化播放窗口位置 及 大小: " << geometry_str_with_pos;
    mpv_set_property_string(mpv, "geometry", geometry_str_with_pos.c_str()); // 设置初始窗口大小（避免窗口管理器自动最大化）
    
    // // 在 mpv_initialize() 之前设置
    // int fullscreen = 0;
    // mpv_set_property(mpv, "fullscreen", MPV_FORMAT_FLAG, &fullscreen);

    // int maximized = 0;
    // mpv_set_property(mpv, "window-maximized", MPV_FORMAT_FLAG, &maximized);
    
    // ========== 硬件解码配置（关键优化） ==========
    if (m_enableHardwareDecode) {
        set_mpv_option(mpv, "hwdec", "auto");           // 默认启用硬件解码
        set_mpv_option(mpv, "hwdec-codecs", "all");     // 所有编码格式都使用硬解
        set_mpv_option(mpv, "vo", "gpu");               // 使用GPU视频输出
        set_mpv_option(mpv, "gpu-api", "opengl");
        set_mpv_option(mpv, "gpu-context", "x11");
    } else {
        set_mpv_option(mpv, "hwdec", "no");           // 默认禁用硬件解码
        set_mpv_option(mpv, "vo", "x11");             // 视频输出后端
    }
    
    // ========== GPU 零拷贝加速渲染（关键优化） ==========
    // set_mpv_option(mpv, "gpu-context", "x11egl");        // 使用EGL上下文（零拷贝关键）
    // set_mpv_option(mpv, "gpu-hwdec-interop", "vaapi-egl"); // VAAPI-EGL互操作（零拷贝）
    
    // ========== RTP 流与 Demuxer 配置 ==========
    // ARM2K/4K时延问题: RTP 重排队列 H.264 从默认 500 包压到 16 包；H.265 维持 500，
    // 因其 2K/4K 的 I 帧可达约 400 包，队列过小会丢包。
    int reorder_queue_size = (payload_type == 102) ? 16 : 500;
    std::string lavf_o = "protocol_whitelist=\"file,crypto,rtp,udp\",reorder_queue_size="
                       + std::to_string(reorder_queue_size);
    MSP_LOG_WARNING << "[MPV_CFG] demuxer-lavf-o = " << lavf_o;
    set_mpv_option(mpv, "demuxer-lavf-o", lavf_o.c_str());
    set_mpv_option(mpv, "demuxer", "lavf");  // 使用libavformat
    set_mpv_option(mpv, "demuxer-lavf-format", "sdp");  // 明确指定SDP格式
    set_mpv_option(mpv, "demuxer-lavf-probesize", "2048"); // 改为 2KB，原 32B 太小
    set_mpv_option(mpv, "demuxer-lavf-analyzeduration", "10M");
    set_mpv_option(mpv, "demuxer-lavf-probescore", "100"); // 允许 demuxer 在流中寻找关键帧信息
    set_mpv_option(mpv, "rtsp-transport", "udp");
    
    // 缓存和网络优化
    set_mpv_option(mpv, "cache", "yes");
    // ARM2K/4K时延问题: 两项都是 demuxer 预读上限而非目标值。预读上限太高时，
    // 起播阶段的堆积会一直保留，固化为常量时延。
    // H.264取0.5(实测端到端 0.84s); H.265 取 2, 小于 2 会断崖式丢包花屏
    if (payload_type == 102) {
        set_mpv_option(mpv, "cache-secs", "0.5");
        set_mpv_option(mpv, "demuxer-readahead-secs", "0.5");
    } else {
        set_mpv_option(mpv, "cache-secs", "2");
        set_mpv_option(mpv, "demuxer-readahead-secs", "2");
    }
    set_mpv_option(mpv, "demuxer-max-bytes", "50M");
    set_mpv_option(mpv, "network-timeout", "5");
    // ARM2K/4K时延问题: 断流时 mpv 会回填缓存到 1.0s 才恢复, 而回填量不会排空,
    // 每丢一次包时延就永久涨约 0.9s。仅H.264, H.265保持默认。
    if (payload_type == 102) {
        set_mpv_option(mpv, "cache-pause", "no");
        set_mpv_option(mpv, "cache-pause-initial", "no");
    }
    
    // 性能优化
    set_mpv_option(mpv, "vd-lavc-fast", "yes");
    set_mpv_option(mpv, "vd-lavc-skiploopfilter", "all");
    
    // 其他优化
    // ARM2K/4K时延问题: display-resample 为对齐 vsync 会微调播放速度（实测 0.990），
    // 缓存持续上涨导致时延上涨。H.264 改用 display-vdrop，不靠变速凑 vsync；
    // H.265因花屏问题保持旧版配置。
    if (payload_type == 102) {
        set_mpv_option(mpv, "video-sync", "display-vdrop");
        set_mpv_option(mpv, "video-sync-max-video-change", "0");
        set_mpv_option(mpv, "interpolation", "no");
    } else {
        set_mpv_option(mpv, "video-sync", "display-resample");
        set_mpv_option(mpv, "interpolation", "yes");
        set_mpv_option(mpv, "tscale", "oversample");
    }

    // 截图设置
    set_mpv_option(mpv, "screenshot-format", "jpg");
    set_mpv_option(mpv, "screenshot-jpeg-quality", "95"); // 高质量

    if (logLevel == debug) {
        // 设置日志级别以便调试
        set_mpv_option(mpv, "msg-level", "all=info,lua=trace");
        
        // 设置日志文件
        std::string ptz_log_file_name = "log/mpv_ptz_" + std::to_string(m_cid) +".log";
        set_mpv_option(mpv, "log-file", ptz_log_file_name.c_str());
    }

    initOSC(mpv);

    // 初始化 mpv
    MSP_LOG_INFO << "[实例] MPV播放器实例创建成功，cid=" << m_cid;
    // 初始化 mpv
    if (mpv_initialize(mpv) < 0) {
        mpv_destroy(mpv);
        throw std::runtime_error("mpv 初始化失败");
    }
    
    loadOSC(mpv, "./ptz_osc.lua");
    
    // 初始化统计信息
    start_time = std::chrono::steady_clock::now();
    last_stat_time = start_time;
    
    MSP_LOG_INFO << "MPVPlayer 初始化成功 (MPV 版本: 0.33.1)";
    
    // 打印 MPV 版本信息
    const char* mpv_version = mpv_get_property_string(mpv, "mpv-version");
    if (mpv_version) {
        MSP_LOG_INFO << "实际 MPV 版本: " << std::string(mpv_version);
        mpv_free((void*)mpv_version);
    }
    
    const char *cmd_set_binding[] = {"keybind", "ESC", "set fullscreen no", NULL};
    mpv_command(mpv, cmd_set_binding);
    show_player_info(mpv);
}

// MPVPlayer 析构函数
MPVPlayer::~MPVPlayer() {
    stop();
    
    if (mpv) {
        mpv_terminate_destroy(mpv);
    }

    if (streamer) {
        delete streamer;
        streamer = NULL;
    }
    
    // 删除文件
    if (std::remove(strFileName.c_str()) == 0) {
        MSP_LOG_INFO << "文件删除成功: " << strFileName;
    } else {
        MSP_LOG_ERROR << "删除文件失败: " << strFileName << ". 原因: " << strerror(errno) << ". ";
    }
}

// 设置mpv选项的辅助函数
void MPVPlayer::set_mpv_option(mpv_handle *mpv, const char *name, const char *value) {
    int ret = mpv_set_option_string(mpv, name, value); // mpv_set_option_string 在 mpv_initialize() 之前调用; mpv_set_property_string 在 mpv_initialize() 之后调用
    if (ret < 0) {
        MSP_LOG_ERROR << "设置选项 " << name << " 失败，错误码: " << ret << "，err reason: " << mpv_error_string(ret);
    } else {
        MSP_LOG_ERROR << "设置选项: " << name << " = " << value << ", success.";
    }
}

// 使用 mpv_command_string 设置选项 - 优化版本
int MPVPlayer::set_option_string(mpv_handle *mpv, const char *name, const char *value)
{
    char command[512];
    
    // 处理空值（布尔选项）
    if (value[0] == '\0') {
        snprintf(command, sizeof(command), "set %s", name);
    } else {
        // 转义特殊字符
        char escaped_value[256];
        int j = 0;
        for (int i = 0; value[i] != '\0' && j < sizeof(escaped_value) - 1; i++) {
            if (value[i] == '"' || value[i] == '\\') {
                escaped_value[j++] = '\\';
            }
            escaped_value[j++] = value[i];
        }
        escaped_value[j] = '\0';
        
        snprintf(command, sizeof(command), "set %s \"%s\"", name, escaped_value);
    }
    
    MSP_LOG_INFO << "mpv 设置选项: " << command;
    int ret = mpv_command_string(mpv, command);
    if (ret < 0) {
        MSP_LOG_ERROR << "设置选项失败: " << command << ", 错误码: " << ret << ", 原因: " << mpv_error_string(ret);
    }
    return ret;
}

// 显示播放器信息
void MPVPlayer::show_player_info(mpv_handle *mpv)
{
    printf("\n=== 播放器信息 ===\n");
    
    // 视频信息
    long long width = get_property_int64(mpv, "width", 0);
    long long height = get_property_int64(mpv, "height", 0);
    printf("视频分辨率: %lldx%lld\n", width, height);
    
    // 编解码器信息
    char *codec = mpv_get_property_string(mpv, "video-codec");
    if (codec) {
        printf("视频编解码器: %s\n", codec);
        mpv_free(codec);
    }
    
    // 硬件解码状态
    char *hwdec = mpv_get_property_string(mpv, "hwdec-current");
    if (hwdec) {
        printf("当前解码器: %s\n", hwdec);
        mpv_free(hwdec);
    }
    
    // 帧率
    char *fps = mpv_get_property_string(mpv, "container-fps");
    if (fps) {
        printf("容器帧率: %s\n", fps);
        mpv_free(fps);
    }
    
    // 播放状态
    long long paused = get_property_int64(mpv, "pause", 0);
    printf("播放状态: %s\n", paused ? "暂停" : "播放中");
}  

void MPVPlayer::initOSC(mpv_handle *mpv) {
    set_mpv_option(mpv, "osc", "yes");

    // 配置 OSC 样式
    // "osc-layout=bottombar,"
    // "osc-seekbarstyle=bar,"
    char* opts = 
        "osc-layout=potplayer, \
        osc-seekbarstyle=bar, \
        osc-deadzone=30, \
        osc-scale=1.0, \
        hidetimeout=500, \
        fadeduration=200";             // 鼠标离开后 500ms 自动隐藏; 淡入淡出动画时长 200ms
    set_mpv_option(mpv, "script-opts", opts);
}

void MPVPlayer::loadOSC(mpv_handle *mpv, const char *script_path) {
    char absolute_path[256];

    // 初始化后加载自定义脚本
    if (realpath(script_path, absolute_path)) {
        printf("加载自定义脚本: %s\n", absolute_path);
        
        // 方法1: 使用 load-script 命令
        const char *load_cmd[] = {"load-script", absolute_path, NULL};
        int ret = mpv_command(mpv, load_cmd);
        if (ret < 0) {
            printf("加载脚本失败: %s\n", mpv_error_string(ret));
        } else {
            printf("脚本加载成功\n");
        }
        
        // 方法2: 也可以使用脚本选项（注释掉，用方法1更直接）
        // mpv_set_option_string(mpv, "scripts", absolute_path);
    } else {
        printf("警告: 找不到 ptz_osc.lua 脚本，只使用内置 OSC\n");
    }
}

void MPVPlayer::feedPacket(uint8_t* data, size_t size) {
    if (!is_playing) {
        MSP_LOG_ERROR << "播放器未运行，丢弃数据包";
        return;
    }
    uint8_t* data_copy = new uint8_t[size];
    memcpy(data_copy, data, size);

    uint8_t tmpOne = data_copy[2];
    data_copy[2] = data_copy[3];
    data_copy[3] = tmpOne;

    tmpOne = data_copy[4];
    data_copy[4] = data_copy[7];
    data_copy[7] = tmpOne;
    tmpOne = data_copy[5];
    data_copy[5] = data_copy[6];
    data_copy[6] = tmpOne;

    tmpOne = data_copy[8];
    data_copy[8] = data_copy[11];
    data_copy[11] = tmpOne;
    tmpOne = data_copy[9];
    data_copy[9] = data_copy[10];
    data_copy[10] = tmpOne;

    // ARM2K/4K时延问题: 按 SPS 步长重写 RTP 时间戳（算法见文件头），仅 H.264。
    // 注意 cur_ts 必须先读出，再写回。
    uint32_t cur_ts = ((uint32_t)data_copy[4] << 24) | ((uint32_t)data_copy[5] << 16)
                    | ((uint32_t)data_copy[6] << 8)  |  data_copy[7];
    if (!m_tsInit) {
        m_tsInit = true;
        m_lastTs = cur_ts;
        m_fixTs  = cur_ts;
    } else if (cur_ts != m_lastTs) {
        m_fixTs += m_tsStep.load();
        m_lastTs  = cur_ts;
    }
    if (payload_type == 102) {
        data_copy[4] = (m_fixTs >> 24) & 0xFF;
        data_copy[5] = (m_fixTs >> 16) & 0xFF;
        data_copy[6] = (m_fixTs >>  8) & 0xFF;
        data_copy[7] =  m_fixTs        & 0xFF;
    }

    // SPS packets are rare, so check every packet: one AND and two compares.
    if (size > 12 && payload_type == 102) {
        uint8_t nal_type = data_copy[12] & 0x1F;
        if (nal_type == 7 || nal_type == 24) {
            uint32_t step = h264sps::SniffH264Sps(data_copy + 12, size - 12);
            if (step && step != m_tsStep.load()) {
                m_tsStep.store(step);
            }
            MSP_LOG_INFO << "[TS][" << peerUser << "] sps_step=" << step
                << " fps=" << ((double)kRtpClockRate / (double)step) << " fix_ts=" << m_fixTs;
        }
    }

    RTPPacket *packet = new RTPPacket(data_copy, size, true);
    
    bool bRet = streamer->pushPacket(packet);
    if (!bRet) {
        MSP_LOG_ERROR << "数据包发送失败";
    }
}

// 处理属性变化
void MPVPlayer::handlePropertyChange(mpv_event_property* prop) {
    std::lock_guard<std::mutex> lock(stats_mutex);
    
    if (strcmp(prop->name, "vo-stats") == 0 && prop->format == MPV_FORMAT_NODE) {
        mpv_node* node = (mpv_node*)prop->data;
        parseVOStats(node);
    }
    else if (strcmp(prop->name, "estimated-vf-fps") == 0 && prop->format == MPV_FORMAT_DOUBLE) {
        current_stats.fps = *(double*)prop->data;
    }
    else if (strcmp(prop->name, "width") == 0 && prop->format == MPV_FORMAT_INT64) {
        current_stats.width = *(int64_t*)prop->data;
    }
    else if (strcmp(prop->name, "height") == 0 && prop->format == MPV_FORMAT_INT64) {
        current_stats.height = *(int64_t*)prop->data;
    }
    else if (strcmp(prop->name, "dropped-frames") == 0 && prop->format == MPV_FORMAT_INT64) {
        current_stats.dropped_frames = *(int64_t*)prop->data;
    }
    else if (strcmp(prop->name, "video-params") == 0 && prop->format == MPV_FORMAT_NODE) {
        mpv_node* node = (mpv_node*)prop->data;
        parseVideoParams(node);
    }
}

// 解析 VO 统计信息
void MPVPlayer::parseVOStats(mpv_node* node) {
    if (node->format != MPV_FORMAT_NODE_MAP) return;
    
    for (int i = 0; i < node->u.list->num; i++) {
        const char* key = node->u.list->keys[i];
        mpv_node* value = &node->u.list->values[i];
        
        if (strcmp(key, "bitrate") == 0 && value->format == MPV_FORMAT_DOUBLE) {
            current_stats.bitrate = value->u.double_ / 1000.0;
        }
        else if (strcmp(key, "avg-frame-duration") == 0 && value->format == MPV_FORMAT_DOUBLE) {
            if (value->u.double_ > 0) {
                current_stats.fps = 1.0 / value->u.double_;
            }
        }
        else if (strcmp(key, "dropped-frames") == 0 && value->format == MPV_FORMAT_INT64) {
            current_stats.dropped_frames = value->u.int64;
        }
    }
}

// 解析视频参数
void MPVPlayer::parseVideoParams(mpv_node* node) {
    if (node->format != MPV_FORMAT_NODE_MAP) return;
    
    for (int i = 0; i < node->u.list->num; i++) {
        const char* key = node->u.list->keys[i];
        mpv_node* value = &node->u.list->values[i];
        
        if (strcmp(key, "codec") == 0 && value->format == MPV_FORMAT_STRING) {
            current_stats.codec = value->u.string;
        }
        else if (strcmp(key, "w") == 0 && value->format == MPV_FORMAT_INT64) {
            current_stats.width = value->u.int64;
        }
        else if (strcmp(key, "h") == 0 && value->format == MPV_FORMAT_INT64) {
            current_stats.height = value->u.int64;
        }
    }
}

// 解析解码器信息
void MPVPlayer::parseDecoderInfo(const char* log_msg) {
    const char* codec_start = strstr(log_msg, "VD:");
    if (codec_start) {
        std::lock_guard<std::mutex> lock(stats_mutex);
        current_stats.codec = std::string(codec_start + 4);
    }
}

// 更新视频参数
void MPVPlayer::updateVideoParams() {
    int64_t width, height;
    double fps;
    
    if (mpv_get_property(mpv, "width", MPV_FORMAT_INT64, &width) >= 0 &&
        mpv_get_property(mpv, "height", MPV_FORMAT_INT64, &height) >= 0) {
        std::lock_guard<std::mutex> lock(stats_mutex);
        current_stats.width = width;
        current_stats.height = height;
    }
    
    if (mpv_get_property(mpv, "estimated-vf-fps", MPV_FORMAT_DOUBLE, &fps) >= 0) {
        std::lock_guard<std::mutex> lock(stats_mutex);
        current_stats.fps = fps;
    }
}

// 观察属性变化
void MPVPlayer::observeProperties() {
    mpv_observe_property(mpv, 0, "vo-stats", MPV_FORMAT_NODE);
    mpv_observe_property(mpv, 0, "estimated-vf-fps", MPV_FORMAT_DOUBLE);
    mpv_observe_property(mpv, 0, "width", MPV_FORMAT_INT64);
    mpv_observe_property(mpv, 0, "height", MPV_FORMAT_INT64);
    mpv_observe_property(mpv, 0, "dropped-frames", MPV_FORMAT_INT64);
    mpv_observe_property(mpv, 0, "video-params", MPV_FORMAT_NODE);
}

// 统计信息更新线程
void MPVPlayer::stats_update_loop() {
    MSP_LOG_INFO << "mpv is running, thread handle stats_update_loop cycle."; 
    int64_t vo_drop;
    double cache_duration;
    int64_t video_bitrate;
    double est_fps;

    int64_t drop_count = 0;
    int64_t delta_drop = 0;
    int64_t last_drop = 0;

    int64_t mistimed = 0;
    int64_t last_mistimed = 0;
    int64_t delta_mistimed = 0;
    while (is_running) {
        std::this_thread::sleep_for(std::chrono::milliseconds(3000));

        // 获取丢帧统计
        drop_count = get_int_property(mpv, "drop-frame-count");
        vo_drop = get_int_property(mpv, "vo-drop-frame-count");

        // 
        mistimed = get_int_property(mpv, "mistimed-frame-count");
        delta_mistimed = mistimed - last_mistimed;
        last_mistimed = mistimed;
        
        // 获取缓存时长
        cache_duration = get_double_property(mpv, "demuxer-cache-duration");
        
        // 获取码率
        video_bitrate = get_int_property(mpv, "video-bitrate");
        
        // 获取估算帧率
        est_fps = get_double_property(mpv, "estimated-vf-fps");
        
        // 计算增量丢帧
        delta_drop = drop_count - last_drop;
        last_drop = drop_count;
        
        MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] 解码器丢帧总数: " << drop_count << " (+" << delta_drop << ") 视频输出丢帧: " 
        << vo_drop << ", 时序错误帧数: " << mistimed << " (+" << delta_mistimed << ") ,缓存时长: " << cache_duration << "s, 码率: " << video_bitrate / 1000 
        << "kbps, 估算帧率: " << est_fps << "fps";

        
        // 阈值告警：连续丢帧过多
        if (delta_drop > 10) {
            MSP_LOG_WARNING << "[" << __FUNCTION__ << "][" << peerUser << "] WARNING: Excessive frame drops detected!";
        }
        
        // 缓存告警
        if (cache_duration > 5.0) {
            MSP_LOG_WARNING << "[" << __FUNCTION__ << "][" << peerUser << "] WARNING: Cache buildup to " << cache_duration << "s, possible network issue";
        }
    }
}

// 加载rtp流，sdp文件
void MPVPlayer::read_sdp() { 
    // 使用绝对路径
    char absolute_path[256];
    realpath(strFileName.c_str(), absolute_path);
    // 使用rtp协议，通过.sdp文件获取rtp数据，接收、解析、解码、零拷贝渲染
    const char* cmd[] = {
        "loadfile",
        absolute_path,
        NULL
    };
    
    MSP_LOG_INFO << "开始加载 rtp 流, sdp文件: " << absolute_path;
    mpv_command(mpv, cmd);    
}

// 播放线程函数
void MPVPlayer::playback_loop() { 
    // 同一线程内调用mpv接口
    Init();

    read_sdp();
    
    handle_mpv_events();
}

// 公共方法实现
int MPVPlayer::start() {
    if (is_running) {
        MSP_LOG_INFO << "播放器已在运行中";
        return 0;
    }
    
    // 初始化RTP推流器
    if (!streamer->init(std::string(str_local_ip), (uint16_t)local_rtp_port)) {
        MSP_LOG_ERROR << "Failed to initialize streamer, IP: " << str_local_ip << ", Port: " << local_rtp_port << ".";
        return -1;
    }
    
    // 启动RTP推流器
    if (streamer) {
        streamer->start();
    }

    // 构建业务的sdp内容
    char strSDP[256] = {};
    snprintf(strSDP, 255, "v=0\n\
o=- 0 0 IN IP4 %s\n\ 
s=RTP %s Stream\n\
c=IN IP4 %s\n\
m=video %d RTP/AVP %d\n\
a=rtpmap:%d %s/%u\n\
a=fmtp:%d packetization-mode=1\n", str_local_ip, payload_type == 102 ? Data_Dec_Format[0]: Data_Dec_Format[1], 
                                 str_local_ip, local_rtp_port, payload_type, payload_type,
                                 payload_type == 102 ? Data_Dec_Format[0]: Data_Dec_Format[1],
                                 (unsigned)kRtpClockRate, payload_type);
    
    // 创建并写入文件
    std::ofstream outfile(strFileName);
    if (outfile.is_open()) {
        outfile << std::string(strSDP);
        outfile.close();
        MSP_LOG_INFO << "sdp文件(" << strFileName << ")写入成功, 内容: " << strSDP;
    } else {
        MSP_LOG_ERROR << "无法打开sdp文件: " << strFileName;
        return -2;
    }
    
    // ARM2K/4K时延问题: 起流时重置时间戳状态，避免继承上一次的残留值。
    m_tsInit = false;
    m_lastTs = 0;
    m_fixTs  = 0;
    m_tsStep.store(3600);

    is_running = true;
    is_playing = true;
    
    playback_thread = std::thread(&MPVPlayer::playback_loop, this);
    if (logLevel == debug) {
        stats_thread = std::thread(&MPVPlayer::stats_update_loop, this);
    }
    
    MSP_LOG_INFO << "播放器已启动";
    return 0;
}

void MPVPlayer::stop() {
    if (is_running) {
        is_running = false;
        is_playing = false;
        
        queue_cv.notify_all();
        
        if (playback_thread.joinable()) {
            playback_thread.join();
        }
        
        if (stats_thread.joinable()) {
            stats_thread.join();
        }

        streamer->stop();
        
        MSP_LOG_INFO << "播放器已停止";
    }
}

VideoStats MPVPlayer::getVideoStats() {
    std::lock_guard<std::mutex> lock(stats_mutex);
    
    double current_fps = 0;
    if (mpv_get_property(mpv, "estimated-vf-fps", MPV_FORMAT_DOUBLE, &current_fps) >= 0) {
        current_stats.fps = current_fps;
    }
    
    int64_t dropped = 0;
    if (mpv_get_property(mpv, "dropped-frames", MPV_FORMAT_INT64, &dropped) >= 0) {
        current_stats.dropped_frames = dropped;
    }
    
    return current_stats;
}

void MPVPlayer::printStats() {
    VideoStats stats = getVideoStats();
    
    MSP_LOG_INFO << "\n=== 视频流统计信息 ===";
    MSP_LOG_INFO << "码率: " << stats.bitrate << " kbps";
    MSP_LOG_INFO << "丢包率: " << stats.packet_loss_rate << "%";
    MSP_LOG_INFO << "帧率: " << stats.fps << " fps";
    MSP_LOG_INFO << "分辨率: " << stats.width << " x " << stats.height;
    MSP_LOG_INFO << "编码格式: " << stats.codec;
    MSP_LOG_INFO << "丢帧数: " << stats.dropped_frames;
    MSP_LOG_INFO << "接收包数: " << total_packets_received;
    MSP_LOG_INFO << "处理包数: " << total_packets_processed;
    MSP_LOG_INFO << "=====================\n";
}

double MPVPlayer::getPacketLossRate() {
    std::lock_guard<std::mutex> lock(stats_mutex);
    return current_stats.packet_loss_rate;
}

double MPVPlayer::getBitrate() {
    std::lock_guard<std::mutex> lock(stats_mutex);
    return current_stats.bitrate;
}

double MPVPlayer::getFPS() {
    std::lock_guard<std::mutex> lock(stats_mutex);
    return current_stats.fps;
}

std::pair<int, int> MPVPlayer::getResolution() {
    std::lock_guard<std::mutex> lock(stats_mutex);
    return {current_stats.width, current_stats.height};
}

bool MPVPlayer::isPlaying() const {
    return is_playing;
}

void MPVPlayer::pause(bool pause) {
    if (!mpv) return;
    mpv_set_property_async(mpv, 0, "pause", MPV_FORMAT_FLAG, &pause);
}

void MPVPlayer::setSpeed(double speed) {
    if (!mpv) return;
    mpv_set_property_async(mpv, 0, "speed", MPV_FORMAT_DOUBLE, &speed);
}

// 获取全屏状态（推荐方式）
bool MPVPlayer::is_fullscreen() {
    int64_t fullscreen = 0;
    int error = mpv_get_property(mpv, "fullscreen", MPV_FORMAT_INT64, &fullscreen);
    if (error < 0) {
        MSP_LOG_ERROR << "Failed to get fullscreen property: " << mpv_error_string(error);
        return false;  // 返回错误码
    }
    MSP_LOG_INFO << "get fullscreen status: " << fullscreen;
    return fullscreen == 0 ? false : true;  // 1 = 全屏，0 = 窗口
}

// 将 mpv_node 转换为 Json::Value
void MPVPlayer::mpvNodeToJsonValue(mpv_node* node, Json::Value& json_value) {
    if (!node) {
        json_value = Json::nullValue;
        return;
    }
    
    switch (node->format) {
        case MPV_FORMAT_NONE:
            json_value = Json::nullValue;
            break;
            
        case MPV_FORMAT_STRING:
            json_value = node->u.string ? node->u.string : "";
            break;
            
        case MPV_FORMAT_FLAG:
            json_value = node->u.flag ? true : false;
            break;
            
        case MPV_FORMAT_INT64:
            json_value = (Json::Int64)node->u.int64;
            break;
            
        case MPV_FORMAT_DOUBLE:
            json_value = node->u.double_;
            break;
            
        case MPV_FORMAT_NODE_ARRAY: {
            json_value = Json::arrayValue;
            mpv_node_list* list = node->u.list;
            for (int i = 0; i < list->num; i++) {
                Json::Value item;
                mpvNodeToJsonValue(&list->values[i], item);
                json_value.append(item);
            }
            break;
        }
            
        case MPV_FORMAT_NODE_MAP: {
            json_value = Json::objectValue;
            mpv_node_list* list = node->u.list;
            for (int i = 0; i < list->num; i++) {
                Json::Value value;
                mpvNodeToJsonValue(&list->values[i], value);
                json_value[list->keys[i]] = value;
            }
            break;
        }
            
        case MPV_FORMAT_BYTE_ARRAY:
            json_value = "[byte array]";
            break;
            
        default:
            json_value = "[unknown]";
            break;
    }
}

// 构建属性变化事件的 JSON
void MPVPlayer::buildPropertyChangeJson(Json::Value& json, mpv_event_property* prop) {
    json["cid"] = m_cid;
    json["type"] = "property_change";
    json["name"] = prop->name ? prop->name : "";
    json["format"] = prop->format;
    
    Json::Value value;
    mpvNodeToJsonValue((mpv_node*)prop->data, value);
    json["value"] = value;
}

// 构建日志消息的 JSON
void MPVPlayer::buildLogMessageJson(Json::Value& json, mpv_event_log_message* msg) {
    json["cid"] = m_cid;
    json["type"] = "log_message";
    json["prefix"] = msg->prefix ? msg->prefix : "";
    json["level"] = msg->log_level;
    json["text"] = msg->text ? msg->text : "";
}

// 构建结束文件事件的 JSON
void MPVPlayer::buildEndFileJson(Json::Value& json, mpv_event_end_file* end) {
    json["cid"] = m_cid;
    json["reason"] = end->reason;
    json["error"] = end->error;
    
    // 添加错误描述
    switch (end->reason) {
        case MPV_END_FILE_REASON_EOF:
            json["reason_str"] = "EOF";
            break;
        case MPV_END_FILE_REASON_STOP:
            json["reason_str"] = "STOP";
            break;
        case MPV_END_FILE_REASON_QUIT:
            json["reason_str"] = "QUIT";
            break;
        case MPV_END_FILE_REASON_ERROR:
            json["reason_str"] = "ERROR";
            json["error_str"] = mpv_error_string(end->error);
            break;
        case MPV_END_FILE_REASON_REDIRECT:
            json["reason_str"] = "REDIRECT";
            break;
        default:
            json["reason_str"] = "UNKNOWN";
            break;
    }
}

// 构建命令回复的 JSON
void MPVPlayer::buildCommandReplyJson(Json::Value& json, mpv_event_command* cmd) {
    Json::Value result;
    json["cid"] = m_cid;
    mpvNodeToJsonValue(&(cmd->result), result);
    json["result"] = result;
}

// 构建客户端消息的 JSON
void MPVPlayer::buildClientMessageJson(Json::Value& json, mpv_event_client_message* msg) {
    for (int i = 0; i < msg->num_args; i++) {
        // 解析键值对
        std::string key, value;
        if (parseKeyValue(msg->args[i] ? msg->args[i] : "", key, value)) {
            // 自动类型转换并添加到JSON
            json[key] = convertToJsonValue(value);
        }        
    }
}

// 构建视频统计信息的 JSON
void MPVPlayer::buildVideoStatsJson(Json::Value& json) {
    std::lock_guard<std::mutex> lock(stats_mutex);
    
    json["bitrate"] = current_stats.bitrate;
    json["packet_loss_rate"] = current_stats.packet_loss_rate;
    json["fps"] = current_stats.fps;
    json["width"] = current_stats.width;
    json["height"] = current_stats.height;
    json["codec"] = current_stats.codec;
    json["dropped_frames"] = current_stats.dropped_frames;
    json["packets_received"] = (Json::UInt64)total_packets_received;
    json["packets_processed"] = (Json::UInt64)total_packets_processed;
}

// 获取事件名称
std::string MPVPlayer::getEventName(int event_id) {
    switch (event_id) {
        case MPV_EVENT_NONE: return "NONE";
        case MPV_EVENT_SHUTDOWN: return "SHUTDOWN";
        case MPV_EVENT_LOG_MESSAGE: return "LOG_MESSAGE";
        case MPV_EVENT_GET_PROPERTY_REPLY: return "GET_PROPERTY_REPLY";
        case MPV_EVENT_SET_PROPERTY_REPLY: return "SET_PROPERTY_REPLY";
        case MPV_EVENT_COMMAND_REPLY: return "COMMAND_REPLY";
        case MPV_EVENT_START_FILE: return "START_FILE";
        case MPV_EVENT_END_FILE: return "END_FILE";
        case MPV_EVENT_FILE_LOADED: return "FILE_LOADED";
        case MPV_EVENT_TRACKS_CHANGED: return "TRACKS_CHANGED";
        case MPV_EVENT_TRACK_SWITCHED: return "TRACK_SWITCHED";
        case MPV_EVENT_IDLE: return "IDLE";
        case MPV_EVENT_PAUSE: return "PAUSE";
        case MPV_EVENT_UNPAUSE: return "UNPAUSE";
        case MPV_EVENT_TICK: return "TICK";
        case MPV_EVENT_SCRIPT_INPUT_DISPATCH: return "SCRIPT_INPUT_DISPATCH";
        case MPV_EVENT_CLIENT_MESSAGE: return "CLIENT_MESSAGE";
        case MPV_EVENT_VIDEO_RECONFIG: return "VIDEO_RECONFIG";
        case MPV_EVENT_AUDIO_RECONFIG: return "AUDIO_RECONFIG";
        case MPV_EVENT_METADATA_UPDATE: return "METADATA_UPDATE";
        case MPV_EVENT_SEEK: return "SEEK";
        case MPV_EVENT_PLAYBACK_RESTART: return "PLAYBACK_RESTART";
        case MPV_EVENT_PROPERTY_CHANGE: return "PROPERTY_CHANGE";
        case MPV_EVENT_CHAPTER_CHANGE: return "CHAPTER_CHANGE";
        case MPV_EVENT_QUEUE_OVERFLOW: return "QUEUE_OVERFLOW";
        default: return "UNKNOWN";
    }
}

// 创建完整的事件 JSON 对象（在堆上分配）
Json::Value* MPVPlayer::createEventJson(mpv_event* event) {
    Json::Value* root = new Json::Value(Json::objectValue);
    
    (*root)["event_id"] = event->event_id;
    (*root)["event_name"] = getEventName(event->event_id);
    (*root)["timestamp"] = (Json::Int64)std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::system_clock::now().time_since_epoch()
    ).count();
    
    // 根据事件类型添加特定数据
    Json::Value data;
    switch (event->event_id) {
        case MPV_EVENT_LOG_MESSAGE: {
            mpv_event_log_message* msg = (mpv_event_log_message*)event->data;
            buildLogMessageJson(data, msg);
            break;
        }
        
        case MPV_EVENT_PROPERTY_CHANGE: {
            mpv_event_property* prop = (mpv_event_property*)event->data;
            buildPropertyChangeJson(data, prop);
            break;
        }
        
        case MPV_EVENT_END_FILE: {
            mpv_event_end_file* end = (mpv_event_end_file*)event->data;
            buildEndFileJson(data, end);
            break;
        }
        
        case MPV_EVENT_COMMAND_REPLY: {
            mpv_event_command* cmd = (mpv_event_command*)event->data;
            buildCommandReplyJson(data, cmd);
            break;
        }
        
        case MPV_EVENT_GET_PROPERTY_REPLY:
        case MPV_EVENT_SET_PROPERTY_REPLY: {
            mpv_event_property* prop = (mpv_event_property*)event->data;
            buildPropertyChangeJson(data, prop);
            break;
        }
        
        case MPV_EVENT_CLIENT_MESSAGE: {
            mpv_event_client_message* msg = (mpv_event_client_message*)event->data;
            buildClientMessageJson(data, msg);
            break;
        }
        
        case MPV_EVENT_START_FILE:
        case MPV_EVENT_FILE_LOADED:
        case MPV_EVENT_VIDEO_RECONFIG:
        case MPV_EVENT_AUDIO_RECONFIG:
        case MPV_EVENT_SEEK:
        case MPV_EVENT_PLAYBACK_RESTART:
        case MPV_EVENT_PAUSE:
        case MPV_EVENT_UNPAUSE:
        case MPV_EVENT_IDLE:
        case MPV_EVENT_TICK:
            // 这些事件没有附加数据
            break;
            
        default:
            // 其他事件不处理
            break;
    }
    data["ws_session_id"] = sessionId;
    data["peerUser"] = std::to_string(peerUser);
    (*root)["data"] = data;
    
    // 添加视频流统计信息
    Json::Value stats;
    buildVideoStatsJson(stats);
    (*root)["video_stats"] = stats;
    return root;
}

// 设置事件回调函数
void MPVPlayer::setEventCallback(MpvEventCallback callback) {
    std::lock_guard<std::mutex> lock(callback_mutex);
    event_callback = callback;
}

// 调用回调函数（现在传递 Json::Value 指针）
void MPVPlayer::invokeCallback(Json::Value* eventJson) {
    std::lock_guard<std::mutex> lock(callback_mutex);
    if (event_callback && eventJson) {
        MSP_LOG_INFO << "mpv 事件回调通知，内容：" << eventJson->toStyledString();
        event_callback(eventJson);
        // 注意：回调函数负责删除这个指针！
    } else if (eventJson) {
        // 如果没有回调函数，需要自己删除避免内存泄漏
        delete eventJson;
        MSP_LOG_ERROR << "mpv 事件处理失败，无效事件！";
    } else {
        MSP_LOG_ERROR << "mpv 事件处理失败，无可用回调函数！";
    }
}

bool MPVPlayer::call_mpv_interface(MPV_Interface_Type cmd_type, const char* value)
{
    std::lock_guard<std::mutex> lock(call_mpv_interface_mutex);
    if (cmd_map.end() != cmd_map.find(cmd_type)) {
        MSP_LOG_WARNING << "当前命令存在未被执行，命令: " << cmd_type << ", 值: " << value << ", 请稍后再试";
        return false;
    }
    MSP_LOG_INFO << "插入mpv命令: " << cmd_type << ", 值: " << value;
    cmd_map.insert(std::map<MPV_Interface_Type, std::string>::value_type(cmd_type, std::string(value)));
    return true;
}

void MPVPlayer::handle_mpv_interface()
{
    std::lock_guard<std::mutex> lock(call_mpv_interface_mutex);
    auto it = cmd_map.begin();
    while (it != cmd_map.end()) {
        MPV_Interface_Type cmd_type = it->first;
        switch (cmd_type) {
            case MPV_Interface_Type::SCREENSHOT: // 截图
            {
                std::string screenshot_path = "";
                std::string path = "./screenshot/" + std::to_string(peerUser) + "/";
                if (!it->second.empty()) {
                    screenshot_path = it->second;
                } else {
                    screenshot_path = path + std::to_string(peerUser) + "_" + std::to_string(m_cid) + "_" + GetCurTimestamp() + ".jpg";
                }
                MakeDir(path.c_str());
                const char *cmd[] = {"screenshot-to-file", screenshot_path.c_str(), NULL};
                int error = mpv_command(mpv, cmd);
                if (error < 0) {
                    MSP_LOG_ERROR << "截图失败: " << mpv_error_string(error);
                } else {
                    MSP_LOG_INFO << "截图成功, 保存为: " << screenshot_path.c_str();
                }
            }
            break;
            case MPV_Interface_Type::SET_WINDOW_POS_SIZE: // 设置播放窗口位置大小
            {
                std::vector<std::string> tokens;
                int x = 0, y = 0, w = 0, h = 0;
                tokens = getMpvCallParams(it->second);
                if (4 <= tokens.size()) {
                    x = std::stoi(tokens[0]);
                    y = std::stoi(tokens[1]);
                    w = std::stoi(tokens[2]);
                    h = std::stoi(tokens[3]);
                }
                ModifyWindowPostSize(x, y, w, h);
            }
            break;
            default:
                MSP_LOG_ERROR << "cmd_type: " << cmd_type << " not support.";
            break;
        }
        it = cmd_map.erase(it);
    }
}

// MPV 事件处理
void MPVPlayer::handle_mpv_events() {
    MSP_LOG_INFO << "mpv is running, thread handle handle_mpv_events cycle."; 
    while (is_running) {
        mpv_event* event = mpv_wait_event(mpv, 0.01);
        handle_mpv_interface();
        if (event->event_id == MPV_EVENT_NONE) {
            continue;
        } 
        // 原有的内部事件处理逻辑（保持不变）
        switch (event->event_id) {
            case MPV_EVENT_FILE_LOADED:
            {
                MSP_LOG_INFO << "视频文件加载成功, 传递业务cid_cmd: " << cmd_cid << ", 传递业务session_id_cmd: " << cmd_session_id;                
                // 传递业务cid
                mpv_command_string(mpv, cmd_cid);
                mpv_command_string(mpv, cmd_session_id);
                observeProperties();
                break;
            }    
            case MPV_EVENT_END_FILE:
            {
                MSP_LOG_INFO << "播放结束";
                mpv_event_end_file* end = (mpv_event_end_file*)event->data;
                if (end->error == MPV_ERROR_NOTHING_TO_PLAY) {
                    read_sdp();
                    continue;
                }
                break;
            }                
            case MPV_EVENT_PLAYBACK_RESTART:
            {
                MSP_LOG_INFO << "播放重新开始";
                break;
            }                
            case MPV_EVENT_VIDEO_RECONFIG:
            {
                MSP_LOG_INFO << "视频参数重配置";
                updateVideoParams();
                break;
            }                
            case MPV_EVENT_PROPERTY_CHANGE:
            {
                mpv_event_property* prop = 
                    (mpv_event_property*)event->data;
                handlePropertyChange(prop);
                break;
            }
            case MPV_EVENT_LOG_MESSAGE:
            {
                mpv_event_log_message* msg = 
                    (mpv_event_log_message*)event->data;
                if (strstr(msg->text, "VD:") != nullptr) {
                    parseDecoderInfo(msg->text);
                }
                break;
            }
            case MPV_EVENT_CLIENT_MESSAGE:
            {
                Json::Value data;
                mpv_event_client_message* msg = (mpv_event_client_message*)event->data;
                buildClientMessageJson(data, msg);
                if (data["fullscreen"].asString() == "true") {
                    std::string strCid = data["cid"].asString();
                    int iCid = atoi(strCid.c_str());
                    int64_t ifullscreen = get_int_property(mpv, "fullscreen");
                    if(m_cid == iCid){
                        if (data["fullscreen"].asString() == "false") {
                            m_isfullscreen = !m_isfullscreen;
                            MSP_LOG_INFO << "get cycle fullscreen, current is fullscreen, cid=" << strCid << ", m_isfullscreen=" << m_isfullscreen << ", ifullscreen=" << ifullscreen;
                            const char *cmd[] = {"set", "fullscreen", "no", NULL};
                            mpv_command(mpv, cmd);
                        } else {
                            m_isfullscreen = !m_isfullscreen;
                            MSP_LOG_INFO << "get cycle fullscreen, current is not fullscreen, cid=" << strCid << ", m_isfullscreen=" << m_isfullscreen << ", ifullscreen=" << ifullscreen;
                            const char *cmd[] = {"set", "fullscreen", "yes", NULL};
                            mpv_command(mpv, cmd);
                        }
                        continue;                        
                    }
                }
                break;
            }             
            default:
                break;
        }
        
        MSP_LOG_INFO << "get mpv event_id: " << event->event_id << ", event_name: " << getEventName(event->event_id);
        // 创建事件 JSON 并调用回调
        Json::Value* eventJson = createEventJson(event);
        invokeCallback(eventJson);
    }
}

void MPVPlayer::ModifyWindowPostSize(int x, int y, int w, int h)
{   
    MSP_LOG_INFO << "[" << __FUNCTION__ << "][" << peerUser << "] 设置播放窗口位置: (" << x << ", " << y << "), 及大小: " << w << " x " << h;

    if (x == 65536 && y == 65536 && w == 65536 && h == 65536) { // 窗口全屏
        int flag = 1;
        if (mpv_set_property(mpv, "fullscreen", MPV_FORMAT_FLAG, &flag) < 0) {
            MSP_LOG_ERROR << "窗口全屏失败";
        }
        return;
    }

    if (x == 65535 && y == 65535 && w == 65535 && h == 65535) { // 窗口最大化
        int maximized = 1;
        if (mpv_set_property(mpv, "window-maximized", MPV_FORMAT_FLAG, &maximized) < 0) {
            MSP_LOG_ERROR << "窗口最大化失败";
        }
        return;
    }

    if (x == 0 && y == 0 && w == 0 && h == 0) { // 窗口最小化 
        int minimized = 1;
        if (mpv_set_property(mpv, "window-minimized", MPV_FORMAT_FLAG, &minimized) < 0) {
            MSP_LOG_ERROR << "窗口最小化失败";
        }
        return;
    } 

    if (x == 65537 && y == 65537 && w == 65537 && h == 65537) { // // 显示窗口 (恢复) 去隐藏    
        int minimized = 0;
        if (mpv_set_property(mpv, "window-minimized", MPV_FORMAT_FLAG, &minimized) < 0) {
            MSP_LOG_ERROR << "恢复窗口失败";
        }
        return;
    }

    // 尝试取消全屏/最大化/最小化（如果当前是全屏模式，坐标设置会被忽略）
    int flag = 0;
    if (mpv_set_property(mpv, "fullscreen", MPV_FORMAT_FLAG, &flag) < 0) {
        MSP_LOG_ERROR << "取消窗口全屏";
    }
    if (mpv_set_property(mpv, "window-maximized", MPV_FORMAT_FLAG, &flag) < 0) {
        MSP_LOG_ERROR << "取消窗口最大化";
    }
    if (mpv_set_property(mpv, "window-minimized", MPV_FORMAT_FLAG, &flag) < 0) {
        MSP_LOG_ERROR << "取消窗口最小化";
    }
    
	// 1. 设置窗口大小位置，例如 "800x600"
    std::string geometry_str_with_pos = std::to_string(w) + "x" + std::to_string(h) + "+" + std::to_string(x) + "+" + std::to_string(y);
    mpv_set_property_string(mpv, "geometry", geometry_str_with_pos.c_str());    
}
