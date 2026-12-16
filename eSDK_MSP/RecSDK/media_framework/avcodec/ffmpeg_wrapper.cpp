#include <string>
#include "media_framework/common/media_trace.hpp"
#include "ffmpeg_wrapper.hpp"

#ifdef IPP_LIBRARY
#include "umc_h264_video_encoder.h"
#include "gsmamrapi.h"
using namespace UMC;
#endif

#include "ubp_securityc.hpp"                      //add by fwx32067, for safe function.

using namespace ubp::media;

#define FFMPEG_LOG_DEBUG(A) LOG4CXX_DEBUG(log4cxx::Logger::getLogger("FFMPEG"), A)
#define FFMPEG_LOG_INFO(A) LOG4CXX_INFO(log4cxx::Logger::getLogger("FFMPEG"), A)
#define FFMPEG_LOG_WARN(A) LOG4CXX_WARN(log4cxx::Logger::getLogger("FFMPEG"), A)
#define FFMPEG_LOG_ERROR(A) LOG4CXX_ERROR(log4cxx::Logger::getLogger("FFMPEG"), A)
#define FFMPEG_LOG_FATAL(A) LOG4CXX_FATAL(log4cxx::Logger::getLogger("FFMPEG"), A)



RawPacket::RawPacket(int len)
{
    size = len;
	packet_len = 0;
	last_fragment = false;
	packet_buf = new unsigned char[size];
}

RawPacket::~RawPacket()
{
    delete []packet_buf;
}

ubp::media::AVCodecManager::AVCodecManager()
{
#ifndef FFMPEG_UPDATE_5_X_X
	av_register_all();
#else
#endif

	//av_log_set_level(AV_LOG_DEBUG);
	//av_log_set_callback(&ms_ffmpeg_log_callback);
	
#ifdef IPP_LIBRARY	
	ippInit();
#endif	
}

ubp::media::AVCodecManager::~AVCodecManager()
{}


#ifndef FFMPEG_UPDATE_5_X_X
int ubp::media::AVCodecManager::open_avcodec(AVCodecContext* context, AVCodec* codec)
#else
int ubp::media::AVCodecManager::open_avcodec(AVCodecContext* context, const AVCodec* codec)
#endif
{
	ACE_GUARD_RETURN(ACE_Mutex, mon, mutex_, 0);

	return avcodec_open2(context, codec, NULL);
}


int ubp::media::AVCodecManager::close_avcodec(AVCodecContext *context)
{
	ACE_GUARD_RETURN(ACE_Mutex, mon, mutex_, 0);

	return avcodec_close(context);
}


ubp::media::AVEncoder::AVEncoder(): initiated(false),  encoder(NULL), enc_context(NULL), enc_frame(NULL)
{}


ubp::media::AVEncoder::~AVEncoder()
{
	close();
}


int ubp::media::AVEncoder::init()
{
	enc_frame = av_frame_alloc();	
	return 0;
}


int ubp::media::AVEncoder::restart()
{
	close();
	return init();
}


int ubp::media::AVEncoder::encode(AVFrame *input, AVPacket *output)
{
	return 0;
}


int ubp::media::AVEncoder::encode(void *input, int input_size, void *output, int *output_size)
{
	return 0;
}


void ubp::media::AVEncoder::close()
{
	if(initiated && enc_context != NULL)
	{
		AVCodecMgr_T::instance()->close_avcodec(enc_context);
	}

	if(enc_context != NULL)
	{
		av_free(enc_context);
		enc_context = NULL;
	}

	encoder = NULL;
	if(enc_frame != NULL)
	{
		av_frame_free(&enc_frame);
		enc_frame = NULL;
	}
	initiated = false;
}


ubp::media::AVDecoder::AVDecoder(): initiated(false), decoder(NULL), dec_context(NULL), dec_frame(NULL)
{}


ubp::media::AVDecoder::~AVDecoder()
{
	close();
}


int ubp::media::AVDecoder::init()
{
	dec_frame = av_frame_alloc();
	return 0;
}


int ubp::media::AVDecoder::restart()
{
	close();
	return init();
}


int ubp::media::AVDecoder::get_framerate()
{
	return 0;
}

int ubp::media::AVDecoder::decode(AVPacket *input, AVFrame *output)
{
	return 0;
}


int ubp::media::AVDecoder::decode(void *input, int input_size, void *output, int *output_size)
{
	return 0;
}


void ubp::media::AVDecoder::close()
{
	if(initiated && dec_context != NULL)
	{
		AVCodecMgr_T::instance()->close_avcodec(dec_context);
	}

	if(dec_context != NULL)
	{
		av_free(dec_context);
		dec_context = NULL;
	}

	decoder = NULL;
	if(dec_frame != NULL)
	{
		av_frame_free(&dec_frame);
		dec_frame = NULL;
	}
	initiated = false;
}


ubp::media::AudioEncoder::AudioEncoder()
{}


ubp::media::AudioEncoder::~AudioEncoder()
{}


int ubp::media::AudioEncoder::init()
{
	AVEncoder::init();
	return 0;
}


int ubp::media::AudioEncoder::encode(void *input, int input_size, void *output, int *output_size)
{
	if(!initiated)
	{
		MEDIA_LOG_ERROR("AudioEncoder::encode initiated is false");
		return -1;
	}
	int got_output = 0;
	int result;

	AVPacket pack;
	av_init_packet(&pack);
	pack.data = NULL;
	pack.size = 0;	
	enc_frame->nb_samples = input_size / sizeof(short);	
    result = avcodec_fill_audio_frame(enc_frame, 1, AV_SAMPLE_FMT_S16, (const uint8_t*)input, input_size, 0);	

	if(result <= 0)
	{
		MEDIA_LOG_ERROR("AudioEncoder::encode call avcodec_fill_audio_frame failed");
		*output_size = 0;
		av_packet_unref(&pack);
		return -1;
	}
#ifndef FFMPEG_UPDATE_5_X_X
	result = avcodec_encode_audio2(enc_context, &pack, enc_frame, &got_output);
	if (got_output)
#else
	if (avcodec_send_frame(enc_context, enc_frame) < 0 || (got_output = avcodec_receive_packet(enc_context, &pack)) < 0)
#endif	
	{
		memcpy_s(output, *output_size, pack.data, pack.size);  
		*output_size = pack.size;
		result = 0;
	}
	else
	{
		MEDIA_LOG_ERROR("AudioEncoder::encode call avcodec_encode_audio2 failed");
		*output_size = 0;
		result = -1;
	}
	av_packet_unref(&pack);
	return result;
}


ubp::media::AudioDecoder::AudioDecoder()
{}


ubp::media::AudioDecoder::~AudioDecoder()
{}


int ubp::media::AudioDecoder::init()
{
	AVDecoder::init();
	return 0;
}


