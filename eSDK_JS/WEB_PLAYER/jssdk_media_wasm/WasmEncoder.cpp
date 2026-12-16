#include "global.h"
#include "wasm_printf.h"

WasmEncoder ENCODER;
#define RTP_MTU_LEN 1400

extern "C"
{
	int InitEncoder(EncoderCallback callback, int width, int height, int framerate)
	{
		int ret;
		ENCODER.VideoCodec = avcodec_find_encoder(AV_CODEC_ID_H264);
		ENCODER.VideoCtx = avcodec_alloc_context3(ENCODER.VideoCodec);
		if (!ENCODER.VideoCtx)
		{
			printf("Could not allocate video codec context\n");
			fprintf(stderr, "Could not allocate video codec context\n");
			return -1;
		}

		ENCODER.VideoCtx->bit_rate = 500000; // è®¾ç½®ç çŽ‡ä¸º1000kbpsï¼ˆæ ¹æ®å®žé™…éœ€æ±‚è°ƒæ•´ï¼‰
		ENCODER.VideoCtx->width = width;
		ENCODER.VideoCtx->height = height;
		ENCODER.VideoCtx->time_base = {1, 25};
		ENCODER.VideoCtx->framerate = {25, 1};
		ENCODER.VideoCtx->gop_size = 30;
		ENCODER.VideoCtx->max_b_frames = 0;
		ENCODER.VideoCtx->pix_fmt = AV_PIX_FMT_YUV420P;
		ENCODER.framenum = 0;
		av_opt_set(ENCODER.VideoCtx->priv_data, "preset", "ultrafast", 0);
		av_opt_set(ENCODER.VideoCtx->priv_data, "tune", "zerolatency", 0);
		av_opt_set(ENCODER.VideoCtx->priv_data, "crf", "28", 0);
		av_opt_set(ENCODER.VideoCtx->priv_data, "lag-in-frames", "1", 0);
		//av_opt_set(ENCODER.VideoCtx->priv_data, "force_key_frames", "1", 0);
		av_opt_set(ENCODER.VideoCtx->priv_data, "weightb", "0", 0);

		av_opt_set_int(ENCODER.VideoCtx, "bframes", 0, 0);
		ENCODER.VideoCtx->profile = FF_PROFILE_H264_MAIN;
		ENCODER.VideoCtx->level = 41; // Level 4.1
		ret = avcodec_open2(ENCODER.VideoCtx, ENCODER.VideoCodec, NULL);
		if (ret < 0)
		{
			printf("InitEncoder Error : Could not open codec: %s\n", av_err2str(ret));
		}
		printf("After avcodec_open2: time_base = %d/%d\n", ENCODER.VideoCtx->time_base.num, ENCODER.VideoCtx->time_base.den);
		ENCODER.AVPkt = av_packet_alloc();
		if (!ENCODER.AVPkt)
			return -1;

		ENCODER.VideoFrame = av_frame_alloc();
		ENCODER.VideoFrame->format = AV_PIX_FMT_YUV420P;
		ENCODER.VideoFrame->width = width;
		ENCODER.VideoFrame->height = height;

		ENCODER.Callback = callback;

		// audio encoder
		ENCODER.AudioCodec = avcodec_find_encoder(AV_CODEC_ID_AMR_NB);
		if (!ENCODER.AudioCodec)
		{
			cerr << "AMR-NB encoder not found!" << endl;
		}

		ENCODER.AudioCtx = avcodec_alloc_context3(ENCODER.AudioCodec);
		if (!ENCODER.AudioCtx)
		{
			cerr << "Failed to allocate codec context!" << endl;
			return -1;
		}

		ENCODER.AudioCtx->bit_rate = 12200;
		ENCODER.AudioCtx->sample_rate = 8000;
		ENCODER.AudioCtx->sample_fmt = AV_SAMPLE_FMT_S16;
		ENCODER.AudioCtx->ch_layout.nb_channels = 1;
		if (avcodec_open2(ENCODER.AudioCtx, ENCODER.AudioCodec, nullptr) < 0)
		{
			cerr << "Failed to open codec!" << endl;
			return -1;
		}

		ENCODER.AudioFrame = av_frame_alloc();
		if (!ENCODER.AudioFrame)
		{
			cerr << "Failed to allocate frame!" << endl;
			return -1;
		}

		printf("Create encoder success! Compiled on: %s\n", COMPILE_TIME);
		return 0;
	}
}

