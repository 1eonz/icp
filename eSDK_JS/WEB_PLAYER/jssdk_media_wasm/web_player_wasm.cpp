#include "wasm_printf.h"
#include "global.h"

#define NALU_TYPE_UNDEFINED 0
#define NALU_TYPE_P 1
#define NALU_TYPE_SPS 7
#define NALU_TYPE_PPS 8
#define NALU_TYPE_SEI 6
#define NALU_TYPE_IDR 5
#define NALU_TYPE_STAPA 24
#define NALU_TYPE_FUA 28
WasmDecoder DECODER;

map<int, deque<buffer_data *> *> rtpmap; // KEY CID
map<int, MYIOContext *> IOContextMap;		   // KEY CID
map<int, RTPVideoStatistics> rtpStatsMap;      // KEY CID - RTP统计信息

int DST_WIDTH = 0;
int DST_HEIGHT = 0;

list<AVPacket *> packetlist;
extern "C"
{
	void InitDecoder(int mode, VideoDecoderCallback video_callback, AudioDecoderCallback audio_callback, RtpDemuxCallback demux_callback)
	{

		DECODER.DecodingMode = mode;

		// video
		DECODER.VideoCodec = avcodec_find_decoder(AV_CODEC_ID_H264);
		DECODER.VideoCtx = avcodec_alloc_context3(DECODER.VideoCodec);

		DECODER.HevcCodec = avcodec_find_decoder(AV_CODEC_ID_HEVC);
		DECODER.HevcCtx = avcodec_alloc_context3(DECODER.HevcCodec);

		// audio
		DECODER.AudioCodec = avcodec_find_decoder(AV_CODEC_ID_AMR_NB);
		DECODER.AudioParserCtx = av_parser_init(DECODER.AudioCodec->id);
		DECODER.AudioCtx = avcodec_alloc_context3(DECODER.AudioCodec);

		int ret = avcodec_open2(DECODER.AudioCtx, DECODER.AudioCodec, NULL);
		if (ret < 0)
		{
			printf("init_decoder : Could not open AMR codec: %s\n", av_err2str(ret));
		}

		DECODER.AudioCodecPCMU = avcodec_find_decoder(AV_CODEC_ID_PCM_MULAW);
		DECODER.AudioParserCtxPCMU = av_parser_init(DECODER.AudioCodecPCMU->id);
		DECODER.AudioCtxPCMU = avcodec_alloc_context3(DECODER.AudioCodecPCMU);
		av_channel_layout_default(&DECODER.AudioCtxPCMU->ch_layout, 1);

		DECODER.AudioCtxPCMU->sample_fmt = AV_SAMPLE_FMT_S16;  // Input format is 16-bit PCM
		DECODER.AudioCtxPCMU->sample_rate = 8000;              // Sample rate 8000 Hz
		DECODER.AudioCtxPCMU->bit_rate = 64000;                // Bitrate 64 kbps

		ret = avcodec_open2(DECODER.AudioCtxPCMU, DECODER.AudioCodecPCMU, NULL);
		if (ret < 0)
		{
			printf("init_decoder : Could not open PCMU codec: %s\n", av_err2str(ret));
		}

		DECODER.AudioCodecPCMA = avcodec_find_decoder(AV_CODEC_ID_PCM_ALAW);
		DECODER.AudioParserCtxPCMA = av_parser_init(DECODER.AudioCodecPCMA->id);
		DECODER.AudioCtxPCMA = avcodec_alloc_context3(DECODER.AudioCodecPCMA);
		av_channel_layout_default(&DECODER.AudioCtxPCMA->ch_layout, 1);

		DECODER.AudioCtxPCMA->sample_fmt = AV_SAMPLE_FMT_S16;  // Input format is 16-bit PCM
		DECODER.AudioCtxPCMA->sample_rate = 8000;              // Sample rate 8000 Hz
		DECODER.AudioCtxPCMA->bit_rate = 64000;                // Bitrate 64 kbps

		ret = avcodec_open2(DECODER.AudioCtxPCMA, DECODER.AudioCodecPCMA, NULL);
		if (ret < 0)
		{
			printf("init_decoder : Could not open PCMA codec: %s\n", av_err2str(ret));
		}
		//DECODER.VideoCtx->thread_count = 4;
		//DECODER.HevcCtx->thread_count = 4;//需要开启wasm多线程支持

		avcodec_open2(DECODER.VideoCtx, DECODER.VideoCodec, NULL);
		avcodec_open2(DECODER.HevcCtx, DECODER.HevcCodec, NULL);
		DECODER.VideoFrame = av_frame_alloc();

		DECODER.AudioFrame = av_frame_alloc();
		DECODER.VideoFrame->format = AV_PIX_FMT_YUV420P;
		DECODER.AVPkt = av_packet_alloc();

		DECODER.VideoCallback = video_callback;
		DECODER.AudioCallback = audio_callback;
		DECODER.RtpDemuxCallback = demux_callback;
		DECODER.IsFirstIFrame = false;
		printf("Create decoder success! Compiled on: %s\n", COMPILE_TIME);
	}
}