int ubp::media::AudioDecoder::decode(void *input, int input_size, void *output, int *output_size)
{
	if(!initiated)
	{
		MEDIA_LOG_ERROR("AudioDecoder::decode initiated is false");
		return -1;
	}

	int got_frame = 0;
	AVPacket pack;
	int result = 0;
		
	av_init_packet(&pack);

	pack.data = (uint8_t *)input;
	pack.size = input_size;	

#ifndef FFMPEG_UPDATE_5_X_X	
	result = avcodec_decode_audio4(dec_context, dec_frame, &got_frame, &pack);

	int data_size = av_get_bytes_per_sample(dec_context->sample_fmt);	
	int copy_size = data_size * (dec_frame->nb_samples);
	if(got_frame) {
#else
	if (avcodec_send_packet(dec_context, &pack) < 0 || (got_frame = avcodec_receive_frame(dec_context, dec_frame)) < 0) {
		int data_size = av_get_bytes_per_sample(dec_context->sample_fmt);
		int copy_size = data_size * (dec_frame->nb_samples);
#endif
	
		memcpy_s(output, *output_size, dec_frame->data[0], copy_size); 
		*output_size = copy_size;
		result = 0;
	}
	else
	{
		MEDIA_LOG_ERROR("AudioDecoder::decode call avcodec_decode_audio4 failed");
		*output_size = 0;
	}

	return result;
}


#ifdef IPP_AMR_CODEC
void amrnb_pack_bit(unsigned char *input, int mode)
{
	int i, j, size;
	const int *map;
	unsigned char unpacked[496];
	unsigned char reorderbuff[497];
	unsigned char *bp = &reorderbuff[0];
	unsigned char *output = input;

    ippsZero_8u(unpacked, 496);
    ippsZero_8u(reorderbuff, 497);

	size = AMR_framesize[mode];

	for(i = 0; i < size; i++, bp += 8)
	{
		for(j = 0; j < 8; j++)
		{
			bp[j] = (input[i] >> (7 - j)) & 0x1;
		}
	}

	map = AMR_NB_nOrderMaps[mode];

	size = AMR_framesizebits[mode];

    for(i = 0; i < size; i++) 
	{
        unpacked[i] = reorderbuff[map[i]];
    }

	for(j = 0; j < size; j += 8, output++)
	{
        *output = ((unpacked[j] << 7) |
                   (unpacked[j + 1] << 6) |
                   (unpacked[j + 2] << 5) |
                   (unpacked[j + 3] << 4) |
                   (unpacked[j + 4] << 3) |
                   (unpacked[j + 5] << 2) |
                   (unpacked[j + 6] << 1) |
                   (unpacked[j + 7]));
	}
}
#endif


ubp::media::AMREncoder::AMREncoder(int bitrate): bit_rate(bitrate)
{
    enc_mode = -1;
    enc_state = NULL;
	is_wide = false;
}


ubp::media::AMREncoder::AMREncoder(int bitrate,bool wide): bit_rate(bitrate),is_wide(wide)
{
    enc_mode = -1;
    enc_state = NULL;
}

ubp::media::AMREncoder::~AMREncoder()
{
    close();
}

int ubp::media::AMREncoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	
#ifndef IPP_AMR_CODEC	
	AVEncoder::init();

	if(is_wide)
	{
		encoder = avcodec_find_encoder_by_name("libvo_amrwbenc");
	}
	else
	{
		encoder = avcodec_find_encoder_by_name("libopencore_amrnb");
	}
	
	if(encoder == NULL)
	{
		MEDIA_LOG_ERROR("AMREncoder::init encoder is null");
		return -1;
	}
	
    enc_context = avcodec_alloc_context3(encoder);

	if(enc_context == NULL)
	{
		MEDIA_LOG_ERROR("AMREncoder::init enc_context is null");
		return -1;
	}

	enc_context->channels = 1;
	
	if(is_wide)
	{
		enc_context->sample_rate = 16000;
	}
	else
	{
		enc_context->sample_rate = 8000;
	}
	
	enc_context->bit_rate = bit_rate;
	enc_context->sample_fmt = AV_SAMPLE_FMT_S16;
	
	int result = AVCodecMgr_T::instance()->open_avcodec(enc_context, encoder);

    if(result)
	{
		MEDIA_LOG_ERROR("AMREncoder::init open_avcodec failed");
		return -1;
	}
	
#else
	Ipp32u enc_size;	
    GSMAMREnc_Params enc_params;
	enc_params.codecType = GSMAMR_CODEC;
	enc_params.mode = GSMAMREncode_DefaultMode;
	
	for(unsigned int i = 0; i < sizeof(AMR_bitrates)/sizeof(int); i++)
	{
	    if(AMR_bitrates[i] == bit_rate)
		{
		    enc_mode = i;
			break;
		}
	}

    if(enc_mode < 0)
    {
	    return -1;
    }
	
	apiGSMAMREncoder_Alloc(&enc_params, &enc_size);
	enc_state = (GSMAMREncoder_Obj*)ippsMalloc_8u(enc_size);
    apiGSMAMREncoder_Init((GSMAMREncoder_Obj *)enc_state, GSMAMREncode_DefaultMode);
#endif	

	initiated = true;
	
	return 0;
}

void ubp::media::AMREncoder::close()
{
#ifdef IPP_AMR_CODEC
    if(enc_state != NULL)
	{
	    ippsFree(enc_state);
        enc_state = NULL;
	}
	
	initiated = false; 	
#else
    AVEncoder::close();	
#endif
}

int ubp::media::AMREncoder::encode(void *input, int input_size, void *output, int *output_size)
{
	if(!initiated)
	{
		MEDIA_LOG_ERROR("AMREncoder::encode initiated is false");
		return -1;
	}
	int got_output = 0;
	int result;
	AVPacket pack;
	av_init_packet(&pack);
	pack.data = NULL;
	pack.size = 0;	

#ifndef IPP_AMR_CODEC	
	enc_frame->nb_samples = input_size / sizeof(short);	
    result = avcodec_fill_audio_frame(enc_frame, 1, AV_SAMPLE_FMT_S16, (const uint8_t*)input, input_size, 0);	
	if(result <= 0)
	{
		MEDIA_LOG_ERROR("AMREncoder::encode call avcodec_fill_audio_frame failed");
		*output_size = 0;
		return -1;
	}
#ifndef FFMPEG_UPDATE_5_X_X	
	result = avcodec_encode_audio2(enc_context, &pack, enc_frame, &got_output);
	if(got_output)
#else
	if (avcodec_send_frame(enc_context, enc_frame) < 0 || (got_output = avcodec_receive_packet(enc_context, &pack)) < 0)
#endif
	{
		memcpy_s(output, *output_size, pack.data, pack.size);  
		*output_size = pack.size;
		result = 0;
	}
	else
	{
		MEDIA_LOG_ERROR("AMREncoder::encode call avcodec_encode_audio2 failed");
		*output_size = 0;
	}
	av_packet_unref(&pack);
	return result;
	
#else	
    int enc_vad = 0;
	unsigned char *dst;	
	dst = (unsigned char *)output;
	TOC_ENTRY *toc = (TOC_ENTRY *)dst;
	
	apiGSMAMREncode((GSMAMREncoder_Obj *)enc_state, (Ipp16s*)input, (GSMAMR_Rate_t)enc_mode, dst + 1, &enc_vad);	
	amrnb_pack_bit(dst + 1, enc_mode);
	
	*output_size = AMR_framesize[enc_mode] + 1;	
	toc->ft_index = enc_mode;	
	toc->q_bit = 1;	
	return 0;
#endif
}


