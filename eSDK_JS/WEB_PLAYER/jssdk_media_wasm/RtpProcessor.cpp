#include "libavcodec/avcodec.h"
#include "libavformat/avformat.h"
#include "libswscale/swscale.h"
#include "libavutil/avutil.h"
#include "libavutil/imgutils.h"
#include "libavutil/samplefmt.h"
#include <libavutil/file.h>
#include <libavutil/opt.h>
#include <libavutil/mem.h>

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
		return AVERROR_EOF;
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
	else if (payload == 104)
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
	pContext->pkt = av_packet_alloc();
	if (pContext->pkt == nullptr) {
		return;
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
	sscanf(arg.c_str(), "%d,%d", &payloadtype, &cid);
	if (payloadtype == 102)
		payload_sdp = "H264.sdp";
	else if (payloadtype == 104)
		payload_sdp = "H265.sdp";

	printf("SDP FILE %s", payload_sdp.c_str());
	auto item = rtpmap.find(cid);
	if (item == rtpmap.end())
	{
		fprintf(stderr, "Could not find cid %d\n", cid);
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
	for (unsigned int i = 0; i < fmt_ctx->nb_streams; i++) {
		if (fmt_ctx->streams[i]->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) {
			video_stream_index = i;
			break;
		}
	}

	frame = av_frame_alloc();
	if (frame == nullptr) {
		fprintf(stderr, "无法分配帧\n");
		goto end;
	}

	pkt = av_packet_alloc();
	if (pkt == nullptr) {

		goto end;
	}

	ret = av_read_frame(fmt_ctx, pkt);
	while (ret >= 0)
	{
		packet_num = 1;

		av_packet_unref(pkt);
		ret = av_read_frame(fmt_ctx, pkt);
	}

end:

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