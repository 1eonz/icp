#pragma once

#ifndef WASM_MODULE_GLOBAL_H_
#define WASM_MODULE_GLOBAL_H_

#include <cstdint>
#ifdef _WIN64
#include <winsock2.h>
#include <windows.h>
#else
#include <sys/socket.h>
#include <netinet/in.h>
#include "emscripten.h"
#endif
#include <memory>
#include <list>
#include <ctime>
#include <chrono>
#include <sstream>
#include <iomanip>
#include <mutex>
#include <deque>
#include <iostream>
#include <map>
#include <vector>
#include <fstream>
#include <algorithm>

extern "C"
{
#include "libavcodec/avcodec.h"
#include "libavformat/avformat.h"
#include "libswscale/swscale.h"
#include "libavutil/avutil.h"
#include "libavutil/imgutils.h"
#include "libavutil/samplefmt.h"
#include <libavutil/file.h>
#include <libavutil/opt.h>
#include <libavutil/mem.h>
};

#define COMPILE_TIME __DATE__ " " __TIME__

using namespace std;

#define RTP_HEADER_SIZE 12

enum RtpPayloadType
{
	RTP_PAYLOAD_TYPE_H264 = 102,
	RTP_PAYLOAD_TYPE_H265 = 104,
	RTP_PAYLOAD_TYPE_AMR = 114,
	RTP_PAYLOAD_TYPE_PCMU = 0,
	RTP_PAYLOAD_TYPE_PCMA = 8
};

typedef void (*AudioDecoderCallback)(unsigned char *data_y, int size, int pts);
typedef void (*VideoDecoderCallback)(unsigned char *data_y, int size, int pts, int width, int height, uint32_t timestamp);
typedef void (*EncoderCallback)(unsigned char *data_y, int cid);
typedef void (*RtpDemuxCallback)(unsigned char *data_h, int size, int frame_type, uint32_t timestamp);
typedef void (*RtpAMRMuxCallback)(unsigned char *data_h, int size);

struct WasmDecoder
{
	// 1 �� Ӳ��
	// 0 �� ����
	int DecodingMode;

	bool IsFirstIFrame;

	AVFrame *VideoFrame;
	const AVCodec *VideoCodec;
	AVCodecContext *VideoCtx;

	const AVCodec *HevcCodec;
	AVCodecContext *HevcCtx;

	const AVCodec *AudioCodec;
	const AVCodec  *AudioCodecPCMU;
	const AVCodec  *AudioCodecPCMA;
	AVCodecParserContext *AudioParserCtx;
	AVCodecParserContext *AudioParserCtxPCMU;
	AVCodecParserContext *AudioParserCtxPCMA;
	AVCodecContext *AudioCtx;
	AVCodecContext *AudioCtxPCMU;
	AVCodecContext *AudioCtxPCMA;
	AVFrame *AudioFrame;

	AVPacket *AVPkt;

	// Video Decoder Callback
	VideoDecoderCallback VideoCallback;

	// Audio Decoder Callback
	AudioDecoderCallback AudioCallback;

	// Rtp Demux Callback
	RtpDemuxCallback RtpDemuxCallback;
};

struct WasmEncoder
{
	const AVCodec *VideoCodec;
	AVFrame *VideoFrame;
	AVCodecContext *VideoCtx;

	const AVCodec *AudioCodec;
	AVCodecContext *AudioCtx;
	AVFrame *AudioFrame;

	EncoderCallback Callback;
	AVPacket *AVPkt;

	RtpAMRMuxCallback RtpDemuxCallback;
	int32_t framenum;
};

extern "C"
{
	void InitDecoder(int mode, VideoDecoderCallback video_callback, AudioDecoderCallback audio_callback, RtpDemuxCallback demux_callback);
	void ReadPacket(int cid);
	int H264ToRTP(AVPacket *packet, int32_t ssrc);
	int findStartCode(const uint8_t *data, int length, int &startcodelen);
	int WebH264ToRTP(AVPacket *packet, int32_t ssrc, bool is_last_nal);
	void decode_buffer(uint8_t *buffer, int data_size, int rtp_payload_type, uint32_t timestamp);
}
int decode_packet(AVCodecContext *ctx, AVFrame *frame, AVPacket *pkt, uint32_t timestamp);
void input_yuv_buffer(uint8_t *arr, int width, int height);

typedef struct
{
	unsigned char csrc_len : 4;
	unsigned char extension : 1;
	unsigned char padding : 1;
	unsigned char version : 2;
	unsigned char payload : 7;
	unsigned char marker : 1;
	unsigned short seq_no;
	uint32_t timestamp;
	uint32_t ssrc;
} RTP_FIXED_HEADER;

