// mpv_player.h
#ifndef MPV_PLAYER_H
#define MPV_PLAYER_H

#include <iomanip>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <unistd.h>
#include <fcntl.h>
#include <errno.h>
#include <iostream>
#include <vector>
#include <memory>
#include <thread>
#include <atomic>
#include <queue>
#include <mutex>
#include <condition_variable>
#include <chrono>
#include <cstring>
#include <deque>
#include <client.h>
#include "json/include/json.h"

enum MPV_Interface_Type {
    SCREENSHOT = 1,
    SET_WINDOW_POS_SIZE
};

enum Render_DataType {
    DATATYPE_YUV = 0,
    DATATYPE_RTP = 1
};

enum Data_Format_Type {
    FORMAT_H264 = 0,
    FORMAT_H265 = 1
};

// 视频流统计信息结构体
struct VideoStats {
    double bitrate;           // 码率 (kbps)
    double packet_loss_rate;   // 丢包率 (%)
    double fps;                // 帧率
    int width;                 // 视频宽度
    int height;                // 视频高度
    std::string codec;         // 视频编码格式
    double duration;           // 持续时间
    int total_frames;          // 总帧数
    int dropped_frames;        // 丢帧数
    double av_playback_time;   // 平均播放时间
    
    VideoStats() : bitrate(0), packet_loss_rate(0), fps(0), 
                   width(0), height(0), duration(0), 
                   total_frames(0), dropped_frames(0),
                   av_playback_time(0) {}
};

// 数据包结构
struct RTPPacket {
    uint8_t* data;
    size_t size;
    uint64_t timestamp;  // 接收时间戳
    bool bNeedRelease;
    
    RTPPacket(uint8_t* d, size_t s, bool needRelease = false);
    ~RTPPacket();
};

// RTP推流器类
class RTPStreamer {
public:
    RTPStreamer(long long callee) : sockfd_(-1), running_(false), max_queue_size_(1000), m_sendTotalPacket(0), peerUser(callee) {
        memset(&dest_addr_, 0, sizeof(dest_addr_));
    }
    
    ~RTPStreamer() {
        stop();
        clearQueue();
        if (sockfd_ >= 0) {
            close(sockfd_);
            sockfd_ = -1;
        }
    }
    
    // 初始化UDP socket
    bool init(const std::string& ip, uint16_t port);
    
    // 设置队列最大大小
    void setMaxQueueSize(size_t max_size) {
        max_queue_size_ = max_size;
    }
    
    // 启动推流线程
    bool start();
    
    // 推送RTP包到队列
    bool pushPacket(RTPPacket* packet);
    
    // 停止推流线程
    void stop();
    
    // 清空队列
    void clearQueue();
    
    // 获取队列大小
    size_t getQueueSize() {
        std::unique_lock<std::mutex> lock(queue_mutex_);
        return packet_queue_.size();
    }
    
    // 检查是否正在运行
    bool isRunning() const { return running_; }
    
private:
    // 发送单个RTP包
    bool sendPacket(const RTPPacket* packet);
    
    // 发送循环（在独立线程中运行）
    void sendLoop();
    
private:
    long long peerUser;
    int sockfd_;
    struct sockaddr_in dest_addr_;
    std::thread send_thread_;
    std::atomic<bool> running_;
    
    // 队列相关
    std::queue<RTPPacket*> packet_queue_;
    std::mutex queue_mutex_;
    std::condition_variable queue_cv_;
    size_t max_queue_size_;
    size_t m_sendTotalPacket;
};


// 回调函数类型定义 - 直接传递 Json::Value 指针
typedef void (*MpvEventCallback)(Json::Value* eventJson);

// MPV 播放器类
class MPVPlayer {
public:
    MPVPlayer();
    MPVPlayer(int iCid, int iSessionID, const char* localIP, int rtpPort, int pt, long long callee, int disableHardDecode);
    ~MPVPlayer();