void decoder_audio_to_pcma(uint8_t *buffer, int data_size, uint32_t pts, int cid, int pytype)
{
	// AMR 载荷首字节为 CMR（编解码模式请求），需要跳过；
	// PCMU/PCMA 为纯 G.711 字节流，跳首字节会导致每包丢失一个采样点
	int offset = (pytype == RTP_PAYLOAD_TYPE_AMR) ? 1 : 0;
	if (data_size <= offset)
	{
		return;
	}

	AVPacket pkt;
	if (av_new_packet(&pkt, data_size - offset) < 0)
	{
		fprintf(stderr, "Failed to allocate packet data\n");
		return;
	}

	memcpy(pkt.data, buffer + offset, data_size - offset);
	pkt.size = data_size - offset;
	pkt.pts = pts;
	pkt.dts = pts;
	AVCodecContext *DecodeCtx = nullptr;

	if (pytype == RTP_PAYLOAD_TYPE_AMR)
	{
		DecodeCtx = DECODER.AudioCtx;
		audio_wasm_printf("use amr decoder\n");
	}
	else if (pytype == RTP_PAYLOAD_TYPE_PCMU)
	{
		DecodeCtx = DECODER.AudioCtxPCMU;
		audio_wasm_printf("use pcmu decoder\n");
	}
	else if (pytype == RTP_PAYLOAD_TYPE_PCMA)
	{
		DecodeCtx = DECODER.AudioCtxPCMA;
		audio_wasm_printf("use pcma decoder\n");
	}
	int ret;
	// Send the packet to the decoder
	ret = avcodec_send_packet(DecodeCtx, &pkt);
	if (ret < 0 && ret != AVERROR_EOF)
	{
		char err_buf[AV_ERROR_MAX_STRING_SIZE] = {0};
		av_strerror(ret, err_buf, sizeof(err_buf));
		audio_wasm_printf("decoder_audio_to_pcma avcodec_send_packet Error %s\n", err_buf);
		av_packet_unref(&pkt);
		return;
	}

	// Receive the decoded audio frame
	ret = avcodec_receive_frame(DecodeCtx, DECODER.AudioFrame);
	if (ret < 0 && ret != AVERROR(EAGAIN))
	{
		char err_buf[AV_ERROR_MAX_STRING_SIZE] = {0};
		av_strerror(ret, err_buf, sizeof(err_buf));
		audio_wasm_printf("decoder_audio_to_pcma avcodec_receive_frame Error %s\n", err_buf);
		av_packet_unref(&pkt);
		return;
	}

	// Get audio properties
	int sample_rate = DecodeCtx->sample_rate;
	int channels = DecodeCtx->ch_layout.nb_channels;
	int nb_samples = DECODER.AudioFrame->nb_samples;

	// Allocate buffer for a full frame of audio samples
	int frame_size = nb_samples * channels * sizeof(int16_t); // Assuming 16-bit PCM
	vector<uint8_t> frame_buffer(frame_size);

	if (DECODER.AudioFrame->format == AV_SAMPLE_FMT_FLTP)
	{
		// Handle planar float PCM -> Convert to interleaved 16-bit PCM
		float **data = (float **)DECODER.AudioFrame->data;
		int16_t *dst = (int16_t *)frame_buffer.data();
		for (int i = 0; i < nb_samples; i++)
		{
			for (int ch = 0; ch < channels; ch++)
			{
				float sample = data[ch][i];
				dst[i * channels + ch] = (int16_t)(sample * 32767.0f);
			}
		}
	}
	else if (DECODER.AudioFrame->format == AV_SAMPLE_FMT_S16)
	{
		// Handle interleaved 16-bit PCM directly
		memcpy(frame_buffer.data(), DECODER.AudioFrame->data[0], frame_size);
	}
	else if (DECODER.AudioFrame->format == AV_SAMPLE_FMT_U8)
	{
		uint8_t *src = (uint8_t *)DECODER.AudioFrame->data[0];
		int16_t *dst = (int16_t *)frame_buffer.data();

		for (int i = 0; i < nb_samples; i++)
		{
			dst[i] = (int16_t)(src[i] - 128) * 256;
		}
	}
	else
	{
		fprintf(stderr, "Unsupported audio format\n");
		av_frame_unref(DECODER.AudioFrame);
		av_packet_unref(&pkt);
		return;
	}
	audio_wasm_printf("decoder_audio_to_pcma audio_decoder_callback size %d data:", frame_size);
	auto mydata = frame_buffer.data();

	// Call the callback function with the full frame of audio
	DECODER.AudioCallback(frame_buffer.data(), frame_size, cid);
	av_packet_unref(&pkt);

	// Unreference the frame
	av_frame_unref(DECODER.AudioFrame);
}