#ifdef IPP_AMR_CODEC
void amrnb_unpack_bit(unsigned char *input, int mode)
{
	int i, j, size;
	const int *map;
	unsigned char packed[496];
	unsigned char reorderbuff[497];
	unsigned char *bp = &reorderbuff[0];
	unsigned char *output = input;

    ippsZero_8u(packed, 496);
    ippsSet_8u(255, reorderbuff, 497);
	
	size = AMR_framesizebits[mode];	
	
    for(i = 0; i < size; i += 8, bp += 8) 
	{
        for(j = 0; j < 8; j++)
		{
            bp[j] = ((*input) >> (7 - j)) & 0x1;
        }
		input++;
    }
	
	map = AMR_NB_nOrderMaps[mode];

    for(i = 0; i < size; i++)
	{
        packed[map[i]] = reorderbuff[i];
    }
	
	size = AMR_framesize[mode];	

    for(i = 0, j = 0; i < size; i++, j += 8)
	{
        output[i] = ((packed[j] << 7) |
                     (packed[j + 1] << 6) |
                     (packed[j + 2] << 5) |
                     (packed[j + 3] << 4) |
                     (packed[j + 4] << 3) |
                     (packed[j + 5] << 2) |
                     (packed[j + 6] << 1) |
                     (packed[j + 7]));
    }    	
}
#endif

ubp::media::AMRDecoder::AMRDecoder()
{
	is_wide = false;
    dec_state = NULL;
}


ubp::media::AMRDecoder::AMRDecoder(bool wide):is_wide(wide)
{
    dec_state = NULL;
}


ubp::media::AMRDecoder::~AMRDecoder()
{
    close();
}

int ubp::media::AMRDecoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	
#ifndef IPP_AMR_CODEC
	AVDecoder::init();

	if(is_wide)
	{
		decoder = avcodec_find_decoder_by_name("libopencore_amrwb");
	}
	else
	{
		decoder = avcodec_find_decoder_by_name("libopencore_amrnb");
	}
	
	if(decoder == NULL)
	{
		MEDIA_LOG_ERROR("AMRDecoder::init decoder is NULL");
		return -1;
	}
	
    dec_context = avcodec_alloc_context3(decoder);

	if(dec_context == NULL)
	{
		MEDIA_LOG_ERROR("AMRDecoder::init dec_context is NULL");
		return -1;
	}

	int result = AVCodecMgr_T::instance()->open_avcodec(dec_context, decoder);

	if(result)
	{
		MEDIA_LOG_ERROR("AMRDecoder::init open_avcodec failed");
		return -1;
	}
	
#else   
	Ipp32u dec_size;	
    GSMAMRDec_Params dec_params;
	dec_params.codecType = GSMAMR_CODEC;
	dec_params.mode = GSMAMRDecode_DefaultMode;
	
	apiGSMAMRDecoder_Alloc(&dec_params, &dec_size);
	dec_state = (GSMAMRDecoder_Obj*)ippsMalloc_8u(dec_size);
    apiGSMAMRDecoder_Init((GSMAMRDecoder_Obj *)dec_state, GSMAMRDecode_DefaultMode);
#endif

	initiated = true;
	
	return 0;
}

void ubp::media::AMRDecoder::close()
{
#ifdef IPP_AMR_CODEC
    if(dec_state != NULL)
	{
	    ippsFree(dec_state);
        dec_state = NULL;
	}
	
	initiated = false;	
#else
    AVDecoder::close();
#endif
}

int ubp::media::AMRDecoder::decode(void *input, int input_size, void *output, int *output_size)
{
	if(!initiated)
	{
		MEDIA_LOG_ERROR("AMRDecoder::decode initiated is false");
		return -1;
	}

#ifndef IPP_AMR_CODEC
	int got_frame = 0;
	AVPacket pack;		
	av_init_packet(&pack);
	pack.data = (uint8_t *)input;
	pack.size = input_size;	
	int result = 0;

#ifndef FFMPEG_UPDATE_5_X_X	
	result = avcodec_decode_audio4(dec_context, dec_frame, &got_frame, &pack);
	int data_size = av_get_bytes_per_sample(dec_context->sample_fmt);	
	int copy_size = data_size * (dec_frame->nb_samples);
	if (got_frame) 
	{
#else
	if (avcodec_send_packet(dec_context, &pack) < 0 || (got_frame = avcodec_receive_frame(dec_context, dec_frame)) < 0)
	{
		int data_size = av_get_bytes_per_sample(dec_context->sample_fmt);
		int copy_size = data_size * (dec_frame->nb_samples);
#endif
		memcpy_s(output, *output_size, dec_frame->data[0], copy_size); 
		*output_size = copy_size;
		result = 0;
	}
	else
	{
		MEDIA_LOG_ERROR("AMRDecoder::decode call avcodec_decode_audio4 failed");
		*output_size = 0;
	}
	
	return result;
	
#else
    unsigned char buff[1024];   
	unsigned char *src = buff;
	TOC_ENTRY *toc = (TOC_ENTRY *)src;
	 
	memcpy_s(buff, 1024, (unsigned char *)input, input_size);            //mod by fwx32067, for safe function
	
    amrnb_unpack_bit(src + 1, toc->ft_index);
    apiGSMAMRDecode((GSMAMRDecoder_Obj *)dec_state, src + 1, (GSMAMR_Rate_t)toc->ft_index, RX_SPEECH_GOOD, (short *)output);	

	*output_size = 320;
	return 0;
#endif
}

ubp::media::PCMUEncoder::PCMUEncoder()
{}


ubp::media::PCMUEncoder::~PCMUEncoder()
{
	close();
}

int ubp::media::PCMUEncoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	AVEncoder::init();
	encoder = avcodec_find_encoder(AV_CODEC_ID_PCM_MULAW);

	if(encoder == NULL)
	{
		MEDIA_LOG_ERROR("PCMUEncoder::init encoder is null");
		return -1;
	}

    enc_context = avcodec_alloc_context3(encoder);

	if(enc_context == NULL)
	{
		MEDIA_LOG_ERROR("PCMUEncoder::init enc_context is null");
		return -1;
	}

	enc_context->channels = 1;
	enc_context->sample_rate = 8000;
	enc_context->sample_fmt = AV_SAMPLE_FMT_S16;

	int result = AVCodecMgr_T::instance()->open_avcodec(enc_context, encoder);

    if(result)
	{
		MEDIA_LOG_ERROR("PCMUEncoder::init open_avcodec failed");
		return -1;
	}

	initiated = true;
	
	return 0;
}
void ubp::media::PCMUEncoder::close()
{
	AVEncoder::close();	
}
ubp::media::PCMUDecoder::PCMUDecoder()
{}


ubp::media::PCMUDecoder::~PCMUDecoder()
{
	close();
}

int ubp::media::PCMUDecoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	AVDecoder::init();
	decoder = avcodec_find_decoder(AV_CODEC_ID_PCM_MULAW);

	if(decoder == NULL)
	{
		MEDIA_LOG_ERROR("PCMUDecoder::init decoder is null");
		return -1;
	}

    dec_context = avcodec_alloc_context3(decoder);

	if(dec_context == NULL)
	{
		MEDIA_LOG_ERROR("PCMUDecoder::init dec_context is null");
		return -1;
	}
	
	dec_context->channels = 1;

	int result = AVCodecMgr_T::instance()->open_avcodec(dec_context, decoder);

	if(result)
	{
		MEDIA_LOG_ERROR("PCMUDecoder::init open_avcodec failed");
		return -1;
	}

	initiated = true;
	
	return 0;
}
void ubp::media::PCMUDecoder::close()
{
	AVDecoder::close();
}
ubp::media::PCMAEncoder::PCMAEncoder()
{}


