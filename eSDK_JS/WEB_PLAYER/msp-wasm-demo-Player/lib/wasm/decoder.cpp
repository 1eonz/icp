#include "emscripten.h"
#include <cstdint>
#include <sys/socket.h>
#include <netinet/in.h>
#include <memory>
#include <thread>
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
#include "rtpparse.h"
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

#define RTP_HEADER_SIZE 12

typedef void(*OnBuffer)(unsigned char* data_y, int size, int pts);
extern "C" {
void init_decoder(OnBuffer callback);
void ReadPacket(int cid);
int H264ToRTP(const AVPacket* packet);
}

RTPCallback callback = nullptr;

const AVCodec *codec = NULL;
AVCodecContext *dec_ctx = NULL;
AVCodecParserContext *parser_ctx = NULL;
AVPacket *pkt = NULL;
AVFrame *frame = NULL;
OnBuffer decoder_callback = NULL;


int decode_packet(AVCodecContext* ctx, AVFrame* frame, AVPacket* pkt);
extern "C" {
void decode_buffer(AVPacket *pkt);
}

typedef struct {
	// 第 1 字节
	unsigned char csrc_len : 4;   // CSRC 计数器
	unsigned char extension : 1;  // 扩展位
	unsigned char padding : 1;    // 填充位
	unsigned char version : 2;    // RTP 版本号
	// 第 2 字节
	unsigned char payload : 7;    // 有效负载类型
	unsigned char marker : 1;     // 标记位
	// 第 3-4 字节
	unsigned short seq_no;        // RTP 包序列号（网络字节序）
	// 第 5-8 字节
	uint32_t timestamp;           // 时间戳（网络字节序）
	// 第 9-12 字节
	uint32_t ssrc;                // SSRC 标识符（网络字节序）
} RTP_FIXED_HEADER;

// NALU 头（1 字节）
typedef struct {
	unsigned char F : 1;   // 禁止位
	unsigned char NRI : 2; // NALU 优先级
	unsigned char TYPE : 5; // NALU 类型
} NALU_HEADER;

// FU 指示器，用于分片
typedef struct {
	unsigned char F : 1;   // 禁止位
	unsigned char NRI : 2; // NALU 优先级
	unsigned char TYPE : 5; // FU-A 类型（通常为 28）
} FU_INDICATOR;

// FU 头，用于分片
typedef struct {
	unsigned char S : 1;   // 起始位
	unsigned char E : 1;   // 结束位
	unsigned char R : 1;   // 保留位
	unsigned char TYPE : 5; // NALU 类型
} FU_HEADER;

typedef struct {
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
}MYIOContext;

std::vector<uint8_t> encode_avpacket_to_rtp(AVPacket* pkt);
struct buffer_data {
	char buf[4096];
	int size; ///< size left in the buffer
};
FILE* savefd = NULL;
std::mutex g_mutex;
std::condition_variable cv;
bool writefile = true;
bool bStop = false;
using namespace std;
//rtp包缓冲区根据cid区别
std::map<int, std::deque <buffer_data*> *> rtpmap;//KEY CID
std::map<int, MYIOContext*> IOContextMap; //KEY CID
std::list<AVPacket *> packetlist;
extern void printBinary(uint8_t* data, int len);

FILE* savefd_YUV = NULL;

//  测试用回调
void OnBuffercallback(unsigned char* data_y, int size, int pts)
{
	printf("OnBuffercallback : recv size %d \n", size);
	if (writefile && NULL == savefd_YUV) {
		savefd_YUV = fopen("123.yuv", "wb");
	}
	else if (writefile && NULL != savefd_YUV)
	{
		fwrite(data_y, 1, size, savefd_YUV);
		fflush(savefd_YUV);
	}
}