int PushAudioRTPPacket(uint8_t *buffer, size_t length, int cid, int pytype)
{
	auto rtp_header = (RTP_FIXED_HEADER *)buffer;
	audio_wasm_printf("PushAudioRTPPacket rtp seq %d timestamp %d\n", htons(rtp_header->seq_no), htonl(rtp_header->timestamp));
	if (length < RTP_HEADER_SIZE)
	{
		return -1;
	}

	uint8_t rtp_version = (buffer[0] >> 6) & 0x03;
	if (rtp_version != 2)
	{
		return -1;
	}

	uint8_t csrc_count = buffer[0] & 0x0F;
	bool extension = (buffer[0] & 0x10) != 0;
	bool padding = (buffer[0] & 0x20) != 0;

	size_t header_size = RTP_HEADER_SIZE + (csrc_count * 4);
	if (extension)
	{
		header_size += 4;
		if (length > header_size)
		{
			uint16_t ext_length = ntohs(*(uint16_t *)(buffer + header_size - 2));
			header_size += ext_length * 4;
		}
	}

	if (length <= header_size)
	{
		return -1;
	}

	size_t rtp_payload_size = length - header_size;
	if (padding)
	{
		uint8_t padding_length = buffer[length - 1];
		rtp_payload_size -= padding_length;
	}
	uint32_t rtp_timestamp = htons(rtp_header->timestamp);
	uint32_t rtp_time_base = 90000;
	uint32_t audio_sample_rate = 8000;

	uint64_t pts = (uint64_t)rtp_timestamp * 1000 / rtp_time_base * audio_sample_rate;

	decoder_audio_to_pcma(buffer + header_size, rtp_payload_size, pts, cid, pytype);

	return 0;
}

extern "C"
{
	void StopRTPParse(int cid)
	{
		auto rtpitem = rtpmap.find(cid);
		if (rtpitem != rtpmap.end())
		{
			delete rtpitem->second;
			rtpmap.erase(rtpitem);
		}
		
		// 清除统计信息
		auto stats_item = rtpStatsMap.find(cid);
		if (stats_item != rtpStatsMap.end())
		{
			rtpStatsMap.erase(stats_item);
		}
	}
}

void assemble_avc_nalu(unsigned char *data, int *size, unsigned char *buf, int len)
{
	const unsigned char start_sequence[] = { 0, 0, 0, 1 };
	unsigned char nal, type;

	if (data == NULL || buf == NULL || size == NULL)
	{
		return;
	}
	if (len <= 0)
	{
		return;
	}

	nal = buf[0];
	type = nal & 0x1f;

	int spos = *size;
	int eflag = 0;
	switch (type)
	{
	case NALU_TYPE_SPS://SPS
	case NALU_TYPE_PPS://PPS
		memcpy(data + spos, start_sequence, sizeof(start_sequence));
		spos += sizeof(start_sequence);
		memcpy(data + spos, buf, len);
		spos += len;
		break;
	case NALU_TYPE_P://P
	case NALU_TYPE_IDR://IDR
		{
			memcpy(data + spos, start_sequence, sizeof(start_sequence));
			spos += sizeof(start_sequence);
			memcpy(data + spos, buf, len);
			spos += len;
		}
		break;
	case NALU_TYPE_STAPA:
		buf++;
		len--;
		{
			unsigned char *src = buf;
			int src_len = len;

			while (src_len > 2)
			{
				unsigned short nal_size = (src[0] << 8) | src[1];
				src += 2;
				src_len -= 2;

				if (nal_size <= src_len)
				{
					memcpy(data + spos, start_sequence, sizeof(start_sequence));
					spos += sizeof(start_sequence);

					memcpy(data + spos, src, nal_size);
					spos += nal_size;

					src += nal_size;
					src_len -= nal_size;
				}
				else
				{
					break;
				}
			}
		}
		break;

	case NALU_TYPE_FUA:
		buf++;
		len--;
		if (len > 1)
		{
			unsigned char fu_indicator = nal;
			unsigned char fu_header = *buf;
			unsigned char start_bit = fu_header >> 7;
			unsigned char nal_type = fu_header & 0x1f;
			unsigned char reconstructed_nal;

			reconstructed_nal = fu_indicator & 0xe0;
			reconstructed_nal |= nal_type;
			buf++;
			len--;

			if (start_bit)
			{
				memcpy(data + spos, start_sequence, sizeof(start_sequence));
				spos += sizeof(start_sequence);
				data[spos] = reconstructed_nal;
				spos += sizeof(nal);
			}
			else if (0 == *size)
			{
				eflag = 6;
				break;
			}
			if (len > 0)
				memcpy(data + spos, buf, len);
			spos += len;
		}
		break;

	default:
		break;
	}
	*size = spos;
}
void assemble_hecv_nalu(unsigned char *data, int *size, unsigned char *buf, int len)
{
	static const char start_sequence[] = {0, 0, 0, 1};

	if (data == NULL || buf == NULL)
	{
		return;
	}
	if (len < (int)(sizeof(HEVC_NAL_HEADER) + 1))
	{
		return;
	}

	unsigned short temp = ntohs(*((unsigned short *)buf));
	HEVC_NAL_HEADER *nal_header = (HEVC_NAL_HEADER *)&temp;

	int ret = 0;

	if (nal_header->TYPE > 50)
	{
		return;
	}

	switch (nal_header->TYPE)
	{
	/*1. VPS, SPS, PPS, SEI  and  single NAL unit packet. or if(nal_type <= 40)*/
	case 32:
	case 33:
	case 34:
	case 39:
	default:
		memcpy(data + *size, start_sequence, sizeof(start_sequence));
		memcpy(data + *size + sizeof(start_sequence), buf, len);
		*size += (sizeof(start_sequence) + len);
		break;

	/* 2.aggregated packet (AP) - with two or more NAL units. PT (2bytes) +    size1(2bytes)+head1(2bytes)+data1  +    size2(2bytes)+head2(2bytes)+data2*/
	case 48:
		/* TBD */
		break;

	/* 3.fragmentation unit (FU). S:first FU;   E:last FU;  TYPE: nal type*/
	case 49:
		buf += sizeof(HEVC_NAL_HEADER);
		len -= sizeof(HEVC_NAL_HEADER);

		HEVC_FU_HEADER *fu_header = (HEVC_FU_HEADER *)buf;

		buf += sizeof(HEVC_FU_HEADER);
		len -= sizeof(HEVC_FU_HEADER);

		if (len <= 0)
		{
			return;
		}

		if ((fu_header->S == 1) && (fu_header->E == 1))
		{
			return;
		}

		if (fu_header->S == 1)
		{
			nal_header->TYPE = fu_header->TYPE;
			temp = htons(temp);

			memcpy(data + *size, start_sequence, sizeof(start_sequence));
			memcpy(data + *size + sizeof(start_sequence), nal_header, sizeof(HEVC_NAL_HEADER));
			memcpy(data + *size + sizeof(start_sequence) + sizeof(HEVC_NAL_HEADER), buf, len);
			*size += sizeof(start_sequence) + sizeof(HEVC_NAL_HEADER) + len;
		}
		else
		{
			memcpy(data + *size, buf, len);
			*size += len;
		}

		break;
	}
}