extern "C"
{
	void YUVToRTP(uint8_t *arr, int length, int ssrc)
	{
		timing_wasm_printf("YUVToRTP_TIME begin");
		int ret;

		timing_wasm_printf("input_yuv_buffer begin ");
		input_yuv_buffer(arr, ENCODER.VideoFrame->width, ENCODER.VideoFrame->height);
		timing_wasm_printf("input_yuv_buffer end ");
		ret = avcodec_send_frame(ENCODER.VideoCtx, ENCODER.VideoFrame);
		if (ret < 0)
		{
			av_freep(&ENCODER.VideoFrame->data[0]);
			return;
		}

		timing_wasm_printf("while begin with ret = %d", ret);
		while (ret >= 0)
		{
			ret = avcodec_receive_packet(ENCODER.VideoCtx, ENCODER.AVPkt);
			if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF)
				break;
			else if (ret < 0)
			{
				fprintf(stderr, "Error during encoding\n");
				break;
			}

			video_wasm_printf("Write packet %3lld (size=%5d)\n", (long long)ENCODER.AVPkt->pts, ENCODER.AVPkt->size);

			timing_wasm_printf("in while H264ToRTP begin ");
			H264ToRTP(ENCODER.AVPkt, ssrc);
			timing_wasm_printf("in while H264ToRTP end ");
			av_packet_unref(ENCODER.AVPkt);
		}
		av_freep(&ENCODER.VideoFrame->data[0]);
		timing_wasm_printf("while end with ret = %d", ret);
		timing_wasm_printf("YUVToRTP_TIME end");
	}
}

void input_yuv_buffer(uint8_t *arr, int width, int height)
{
	int frame_size;
	int y_size = width * height;
	int uv_size = (width / 2) * (height / 2);
	int frame_index = 0;

	if (!ENCODER.VideoFrame->data[0])
	{
		av_image_alloc(ENCODER.VideoFrame->data, ENCODER.VideoFrame->linesize, width, height, (AVPixelFormat)ENCODER.VideoFrame->format, 1);
	}

	for (int i = 0; i < height; i++)
	{
		memcpy(ENCODER.VideoFrame->data[0] + ENCODER.VideoFrame->linesize[0] * i, arr + frame_index, width);
		frame_index += width;
	}

	for (int j = 0; j < height / 2; j++)
	{
		memcpy(ENCODER.VideoFrame->data[1] + ENCODER.VideoFrame->linesize[1] * j, arr + frame_index, width / 2);
		frame_index += width / 2;
	}

	for (int k = 0; k < height / 2; k++)
	{
		memcpy(ENCODER.VideoFrame->data[2] + ENCODER.VideoFrame->linesize[2] * k, arr + frame_index, width / 2);
		frame_index += width / 2;
	}

	ENCODER.VideoFrame->width = width;
	ENCODER.VideoFrame->height = height;
	video_wasm_printf("input_yuv_buffer completed\n");
}