int PushAudioRTPPacket(const uint8_t* buffer, size_t length, uint8_t** payload, size_t* payload_size) {
	printf("PushAudioRTPPacket begin");
	if (length < RTP_HEADER_SIZE) {
		return -1;  // 无效的 RTP 包
	}

	// RTP 头部解析
	uint8_t rtp_version = (buffer[0] >> 6) & 0x03;
	if (rtp_version != 2) {
		return -1;  // 非 RTP 2.0 包
	}

	uint8_t csrc_count = buffer[0] & 0x0F;
	bool extension = (buffer[0] & 0x10) != 0;
	bool padding = (buffer[0] & 0x20) != 0;

	uint8_t payload_type = buffer[1] & 0x7F;
	uint16_t sequence_number = ntohs(*(uint16_t*)(buffer + 2));
	uint32_t timestamp = ntohl(*(uint32_t*)(buffer + 4));

	// 计算头部长度
	size_t header_size = RTP_HEADER_SIZE + (csrc_count * 4);
	if (extension) {
		header_size += 4;
		if (length > header_size) {
			uint16_t ext_length = ntohs(*(uint16_t*)(buffer + header_size - 2));
			header_size += ext_length * 4;
		}
	}

	if (length < header_size) {
		return -1;  // 无效包长度
	}

	// 提取负载
	*payload = (uint8_t*)buffer + header_size;
	*payload_size = length - header_size;

	// 去除填充字节
	if (padding) {
		uint8_t padding_length = buffer[length - 1];
		*payload_size -= padding_length;
	}
        printf("PushAudioRTPPacket end");
	return 0;
}

static int myread_packet(void *opaque, uint8_t *buf, int buf_size)
{
	int cid = *(int *)opaque;
	
	auto IOitem = IOContextMap.find(cid);
	if (IOitem == IOContextMap.end())
	{
		fprintf(stderr, "IOContextMap Could not find cid %d\n", cid);
		return AVERROR_EOF;
	}
	MYIOContext *pContext = IOitem->second;
	if (pContext == NULL)
	{
		return AVERROR_EOF;
	}

	auto item = rtpmap.find(cid);
	if (item == rtpmap.end())
	{
		fprintf(stderr, "Could not find cid %d\n", cid);
		return AVERROR_EOF;
	}
	auto rtppacketlist = item->second;
	if (rtppacketlist->empty()) {
		return AVERROR_EOF; // 列表为空，返回结束标志
	}
	auto sp_data = rtppacketlist->front();
	buf_size = FFMIN(buf_size, sp_data->size);
	rtppacketlist->pop_front();
	memcpy(buf, sp_data->buf, buf_size);
	delete sp_data;
	return buf_size;
}