void parse_rtp_packet(int payload_type, deque<buffer_data *> &packlist, char **out, int &out_size)
{
	static const int OUT_MAX_SIZE = 2 * 1024 * 1024;
	// static const char start_code[] = { 0x00, 0x00, 0x00, 0x01 };
	*out = new char[OUT_MAX_SIZE];
	out_size = 0;

	for (buffer_data *buff : packlist)
	{
		if (out_size > OUT_MAX_SIZE)
		{
			printf("no more buff to store rtp data");
			delete[] *out;
			*out = nullptr;
			return;
		}
		auto origin = buff->buf + sizeof(RTP_FIXED_HEADER);
		auto origin_size = buff->size - sizeof(RTP_FIXED_HEADER);
		char nal_type = origin[0] & 0x1f;
		if (payload_type == RTP_PAYLOAD_TYPE_H264)
		{
			assemble_avc_nalu((unsigned char *)(*out), &out_size, (unsigned char *)origin, origin_size);
		}
		else if (payload_type == RTP_PAYLOAD_TYPE_H265)
		{
			assemble_hecv_nalu((unsigned char *)(*out), &out_size, (unsigned char *)origin, origin_size);
		}
		delete buff;
	}
	packlist.clear();
}

vector<vector<uint8_t>> extractNALUs(const vector<uint8_t> &inputData)
{
	vector<vector<uint8_t>> nalus;
	size_t offset = 0;

	while (offset < inputData.size())
	{
		if (offset + 3 < inputData.size() && inputData[offset] == 0x00 && inputData[offset + 1] == 0x00 &&
			(inputData[offset + 2] == 0x00 && inputData[offset + 3] == 0x01 || inputData[offset + 2] == 0x01))
		{

			offset += (inputData[offset + 2] == 0x01) ? 3 : 4;
		}

		uint8_t nalType = inputData[offset] & 0x1F;
		size_t nalSize = 0;

		size_t nalStart = offset;
		while (offset < inputData.size() - 3)
		{
			if (inputData[offset] == 0x00 && inputData[offset + 1] == 0x00 &&
				(inputData[offset + 2] == 0x00 && inputData[offset + 3] == 0x01 || inputData[offset + 2] == 0x01))
			{
				nalSize = offset - nalStart;
				break;
			}
			offset++;
		}

		if (nalSize == 0)
		{
			nalSize = inputData.size() - nalStart;
		}

		vector<uint8_t> naluData(inputData.begin() + nalStart, inputData.begin() + nalStart + nalSize);
		nalus.push_back(naluData);
		offset += 4;
	}

	return nalus;
}