typedef struct
{
	unsigned char F : 1;	// ��ֹλ
	unsigned char NRI : 2;	// NALU ���ȼ�
	unsigned char TYPE : 5; // NALU ����
} NALU_HEADER;

// FU ָʾ�������ڷ�Ƭ
typedef struct
{
	unsigned char F : 1;	// ��ֹλ
	unsigned char NRI : 2;	// NALU ���ȼ�
	unsigned char TYPE : 5; // FU-A ����
} FU_INDICATOR;

// FU ͷ�����ڷ�Ƭ
typedef struct
{
	unsigned char S : 1;	// ��ʼλ
	unsigned char E : 1;	// ����λ
	unsigned char R : 1;	// ����λ
	unsigned char TYPE : 5; // NALU ����
} FU_HEADER;

typedef struct
{
	unsigned short TID : 3;
	unsigned short LAYER : 6;
	unsigned short TYPE : 6;
	unsigned short F : 1;
} HEVC_NAL_HEADER;

typedef struct
{
	unsigned char TYPE : 6;
	unsigned char E : 1;
	unsigned char S : 1;
} HEVC_FU_HEADER;

typedef struct
{
	AVFormatContext *fmt_ctx;
	AVIOContext *avio_ctx;
	AVDictionary *format_opts;
	AVPacket *pkt;
	uint8_t *avio_ctx_buffer;
	size_t avio_ctx_buffer_size;
	std::mutex g_mutex;
	int cid;
	bool isStop;
	int packet_num;
} MYIOContext;

std::vector<uint8_t> encode_avpacket_to_rtp(AVPacket *pkt);
struct buffer_data
{
	char buf[1500];
	int size; ///< size left in the buffer
};

struct RTPVideoStatistics
{
	// ����ͳ�ƣ��������ڷ���
	struct BitrateDataPoint {
		uint32_t timestamp_ms;    // ʱ��������룩
		uint32_t bytes;           // ���յ��ֽ���
	};
	std::deque<BitrateDataPoint> bitrate_window;  // ��������
	double bitrate_bps;                           // ��ǰ���ʣ�����ÿ�룩
	
	// ֡��ͳ�ƣ����� RTP ʱ����������㣩
	uint32_t last_rtp_timestamp;            // ��һ֡�� RTP ʱ���
	uint32_t rtp_timestamp_delta;           // ��֮֡���ʱ�������
	double framerate_fps;                   // ֡�ʣ�֡/�룩
	bool first_frame;                       // �Ƿ�Ϊ��һ֡
	
	// ������ͳ�ƣ�ÿ��������һ�Σ��ֶ�ͳ�ƣ�
	uint32_t total_packets;                 // ��ǰͳ���������ܽ��հ���
	uint32_t lost_packets;                  // ��ǰͳ�������ڶ�����
	uint32_t last_seq_no;                   // ��һ�����к�
	bool first_packet;                      // �Ƿ�Ϊ��һ����
	double packet_loss_rate;                // �����ʣ��ٷֱȣ�
	uint32_t last_loss_reset_time;          // �ϴζ���������ʱ�䣨���룩
	
	static const int BITRATE_WINDOW_MS = 1000;  // ���ʻ������ڣ�1��
	static const int LOSS_RESET_MS = 60000;     // �������������ڣ�1����

	RTPVideoStatistics() 
		: bitrate_bps(0),
		  last_rtp_timestamp(0), rtp_timestamp_delta(0), framerate_fps(0), first_frame(true),
		  total_packets(0), lost_packets(0), last_seq_no(0), first_packet(true), 
		  packet_loss_rate(0), last_loss_reset_time(0){}
	
	inline uint32_t get_current_time_ms() {
		return std::chrono::duration_cast<std::chrono::milliseconds>(
			std::chrono::steady_clock::now().time_since_epoch()).count();
	}

	// ʹ�û������ڷ���̬��������
	inline void update_bitrate(uint32_t current_time, int packet_size) {
		// ���������ݵ㵽��������
		bitrate_window.push_back({current_time, static_cast<uint32_t>(packet_size)});
		
		// �Ƴ�����ʱ�䴰�ڵľ����ݵ㣨�������1������ݣ�
		while (!bitrate_window.empty() && 
		       current_time - bitrate_window.front().timestamp_ms > BITRATE_WINDOW_MS) {
			bitrate_window.pop_front();
		}
		
		// ֻ�е������ڵ�ʱ�����㹻��ʱ�ż������ʣ���������쳣ֵ
		if (!bitrate_window.empty()) {
			uint32_t time_span_ms = current_time - bitrate_window.front().timestamp_ms;
			if (time_span_ms >= 200) {
				uint32_t total_bytes = 0;
				for (const auto& point : bitrate_window) {
					total_bytes += point.bytes;
				}
				
				// ʹ��ʵ�ʵ�ʱ���ȼ�������
				// ���ʣ�bps��= (���ֽ��� �� 8) / ʱ���ȣ��룩
				double time_span_sec = time_span_ms / 1000.0;
				if (time_span_sec > 0) {
					bitrate_bps = (total_bytes * 8.0) / time_span_sec;
				}
			}
		}
	}
	