void RTPParseInit(int cid, uint8_t payload)
{
	printf("RTPParseInit begin\n");
	char strTime[64] = "";
	// init_decoder(OnBuffercallback);
	AVInputFormat *file_iformat = NULL;
	MYIOContext *pContext = new MYIOContext();
	if (pContext == NULL) {
		printf("RTPParseInit return with pContext == NULL\n");
		return;
	}

	pContext->avio_ctx_buffer_size = 4096;
	pContext->isStop = false;
	string payload_sdp;
	int ret = 0;
	int packet_num = 0;
	int video_stream_index = -1;
	if (!(pContext->fmt_ctx = avformat_alloc_context())) {
		printf("!(pContext->fmt_ctx = avformat_alloc_context())\n");
		ret = AVERROR(ENOMEM);
		return;
	}
	
	if (payload == 102)
		payload_sdp = "/wasm/H264.sdp";
	else if(payload == 104)
		payload_sdp = "/wasm/H265.sdp";

	file_iformat = (AVInputFormat *)av_find_input_format("sdp");
	
	av_dict_set(&pContext->format_opts, "sdp_flags", "custom_io", 0);
	av_dict_set(&pContext->format_opts, "max_delay", "500000", 0); // 500ms
	av_dict_set(&pContext->format_opts, "jitter_buffer_size", "5000", 0);

	ret = avformat_open_input(&pContext->fmt_ctx, payload_sdp.c_str(), file_iformat, &pContext->format_opts);
	char errbuf[128];
	av_strerror(ret, errbuf, sizeof(errbuf));

	if (ret < 0) {
		printf("return with ret = %d\n", ret);
		printf("errbuf:   %s\n", errbuf);
		return;
	}
	pContext->avio_ctx_buffer = (uint8_t*)av_malloc(pContext->avio_ctx_buffer_size);
	if (!pContext->avio_ctx_buffer) {
		ret = AVERROR(ENOMEM);
		return;
	}
	pContext->cid = cid;
	pContext->avio_ctx = avio_alloc_context(pContext->avio_ctx_buffer, pContext->avio_ctx_buffer_size,
		0, &pContext->cid, &myread_packet, NULL, NULL);
	if (!pContext->avio_ctx) {
		ret = AVERROR(ENOMEM);
		return;
	}
	// 分配packet
	pContext->pkt = av_packet_alloc();
	if (pContext->pkt == nullptr) {
		return;
	}
	if (writefile && NULL == savefd) {
		sprintf(strTime, "%d.raw", cid);
		savefd = fopen(strTime, "wb");
	}
	pContext->fmt_ctx->pb = pContext->avio_ctx;
	IOContextMap.insert(make_pair(cid, pContext));
	ret = avformat_find_stream_info(pContext->fmt_ctx, NULL);
	if (ret < 0) {
		fprintf(stderr, "Could not find stream information\n");
		return;
	}

	return;
}
void FFmpeg_DealRTP(string arg)
{
	AVFormatContext *fmt_ctx = NULL;
	AVIOContext *avio_ctx = NULL;
	AVInputFormat *file_iformat = NULL;
	AVDictionary *format_opts = NULL;
	AVFrame *frame = NULL;
	AVPacket *pkt = NULL;
	uint8_t *buffer = NULL, *avio_ctx_buffer = NULL;
	size_t buffer_size, avio_ctx_buffer_size = 4096;
	char strTime[64] = "";
	const AVCodec* codec = NULL;
	AVCodecContext* codec_ctx = NULL;
	AVCodecParameters* codec_params = NULL;
	string payload_sdp;
	int ret = 0;
	int packet_num = 0;
	int video_stream_index = -1;
	if (!(fmt_ctx = avformat_alloc_context())) {
		ret = AVERROR(ENOMEM);
		return;
	}
	int cid, payloadtype;
	sscanf(arg.c_str(),"%d,%d",&payloadtype,&cid);
	if (payloadtype == 102)
		payload_sdp = "H264.sdp";
	else if (payloadtype == 104)
		payload_sdp = "H265.sdp";

	printf("SDP FILE %s", payload_sdp.c_str());
	auto item = rtpmap.find(cid);
	if (item == rtpmap.end())
	{
		fprintf(stderr, "Could not find cid %d\n",cid);
		return;
	}
	auto rtppacketlist = item->second;
	file_iformat = (AVInputFormat *)av_find_input_format("sdp");
	
	av_dict_set(&format_opts, "sdp_flags", "custom_io", 0);
	av_dict_set(&format_opts, "max_delay", "500000", 0); // 500ms
	av_dict_set(&format_opts, "jitter_buffer_size", "5000", 0);
	ret = avformat_open_input(&fmt_ctx, payload_sdp.c_str(), file_iformat, &format_opts);
	if (ret < 0) {
		goto end;
	}
	avio_ctx_buffer = (uint8_t*)av_malloc(avio_ctx_buffer_size);
	if (!avio_ctx_buffer) {
		ret = AVERROR(ENOMEM);
		goto end;
	}
	
	avio_ctx = avio_alloc_context(avio_ctx_buffer, avio_ctx_buffer_size,
		0, rtppacketlist, &myread_packet, NULL, NULL);
	if (!avio_ctx) {
		ret = AVERROR(ENOMEM);
		goto end;
	}
	fmt_ctx->pb = avio_ctx;
	ret = avformat_find_stream_info(fmt_ctx, NULL);
	if (ret < 0) {
		fprintf(stderr, "Could not find stream information\n");
		goto end;
	}
	av_dump_format(fmt_ctx, 0, payload_sdp.c_str(), 0);
	// 查找视频流
	for (unsigned int i = 0; i < fmt_ctx->nb_streams; i++) {
		if (fmt_ctx->streams[i]->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) {
			video_stream_index = i;
			break;
		}
	}

	// 分配帧
	frame = av_frame_alloc();
	if (frame == nullptr) {
		fprintf(stderr, "无法分配帧\n");
		goto end;
	}
	
	// 分配packet
	pkt = av_packet_alloc();
	if (pkt == nullptr) {

		goto end;
	}
	
	if (writefile && NULL == savefd) {
		sprintf(strTime, "%d.raw", cid);
		savefd = fopen(strTime, "wb");

	}
	ret = av_read_frame(fmt_ctx, pkt);
	// 读取帧并解码
	while (ret >= 0)
	{
		packet_num = 1;
		if (writefile)
		{
			fwrite(pkt->data, 1, pkt->size, savefd);
			fflush(savefd);
			decode_buffer(pkt);
		}
		av_packet_unref(pkt);
		ret = av_read_frame(fmt_ctx, pkt);
	}

end:
	if (writefile && savefd)
	{
		fclose(savefd);
	}
	if (format_opts) {
		av_dict_free(&format_opts);
		av_free(format_opts);
	}
	if (avio_ctx)
		av_freep(&avio_ctx->buffer);
	avio_context_free(&avio_ctx);
	fmt_ctx->pb = nullptr;
	avformat_close_input(&fmt_ctx);
	av_frame_free(&frame);
	av_packet_free(&pkt);
	printf("FFmpeg_DealRTP leave \n");
	return;
}