void extractFrames(const vector<uint8_t> &inputData, uint32_t rtp_timestamp)
{
	uint8_t nalType = inputData[4] & 0x1F;
	video_wasm_printf("extractFrames   nalType %d", nalType);
	if (nalType == 5 || nalType == 6 || nalType == 7 || nalType == 8)
	{
		DECODER.IsFirstIFrame = true;
	}

	if (!DECODER.IsFirstIFrame)
		return;
	if (nalType == NALU_TYPE_P)
	{
		DECODER.RtpDemuxCallback((uint8_t *)inputData.data(), inputData.size(), nalType, rtp_timestamp);
		return;
	}
	else if (nalType == NALU_TYPE_SPS || nalType == NALU_TYPE_PPS || nalType == NALU_TYPE_IDR || nalType == NALU_TYPE_SEI)
	{
		DECODER.RtpDemuxCallback((uint8_t *)inputData.data(), inputData.size(), NALU_TYPE_IDR, rtp_timestamp);
		return;
	}
}

vector<vector<uint8_t>> extractH265NALUs(const vector<uint8_t> &inputData)
{
	vector<vector<uint8_t>> nalus;
	size_t offset = 0;

	while (offset < inputData.size())
	{
		if (offset + 3 < inputData.size() && inputData[offset] == 0x00 && inputData[offset + 1] == 0x00 &&
			(inputData[offset + 2] == 0x00 && inputData[offset + 3] == 0x01 || inputData[offset + 2] == 0x01))
		{

			offset += (inputData[offset + 2] == 0x01) ? 3 : 4;
		}

		uint8_t nalType = inputData[offset] & 0x1F;
		size_t nalSize = 0;

		size_t nalStart = offset;
		while (offset < inputData.size() - 3)
		{
			if (inputData[offset] == 0x00 && inputData[offset + 1] == 0x00 &&
				(inputData[offset + 2] == 0x00 && inputData[offset + 3] == 0x01 || inputData[offset + 2] == 0x01))
			{
				nalSize = offset - nalStart;
				break;
			}
			offset++;
		}

		if (nalSize == 0)
		{
			nalSize = inputData.size() - nalStart;
		}

		vector<uint8_t> naluData(inputData.begin() + nalStart, inputData.begin() + nalStart + nalSize);
		nalus.push_back(naluData);
		offset += 4;
	}

	return nalus;
}
void extractFramesH265(const vector<uint8_t> &inputData, uint32_t rtp_timestamp)
{
	uint8_t nalType = (inputData[4] & 0x7E) >> 1;
	if (nalType == 32 && !DECODER.IsFirstIFrame)
	{
		printf("recv fist VPS \n");
		DECODER.IsFirstIFrame = true;
	}

	if (!DECODER.IsFirstIFrame)
		return;
	if (nalType == 32 || nalType == 33 || nalType == 34 || nalType == 19)
	{
		DECODER.RtpDemuxCallback((uint8_t *)inputData.data(), inputData.size(), 19, rtp_timestamp);
	}
	else
	{
		DECODER.RtpDemuxCallback((uint8_t *)inputData.data(), inputData.size(), nalType, rtp_timestamp);
	}
	return;
}