    // 公共方法
    void Init();
    int start();
    void stop();
    void feedPacket(uint8_t* data, size_t size);
    VideoStats getVideoStats();
    void printStats();
    double getPacketLossRate();
    double getBitrate();
    double getFPS();
    std::pair<int, int> getResolution();
    bool isPlaying() const;
    void pause(bool pause);
    void setSpeed(double speed);
    bool is_fullscreen();
    void initWindowPostSize(int x, int y, int w, int h) { m_Xpos = x; m_Ypos = y; m_width = w; m_height = h;};
    void ModifyWindowPostSize(int x, int y, int w, int h);
    bool call_mpv_interface(MPV_Interface_Type cmd_type, const char* value = "");

    // MPV事件处理回调函数
    void setEventCallback(MpvEventCallback callback);

private:
    mpv_handle* mpv;
    std::thread playback_thread;
    std::thread stats_thread;
    std::atomic<bool> is_running;
    std::atomic<bool> is_playing;
    std::mutex queue_mutex;
    std::condition_variable queue_cv;
    const size_t MAX_QUEUE_SIZE = 200;
    
    // 统计相关成员
    VideoStats current_stats;
    std::mutex stats_mutex;
    uint64_t total_packets_received;
    uint64_t total_packets_processed;
    std::chrono::steady_clock::time_point start_time;
    std::chrono::steady_clock::time_point last_stat_time;
    std::deque<uint64_t> packet_timestamps;
    
    // ARM2K/4K时延问题: 解析H.264 SPS帧的VUI获取真实帧率, 按统一步长重写 RTP 时间戳, 适配不同帧率的码流。
    uint32_t m_lastTs = 0;
    uint32_t m_fixTs = 0;
    std::atomic<uint32_t> m_tsStep{3600};
    bool m_tsInit = false;
    
    int m_cid;        //业务唯一标识符编号cid
    int sessionId;  //jssdk与msp建立的webscoket链接，对应的sessionid
    int local_rtp_port;     // rtp流端口
    int payload_type;          // 视频流的payload type
    char str_local_ip[256];   //local ip
    char cmd_cid[256];
    char cmd_session_id[256];
    long long peerUser;
    int m_Xpos, m_Ypos, m_width, m_height;
    bool m_isfullscreen;
    bool m_enableHardwareDecode;

    std::map<MPV_Interface_Type, std::string> cmd_map;
    
    // 创建RTP推流器
    RTPStreamer *streamer;
    std::string strFileName;

    // 回调函数处理相关成员
    MpvEventCallback event_callback;
    void* callback_userdata;
    std::mutex callback_mutex;
    std::mutex call_mpv_interface_mutex;

private:
    // 私有方法
    void set_mpv_option(mpv_handle *mpv, const char *name, const char *value);
    int set_option_string(mpv_handle *mpv, const char *name, const char *value);
    void handle_mpv_interface();
    void handle_mpv_events();
    void handlePropertyChange(mpv_event_property* prop);
    void parseVOStats(mpv_node* node);
    void parseVideoParams(mpv_node* node);
    void parseDecoderInfo(const char* log_msg);
    void updateVideoParams();
    void observeProperties();
    
    void read_sdp();
    void stats_update_loop();
    void playback_loop();

    void initOSC(mpv_handle *mpv);
    void loadOSC(mpv_handle *mpv, const char *script_path);
    void show_player_info(mpv_handle *mpv);

    // 新增私有方法 - 构建 Json::Value 对象
    Json::Value* createEventJson(mpv_event* event);
    void buildPropertyChangeJson(Json::Value& json, mpv_event_property* prop);
    void buildLogMessageJson(Json::Value& json, mpv_event_log_message* msg);
    void buildEndFileJson(Json::Value& json, mpv_event_end_file* end);
    void buildCommandReplyJson(Json::Value& json, mpv_event_command* cmd);
    void buildClientMessageJson(Json::Value& json, mpv_event_client_message* msg);
    void buildVideoStatsJson(Json::Value& json);
    void mpvNodeToJsonValue(mpv_node* node, Json::Value& json_value);
    
    std::string getEventName(int event_id);
    void invokeCallback(Json::Value* eventJson);

};

#endif // MPV_PLAYER_H