ubp::media::PCMAEncoder::~PCMAEncoder()
{
	close();
}

int ubp::media::PCMAEncoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	AVEncoder::init();
	encoder = avcodec_find_encoder(AV_CODEC_ID_PCM_ALAW);

	if(encoder == NULL)
	{
		MEDIA_LOG_ERROR("PCMAEncoder::init encoder is null");
		return -1;
	}

    enc_context = avcodec_alloc_context3(encoder);

	if(enc_context == NULL)
	{
		MEDIA_LOG_ERROR("PCMAEncoder::init enc_context is null");
		return -1;
	}

	enc_context->channels = 1;
	enc_context->sample_rate = 8000;
	enc_context->sample_fmt = AV_SAMPLE_FMT_S16;

	int result = AVCodecMgr_T::instance()->open_avcodec(enc_context, encoder);

    if(result)
	{
		MEDIA_LOG_ERROR("PCMAEncoder::init open_avcodec failed");
		return -1;
	}

	initiated = true;
	
	return 0;
}
void ubp::media::PCMAEncoder::close()
{
	AVEncoder::close();	
}
ubp::media::PCMADecoder::PCMADecoder()
{}


ubp::media::PCMADecoder::~PCMADecoder()
{
	close();
}

int ubp::media::PCMADecoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	AVDecoder::init();
	decoder = avcodec_find_decoder(AV_CODEC_ID_PCM_ALAW);

	if(decoder == NULL)
	{
		MEDIA_LOG_ERROR("PCMADecoder::init decoder is null");
		return -1;
	}

    dec_context = avcodec_alloc_context3(decoder);

	if(dec_context == NULL)
	{
		MEDIA_LOG_ERROR("PCMADecoder::init dec_context is null");
		return -1;
	}
	
	dec_context->channels = 1;

	int result = AVCodecMgr_T::instance()->open_avcodec(dec_context, decoder);

	if(result)
	{
		MEDIA_LOG_ERROR("PCMADecoder::init open_avcodec failed");
		return -1;
	}

	initiated = true;
	
	return 0;
}
void ubp::media::PCMADecoder::close()
{
	AVDecoder::close();	
}
ubp::media::G723Encoder::G723Encoder(int bitrate) : bit_rate(bitrate)
{}


ubp::media::G723Encoder::~G723Encoder()
{
	close();
}

int ubp::media::G723Encoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	AVEncoder::init();
    encoder = avcodec_find_encoder(AV_CODEC_ID_G723_1);

	if(encoder == NULL)
	{
		MEDIA_LOG_ERROR("G723Encoder::init encoder is null");
		return -1;
	}

    enc_context = avcodec_alloc_context3(encoder);

	if(enc_context == NULL)
	{
		MEDIA_LOG_ERROR("G723Encoder::init enc_context is null");
		return -1;
	}

	enc_context->channels = 1;
	enc_context->sample_rate = 8000;
	enc_context->bit_rate = bit_rate;
	enc_context->sample_fmt = AV_SAMPLE_FMT_S16;

	int result = AVCodecMgr_T::instance()->open_avcodec(enc_context, encoder);

    if(result)
	{
		MEDIA_LOG_ERROR("G723Encoder::init call open_avcodec failed");
		return -1;
	}

	initiated = true;
	
    return 0;
}
void ubp::media::G723Encoder::close()
{
	AVEncoder::close();		
}
ubp::media::G723Decoder::G723Decoder()
{}


ubp::media::G723Decoder::~G723Decoder()
{
	close();
}

int ubp::media::G723Decoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	AVDecoder::init();
	decoder = avcodec_find_decoder(AV_CODEC_ID_G723_1);

	if(decoder == NULL)
	{
		MEDIA_LOG_ERROR("G723Decoder::init decoder is null");
		return -1;
	}

    dec_context = avcodec_alloc_context3(decoder);

	if(dec_context == NULL)
	{
		MEDIA_LOG_ERROR("G723Decoder::init dec_context is null");
		return -1;
	}
	
	dec_context->channels = 1;

	int result = AVCodecMgr_T::instance()->open_avcodec(dec_context, decoder);

	if(result)
	{
		MEDIA_LOG_ERROR("G723Decoder::init call open_avcodec failed");
		return -1;
	}

	initiated = true;
	
	return 0;
}
void ubp::media::G723Decoder::close()
{
	AVDecoder::close();		
}
ubp::media::G729Encoder::G729Encoder()
{}


ubp::media::G729Encoder::~G729Encoder()
{
	close();
}

int ubp::media::G729Encoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	AVEncoder::init();
    encoder = avcodec_find_encoder_by_name("libbcg729");

	if(encoder == NULL)
	{
		MEDIA_LOG_ERROR("G729Encoder::init encoder is null");
		return -1;
	}

    enc_context = avcodec_alloc_context3(encoder);

	if(enc_context == NULL)
	{
		MEDIA_LOG_ERROR("G729Encoder::init enc_context is null");
		return -1;
	}

	enc_context->channels = 1;
	enc_context->sample_rate = 8000;
	enc_context->sample_fmt = AV_SAMPLE_FMT_S16;

	int result = AVCodecMgr_T::instance()->open_avcodec(enc_context, encoder);

    if(result)
	{
		MEDIA_LOG_ERROR("G729Encoder::init call open_avcodec failed");
		return -1;
	}

	initiated = true;
	
    return 0;
}
void ubp::media::G729Encoder::close()
{
	AVEncoder::close();		
}
ubp::media::G729Decoder::G729Decoder()
{}


ubp::media::G729Decoder::~G729Decoder()
{
	close();
}

int ubp::media::G729Decoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	AVDecoder::init();
	decoder = avcodec_find_decoder_by_name("libbcg729");

	if(decoder == NULL)
	{
		MEDIA_LOG_ERROR("G729Decoder::init decoder is null");
		return -1;
	}

    dec_context = avcodec_alloc_context3(decoder);

	if(dec_context == NULL)
	{
		MEDIA_LOG_ERROR("G729Decoder::init dec_context is null");
		return -1;
	}
	
	dec_context->channels = 1;

	int result = AVCodecMgr_T::instance()->open_avcodec(dec_context, decoder);

	if(result)
	{
		MEDIA_LOG_ERROR("G729Decoder::init call open_avcodec failed");
		return -1;
	}

	initiated = true;
	
	return 0;
}
void ubp::media::G729Decoder::close()
{
	AVDecoder::close();			
}