extern "C"
{
	int last_ts;
	void PushVideoRTPPacket(int cid, char *data, int length)
	{
		auto rtp_header = (RTP_FIXED_HEADER *)data;
		
		if (rtp_header->payload == RTP_PAYLOAD_TYPE_AMR || rtp_header->payload == RTP_PAYLOAD_TYPE_PCMU || rtp_header->payload == RTP_PAYLOAD_TYPE_PCMA)
		{
			uint8_t *payload = nullptr;
			size_t payloadsize;
			PushAudioRTPPacket((uint8_t *)data, length, cid, rtp_header->payload);
			return;
		}
		if (rtp_header->payload != RTP_PAYLOAD_TYPE_H264 && rtp_header->payload != RTP_PAYLOAD_TYPE_H265)
		{
			video_wasm_printf("###########Receive Unknown payload %d\n", rtp_header->payload);
			return;
		}
		
		// 更新RTP统计信息（仅针对视频包）
		uint16_t seq_no = ntohs(rtp_header->seq_no);
		uint32_t rtp_timestamp = ntohl(rtp_header->timestamp);
		auto stats_iter = rtpStatsMap.find(cid);
		if (stats_iter == rtpStatsMap.end()) {
			rtpStatsMap[cid] = RTPVideoStatistics();
			stats_iter = rtpStatsMap.find(cid);
		}
		stats_iter->second.update(seq_no, rtp_timestamp, length);
		uint8_t nalType = (data[12] & 0x7E) >> 1;
		timing_wasm_printf("###########Receive RTP Packet seqno %d nalType %d\n", ntohs(rtp_header->seq_no), nalType);
		
		buffer_data *p_buf = new buffer_data();
		p_buf->size = length;
		memcpy(p_buf->buf, data, length);

		auto item = rtpmap.find(cid);
		if (item == rtpmap.end())
		{
			deque<buffer_data *> *rtp_packetlist = new deque<buffer_data *>();
			rtp_packetlist->push_back(p_buf);
			rtpmap.insert(make_pair(cid, rtp_packetlist));
			last_ts = rtp_timestamp;
		}
		else
		{
			auto rtp_packetlist = item->second;

			if (rtp_timestamp != last_ts)
			{
				timing_wasm_printf("###########parse RTP Packet seqno %d nalType %d\n", ntohs(rtp_header->seq_no), nalType);
				int rtp_payload_type = rtp_header->payload;
				video_wasm_printf("PushVideoRTPPacket rtp_payload_type:%d marker %d DecodingMode %d\n ", rtp_payload_type, rtp_header->marker, DECODER.DecodingMode);
				char *out{ nullptr };
				int out_size{ 0 };
				
				auto rtp_packetlist = item->second;
				timing_wasm_printf("parse_rtp_packet begin");
				parse_rtp_packet(rtp_payload_type, *rtp_packetlist, &out, out_size);
				timing_wasm_printf("parse_rtp_packet end");
				if (DECODER.DecodingMode == 1)
				{
					vector<uint8_t> inputData(out, out + out_size);
					if (rtp_payload_type == RTP_PAYLOAD_TYPE_H264)
					{
						extractFrames(inputData, rtp_timestamp);
					}
					else if (rtp_payload_type == RTP_PAYLOAD_TYPE_H265)
					{
						timing_wasm_printf("extractFramesH265 begin");
						extractFramesH265(inputData, rtp_timestamp);
						timing_wasm_printf("extractFramesH265 end");
					}
				}
				else
				{
					timing_wasm_printf("decode_buffer begin");
					decode_buffer((uint8_t *)out, out_size, rtp_payload_type, rtp_timestamp);
					timing_wasm_printf("decode_buffer end");
				}
				delete[] out;	
			}
			last_ts = rtp_timestamp;
			rtp_packetlist->push_back(p_buf);
			if (rtp_packetlist->size() >= 200)
			{
				printf("rtp_packetlist->size() >= 200 \n");
			}
		}
	}
}

extern "C"
{
	int GetFirstRTPPacket(int ssrc, char *rtppkt)
	{
		RTP_FIXED_HEADER *rtp_hdr;
		rtp_hdr = (RTP_FIXED_HEADER *)rtppkt;
		rtp_hdr->payload = 0;
		rtp_hdr->version = 2;
		rtp_hdr->ssrc = htonl(ssrc);
		rtp_hdr->marker = 1;
		rtp_hdr->extension = 0;
		rtp_hdr->padding = 0;
		rtp_hdr->csrc_len = 0;
		rtp_hdr->seq_no = 0;
		rtp_hdr->timestamp = 0;

		return 0;
	}
}
int findStartCode(const uint8_t *data, int length, int &startcodelen)
{
	for (int i = 0; i < length - 3; ++i)
	{
		if (data[i] == 0x00 && data[i + 1] == 0x00 && data[i + 2] == 0x00 && data[i + 3] == 0x01)
		{
			startcodelen = 4;
			return i;
		}
		if (data[i] == 0x00 && data[i + 1] == 0x00 && data[i + 2] == 0x01)
		{
			startcodelen = 3;
			return i;
		}
	}
	return -1;
}
// �ж�NAL�����Ƿ�ᱻ�������(1/5/6/7/8)������������֡ĩɨ�蹲�ã��������������Ӳ���벻ͬ��
static bool isSendableNaluType(uint8_t nal_type)
{
	return (nal_type == 1 || nal_type == 5 || nal_type == 6 || nal_type == 7 || nal_type == 8);
}