void FFmpeg_DealThread(string arg)
{
	FFmpeg_DealRTP(arg);
}

extern "C" {
void StopRTPParse(int cid)
{
	if (writefile && savefd)
	{
		fclose(savefd);
	}
	auto item = IOContextMap.find(cid);
	if (item != IOContextMap.end())
	{
		MYIOContext *pContext = item->second;
		pContext->isStop = true;
		if (pContext->format_opts) {
			av_dict_free(&pContext->format_opts);
			av_free(pContext->format_opts);
		}
		if (pContext->avio_ctx)
			av_freep(&pContext->avio_ctx->buffer);
		avio_context_free(&pContext->avio_ctx);
		pContext->fmt_ctx->pb = nullptr;
		avformat_close_input(&pContext->fmt_ctx);
		av_packet_free(&pContext->pkt);

		delete pContext;
		IOContextMap.erase(item);
	}

	auto rtpitem = rtpmap.find(cid);
	if (rtpitem != rtpmap.end())
	{
		delete rtpitem->second;
		rtpmap.erase(rtpitem);
	}
}
}

extern "C" {
void PushVideoRTPPacket(int cid, char* data, int length)
{
	printf("PushVideoRTPPacket begin with cid = %d\n", cid);
	buffer_data *p_buf = new buffer_data();
	p_buf->size = length;
	memcpy(p_buf->buf,  data, length);

	auto IOitem = IOContextMap.find(cid);
	if (IOitem == IOContextMap.end())
	{
		printf(" enter if (IOitem == IOContextMap.end())\n");
		uint8_t payload_type = data[1] & 0x7F;
		RTPParseInit(cid, payload_type);
		IOitem = IOContextMap.find(cid);
	}
	MYIOContext *pContext = IOitem->second;
	printf(" befor if (pContext == NULL)\n");
	if (pContext == NULL)
	{
		printf(" return with pContext == NULL\n");
		return;
	}

	auto item = rtpmap.find(cid);
	printf(" befor if (item == rtpmap.end())\n");
	if (item == rtpmap.end())
	{
		std::deque<buffer_data*>* rtp_packetlist = new std::deque<buffer_data*>();
		rtp_packetlist->push_back(p_buf);
		rtpmap.insert(make_pair(cid, rtp_packetlist));
		RTP_FIXED_HEADER *rtphdr = (RTP_FIXED_HEADER*)data;
		if (rtphdr->marker)
			ReadPacket(cid);
		return;
	}

	auto rtp_packetlist = item->second;

	rtp_packetlist->push_back(p_buf);
	RTP_FIXED_HEADER *rtphdr = (RTP_FIXED_HEADER*)data;
	printf(" befor if (rtphdr->marker)\n");
	if (rtphdr->marker)
		printf(" befor ReadPacket(cid)\n");
		ReadPacket(cid);

}

}


void ReadPacket(int cid)
{
	auto item = IOContextMap.find(cid);
	if (item == IOContextMap.end())
	{
		return;
	}
	MYIOContext *pContext = item->second;

	if (pContext == NULL)
	{
		return;
	}

	int ret = av_read_frame(pContext->fmt_ctx, pContext->pkt);
	// 读取帧并解码
	while (ret >= 0)
	{
		if ((pContext->packet_num == 0) && !(pContext->pkt->flags & AV_PKT_FLAG_KEY))
		{
			printf("wait for first I Frame");
			av_packet_unref(pContext->pkt);
			break;
		}
		pContext->packet_num=1;
		//printf("av_read_frame size %d \n", pkt->size);
		if (writefile)
		{
			fwrite(pContext->pkt->data, 1, pContext->pkt->size, savefd);
			fflush(savefd);
			printf("decode_buffer start\n");
			decode_buffer(pContext->pkt);//测试解码pkt
		}
		av_packet_unref(pContext->pkt);
		ret = av_read_frame(pContext->fmt_ctx, pContext->pkt);
	}
}