int ubp::media::GetAnnexbNALU(NALU_st *nalu, unsigned char *buf, int len, bool has_start_code)
{
	int result = 0;

	if (len <= 4)
	{
		return -1;
	}

	nalu->prefix_len = 3;

	unsigned int prefix = (buf[0] << 16) | (buf[1] << 8) | buf[2];

	if (prefix == 1)
	{
		//如果是0x000001,得到开始前缀为3个字节
		nalu->prefix_len = 3;
	}
	else
	{
		prefix = (prefix << 8) | buf[3];
		if (prefix == 1)
		{
			//如果是0x00000001,得到开始前缀为4个字节
			nalu->prefix_len = 4;
		}
		else
		{
			return -1;
		}
	}

	unsigned char *bp = NULL;

	for (bp = buf + nalu->prefix_len; bp < buf + len - 4; bp++)
	{
		prefix = (bp[0] << 16) | (bp[1] << 8) | bp[2];

		if (prefix == 1 || ((prefix << 8) | bp[3]) == 1)
		{
			break;
		}
	}

	if (bp == buf + len - 4)
	{
		nalu->nal_len = len - nalu->prefix_len;

		result = 0;
	}
	else
	{
		nalu->nal_len = int(bp - buf) - nalu->prefix_len;

		//result = 1;

		if (prefix == 1)
		{
			result = bp[3];
			result = (result << 8) | bp[4];
		}
		else
		{
			result = bp[4];
			result = (result << 8) | bp[5];
		}
	}

	nalu->buf = &buf[nalu->prefix_len];
	NALU_HEADER *nal_head = (NALU_HEADER *)nalu->buf;

	nalu->forbidden_bit = nal_head->F;
	nalu->nal_reference_idc = nal_head->NRI;
	nalu->nal_unit_type = nal_head->TYPE;

	return result;
}

void ubp::media::Audio_Mixing(short *buffer1, short *buffer2, short buff_size)
{
	int i, sample1, sample2;

    for(i = 0; i < buff_size; i++)
	{
		sample1 = buffer1[i];

		sample2 = buffer2[i];

		sample2 += sample1;

		if(sample2 < -32768)
		{
			sample2 = -32768;
		}
		else if(sample2 > 32767)
		{
			sample2 = 32767;
		}

		buffer2[i] = (short)sample2;
	}
}


const int crf_list[] = {17, 23, 29};

const char *preset_list[] = {"ultrafast", "medium", "veryslow"};


ubp::media::H264Encoder::H264Encoder(std::string &tune, std::string &profile,
	                     int preset, int rcmode, int bitrate, int crf,
			             int keyint_max, int keyint_min, int qcomp,
	                     int width, int height, int fps)
	:enc_tune(tune), enc_profile(profile), 
	enc_preset(preset), enc_rcmode(rcmode), enc_bitrate(bitrate), enc_crf(crf), 
	enc_keyint_max(keyint_max), enc_keyint_min(keyint_min), enc_qcomp(qcomp), 
	video_width(width), video_height(height), frame_rate(fps)
{
    video_enc = NULL;
}


ubp::media::H264Encoder::~H264Encoder()
{
    close();
}


int ubp::media::H264Encoder::init()
{
	if(initiated == true)
	{
		return 0;
	}
	
#if defined(FFMPEG_X264_CODEC)
    encoder = avcodec_find_encoder(AV_CODEC_ID_H264);

	if(encoder == NULL)
	{
	    MEDIA_LOG_ERROR("can not find h264 encoder");
		return -1;
	}

    enc_context = avcodec_alloc_context3(encoder);

	if(enc_context == NULL)
	{
	    MEDIA_LOG_ERROR("avcodec alloc context failed");	
		return -1;
	}
	
	int crf_value = -1;
	
    if(enc_rcmode == 0)
    {
        enc_context->bit_rate = enc_bitrate * 1000;
        enc_context->rc_max_rate = enc_context->bit_rate;
        enc_context->rc_buffer_size = enc_context->bit_rate;
    }
    else
    {
	    crf_value = crf_list[enc_crf];
    }
	
	av_opt_set(enc_context->priv_data, "preset", preset_list[enc_preset], 0);
	av_opt_set(enc_context->priv_data, "tune", enc_tune.c_str(), 0);
	av_opt_set(enc_context->priv_data, "profile", enc_profile.c_str(), 0);
	av_opt_set_int(enc_context->priv_data, "crf", crf_value, 0);
	
	enc_context->thread_type = FF_THREAD_FRAME;
	enc_context->thread_count = 2;
	
	//enc_context->thread_type = 0;
	//enc_context->thread_count = 1;
	
    enc_context->max_b_frames = 0; 	
    enc_context->width = video_width;    
    enc_context->height = video_height;   
    enc_context->time_base.num = 1;
	enc_context->time_base.den = frame_rate;
    enc_context->gop_size = enc_keyint_max;
    enc_context->keyint_min = enc_keyint_min; 
    enc_context->qcompress = (float)enc_qcomp / ((float)10.0);
    enc_context->pix_fmt = AV_PIX_FMT_YUV420P;	
      
    //enc_context->thread_type = FF_THREAD_SLICE;
    //enc_context->thread_count = X264_THREADS_AUTO;
    //enc_context->rtp_payload_size = 1388;	
   
	int result = AVCodecMgr_T::instance()->open_avcodec(enc_context, encoder);

	if(result)
	{
	    MEDIA_LOG_ERROR("open h264 encoder failed");	
		return -1;
	}
	
#elif defined(IPP_H264_CODEC)
	H264EncoderParams params;
	
    params.m_info.videoInfo.m_iWidth  = video_width;
    params.m_info.videoInfo.m_iHeight = video_height;
    params.m_info.fFramerate          = frame_rate;
    params.m_info.iBitrate            = enc_bitrate * 1000;
	params.profile_idc                = H264_PROFILE_BASELINE;	
	//params.rate_controls.method       = H264_RCM_CBR;
	params.rate_controls.method       = H264_RCM_VBR;
	params.key_interval               = frame_rate;
	params.num_ref_frames             = 1;
	params.m_iThreads                 = 1;	
    if(enc_preset == 0)
    {
        params.m_QualitySpeed = 0;
    }
    else if(enc_preset == 1)
    {
	    params.m_QualitySpeed = 2;
    }
    else
    {
        params.m_QualitySpeed = 5;	
    }	
	
	video_enc = new H264VideoEncoder();	
	H264VideoEncoder *enc = (H264VideoEncoder *)video_enc;	
	if(enc->Init(&params) != UMC_OK)
	{
        UMC_DELETE(enc);
        return -1;	    
	}
#endif
	
	initiated = true;

    return 0;
}


void ubp::media::H264Encoder::close()
{
#ifdef IPP_H264_CODEC	
	if(video_enc != NULL)
	{
        H264VideoEncoder *enc = (H264VideoEncoder *)video_enc;		
	    enc->Close();	
		UMC_DELETE(enc);
	}
	
    initiated = false;	
#else
    AVEncoder::close();	
#endif
}


int ubp::media::H264Encoder::get_bitrate()
{
    return enc_bitrate;
}
	
	
int ubp::media::H264Encoder::get_framerate()
{
    return frame_rate;
}


int ubp::media::H264Encoder::set_bitrate(int bitrate)
{
    if(bitrate <= 0)
    {
	    return -1;
    }
	
    if(enc_bitrate == bitrate)
    {
        return 0;
    }
    
    enc_bitrate = bitrate;
    
    close();
    
    return init();
}


int ubp::media::H264Encoder::set_framerate(int framerate)
{
    if(framerate <= 0)
    {
        return -1;
    }
    
    if(frame_rate == framerate)
    {
        return 0;
    }
    
    frame_rate = framerate;
    
    close();
    
    return init();
}