void decode_buffer(uint8_t *buffer, int data_size, int rtp_payload_type, uint32_t timestamp)
{
	// H265解码：检测并处理多组VPS/SPS/PPS的情况
	if (rtp_payload_type == RTP_PAYLOAD_TYPE_H265)
	{
		// 查找所有VPS(type=32)的位置，检测是否有多组参数集
		int vps_count = 0;
		int last_vps_pos = -1;
		
		for (int i = 0; i < data_size - 4; i++)
		{
			// 查找起始码
			if ((buffer[i] == 0x00 && buffer[i+1] == 0x00 && buffer[i+2] == 0x00 && buffer[i+3] == 0x01) ||
			    (buffer[i] == 0x00 && buffer[i+1] == 0x00 && buffer[i+2] == 0x01))
			{
				int start_code_len = (buffer[i+2] == 0x01) ? 3 : 4;
				int nalu_header_pos = i + start_code_len;
				
				if (nalu_header_pos + 2 <= data_size)
				{
					uint8_t nalu_type = (buffer[nalu_header_pos] & 0x7E) >> 1;
					if (nalu_type == 32) // VPS
					{
						vps_count++;
						last_vps_pos = i; // 记录最后一个VPS的位置
						video_wasm_printf("decode_buffer found VPS at position %d, count=%d\n", i, vps_count);
					}
				}
			}
		}
		
		// 如果检测到多组VPS（表示有多组参数集）
		if (vps_count > 1 && last_vps_pos > 0)
		{
			video_wasm_printf("decode_buffer detected %d VPS, using data from last VPS at pos %d\n", 
			                  vps_count, last_vps_pos);
			
			// 只从最后一组VPS开始解码，跳过前面不完整或错误的参数集
			AVPacket pkt;
			int new_size = data_size - last_vps_pos;
			if (av_new_packet(&pkt, new_size) < 0)
			{
				printf("decode_buffer Failed to allocate packet data\n");
				return;
			}
			
			memcpy(pkt.data, buffer + last_vps_pos, new_size);
			pkt.size = new_size;
			decode_packet(DECODER.HevcCtx, DECODER.VideoFrame, &pkt, timestamp);
			av_packet_unref(&pkt);
		}
		else
		{
			// 正常情况：只有一组参数集，直接解码整个buffer
			AVPacket pkt;
			if (av_new_packet(&pkt, data_size) < 0)
			{
				printf("decode_buffer Failed to allocate packet data\n");
				return;
			}
			
			memcpy(pkt.data, buffer, data_size);
			pkt.size = data_size;
			decode_packet(DECODER.HevcCtx, DECODER.VideoFrame, &pkt, timestamp);
			av_packet_unref(&pkt);
		}
	}
	else if (rtp_payload_type == RTP_PAYLOAD_TYPE_H264)
	{
		AVPacket pkt;
		if (av_new_packet(&pkt, data_size) < 0)
		{
			printf("decode_buffer Failed to allocate packet data\n");
			return;
		}

		memcpy(pkt.data, buffer, data_size);
		pkt.size = data_size;
		decode_packet(DECODER.VideoCtx, DECODER.VideoFrame, &pkt, timestamp);
		av_packet_unref(&pkt);
	}
	else
	{
		printf("decode_buffer rtp_payload_type is unknown (%d)\n", rtp_payload_type);
	}
}

void output_yuv_buffer(AVFrame *frame, uint32_t timestamp)
{
	int width, height, frame_size;
	uint8_t *yuv_buffer = NULL;
	width = frame->width;
	height = frame->height;

	frame_size = av_image_get_buffer_size((AVPixelFormat)frame->format, width, height, 1);

	video_wasm_printf("output_yuv_buffer start  frame_size=%d\n", frame_size);
	yuv_buffer = (uint8_t *)av_mallocz(frame_size * sizeof(uint8_t));

	int i, j, k;

	for (i = 0; i < height; i++)
	{
		memcpy(yuv_buffer + width * i,
			   frame->data[0] + frame->linesize[0] * i,
			   width);
	}
	for (j = 0; j < height / 2; j++)
	{
		memcpy(yuv_buffer + width * i + width / 2 * j,
			   frame->data[1] + frame->linesize[1] * j,
			   width / 2);
	}
	for (k = 0; k < height / 2; k++)
	{
		memcpy(yuv_buffer + width * i + width / 2 * j + width / 2 * k,
			   frame->data[2] + frame->linesize[2] * k,
			   width / 2);
	}

	video_wasm_printf("video_decoder_callback start, width=%d, height = %d\n", width, height);
	timing_wasm_printf("VideoCallback begin");
	DECODER.VideoCallback(yuv_buffer, frame_size, frame->pts, width, height, timestamp);
	timing_wasm_printf("VideoCallback end");
	av_free(yuv_buffer);
}

int decode_packet(AVCodecContext *ctx, AVFrame *frame, AVPacket *pkt, uint32_t timestamp)
{
	video_wasm_printf("decode_packet start\n");
	int ret = 0;
	ret = avcodec_send_packet(ctx, pkt);
	if (ret < 0)
	{
		return ret;
	}

	while (ret >= 0)
	{
		ret = avcodec_receive_frame(ctx, frame);
		if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF)
		{
			break;
		}
		else if (ret < 0)
		{
			// handle error
			break;
		}

		output_yuv_buffer(frame, timestamp);
		av_frame_unref(frame);
	}
	return ret;
}