	// ���� RTP ʱ�����������֡��
	inline void update_framerate(uint32_t rtp_timestamp) {
		// �����֡��ʱ����仯��ʾ��֡������
		if (rtp_timestamp != last_rtp_timestamp) {
			if (!first_frame) {
				// ����ʱ�������
				uint32_t ts_delta = rtp_timestamp - last_rtp_timestamp;
				
				// ����ʱ������ƣ�32λ�޷���������Ȼ���ƣ�
				// ����������󣨳���һ�뷶Χ������Ϊ�����˻���
				if (ts_delta > 0x7FFFFFFF) {
					// ����һ���쳣�����Ծ��������ʱ������ƻ����
					// ��ʱ���Դ˴θ���
					last_rtp_timestamp = rtp_timestamp;
					return;
				}
				
				// ʹ��ָ���ƶ�ƽ��ƽ��ʱ������������ⶶ��
				if (rtp_timestamp_delta == 0) {
					rtp_timestamp_delta = ts_delta;
				} else {
					// ���ƶ�ƽ����������ռ 20%����ʷռ 80%
					rtp_timestamp_delta = (rtp_timestamp_delta * 4 + ts_delta) / 5;
				}
				
				// ֡�� = 90000 / RTP��ʱ�������
				// RTP ��Ƶʱ���ͨ���� 90kHz ʱ��Ƶ�ʵ���
				if (rtp_timestamp_delta > 0 && rtp_timestamp_delta < 90000) {
					// ���ƺ�����Χ��0.001fps ~ 90000fps
					framerate_fps = 90000.0 / rtp_timestamp_delta;
				}
			} else {
				first_frame = false;
			}
			last_rtp_timestamp = rtp_timestamp;
		}
	}
	
	// ͳ�ƶ����ʣ�ÿ��������
	inline void update_packet_loss(uint32_t current_time, uint32_t seq_no) {
		// ����Ƿ���Ҫ���ö�����ͳ�ƣ�ÿ�������ã�
		if (last_loss_reset_time == 0) {
			last_loss_reset_time = current_time;
		} else if (current_time - last_loss_reset_time >= LOSS_RESET_MS) {
			// ÿ��������һ�ζ�����ͳ��
			total_packets = 0;
			lost_packets = 0;
			first_packet = true;
			packet_loss_rate = 0;
			last_loss_reset_time = current_time;
		}
		
		// ͳ�ƶ���
		total_packets++;
		if (!first_packet) {
			uint32_t expected_seq = (last_seq_no + 1) & 0xFFFF;  // ���к���16λ����ѭ��
			uint32_t current_seq = seq_no & 0xFFFF;
			
			if (current_seq != expected_seq) {
				// ���㶪�������������к�ѭ��
				int16_t diff = (int16_t)(current_seq - expected_seq);
				if (diff > 0) {
					lost_packets += diff;
				}
			}
		} else {
			first_packet = false;
		}
		last_seq_no = seq_no;
		
		// ���㶪���� = ������ / (ʵ���յ��İ� + ������)
		uint32_t total_expected = total_packets + lost_packets;
		if (total_expected > 0) {
			packet_loss_rate = (lost_packets * 100.0) / total_expected;
		}
	}
	
	// �����º���
	inline void update(uint32_t seq_no, uint32_t rtp_timestamp, int packet_size) {
		uint32_t current_time = get_current_time_ms();
		
		// ��������ͳ�ƣ��������ڷ���
		update_bitrate(current_time, packet_size);
		
		// ����֡��ͳ�ƣ�RTP ʱ�����������
		update_framerate(rtp_timestamp);
		
		// ���¶�����ͳ�ƣ��ֶ�ͳ�ƣ�ÿ�������ã�
		update_packet_loss(current_time, seq_no);
	}
	
	// ��������ͳ������
	inline void reset() {
		// ��������ͳ��
		bitrate_window.clear();
		bitrate_bps = 0;
		
		// ����֡��ͳ��
		last_rtp_timestamp = 0;
		rtp_timestamp_delta = 0;
		framerate_fps = 0;
		first_frame = true;
		
		// ���ö�����ͳ��
		total_packets = 0;
		lost_packets = 0;
		last_seq_no = 0;
		first_packet = true;
		packet_loss_rate = 0;
		last_loss_reset_time = 0;
	}
};

#endif