int ubp::media::H264Encoder::set_resolution(int width, int height)
{
    if(width <= 0 || height <= 0)
    {
        return -1;
    }
    
    if(video_width == width && video_height == height)
    {
        return 0;
    }
    
    video_width = width;
    
    video_height = height;
    
    close();
    
    return init();
}


int ubp::media::H264Encoder::encode(AVFrame *input, AVPacket *output)
{
	int result = 0;

	if(!initiated)
	{
		return -1;
	}
	
#if defined(FFMPEG_X264_CODEC)
	int got_pkt = 0;	
	int ret = avcodec_encode_video2(enc_context, output, input, &got_pkt);
	
    if(!ret && got_pkt) 
	{
		result = 0;
    }
	else
	{
		result = -1;
	}	
	
#elif defined(IPP_H264_CODEC)
	VideoData dataIn;
	MediaData dataOut;
	
	H264VideoEncoder *enc = (H264VideoEncoder *)video_enc;
	
	dataIn.Init(video_width, video_height, YUV420);
	dataIn.SetBufferPointer(input->data[0], video_width * video_height * 3 / 2);	
	dataOut.SetBufferPointer(output->data, output->size);
	
	if(enc->GetFrame(&dataIn, &dataOut) != 0)
	{
		output->size = 0;
		result = -1;
	}
	else
	{
	    output->size = dataOut.GetDataSize();
	}
#endif

	return result;
}


ubp::media::H264Decoder::H264Decoder()
{}


ubp::media::H264Decoder::~H264Decoder()
{}


int ubp::media::H264Decoder::init()
{
	if(initiated == true)
	{
		return 0;
	}

    decoder = avcodec_find_decoder(AV_CODEC_ID_H264);

	if(decoder == NULL)
	{
		return -1;
	}

    dec_context = avcodec_alloc_context3(decoder);

	if(dec_context == NULL)
	{
		return -1;
	}

	dec_context->thread_type = FF_THREAD_FRAME;
    dec_context->thread_count = 2;
    //dec_context->thread_type = 0;
    //dec_context->thread_count = 1;

	int result = AVCodecMgr_T::instance()->open_avcodec(dec_context, decoder);

	if(result)
	{
		return -1;
	}

	initiated = true;

    return 0;
}


int ubp::media::H264Decoder::get_framerate()
{
	if(!initiated)
	{
		return -1;
	}
	
	return dec_context->time_base.den / 2;
}


int ubp::media::H264Decoder::decode(AVPacket *input, AVFrame *output)
{
	int result = 0;
	
	int got_pic = 0;

	if(!initiated)
	{
		return -1;
	}
	
    memset_s(input->data + input->size, FF_INPUT_BUFFER_PADDING_SIZE, 0, FF_INPUT_BUFFER_PADDING_SIZE);            //mod by fwx32067, for safe function	

#ifndef FFMPEG_UPDATE_5_X_X	
    int dec_len = avcodec_decode_video2(dec_context, output, &got_pic, input);
	if(dec_len > 0 && got_pic)
#else
	if (avcodec_send_packet(dec_context, input) < 0 || (got_pic = avcodec_receive_frame(dec_context, output)) < 0)
#endif
	{
		result = 0;
	}
	else
	{
		result = -1;
	}

	return result;
}

ubp::media::HEVCDecoder::HEVCDecoder()
{}


ubp::media::HEVCDecoder::~HEVCDecoder()
{}

int ubp::media::HEVCDecoder::init()
{
	if(initiated == true)
	{
		return 0;
	}

    decoder = avcodec_find_decoder(AV_CODEC_ID_HEVC);

	if(decoder == NULL)
	{
		return -1;
	}

    dec_context = avcodec_alloc_context3(decoder);

	if(dec_context == NULL)
	{
		return -1;
	}

    dec_context->thread_type = FF_THREAD_FRAME;
    dec_context->thread_count = 4;
	
    //dec_context->thread_type = 0;
    //dec_context->thread_count = 1;	
	
	int result = AVCodecMgr_T::instance()->open_avcodec(dec_context, decoder);

	if(result)
	{
		return -1;
	}

	initiated = true;

    return 0;
}

int ubp::media::HEVCDecoder::get_framerate()
{
	if(!initiated)
	{
		return -1;
	}
	
	return dec_context->time_base.den / 2;
}


int ubp::media::HEVCDecoder::decode(AVPacket *input, AVFrame *output)
{
	int result = 0;
	
	int got_pic = 0;

	if(!initiated)
	{
		return -1;
	}
	
    memset_s(input->data + input->size, FF_INPUT_BUFFER_PADDING_SIZE, 0, FF_INPUT_BUFFER_PADDING_SIZE);            //mod by fwx32067, for safe function	

#ifndef FFMPEG_UPDATE_5_X_X	
    int dec_len = avcodec_decode_video2(dec_context, output, &got_pic, input);
	if(got_pic)
#else
	if (avcodec_send_packet(dec_context, input) < 0 || (got_pic = avcodec_receive_frame(dec_context, output)) < 0)
#endif
	{
		result = 0;
	}
	else
	{
		result = -1;
	}

	return result;
}