extern "C"
{
	void PushAvcStream(unsigned char *data, int length, int ssrc)
	{
		if (data == NULL || length <= 0)
		{
			printf("Invalid input to PushAvcStream.\n");
			return;
		}
		video_wasm_printf("PushAvcStream begin: length = %d\n", length);
		int pos = 0;
		int startCodeLen = 0;
		static unsigned char startCode[4] = {0x00, 0x00, 0x00, 0x01};
		while (pos < length)
		{
			findStartCode(data + pos, length - pos, startCodeLen);
			if (startCodeLen == 0)
			{
				break;
			}

			pos += startCodeLen;

			int nalu_end = pos;
			while (nalu_end < length && (data[nalu_end] != 0x00 || data[nalu_end + 1] != 0x00 || data[nalu_end + 2] != 0x00 || data[nalu_end + 3] != 0x01) &&
				   (data[nalu_end] != 0x00 || data[nalu_end + 1] != 0x00 || data[nalu_end + 2] != 0x01))
			{
				nalu_end++;
			}

			uint8_t nalu_type = data[pos] & 0x1F;

			if (isSendableNaluType(nalu_type))
			{
				// ���ɨ�裬�������滹���ڻᱻ�����NAL(1/5/6/7/8)ʱ���з�ĩNAL��
				// AUD(9)/���(12)�Ȳ��ᱻ�����NAL������Ϊ֡ĩ�ж����ݣ�
				// ����֡βǡΪ����NALʱ��֡��marker�����ն��޷���֡(RFC3550/RFC6184)
				bool has_more_sent_nal = false;
				int scan = nalu_end;
				while (scan < length)
				{
					int next_sc_len = 0;
					int next_off = findStartCode(data + scan, length - scan, next_sc_len);
					if (next_off < 0)
					{
						break;
					}
					int next_hdr = scan + next_off + next_sc_len;
					if (next_hdr >= length)
					{
						break;
					}
					uint8_t next_type = data[next_hdr] & 0x1F;
					if (isSendableNaluType(next_type))
					{
						has_more_sent_nal = true;
						break;
					}
					scan = next_hdr;
				}
				bool is_last_nal = !has_more_sent_nal;
				int nalu_size = nalu_end - pos;

				AVPacket pkt;
				if (av_new_packet(&pkt, nalu_size) < 0)
				{
					fprintf(stderr, "Failed to allocate packet data\n");
					return;
				}
				memcpy(pkt.data, startCode, 4);
				memcpy(pkt.data + 4, data + pos, nalu_size);
				pkt.size = nalu_size + 4;
				for (int i = 0; i < 8; i++)
				{
					video_wasm_printf("%02x", pkt.data[i]);
					video_wasm_printf(" ");
				}
				video_wasm_printf("len=%d\n", pkt.size);

				WebH264ToRTP(&pkt, ssrc, is_last_nal);
				av_packet_unref(&pkt);
			}

			pos = nalu_end;
		}
	}
}

extern "C"
{
	void SetPreferVideoFrameSize(int dst_width, int dst_height)
	{
		printf("ready to set size dst_width = %d, dst_height = %d", dst_width, dst_height);
		DST_WIDTH = dst_width;
		DST_HEIGHT = dst_height;
	}
};

extern "C"
{
	void SetWasmLogFlag(int scope, int flag)
	{
		// 检查flag是否为0或1，如果不是，则打印不支持的参数并返回
		if (flag != 0 && flag != 1)
		{
			printf("Unsupported parameters: flag = %d\n", flag);
			return;
		}

		const char *status = (flag == 1) ? "ON" : "OFF";

		switch (scope)
		{
		case AUDIO_LOG:
			printf("Adjust audio log %s\n", status);
			set_audio_log_enabled(flag == 1);
			break;
		case VIDEO_LOG:
			printf("Adjust video log %s\n", status);
			set_video_log_enabled(flag == 1);
			break;
		case TIMING_LOG:
			printf("Adjust timing log %s\n", status);
			set_timing_log_enabled(flag == 1);
			break;
		default:
			printf("Unsupported parameters: scope = %d, flag = %d\n", scope, flag);
			break;
		}
	}
};

extern "C"
{
	// 获取指定cid的所有统计信息（返回格式化的字符串）
	// 注意：返回的是静态缓冲区，调用者需要立即使用或复制
	const char* GetVideoStatistics(int cid)
	{
		static char stats_buffer[512];
		auto stats_iter = rtpStatsMap.find(cid);
		if (stats_iter != rtpStatsMap.end())
		{
			const RTPVideoStatistics& stats = stats_iter->second;
				// 数据返回格式 方便上层解析 CID|码率(单位kbps)|帧率|丢包率
				snprintf(stats_buffer, sizeof(stats_buffer),
					"%d|%.2f|%.2f|%.2f",
					cid, stats.bitrate_bps / 1000.0, stats.framerate_fps, stats.packet_loss_rate);
			return stats_buffer;
		}
		snprintf(stats_buffer, sizeof(stats_buffer), "cid not found (cid:%d)", cid);
		return stats_buffer;
	}
	
	// 重置指定cid的统计信息
	void ResetVideoStatistics(int cid)
	{
		auto stats_iter = rtpStatsMap.find(cid);
		if (stats_iter != rtpStatsMap.end())
		{
			stats_iter->second.reset();
		}
	}
};