extern "C" {
//封装NAT首包
int GetFirstRTPPacket(int ssrc, char *rtppkt)
{
	RTP_FIXED_HEADER *rtp_hdr;
	rtp_hdr = (RTP_FIXED_HEADER*)rtppkt;
	rtp_hdr->payload = 0; // 负载类型号
	rtp_hdr->version = 2;    // 版本号，固定为 2
	rtp_hdr->ssrc = htonl(ssrc); // 任意值，但在会话中应唯一
	rtp_hdr->marker = 1;
	rtp_hdr->extension = 0;
	rtp_hdr->padding = 0;
	rtp_hdr->csrc_len = 0;
	rtp_hdr->seq_no = 0; // 序列号
	rtp_hdr->timestamp = 0;

	return 0;
}
}

extern "C" {
int H264ToRTP(const AVPacket* packet) {
	char sendbuf[1500] = { 0 }; // RTP 包缓存
	RTP_FIXED_HEADER* rtp_hdr;
	NALU_HEADER* nalu_hdr;
	FU_INDICATOR* fu_ind;
	FU_HEADER* fu_hdr;
	float framerate = 25.0f;
	unsigned int timestamp_increse = (unsigned int)(90000.0 / framerate);
	static unsigned short seq_num = 0;
	static unsigned int ts_current = 0;

	// RTP 包头初始化
	rtp_hdr = (RTP_FIXED_HEADER*)&sendbuf[0];
	rtp_hdr->payload = 102;    // 负载类型号
	rtp_hdr->version = 2;      // 版本号，固定为 2
	rtp_hdr->ssrc = htonl(10); // 任意值，但在会话中应唯一

	// 检查起始码，处理 3 字节和 4 字节起始码
	const uint8_t* nalu_data = packet->data;
	int nalu_len = packet->size;

	if (nalu_len >= 4 && nalu_data[0] == 0x00 && nalu_data[1] == 0x00) {
		if (nalu_data[2] == 0x01) {
			// 3 字节起始码
			nalu_data += 3;
			nalu_len -= 3;
		}
		else if (nalu_data[2] == 0x00 && nalu_data[3] == 0x01) {
			// 4 字节起始码
			nalu_data += 4;
			nalu_len -= 4;
		}
	}

	// 检查是否为 SPS 或 PPS
	uint8_t nalu_type = nalu_data[0] & 0x1F;


	// 如果 NALU 小于等于 1400 字节时，使用单 RTP 包发送
	if (nalu_len <= 1400) {
		rtp_hdr->marker = 1;
		rtp_hdr->seq_no = htons(seq_num++);

		// 设置 NALU HEADER，并将其填入 sendbuf[12]
		sendbuf[12] = (0 << 7) | (3 << 5) | (nalu_data[0] & 0x1F);

		// 复制 NALU 数据
		memcpy(&sendbuf[13], nalu_data + 1, nalu_len - 1);
		ts_current += timestamp_increse;
		rtp_hdr->timestamp = htonl(ts_current);

		int bytes = nalu_len + 12 - 1;
		callback(sendbuf, bytes);
	}
	else {
		// NALU 分片处理
		int k = nalu_len / 1400;
		int last = nalu_len % 1400;
		int t = 0;
		ts_current += timestamp_increse;
		rtp_hdr->timestamp = htonl(ts_current);

		while (t <= k) {
			if (t == k && last == 0) break;

			rtp_hdr->seq_no = htons(seq_num++);

			// 设置 FU 指示器
			sendbuf[12] = (0 << 7) | (3 << 5) | 28; // FU-A 类型，TYPE=28

			// 设置 FU 头
			if (t == 0) {
				// 第一个分片
				rtp_hdr->marker = 0;
				sendbuf[13] = (1 << 7) | (0 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=1, E=0, TYPE
				memcpy(&sendbuf[14], nalu_data + 1, 1400 - 1);
				int bytes = 1400 + 14 - 1;
				callback(sendbuf, bytes);
				t++;
			}
			else if (t == k) {
				// 最后一个分片
				rtp_hdr->marker = 1;
				sendbuf[13] = (0 << 7) | (1 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=0, E=1, TYPE
				memcpy(&sendbuf[14], nalu_data + t * 1400 + 1, last);
				int bytes = last + 14;
				callback(sendbuf, bytes);
				t++;
			}
			else {
				// 中间分片
				rtp_hdr->marker = 0;
				sendbuf[13] = (0 << 7) | (0 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=0, E=0, TYPE
				memcpy(&sendbuf[14], nalu_data + t * 1400 + 1, 1400);
				int bytes = 1400 + 14;
				callback(sendbuf, bytes);
				t++;
			}
		}
	}
	return 0;
}
}


/* ----------------------------------js调用测试------------------------------- */
extern "C" {

int intTest(int x) {
  return x * x;
}

char* stringTest(char* input) {
	return input;
}

int sumArray(int* arr, int length) {
    int sum = 0;
    for (int i = 0; i < length; i++) {
        sum += arr[i];
    }
    return sum;
}
}

/* ----------------------------------js调用测试------------------------------- */

extern "C" {
void init_decoder(OnBuffer callback) {
	// 找到hevc解码器
    codec = avcodec_find_decoder(AV_CODEC_ID_H264);
  	// 初始化对应的解析器
    parser_ctx = av_parser_init(codec->id);
  	// 初始化上下文
    dec_ctx = avcodec_alloc_context3(codec);
    // 打开decoder
    avcodec_open2(dec_ctx, codec, NULL);
	// 分配一个frame内存，并指明yuv 420p格式
    frame = av_frame_alloc();
    frame->format = AV_PIX_FMT_YUV420P;
  	// 分配一个pkt内存
    pkt = av_packet_alloc();
	// 暂存回调
    decoder_callback = callback;
	printf("init_decoder done\n");
}
}

extern "C" {
void decode_buffer(AVPacket *pkt) { // 入参是js传入的uint8array数据以及数据长度
    decode_packet(dec_ctx, frame, pkt);
}
}

void output_yuv_buffer(AVFrame *frame) {
	printf("output_yuv_buffer start\n");
	int width, height, frame_size;
	uint8_t *yuv_buffer = NULL;
	width = frame->width;
	height = frame->height;
  	// 根据格式，获取buffer大小
	frame_size = av_image_get_buffer_size((AVPixelFormat)frame->format, width, height, 1);
  	// 分配内存
	yuv_buffer = (uint8_t *)av_mallocz(frame_size * sizeof(uint8_t));
  	// 将frame数据按照yuv的格式依次填充到bufferr中。下面的步骤可以用工具函数av_image_copy_to_buffer代替。
	int i, j, k;
    // Y
	for(i = 0; i < height; i++) {
	    memcpy(yuv_buffer + width*i,
	            frame->data[0]+frame->linesize[0]*i,
	            width);
	}
	for(j = 0; j < height / 2; j++) {
	    memcpy(yuv_buffer + width * i + width / 2 * j,
	            frame->data[1] + frame->linesize[1] * j,
	            width / 2);
	}
	for(k =0; k < height / 2; k++) {
	    memcpy(yuv_buffer + width * i + width / 2 * j + width / 2 * k,
	            frame->data[2] + frame->linesize[2] * k,
	            width / 2);
	}
	 // 通过之前传入的回调函数发给js
	printf("decoder_callback start\n");
	decoder_callback(yuv_buffer, frame_size, frame->pts);
	av_free(yuv_buffer);
}


int decode_packet(AVCodecContext* ctx, AVFrame* frame, AVPacket* pkt)
{
	printf("decode_packet start\n");
    int ret = 0;
    // 发送packet到解码器
    ret = avcodec_send_packet(ctx, pkt);
    if (ret < 0) {
        return ret;
    }
    // 从解码器接收frame
    while (ret >= 0) {
        ret = avcodec_receive_frame(ctx, frame);
		if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF) {
		  break;
		} else if (ret < 0) {
		  // handle error
		  break;
		}
	   // 输出yuv buffer数据
		output_yuv_buffer(frame);
    }
    return ret;
}