int ubp::media::rtp_nal_packetizing(AVPacket *pkt, unsigned char *buf, int len)
{
	int result = 0;

	unsigned char nal, type;

	if(len <= 0)
	{
		printf("\r\nbuff size invalid.");
		return -1;
	}

	if(buf == NULL || pkt->data == NULL)
	{
		printf("\r\nnull pointer.");
		return -1;
	}

    nal  = buf[0];
    type = nal & 0x1f;

    if(type >= NAL_SLICE && type < STAP_A)
	{
        type = NAL_SLICE;
	}

    switch (type) 
	{
    case NAL_UNKNOWN:
    case NAL_SLICE:
	    if(pkt->size == 0)
		{
	        memcpy_s(pkt->data + pkt->size, sizeof(frame_sequence), frame_sequence, sizeof(frame_sequence));            //mod by fwx32067, for safe function
	        memcpy_s(pkt->data + pkt->size + sizeof(frame_sequence), len, buf, len);                                   //mod by fwx32067, for safe function
		    pkt->size += len + sizeof(frame_sequence);
		}
		else
		{
	        memcpy_s(pkt->data + pkt->size, sizeof(slice_sequence), slice_sequence, sizeof(slice_sequence));            //mod by fwx32067, for safe function
	        memcpy_s(pkt->data + pkt->size + sizeof(slice_sequence), len, buf, len);                                   //mod by fwx32067, for safe function
		    pkt->size += len + sizeof(slice_sequence);		    
		}

        break;

    case STAP_A:
        buf++;
        len--;
        {
            int pass         = 0;
            int total_length = 0;
            unsigned char *dst     = NULL;

            for (pass = 0; pass < 2; pass++) 
			{
                unsigned char *src = buf;

                int src_len = len;

                while (src_len > 2) 
				{
                    unsigned short nal_size = src[0];

					nal_size = ((nal_size << 8) | src[1]);

                    src     += 2;
                    src_len -= 2;

                    if (nal_size <= src_len) 
					{
                        if (pass == 0) 
						{
                            total_length += sizeof(frame_sequence) + nal_size;
                        } 
						else 
						{
			                memcpy_s(dst, sizeof(frame_sequence), frame_sequence, sizeof(frame_sequence));            //mod by fwx32067, for safe function
                            dst += sizeof(frame_sequence);
			                memcpy_s(dst, nal_size, src, nal_size);            //mod by fwx32067, for safe function
                            dst += nal_size;
                        }
                    } 

                    src += nal_size;
                    src_len -= nal_size;
                }

                if (pass == 0) 
				{
                    dst = pkt->data + pkt->size;
                } 
            }

			pkt->size += total_length;
        }
        break;

    case STAP_B:                  
    case MTAP16:                   
    case MTAP24:                   
    case FU_B:                   
        printf("\r\nUnhandled type(%d)", type);
        result = -1;

        break;

    case FU_A:                 
        buf++;
        len--;                

        if (len > 1) 
		{
            unsigned char fu_indicator      = nal;
            unsigned char fu_header         = *buf;
            unsigned char start_bit         = fu_header >> 7;
            unsigned char av_unused end_bit = (fu_header & 0x40) >> 6;
            unsigned char nal_type          = fu_header & 0x1f;
            unsigned char reconstructed_nal;

            reconstructed_nal  = fu_indicator & 0xe0;
            reconstructed_nal |= nal_type;

            buf++;
            len--;

            if(start_bit || pkt->size == 0) 
	        {
			    if(pkt->size == 0)
				{
	                memcpy_s(pkt->data + pkt->size, sizeof(frame_sequence), frame_sequence, sizeof(frame_sequence));            //mod by fwx32067, for safe function
                    pkt->data[pkt->size + sizeof(frame_sequence)] = reconstructed_nal;

	                memcpy_s(pkt->data + pkt->size + sizeof(frame_sequence) + sizeof(nal), len, buf, len);            //mod by fwx32067, for safe function
		            pkt->size += len + sizeof(frame_sequence) + sizeof(nal);
				}
				else
				{
	                memcpy_s(pkt->data + pkt->size, sizeof(slice_sequence), slice_sequence, sizeof(slice_sequence));            //mod by fwx32067, for safe function
                    pkt->data[pkt->size + sizeof(slice_sequence)] = reconstructed_nal;

	                memcpy_s(pkt->data + pkt->size + sizeof(slice_sequence) + sizeof(nal), len, buf, len);            //mod by fwx32067, for safe function
		            pkt->size += len + sizeof(slice_sequence) + sizeof(nal);				    
				}
            } 
	        else 
	        { 
	            memcpy_s(pkt->data + pkt->size, len, buf, len);            //mod by fwx32067, for safe function
		        pkt->size += len;
            }
        } 
		else 
		{
            printf("\r\nToo short data for FU-A H264 RTP packet");
            result = -1;
        }
        break;
                
    default:
        printf("\r\nUndefined type(%d)", type);
        result = -1;

        break;		
	}

	return result;
}

/* add by lwx201687 hevc b*/
int ubp::media::rtp_hevc_nal_packetizing(AVPacket *pkt, unsigned char *buf, int len)
{
	int result = 0;

	if((pkt == NULL) || (buf == NULL) || (len <= 0))
	{
		return -1;
	}

	if (len < sizeof(HEVC_NAL_HEADER) + 1)
	{
		MEDIA_LOG_ERROR("rtp_hevc_packeting Too short RTP/HEVC packet got " << len <<" bytes");
        return -1;
    }
	
    unsigned short temp = ntohs(*((unsigned short *)buf));
	HEVC_NAL_HEADER *nal_header = (HEVC_NAL_HEADER *)&temp;

    switch(nal_header->TYPE)
    {
	case 32://vps
	case 33://sps
	case 34://pps
	case 39://sei
	/* single NAL unit packet */
	default:
		
        memcpy_s(pkt->data + pkt->size, sizeof(frame_sequence), frame_sequence, sizeof(frame_sequence));
		memcpy_s(pkt->data + pkt->size + sizeof(frame_sequence), len, buf, len);
		pkt->size += sizeof(frame_sequence) + len;
        break;

	case 48://aggregated packet (AP)
	        //TBD
		break;
	
    case 49:
        buf += sizeof(HEVC_NAL_HEADER);
		len -= sizeof(HEVC_NAL_HEADER);
		
		HEVC_FU_HEADER *fu_header = (HEVC_FU_HEADER *)buf;
		
		buf += sizeof(HEVC_FU_HEADER);
        len -= sizeof(HEVC_FU_HEADER);

		if (len <= 0)
		{
			MEDIA_LOG_ERROR("rtp_hevc_packeting too short RTP/HEVC packet get " <<len << " bytes of NAL unit type " <<nal_header->TYPE);
			return -1;
        }
		
		if ((fu_header->S == 1) && (fu_header->E == 1))
		{
			MEDIA_LOG_ERROR("rtp_hevc_packeting Illegal combination of S and E bit in RTP/HEVC packet")
            return -1;
        }
		
		if(fu_header->S == 1)
		{
		    nal_header->TYPE = fu_header->TYPE;
			temp = htons(temp);
			
            memcpy_s(pkt->data + pkt->size, sizeof(frame_sequence), frame_sequence, sizeof(frame_sequence));
            memcpy_s(pkt->data + pkt->size + sizeof(frame_sequence), sizeof(HEVC_NAL_HEADER), nal_header, sizeof(HEVC_NAL_HEADER));
		    memcpy_s(pkt->data + pkt->size + sizeof(frame_sequence) + sizeof(HEVC_NAL_HEADER), len, buf, len);
		    pkt->size += sizeof(frame_sequence) + sizeof(HEVC_NAL_HEADER) + len; 
		}
		else
		{
		    memcpy_s(pkt->data + pkt->size, len, buf, len);
		    pkt->size += len; 	
		}
		break;
    }

    return result;    
}

/* add by lwx201687 hevc e*/