extern "C"
{
	int H264ToRTP(AVPacket *packet, int32_t ssrc)
	{
		char sendbuf[1500] = {0};
		RTP_FIXED_HEADER *rtp_hdr;
		NALU_HEADER *nalu_hdr;
		FU_INDICATOR *fu_ind;
		FU_HEADER *fu_hdr;
		float framerate = 30.0f;
		unsigned int timestamp_increse = (unsigned int)(90000.0 / framerate);
		static unsigned short seq_num = 0;
		static unsigned int ts_current = 3000;

		rtp_hdr = (RTP_FIXED_HEADER *)&sendbuf[0];
		rtp_hdr->payload = 102;
		rtp_hdr->version = 2;
		rtp_hdr->ssrc = htonl(ssrc);
		ts_current += timestamp_increse;
		rtp_hdr->timestamp = htonl(ts_current);
		const uint8_t *nalu_data = packet->data;
		int nalu_len = packet->size;

		if (nalu_len >= 4 && nalu_data[0] == 0x00 && nalu_data[1] == 0x00)
		{
			if (nalu_data[2] == 0x01)
			{
				nalu_data += 3;
				nalu_len -= 3;
			}
			else if (nalu_data[2] == 0x00 && nalu_data[3] == 0x01)
			{
				nalu_data += 4;
				nalu_len -= 4;
			}
		}

		uint8_t nalu_type = nalu_data[0] & 0x1F;
		int startcodelen;
		if (nalu_type == 7)
		{
			rtp_hdr->marker = 0;
			rtp_hdr->seq_no = htons(seq_num++);
			int nextpos = findStartCode(nalu_data, nalu_len, startcodelen);
			sendbuf[12] = (0 << 7) | (3 << 5) | 7;
			memcpy(&sendbuf[13], nalu_data + 1, nextpos - 1);
			nalu_data += nextpos;
			nalu_data += startcodelen;
			nalu_len -= nextpos;
			nalu_len -= startcodelen;
			ENCODER.Callback((unsigned char *)sendbuf, nextpos + 12);
			nalu_type = nalu_data[0] & 0x1F;
		}
		if (nalu_type == 8)
		{
			rtp_hdr->marker = 0;
			rtp_hdr->seq_no = htons(seq_num++);
			int nextpos = findStartCode(nalu_data, nalu_len, startcodelen);
			sendbuf[12] = (0 << 7) | (3 << 5) | 8;
			memcpy(&sendbuf[13], nalu_data + 1, nextpos - 1);
			nalu_data += nextpos;
			nalu_data += startcodelen;
			nalu_len -= nextpos;
			nalu_len -= startcodelen;
			ENCODER.Callback((unsigned char *)sendbuf, nextpos + 12);
			nalu_type = nalu_data[0] & 0x1F;
		}
		if (nalu_type == 6)
		{
			rtp_hdr->marker = 0;
			rtp_hdr->seq_no = htons(seq_num++);
			int nextpos = findStartCode(nalu_data, nalu_len, startcodelen);
			sendbuf[12] = (0 << 7) | (3 << 5) | 6;
			memcpy(&sendbuf[13], nalu_data + 1, nextpos - 1);
			nalu_data += nextpos;
			nalu_data += startcodelen;
			nalu_len -= nextpos;
			nalu_len -= startcodelen;
			ENCODER.Callback((unsigned char *)sendbuf, nextpos + 12);
		}

		// RFC3550/RFC6184: marker ½öÔÚÕû¸öÊÓÆµÖ¡(access unit)×îºóÒ»¸öNALµÄ×îºóÒ»¸öRTP°üÉÏÖÃ1£¬
		// Ö¡ÄÚÆäËüNAL(SPS/PPS/SEI/·ÇÄ©Î²slice)²»µÃÖÃmarker£¬·ñÔò½ÓÊÕ¶Ë°´marker×éÖ¡»á½Ø¶ÏÖ¡µ¼ÖÂÓ²½âÒì³£¡£
		while (nalu_len > 0)
		{
			int nextpos = findStartCode(nalu_data, nalu_len, startcodelen);
			bool is_last_nal;
			if (nextpos < 0)
			{
				// ºóÃæÃ»ÓÐÆðÊ¼ÂëÁË£¬µ±Ç°NALÊÇÖ¡ÄÚ×îºóÒ»¸öNAL
				is_last_nal = true;
				nextpos = nalu_len;
			}
			else
			{
				is_last_nal = false;
			}
			int cur_len = nextpos; // µ±Ç°NAL×Ü³¤(º¬1×Ö½ÚNALUÍ·)
			if (cur_len < 1) // ·ÀÖ¹Á¬ÐøÆðÊ¼Âëµ¼ÖÂµÄÁã³¤NALËÀÑ­»·
				break;

			if (cur_len <= RTP_MTU_LEN)
			{
				rtp_hdr->marker = is_last_nal ? 1 : 0;
				rtp_hdr->seq_no = htons(seq_num++);

				sendbuf[12] = (0 << 7) | (3 << 5) | (nalu_data[0] & 0x1F);
				memcpy(&sendbuf[13], nalu_data + 1, cur_len - 1);
				int bytes = cur_len + 12;
				ENCODER.Callback((unsigned char *)sendbuf, bytes);
			}
			else
			{
				// ¸ºÔØ³¤¶È = cur_len - 1£¨È¥µô1×Ö½ÚNALÍ·£©£¬·ÖÆ¬ÊýÓëÄ©Æ¬³¤¶È±ØÐë°´¸ºÔØ¼ÆËã£»
				// °´Õû³ýÈ¡ k Ê±£¬cur_len Ç¡Îª MTU ÕûÊý±¶»áÒò last==0 ÌáÇ° break ¶ªÊ§ E=1 Ä©Æ¬£¬
				// µ¼ÖÂ½ÓÊÕ¶ËÎÞ·¨ÖØ×é¡¢ÇÒÖ¡Ä© NAL ¶ª marker£¨ÓëÕûÖ¡ÖÃÎ»ÐÞ¸´Ä¿±ê³åÍ»£©
				int payload_len = cur_len - 1;
				int frag_num = (payload_len + RTP_MTU_LEN - 1) / RTP_MTU_LEN;
				int t = 0;

				while (t < frag_num)
				{
					// Ä©Æ¬¸ºÔØ³¤¶Èµ¥¶À¼ÆËã£º±£Ö¤ E=1 ·ÖÆ¬±ØÈ»·¢³ö£¬ÇÒ²»¶à¿½±´Ô½½ç 1 ×Ö½Ú
					int frag_len = (t == frag_num - 1) ? (payload_len - t * RTP_MTU_LEN) : RTP_MTU_LEN;

					rtp_hdr->seq_no = htons(seq_num++);

					sendbuf[12] = (0 << 7) | (3 << 5) | 28;

					if (t == 0 && t == frag_num - 1) // µ¥·ÖÆ¬FU-A£¨1400 < cur_len <= 1401 Ê± S=1,E=1 Í¬°ü£©
					{
						rtp_hdr->marker = is_last_nal ? 1 : 0;
						sendbuf[13] = (1 << 7) | (1 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=1, E=1, TYPE
						memcpy(&sendbuf[14], nalu_data + 1, frag_len);
						int bytes = frag_len + 14;
						ENCODER.Callback((unsigned char *)sendbuf, bytes);
						t++;
					}
					else if (t == 0)
					{
						rtp_hdr->marker = 0;
						sendbuf[13] = (1 << 7) | (0 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=1, E=0, TYPE
						memcpy(&sendbuf[14], nalu_data + 1, frag_len);
						int bytes = frag_len + 14;
						ENCODER.Callback((unsigned char *)sendbuf, bytes);
						t++;
					}
					else if (t == frag_num - 1)
					{
						// FU-AÄ©Æ¬¶Î£ºÖ»ÓÐµ±Ç°NALÍ¬Ê±ÊÇÖ¡ÄÚ×îºóÒ»¸öNALÊ±²ÅÖÃmarker
						rtp_hdr->marker = is_last_nal ? 1 : 0;
						sendbuf[13] = (0 << 7) | (1 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=0, E=1, TYPE
						memcpy(&sendbuf[14], nalu_data + t * RTP_MTU_LEN + 1, frag_len);
						int bytes = frag_len + 14;
						ENCODER.Callback((unsigned char *)sendbuf, bytes);
						t++;
					}
					else
					{
						rtp_hdr->marker = 0;
						sendbuf[13] = (0 << 7) | (0 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=0, E=0, TYPE
						memcpy(&sendbuf[14], nalu_data + t * RTP_MTU_LEN + 1, RTP_MTU_LEN);
						int bytes = RTP_MTU_LEN + 14;
						ENCODER.Callback((unsigned char *)sendbuf, bytes);
						t++;
					}
				}
			}

			nalu_data += cur_len;
			nalu_len -= cur_len;
			if (nalu_len > 0) // Ìø¹ýÏÂÒ»¸öÆðÊ¼Âë£¬¼ÌÐø´¦ÀíÖ¡ÄÚÏÂÒ»¸öNAL
			{
				nalu_data += startcodelen;
				nalu_len -= startcodelen;
				if (nalu_len < 1)
					break;
			}
		}
		return 0;
	}
}

#define AMR_MAX_FRAME_SIZE 1500
uint32_t get_timestamp(float framerate = 8000.0f)
{
	static uint32_t last_timestamp = 0;
	uint32_t timestamp_increment = 160;
	last_timestamp += timestamp_increment;
	return last_timestamp;
}

int amr_to_rtp(const uint8_t *amr_data, int amr_size, uint8_t *rtp_packet, int32_t ssrc)
{
	RTP_FIXED_HEADER rtp_header;
	static unsigned short seq_num = 0;
	rtp_header.version = 2;
	rtp_header.padding = 0;
	rtp_header.extension = 0;
	rtp_header.csrc_len = 0;
	rtp_header.marker = 0;
	rtp_header.payload = 114;
	rtp_header.seq_no = htons(seq_num++);
	rtp_header.timestamp = htonl(get_timestamp());
	rtp_header.ssrc = htonl(ssrc);

	memcpy(rtp_packet, &rtp_header, sizeof(RTP_FIXED_HEADER));

	uint8_t cmr_header = 0x70; // 12.2kbps
	rtp_packet[sizeof(RTP_FIXED_HEADER)] = cmr_header;

	if (amr_size <= AMR_MAX_FRAME_SIZE)
	{
		memcpy(rtp_packet + sizeof(RTP_FIXED_HEADER) + 1, amr_data, amr_size);
		return sizeof(RTP_FIXED_HEADER) + 1 + amr_size;
	}
	return 0;
}

int pcmu_to_rtp(const uint8_t *pcmu_data, int pcmu_size, uint8_t *rtp_packet, int32_t ssrc, int dsttype) {
	RTP_FIXED_HEADER rtp_header;
	static unsigned short seq_num = 0;
	rtp_header.version = 2;
	rtp_header.padding = 0;
	rtp_header.extension = 0;
	rtp_header.csrc_len = 0;
	rtp_header.marker = 0;
	rtp_header.payload = dsttype;
	rtp_header.seq_no = htons(seq_num++);
	rtp_header.timestamp = htonl(get_timestamp());
	rtp_header.ssrc = htonl(ssrc);

	memcpy(rtp_packet, &rtp_header, sizeof(RTP_FIXED_HEADER));

	memcpy(rtp_packet + sizeof(RTP_FIXED_HEADER), pcmu_data, pcmu_size);
	return sizeof(RTP_FIXED_HEADER) + pcmu_size;
}

int encode_pcm(const uint8_t* input_pcm, int pcm_size, int32_t ssrc, int dsttype) {

	AVCodecID id;
	if (dsttype == 0)
	{
		id = AV_CODEC_ID_PCM_MULAW;
	}
	else if (dsttype == 8)
	{
		id = AV_CODEC_ID_PCM_ALAW;
	}

	const AVCodec *output_codec = avcodec_find_encoder(id);
	if (!output_codec) {
		printf("Could not find PCM u-law encoder\n");
		return -1;
	}

	AVCodecContext *output_codec_context = avcodec_alloc_context3(output_codec);
	if (!output_codec_context) {
		printf("Could not allocate codec context\n");
		return -1;
	}

	// Set codec parameters
	output_codec_context->sample_fmt = AV_SAMPLE_FMT_S16;  // Input format is 16-bit PCM
	output_codec_context->sample_rate = 8000;              // Sample rate 8000 Hz
	output_codec_context->bit_rate = 64000;                // Bitrate 64 kbps

	// Set channel layout (mono)
	av_channel_layout_default(&output_codec_context->ch_layout, 1); // 1 channel (mono)

	if (avcodec_open2(output_codec_context, output_codec, NULL) < 0) {
		printf("Could not open output codec\n");
		avcodec_free_context(&output_codec_context);
		return -1;
	}

	AVPacket *packet = av_packet_alloc(); // Allocate and initialize AVPacket
	if (!packet) {
		printf("Could not allocate packet\n");
		avcodec_free_context(&output_codec_context);
		return -1;
	}

	AVFrame *frame = av_frame_alloc();
	if (!frame) {
		printf("Could not allocate frame\n");
		av_packet_free(&packet);
		avcodec_free_context(&output_codec_context);
		return -1;
	}

	int frame_size = 160;  // Number of samples per frame (20 ms at 8000 Hz)
	frame->nb_samples = frame_size;
	frame->format = output_codec_context->sample_fmt;
	frame->ch_layout = output_codec_context->ch_layout; // Set frame channel layout

	// Initialize the frame's channel layout
	int ret = av_channel_layout_copy(&frame->ch_layout, &output_codec_context->ch_layout);
	if (ret < 0) {
		char errbuf[AV_ERROR_MAX_STRING_SIZE];
		av_strerror(ret, errbuf, sizeof(errbuf));
		printf("Could not copy channel layout: %s\n", errbuf);
		av_frame_free(&frame);
		av_packet_free(&packet);
		avcodec_free_context(&output_codec_context);
		return -1;
	}

	// Allocate audio buffer for the frame
	ret = av_frame_get_buffer(frame, 0);
	if (ret < 0) {
		char errbuf[AV_ERROR_MAX_STRING_SIZE];
		av_strerror(ret, errbuf, sizeof(errbuf));
		printf("Could not allocate frame buffer: %s\n", errbuf);
		av_frame_free(&frame);
		av_packet_free(&packet);
		avcodec_free_context(&output_codec_context);
		return -1;
	}

	int64_t pts = 0;
	int pcm_offset = 0;

	std::vector<uint8_t> pcmu_buffer;

	while (pcm_offset < pcm_size) {
		int samples_to_copy = frame_size * 2;  // 2 bytes per sample (16-bit PCM)
		if (pcm_size - pcm_offset < samples_to_copy) {
			samples_to_copy = pcm_size - pcm_offset;
		}

		memcpy(frame->data[0], input_pcm + pcm_offset, samples_to_copy);
		frame->pts = pts++;

		// Send the frame to the encoder
		ret = avcodec_send_frame(output_codec_context, frame);
		if (ret < 0) {
			char errbuf[AV_ERROR_MAX_STRING_SIZE];
			av_strerror(ret, errbuf, sizeof(errbuf));
			printf("Error sending frame to encoder: %s\n", errbuf);
			break;
		}

		// Receive packets from the encoder
		while (ret >= 0) {
			ret = avcodec_receive_packet(output_codec_context, packet);
			if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF) {
				// No more packets available
				break;
			}
			else if (ret < 0) {
				char errbuf[AV_ERROR_MAX_STRING_SIZE];
				av_strerror(ret, errbuf, sizeof(errbuf));
				printf("Error receiving packet from encoder: %s\n", errbuf);
				break;
			}

			// Append the packet data to the PCMU buffer
			pcmu_buffer.insert(pcmu_buffer.end(), packet->data, packet->data + packet->size);

			uint8_t rtp_packet[1500];
			int rtplen = pcmu_to_rtp(packet->data, packet->size, rtp_packet, ssrc, dsttype);
			ENCODER.Callback(rtp_packet, rtplen);

			av_packet_unref(packet);
		}

		pcm_offset += samples_to_copy;
	}

	// Flush the encoder
	ret = avcodec_send_frame(output_codec_context, NULL); // Send NULL to flush
	if (ret < 0) {
		char errbuf[AV_ERROR_MAX_STRING_SIZE];
		av_strerror(ret, errbuf, sizeof(errbuf));
		printf("Error flushing encoder: %s\n", errbuf);
	}

	// Receive any remaining packets
	while (ret >= 0) {
		ret = avcodec_receive_packet(output_codec_context, packet);
		if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF) {
			break;
		}
		else if (ret < 0) {
			char errbuf[AV_ERROR_MAX_STRING_SIZE];
			av_strerror(ret, errbuf, sizeof(errbuf));
			printf("Error receiving packet from encoder: %s\n", errbuf);
			break;
		}

		// Append the packet data to the PCMU buffer
		pcmu_buffer.insert(pcmu_buffer.end(), packet->data, packet->data + packet->size);
		uint8_t rtp_packet[1500];
		int rtplen = pcmu_to_rtp(packet->data, packet->size, rtp_packet, ssrc, dsttype);
		ENCODER.Callback(rtp_packet, rtplen);
		av_packet_unref(packet);
	}

	av_frame_free(&frame);
	av_packet_free(&packet);
	avcodec_free_context(&output_codec_context);

	return 0;
}
extern "C"
{
	void EncodePcmToAmr(unsigned char *input_pcm, int size, int ssrc)
	{
		const int frame_size = 160;

		int remaining_size = size / 2;
		int offset = 0;

		audio_wasm_printf("EncodePcmToAmr length %d ", size);
		for (int i = 0; i < size; i++)
		{
			audio_wasm_printf(" %02x", input_pcm[i]);
		}
		audio_wasm_printf("\n");
		while (remaining_size > 0)
		{
			int samples_to_copy = remaining_size < frame_size ? remaining_size : frame_size;

			ENCODER.AudioFrame->nb_samples = frame_size;
			ENCODER.AudioFrame->format = AV_SAMPLE_FMT_S16;
			ENCODER.AudioFrame->ch_layout.nb_channels = 1;
			ENCODER.AudioFrame->sample_rate = 8000;

			av_frame_get_buffer(ENCODER.AudioFrame, 0);

			memcpy(ENCODER.AudioFrame->data[0], input_pcm + offset, samples_to_copy * sizeof(int16_t));

			int ret = avcodec_send_frame(ENCODER.AudioCtx, ENCODER.AudioFrame);
			if (ret < 0)
			{
				char err_buf[AV_ERROR_MAX_STRING_SIZE] = {0};
				av_strerror(ret, err_buf, sizeof(err_buf));
				audio_wasm_printf("EncodePcmToAmr Error sending the frame to the encoder %s\n", err_buf);
				av_frame_unref(ENCODER.AudioFrame);
				return;
			}

			auto pkt = av_packet_alloc();
			while (ret >= 0)
			{
				ret = avcodec_receive_packet(ENCODER.AudioCtx, pkt);
				if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF)
				{
					char err_buf[AV_ERROR_MAX_STRING_SIZE] = {0};
					av_strerror(ret, err_buf, sizeof(err_buf));
					audio_wasm_printf("EncodePcmToAmr avcodec_receive_packet AVERROR(EAGAIN) %s\n", err_buf);
					break;
				}
				else if (ret < 0)
				{
					char err_buf[AV_ERROR_MAX_STRING_SIZE] = {0};
					av_strerror(ret, err_buf, sizeof(err_buf));
					audio_wasm_printf("EncodePcmToAmr avcodec_receive_packet 22222AVERROR(EAGAIN) %s\n", err_buf);
					break;
				}
				int rtplen = pkt->size + 13;
				uint8_t rtp_packet[1500];
				amr_to_rtp(pkt->data, pkt->size, rtp_packet, ssrc);
				audio_wasm_printf("amr_to_rtp rtp seq %d timestamp %d\n", ((RTP_FIXED_HEADER *)rtp_packet)->seq_no,
								  ((RTP_FIXED_HEADER *)rtp_packet)->timestamp);
				ENCODER.Callback(rtp_packet, rtplen);
				av_packet_unref(pkt);
			}
			av_frame_unref(ENCODER.AudioFrame);
			av_packet_free(&pkt);
			remaining_size -= samples_to_copy;
			offset += samples_to_copy * sizeof(int16_t);
		}
	}



	void EncodePcm(unsigned char *input_pcm, int size, int ssrc, int dsttype)
	{
		if (dsttype == RTP_PAYLOAD_TYPE_AMR)
		{
			EncodePcmToAmr(input_pcm, size, ssrc);
		}
		else if (dsttype == RTP_PAYLOAD_TYPE_PCMU)
		{
			encode_pcm(input_pcm, size, ssrc, dsttype);
		}
		else if (dsttype == RTP_PAYLOAD_TYPE_PCMA)
		{
			encode_pcm(input_pcm, size, ssrc, dsttype);
		}
	}
}

extern "C"
{
	int WebH264ToRTP(AVPacket *packet, int32_t ssrc, bool is_last_nal)
	{
		// is_last_nal: µ÷ÓÃ·½(PushAvcStream)°´Ö¡½âÎöNALÊ±´«Èëµ±Ç°NALÊÇ·ñÎªÖ¡ÄÚ×îºóÒ»¸öNAL¡£
		// RFC3550/RFC6184: marker ½öÔÚÕûÖ¡×îºóÒ»¸öNALµÄ×îºóÒ»¸öRTP°üÉÏÖÃ1£¬
		// Ö¡ÄÚÆäËüNALÖÃmarker»áµ¼ÖÂ½ÓÊÕ¶Ë°´marker×éÖ¡½Ø¶ÏÖ¡¡¢Ó²½âÒì³£(ÂÌÆÁ/»¨ÆÁ)¡£
		char sendbuf[1500] = {0};
		RTP_FIXED_HEADER *rtp_hdr;
		NALU_HEADER *nalu_hdr;
		FU_INDICATOR *fu_ind;
		FU_HEADER *fu_hdr;
		float framerate = 30.0f;
		unsigned int timestamp_increse = (unsigned int)(90000.0 / framerate);
		static unsigned short seq_num = 0;
		static unsigned int ts_current = 3000;
		static bool ts_frame_closed = true; // ³õÊ¼Îªtrue£ºÊ×¸öNALÐèÒªÍÆ½øÊ±¼ä´Á

		rtp_hdr = (RTP_FIXED_HEADER *)&sendbuf[0];
		rtp_hdr->payload = 102;
		rtp_hdr->version = 2;
		rtp_hdr->ssrc = htonl(ssrc);
		// Í¬Ò»access unitµÄËùÓÐNAL±ØÐë¹²ÏíÍ¬Ò»RTPÊ±¼ä´Á(RFC3550/RFC6184)£¬
		// ±¾º¯Êý°´NALÖð´Îµ÷ÓÃ£¬²»ÄÜÃ¿´Îµ÷ÓÃ¶¼ÍÆ½øÊ±¼ä´Á£º
		// ½öµ±ÉÏÒ»Ö¡ÒÑ·¢ËÍÍê³É(ÉÏÒ»NALÎªÖ¡Ä©NAL)Ê±²ÅµÝÔö£¬Ö¡ÄÚ¸÷NAL¸´ÓÃµ±Ç°Ê±¼ä´Á
		if (ts_frame_closed)
		{
			ts_current += timestamp_increse;
		}
		ts_frame_closed = is_last_nal;
		rtp_hdr->timestamp = htonl(ts_current);
		const uint8_t *nalu_data = packet->data;
		int nalu_len = packet->size;

		if (nalu_len >= 4 && nalu_data[0] == 0x00 && nalu_data[1] == 0x00)
		{
			if (nalu_data[2] == 0x01)
			{
				nalu_data += 3;
				nalu_len -= 3;
			}
			else if (nalu_data[2] == 0x00 && nalu_data[3] == 0x01)
			{
				nalu_data += 4;
				nalu_len -= 4;
			}
		}

		uint8_t nalu_type = nalu_data[0] & 0x1F;
		int startcodelen;
		if (nalu_type == 7)
		{
			rtp_hdr->marker = is_last_nal ? 1 : 0;
			rtp_hdr->seq_no = htons(seq_num++);
			sendbuf[12] = (0 << 7) | (3 << 5) | 7;
			memcpy(&sendbuf[13], nalu_data + 1, nalu_len - 1);
			for (int i = 1; i < nalu_len; i++)
			{
				video_wasm_printf(" %02x", nalu_data[i]);
			}
			video_wasm_printf("\n");
			ENCODER.Callback((unsigned char *)sendbuf, nalu_len + 12);
			return 0;
		}
		else if (nalu_type == 8)
		{
			rtp_hdr->marker = is_last_nal ? 1 : 0;
			rtp_hdr->seq_no = htons(seq_num++);
			sendbuf[12] = (0 << 7) | (3 << 5) | 8;
			memcpy(&sendbuf[13], nalu_data + 1, nalu_len - 1);
			ENCODER.Callback((unsigned char *)sendbuf, nalu_len + 12);
			return 0;
		}
		else if (nalu_type == 6)
		{
			rtp_hdr->marker = is_last_nal ? 1 : 0;
			rtp_hdr->seq_no = htons(seq_num++);
			sendbuf[12] = (0 << 7) | (3 << 5) | 6;
			memcpy(&sendbuf[13], nalu_data + 1, nalu_len - 1);
			ENCODER.Callback((unsigned char *)sendbuf, nalu_len + 12);
			return 0;
		}

		if (nalu_len <= RTP_MTU_LEN)
		{
			rtp_hdr->marker = is_last_nal ? 1 : 0;
			rtp_hdr->seq_no = htons(seq_num++);

			sendbuf[12] = (0 << 7) | (3 << 5) | (nalu_data[0] & 0x1F);
			memcpy(&sendbuf[13], nalu_data + 1, nalu_len - 1);
			int bytes = nalu_len + 13;
			ENCODER.Callback((unsigned char *)sendbuf, bytes);
		}
		else
		{
			// ¸ºÔØ³¤¶È = nalu_len - 1£¨È¥µô1×Ö½ÚNALÍ·£©£¬·ÖÆ¬ÊýÓëÄ©Æ¬³¤¶È±ØÐë°´¸ºÔØ¼ÆËã£»
			// °´Õû³ýÈ¡ k Ê±£¬nalu_len Ç¡Îª MTU ÕûÊý±¶»áÒò last==0 ÌáÇ° break ¶ªÊ§ E=1 Ä©Æ¬£¬
			// µ¼ÖÂ½ÓÊÕ¶ËÎÞ·¨ÖØ×é¡¢ÇÒÖ¡Ä© NAL ¶ª marker£¨ÓëÕûÖ¡ÖÃÎ»ÐÞ¸´Ä¿±ê³åÍ»£©
			int payload_len = nalu_len - 1;
			int frag_num = (payload_len + RTP_MTU_LEN - 1) / RTP_MTU_LEN;
			int t = 0;

			while (t < frag_num)
			{
				// Ä©Æ¬¸ºÔØ³¤¶Èµ¥¶À¼ÆËã£º±£Ö¤ E=1 ·ÖÆ¬±ØÈ»·¢³ö£¬ÇÒ²»¶à¿½±´Ô½½ç 1 ×Ö½Ú
				int frag_len = (t == frag_num - 1) ? (payload_len - t * RTP_MTU_LEN) : RTP_MTU_LEN;

				rtp_hdr->seq_no = htons(seq_num++);

				sendbuf[12] = (0 << 7) | (3 << 5) | 28;

				if (t == 0 && t == frag_num - 1) // µ¥·ÖÆ¬FU-A£¨1400 < nalu_len <= 1401 Ê± S=1,E=1 Í¬°ü£©
				{
					rtp_hdr->marker = is_last_nal ? 1 : 0;
					sendbuf[13] = (1 << 7) | (1 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=1, E=1, TYPE
					memcpy(&sendbuf[14], nalu_data + 1, frag_len);
					int bytes = frag_len + 14;
					ENCODER.Callback((unsigned char *)sendbuf, bytes);
					t++;
				}
				else if (t == 0)
				{
					rtp_hdr->marker = 0;
					sendbuf[13] = (1 << 7) | (0 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=1, E=0, TYPE
					memcpy(&sendbuf[14], nalu_data + 1, frag_len);
					int bytes = frag_len + 14;
					ENCODER.Callback((unsigned char *)sendbuf, bytes);
					t++;
				}
				else if (t == frag_num - 1)
				{
					// FU-AÄ©Æ¬¶Î£ºÖ»ÓÐµ±Ç°NALÍ¬Ê±ÊÇÖ¡ÄÚ×îºóÒ»¸öNALÊ±²ÅÖÃmarker
					rtp_hdr->marker = is_last_nal ? 1 : 0;
					sendbuf[13] = (0 << 7) | (1 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=0, E=1, TYPE
					memcpy(&sendbuf[14], nalu_data + t * RTP_MTU_LEN + 1, frag_len);
					int bytes = frag_len + 14;
					ENCODER.Callback((unsigned char *)sendbuf, bytes);
					t++;
				}
				else
				{
					rtp_hdr->marker = 0;
					sendbuf[13] = (0 << 7) | (0 << 6) | (0 << 5) | (nalu_data[0] & 0x1F); // S=0, E=0, TYPE
					memcpy(&sendbuf[14], nalu_data + t * RTP_MTU_LEN + 1, RTP_MTU_LEN);
					int bytes = RTP_MTU_LEN + 14;
					ENCODER.Callback((unsigned char *)sendbuf, bytes);
					t++;
				}
			}
		}
		return 0;
	}
}