void ubp::media::nal_rtp_packetizing(RawPacketList *pkt_list, unsigned char *buf, int len)
{
 //   NALU_HEADER		 *nalu_hdr;
 //   FU_INDICATOR	 *fu_ind;
 //   FU_HEADER		 *fu_hdr;
	//RawPacket        *temp;
	//NALU_st           n;

	//unsigned char *temp_buf = buf;

	//int temp_len = len;

	//int rtp_head_len = sizeof(RTP_HEADER);

	//while(GetAnnexbNALU(&n, temp_buf, temp_len) >= 0)
	//{
	//	if(n.nal_len - 1 < rtp_default_payload_length)
	//	{
	//		temp = new RawPacket(1500);	
	//	    memset_s(temp->packet_buf, 1500, 0, 1500);            //mod by fwx32067, for safe function	

 //           if(temp_len > n.prefix_len + n.nal_len + 4)
 //           {
	//		    temp->last_fragment = false;                
 //           }
 //           else
 //           {
	//		    temp->last_fragment = true;                
 //           }

	//	    nalu_hdr =(NALU_HEADER*)&temp->packet_buf[rtp_head_len]; 
	//	    nalu_hdr->F = n.forbidden_bit;
	//		nalu_hdr->NRI = n.nal_reference_idc;
	//	    nalu_hdr->TYPE = n.nal_unit_type;

	//        memcpy_s(&temp->packet_buf[rtp_head_len + 1], n.nal_len - 1, n.buf + 1, n.nal_len - 1);            //mod by fwx32067, for safe function
	//		temp->packet_len = n.nal_len;

	//		pkt_list->push_back(temp);
	//	}
	//	else
	//	{
	//	    int k = (n.nal_len - 1 + rtp_default_payload_length - 3) / (rtp_default_payload_length - 2);
	//	    int l = (n.nal_len - 1) % (rtp_default_payload_length - 2);
	//	    
	//		if(l == 0)
	//		{
	//		    l = rtp_default_payload_length - 2;
	//		}
	//		
	//	    int t = 0;

	//	    while(t < k)
	//	    {
	//		    temp = new RawPacket(1500);
	//	        memset_s(temp->packet_buf, 1500, 0, 1500);            //mod by fwx32067, for safe function	

	//			fu_ind = (FU_INDICATOR*)&temp->packet_buf[rtp_head_len]; 
	//			fu_ind->F = n.forbidden_bit;
	//			fu_ind->NRI = n.nal_reference_idc;
	//			fu_ind->TYPE = FU_A;

	//		    if(t == 0)//发送一个需要分片的NALU的第一个分片，置FU HEADER的S位
	//		    {
	//				temp->last_fragment = false;

	//			    fu_hdr = (FU_HEADER*)&temp->packet_buf[rtp_head_len + 1];
	//			    fu_hdr->E = 0;
	//			    fu_hdr->R = 0;
	//			    fu_hdr->S = 1;
	//			    fu_hdr->TYPE = n.nal_unit_type;
	//					 
	//		        memcpy_s(&temp->packet_buf[rtp_head_len + 2], rtp_default_payload_length - 2, n.buf + 1, rtp_default_payload_length - 2);            //mod by fwx32067, for safe function
	//			    temp->packet_len = rtp_default_payload_length;				
	//		    }
	//		    else if(t == k - 1)//发送一个需要分片的NALU的最后一个分片，置FU HEADER的E位
	//		    {						
	//				temp->last_fragment = true;

	//			    fu_hdr = (FU_HEADER*)&temp->packet_buf[rtp_head_len + 1];
	//			    fu_hdr->E = 1;
	//			    fu_hdr->R = 0;
	//			    fu_hdr->S = 0;
	//			    fu_hdr->TYPE = n.nal_unit_type;

	//		        memcpy_s(&temp->packet_buf[rtp_head_len + 2],  l, n.buf + 1 + t * (rtp_default_payload_length - 2), l);            //mod by fwx32067, for safe function
	//			    temp->packet_len = l + 2;
	//		    }
	//		    else
	//		    {
	//				temp->last_fragment = false;

	//			    fu_hdr = (FU_HEADER*)&temp->packet_buf[rtp_head_len + 1];
	//			    fu_hdr->E = 0;
	//			    fu_hdr->R = 0;
	//			    fu_hdr->S = 0;
	//			    fu_hdr->TYPE = n.nal_unit_type;

	//		         memcpy_s(&temp->packet_buf[rtp_head_len + 2],  rtp_default_payload_length - 2, 
	//						  n.buf + 1 + t * (rtp_default_payload_length - 2), rtp_default_payload_length - 2);            //mod by fwx32067, for safe function

	//			    temp->packet_len = rtp_default_payload_length;
	//		    }

	//			pkt_list->push_back(temp);	
	//			t++;
	//	    }
	//	}

	//	temp_buf += n.prefix_len + n.nal_len;
	//	temp_len -= n.prefix_len + n.nal_len;
	//}
}




ubp::media::SwsScaler::SwsScaler()
{
	sws_context = NULL;

	src_width = 0;

	src_height = 0;

	dst_width = 0;

	dst_height = 0;

	src_pix_fmt = AV_PIX_FMT_NONE;

	dst_pix_fmt = AV_PIX_FMT_NONE;
}


ubp::media::SwsScaler::~SwsScaler()
{
	close();
}


void ubp::media::SwsScaler::close()
{
	if(sws_context != NULL)
	{
		sws_freeContext(sws_context);

		sws_context = NULL;
	}
}


int ubp::media::SwsScaler::scale(AVFrame *src, AVFrame *dst)
{
	if(src_width != src->width || src_height != src->height
		|| dst_width != dst->width || dst_height != dst->height
		|| src_pix_fmt != src->format || dst_pix_fmt != dst->format
		|| sws_context == NULL)
	{
		close();

		src_width = src->width;

		src_height = src->height;

		dst_width = dst->width;

		dst_height = dst->height;

		src_pix_fmt = (AVPixelFormat)src->format;

		dst_pix_fmt = (AVPixelFormat)dst->format;

		sws_context = sws_getContext(src_width, src_height, src_pix_fmt,
                                     dst_width, dst_height, dst_pix_fmt,
                                     SWS_BILINEAR, NULL, NULL, NULL);

		if(sws_context == NULL)
		{
			return -1;
		}
	}

    int result = sws_scale(sws_context, src->data, src->linesize, 0, src_height, dst->data, dst->linesize);

	return (result > 0) ? 0 : -1;
}

ubp::media::AudioResample::AudioResample(int o_channels,int i_channels,int o_rate,int i_rate):
	output_channels(o_channels),input_channels(i_channels),output_rate(o_rate),input_rate(i_rate)
{
	swr_ctx = NULL;
	init();
}

ubp::media::AudioResample::~AudioResample()
{
	close();
}

int ubp::media::AudioResample::init()
{
	int ret;
	int src_nb_channels = 0;
	/* create resampler context */
	swr_ctx = swr_alloc();
    if(!swr_ctx)
	{
		return -1;
    }

	/* set options */
	av_opt_set_int(swr_ctx, "in_channel_layout",    AV_CH_LAYOUT_MONO, 0);
    av_opt_set_int(swr_ctx, "in_sample_rate",       input_rate, 0);
    av_opt_set_sample_fmt(swr_ctx, "in_sample_fmt", AV_SAMPLE_FMT_S16, 0);

    av_opt_set_int(swr_ctx, "out_channel_layout",    AV_CH_LAYOUT_MONO, 0);
    av_opt_set_int(swr_ctx, "out_sample_rate",       output_rate, 0);
    av_opt_set_sample_fmt(swr_ctx, "out_sample_fmt", AV_SAMPLE_FMT_S16, 0);

	/* initialize the resampling context */
    if ((ret = swr_init(swr_ctx)) < 0) 
	{
		return -1;
    }
	
	return 0;
}

void ubp::media::AudioResample::close()
{
	if(swr_ctx != NULL)
	{
		swr_free(&swr_ctx);
		swr_ctx = NULL;
	}
}

int ubp::media::AudioResample::resample(void *output,void *input,int nb_samples)
{
	int dst_nb_samples = nb_samples * output_rate/input_rate;
	uint8_t *poutput = (uint8_t *)(output);
	const uint8_t *pinput = (const uint8_t *)(input);
	
	if(swr_ctx != NULL)
	{
		return swr_convert(swr_ctx, &poutput, dst_nb_samples, &pinput, nb_samples);
	}
}

void ubp::media::AVCodeInit()
{
	ubp::media::AVCodecMgr_T::instance();
}
