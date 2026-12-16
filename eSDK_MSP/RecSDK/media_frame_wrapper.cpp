#include "media_frame_wrapper.hpp"

#include "ubp_assert.hpp"
#include "media_framework/pool/media_frame_pool.hpp"
#include "media_framework/common/media_macro.hpp"
#include "media_framework/common/media_trace.hpp"

#include "ubp_securityc.hpp"
#include "media_framework/avcodec/ffmpeg_wrapper.hpp" //by zhangshaobo

using namespace ubp::media;

unsigned char ubp::media::AmrMediaFrameParser::GetAmrHeader( P_MediaFrameWrapper_T frame )
{
    UBP_ASSERT(frame != NULL && "AmrMediaFrameParser::GetAmrHeader:P_MediaFrameWrapper_T is null.");
   
    if (frame == NULL)
    {
        return 0;
    }

    return GetAmrHeader(frame->GetMediaFrame());
}

unsigned char ubp::media::AmrMediaFrameParser::GetAmrHeader( MediaFrame* frame )
{
    if (frame == NULL)
    {
        return 0;
    }

    if (frame->media_type != ENUM_AUDIO_AMR 
        || frame->media_type != ENUM_AUDIO_AMR_475
        || frame->media_type != ENUM_AUDIO_ARM_122)
    {
        return 0;
    }

    UBP_ASSERT(frame->len > 0 && "AmrMediaFrameParser::GetAmrHeader frame len invalid");
    UBP_ASSERT(frame->p_data != NULL && "AmrMediaFrameParser::GetAmrHeader frame p_data invalid");
    if (frame->len > 0 && frame->p_data)
    {
        return frame->p_data[0];
    }

    return 0;
}

int ubp::media::H264MediaFrameParser::HasStartCode(unsigned char* frame, int size)   //  0 no; 3, 4 start code length
{
    if((NULL == frame) || (size <= 0))
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::HasStartCode, invalid param, size=" << size << ".");
        return -1;
    }

    if(0 != frame[0])
    {
        return 0;
    }

    int pos = 0;
    for(; pos < size && pos < 4; ++ pos)
    {
        if(0 == frame[pos])
            continue;
        break;    
    }
    if((size > pos) && (1 == frame[pos]) &&((pos == 2) || (3 == pos)))
        return pos + 1;

    return 0;
}
// ´øÆðÊ¼Âë 00 00 00 01
unsigned char ubp::media::H264MediaFrameParser::GetNaulWidthHeight( unsigned char *buf, unsigned int buflen, video_decode_t *video_dec)
{
    if((NULL == buf) || (buflen < 4) || (NULL == video_dec))
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeight, invalid point len=" << buflen << ". ");
        return -1;
    }

    video_decode_t tmp_dec;    
    errno_t ret = memset_s(&tmp_dec, sizeof(video_decode_t), 0, sizeof(video_decode_t));  
    if(0 != ret)
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeight, memset_s temp fail, ret=" << ret << ". ");
        return -1;
    }

    /*Parse sps frame to get information of current GOP. Note: it is unnecessary to deal emulated bytes for H.264 SPS.*/	
    int res = h264_read_seq_info(buf,  buflen, &tmp_dec);
    if(res == -1)
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeight, read seq fail, ret=" << res << ". ");
        return -1;
    }

    video_dec->pic_width = tmp_dec.pic_width;
    video_dec->pic_height = tmp_dec.pic_height;
    video_dec->media_type = ENUM_VIDEO_H264;
    return 0;
}
// start code: 00 00 00 01
unsigned char ubp::media::H264MediaFrameParser::GetNaulWidthHeightwithStartCode( P_MediaFrameWrapper_T frame, video_decode_t *video_dec)
{
    if((NULL == frame) || (NULL == video_dec))
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeightwithStartCode, invalid frame para. ");
        return -1;
    }
    return GetNaulWidthHeight((unsigned char*)(frame->GetMediaFrame()->p_data), frame->GetMediaFrame()->len, video_dec);
}
unsigned char ubp::media::H264MediaFrameParser::GetNaulWidthHeightwithoutStartCode( P_MediaFrameWrapper_T frame, video_decode_t *video_dec, int offset)
{  
    if((NULL == video_dec) || (NULL == frame))
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeightwithoutStartCode, invalid frame para. ");
        return -1;
    }
    
    unsigned char *cur_buffer = new unsigned char[frame->GetMediaFrame()->len + 4];
    errno_t ret = memset_s(cur_buffer, frame->GetMediaFrame()->len + 4, 0, frame->GetMediaFrame()->len + 4);  
    if(0 != ret)
    {
        delete []cur_buffer;
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeightwithoutStartCode, memset_s cur buf fail, ret=" << ret << ". ");
        return -1;
    }
    cur_buffer[3] = 1;
   
    ret = memcpy_s(cur_buffer + 4,  frame->GetMediaFrame()->len - offset, frame->GetMediaFrame()->p_data + offset, frame->GetMediaFrame()->len - offset); 
    if(0 != ret)
    {
        delete []cur_buffer;
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeightwithoutStartCode, memcpy_s frame data fail, ret=" << ret << ", os=" << offset << ".");
        return -1;
    }

    int rest = GetNaulWidthHeight(cur_buffer, frame->GetMediaFrame()->len + 4 - offset, video_dec);
    delete []cur_buffer;
    return rest;
}
unsigned char ubp::media::H264MediaFrameParser::GetNaulWidthHeight( P_MediaFrameWrapper_T frame, video_decode_t *video_dec)
{  
    if((NULL == video_dec) || (NULL == frame))
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeight, invalid frame para. ");
        return -1;
    }

    int slen = HasStartCode((unsigned char*)(frame->GetMediaFrame()->p_data), frame->GetMediaFrame()->len);
    if((slen < 0) || (slen > 4))
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulWidthHeight, invalid slen=" << slen << ".");
        return -1;
    }
    if(4 == slen)
    {
        return GetNaulWidthHeightwithStartCode(frame, video_dec);
    }
    return GetNaulWidthHeightwithoutStartCode(frame, video_dec, slen);
}

unsigned char ubp::media::H264MediaFrameParser::GetNaulType( P_MediaFrameWrapper_T frame )
{
    if (frame == NULL)
    {
        return 0;
    }
    return GetNaulType(frame->GetMediaFrame());
}

void printfBinary(char* data, int len)
{
	char tmp[200] = { 0 };
	for (int i = 0; i < len; i++) {
		char curtmp[10] = { 0 };
		snprintf( curtmp, 10, "0x%x", data[i]);
		strcat(tmp, curtmp);
	}
	MEDIA_LOG_DEBUG("test printf: " << tmp);
}
unsigned char ubp::media::H264MediaFrameParser::GetNaulType( MediaFrame* frame )
{
    UBP_ASSERT(frame!=NULL && "H264MediaFrameParser::GetNaulType frame is null");
    if ((frame == NULL) || (frame->len <= 0) || (NULL == frame->p_data))
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulType, frame is null, flen=" << frame->len << ".");
        return 0;
    }

    UBP_ASSERT(frame->media_type == ENUM_VIDEO_H264 && "H264MediaFrameParser::GetNaulType media_type is invalid");
    if (frame->media_type != ENUM_VIDEO_H264)
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetNaulType, frame is not h264, type=" << frame->media_type << ".");
        return 0;
    }

    unsigned char nual_type = frame->p_data[0] & 0x1F;
    int slen = HasStartCode((unsigned char*)(frame->p_data), frame->len);

	printfBinary(frame->p_data, 10);
    if((3 == slen) || (4 == slen))
    {
        nual_type = frame->p_data[slen] & 0x1F;
		MEDIA_LOG_DEBUG("data[slen]: " << frame->p_data[slen]);
		MEDIA_LOG_DEBUG("nual_type: " << nual_type);
		char tmp[10] = { 0 };
		snprintf(tmp, 10, "0x%x", nual_type);

		MEDIA_LOG_DEBUG("nual_type: " << tmp);


    }
    MEDIA_LOG_DEBUG("H264MediaFrameParser::GetNaulType, pos=" << slen << ", len=" << frame->len << ", nal=" << nual_type << ".");
    return nual_type;
}


unsigned char ubp::media::H264MediaFrameParser::GetForbiddenBit( P_MediaFrameWrapper_T frame )
{
   UBP_ASSERT(frame != NULL && "H264MediaFrameParser::GetForbiddenBit:P_MediaFrameWrapper_T is null.");
   
    if (frame == NULL)
    {
        return 0;
    }
    return GetForbiddenBit(frame->GetMediaFrame());
}

unsigned char ubp::media::H264MediaFrameParser::GetForbiddenBit( MediaFrame* frame )
{
    UBP_ASSERT(frame!=NULL && "H264MediaFrameParser::GetForbiddenBit frame is null.");
    if ((frame == NULL) || (frame->len <= 0) || (NULL == frame->p_data))
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetForbiddenBit, frame is null, flen=" << frame->len << ".");
        return 0;
    }

    UBP_ASSERT(frame->media_type != ENUM_VIDEO_H264 && "H264MediaFrameParser::GetForbiddenBit media_type is invalid.");
    if (frame->media_type != ENUM_VIDEO_H264)
    {
        MEDIA_LOG_ERROR("H264MediaFrameParser::GetForbiddenBit, invalid type=" << frame->media_type << ".");
        return 0;
    }

    UBP_ASSERT(frame->len > 0 && "H264MediaFrameParser::GetForbiddenBit frame len invalid.");
    UBP_ASSERT(frame->p_data != NULL && "H264MediaFrameParser::GetForbiddenBit frame p_data invalid.");
    unsigned char fbit = frame->p_data[0] & 0x80;
    int slen = HasStartCode((unsigned char*)(frame->p_data), frame->len);
    if((3 == slen) || (4 == slen))
    {
        fbit = frame->p_data[slen] & 0x80;
    }
    MEDIA_LOG_DEBUG("H264MediaFrameParser::GetForbiddenBit, pos=" << slen << ", len=" << frame->len << ", fbit=" << fbit << ".");
    return fbit;
}

unsigned char ubp::media::H264MediaFrameParser::GetNalReferenceIdc( P_MediaFrameWrapper_T frame )
{
   UBP_ASSERT(frame != NULL && "H264MediaFrameParser::GetNalReferenceIdc:P_MediaFrameWrapper_T is null.");
   
    if (frame == NULL)
    {
        return 0;
    }
    return GetNalReferenceIdc(frame->GetMediaFrame());
}

unsigned char ubp::media::H264MediaFrameParser::GetNalReferenceIdc( MediaFrame* frame )
{
    UBP_ASSERT(frame!=NULL && "H264MediaFrameParser::GetForbiddenBit frame is null.");
    if (frame == NULL)
    {
        return 0;
    }

    UBP_ASSERT(frame->media_type != ENUM_VIDEO_H264 && "H264MediaFrameParser::GetForbiddenBit media_type is invalid.");
    if (frame->media_type != ENUM_VIDEO_H264)
    {
        return 0;
    }

    UBP_ASSERT(frame->len > 0 && "H264MediaFrameParser::GetForbiddenBit frame len invalid.");
    UBP_ASSERT(frame->p_data != NULL && "H264MediaFrameParser::GetForbiddenBit frame p_data invalid.");
    if (frame->len > 0 && frame->p_data)
    {
        unsigned char nal_reference_idc = ((frame->p_data[0] & 0x60) >> 5);
        return nal_reference_idc;
    }

    return 0;
}

/*by zwx435552, for H.265 record and callback.*/
unsigned char ubp::media::H265MediaFrameParser::GetNaulWidthHeight( P_MediaFrameWrapper_T frame, video_decode_t *video_dec)
{  
    if(NULL == video_dec)
    { 
        return -1;
    }
	
    video_decode_t h265_dec;   
    memset_s(&h265_dec, sizeof(video_decode_t), 0, sizeof(video_decode_t));       
		
    unsigned char *cur_buffer = new unsigned char[frame->GetMediaFrame()->len];
    cur_buffer[0] = 0;
    cur_buffer[1] = 0;
    cur_buffer[2] = 0;
    cur_buffer[3] = 1;

    /*Removes emulation bytes in current sps steam, then stores them into cur_buffer. Returns number of emulated bytes to remove. by zwx435552.*/	  	
    unsigned int emulated_size=h265_remove_emulation_bytes((unsigned char *)(frame->GetMediaFrame()->p_data+4), cur_buffer + 4, frame->GetMediaFrame()->len-4);

    /*Parses sps stream (whose emulated bytes have been removed)  to get information of current GOP.  by zwx435552.*/		
    int res =h265_read_seq_info(cur_buffer, frame->GetMediaFrame()->len-emulated_size, &h265_dec);
    if(res == -1)
    {
        delete []cur_buffer;
        return -1;
    }

    video_dec->pic_width = h265_dec.pic_width;
    video_dec->pic_height = h265_dec.pic_height;
    video_dec->media_type = ENUM_VIDEO_H265;
	
    delete []cur_buffer;
    return 0;
}

unsigned char ubp::media::H265MediaFrameParser::GetLevelIdc( P_MediaFrameWrapper_T frame, video_decode_t *video_dec)
{  
    if(NULL == video_dec)
    { 
        return 1;
    }
	
    video_decode_t h265_dec;   
    memset_s(&h265_dec, sizeof(video_decode_t), 0, sizeof(video_decode_t));       
		
    unsigned char *cur_buffer = new unsigned char[frame->GetMediaFrame()->len + 4];
    cur_buffer[0] = 0;
    cur_buffer[1] = 0;
    cur_buffer[2] = 0;
    cur_buffer[3] = 1;

    /*Removes emulation bytes in current vps steam, then stores them into cur_buffer. Returns number of emulated bytes to remove. by zwx435552.*/	  	
    unsigned int emulated_size=h265_remove_emulation_bytes((unsigned char *)(frame->GetMediaFrame()->p_data+4), cur_buffer + 4, frame->GetMediaFrame()->len-4);

    /*Parses sps stream (whose emulated bytes have been removed)  to get information of current GOP.  by zwx435552.*/		
    int res=h265_read_vid_info(cur_buffer, frame->GetMediaFrame()->len-emulated_size, &h265_dec);
    if(res == -1)
    {
        delete []cur_buffer;
        return -1;
    }
	
    video_dec->levelIdc= h265_dec.levelIdc;
	
    delete []cur_buffer;
    return 0;
}

unsigned char ubp::media::H265MediaFrameParser::GetNaulType( P_MediaFrameWrapper_T frame )
{
    if (frame == NULL)
    { 
        return 0;
    }
    return GetNaulType(frame->GetMediaFrame());
}

unsigned char ubp::media::H265MediaFrameParser::GetNaulType( MediaFrame* frame )
{
    UBP_ASSERT(frame!=NULL && "H265MediaFrameParser::GetNaulType frame is null");
    if (frame == NULL)
    {
        return 0;
    }

    UBP_ASSERT(frame->media_type == ENUM_VIDEO_H265 && "H265MediaFrameParser::GetNaulType media_type is invalid");
    if (frame->media_type != ENUM_VIDEO_H265)
    {
        return 0;
    }

    UBP_ASSERT(frame->len > 4 && "H265MediaFrameParser::GetNaulType frame len invalid");
    UBP_ASSERT(frame->p_data != NULL && "H265MediaFrameParser::GetNaulType frame p_data invalid");
    if (frame->len > 0 && frame->p_data)
    {
        unsigned char nual_type =( frame->p_data[4]>>1) & 0x03F;
        return nual_type;
    }

    return 0;
}


unsigned char ubp::media::VideoMediaFrameParser::GetNaulWidthHeight( P_MediaFrameWrapper_T frame, video_decode_t *video_dec)
{  
    if(frame->GetMediaFrame()->media_type== ENUM_VIDEO_H264)
    {
        return H264MediaFrameParser::GetNaulWidthHeight( frame,video_dec );
    }
    else if(frame->GetMediaFrame()->media_type== ENUM_VIDEO_H265)
    {
        return H265MediaFrameParser::GetNaulWidthHeight( frame,video_dec );
    }
    return 1;
}

unsigned char ubp::media::VideoMediaFrameParser::GetLevelIdc( P_MediaFrameWrapper_T frame, video_decode_t *video_dec)
{  
    if(frame->GetMediaFrame()->media_type== ENUM_VIDEO_H265)
    {
        return H265MediaFrameParser::GetLevelIdc( frame,video_dec );
    }
    else
    {
        return 1;
    }   
}

unsigned char ubp::media::VideoMediaFrameParser::GetNaulType( P_MediaFrameWrapper_T frame )
{
    if(frame->GetMediaFrame()->media_type== ENUM_VIDEO_H264)
    {
        return H264MediaFrameParser::GetNaulType( frame );
    }
    else if(frame->GetMediaFrame()->media_type== ENUM_VIDEO_H265)
    {
        return H265MediaFrameParser::GetNaulType( frame );
    }
    return 100;	
}

unsigned char ubp::media::VideoMediaFrameParser::GetForbiddenBit( P_MediaFrameWrapper_T frame )
{
    return H264MediaFrameParser::GetForbiddenBit( frame );
}

unsigned char ubp::media::VideoMediaFrameParser::GetNalReferenceIdc( P_MediaFrameWrapper_T frame )
{
    return H264MediaFrameParser::GetNalReferenceIdc( frame );
}




unsigned int read_bit(bit_context *s, int count)
{
    int                 shr;
    unsigned int        result = 0;
    static unsigned int mask[33] =
    {   
        0x00,
        0x01,      0x03,      0x07,      0x0f,
        0x1f,      0x3f,      0x7f,      0xff,
        0x1ff,     0x3ff,     0x7ff,     0xfff,
        0x1fff,    0x3fff,    0x7fff,    0xffff,
        0x1ffff,   0x3ffff,   0x7ffff,   0xfffff,
        0x1fffff,  0x3fffff,  0x7fffff,  0xffffff,
        0x1ffffff, 0x3ffffff, 0x7ffffff, 0xfffffff,
        0x1fffffff,0x3fffffff,0x7fffffff,0xffffffff
    };

    while(count > 0)
    {
        if(s->p >= s->end)
        {
            break;
        }

        if((shr = s->left - count) >= 0)
        {
            /* more in the buffer than requested */
            result |= (*s->p >> shr)&mask[count];
            s->left -= count;
            if(s->left == 0)
            {
                s->p++;
                s->left = 8;
            }     
            return result;
        }
        else
        {
            /* less in the buffer than requested */
           result |= (*s->p&mask[s->left]) << -shr;
           count  -= s->left;
           s->p++;
           s->left = 8;
        }
    }

    return result;
}

void skip_bit(bit_context *s, int count)
{
    s->left -= count;

    if(s->left <= 0)
    {
        int bytes = (-s->left + 8) / 8;
        s->p += bytes;
        s->left += 8 * bytes;
    }
}

void skip_bit_new(bit_context *s, unsigned int count) //used by h.265, zwx435552
{  
     if(s->left <=  count)
    {
        unsigned int bytes = (count-s->left + 8) / 8;
        unsigned int rem = s->left +8*bytes-count;
        s->p += bytes;
        s->left = rem;
    }
    else
    {
         s->left -= count;
    }
	
    if(s->left == 0)
    {
         s->p++;
         s->left = 8;
    }
}

unsigned int read_byte(bit_context *s)
{
    unsigned int result;
    
    if(s->p < s->end)
    {
        s->left--;
        result = (*s->p >> s->left)&0x01;
        if(s->left == 0)
        {
            s->p++;
            s->left = 8;
        }
        return result;
    }

    return 0;
}

int read_ue_golomb(bit_context *s)
{
    int i = 0;

    while(read_byte(s) == 0 && s->p < s->end && i < 32)
    {
        i++;
    }
    return((1 << i) - 1 + read_bit(s, i));
}

unsigned int read_ue_golomb_new(bit_context *s)
{
    int i = 0;

    while(read_byte(s) == 0 && s->p < s->end && i < 32)
    {
        i++;
    }
    return((1 << i) - 1 + read_bit(s, i));
}

int read_se_golomb(bit_context *s)
{
    int val = read_ue_golomb(s);

    return val&0x01 ? (val+1)/2 : -(val/2);
}

#define IS_IDR(nal_type) (nal_type == H265_NALU_SLICE_IDR_W_DLP || nal_type == H265_NALU_SLICE_IDR_N_LP)
#define IS_BLA(nal_type) (nal_type == H265_NALU_SLICE_BLA_W_DLP || nal_type == H265_NALU_SLICE_BLA_W_LP || nal_type == H265_NALU_SLICE_BLA_N_LP)
#define IS_IRAP(nal_type) (nal_type >= 16 && nal_type <= 23) 

void ubp::media::h264_skip_scaling_list(bit_context *s, int sizeOfScalingList)
{
    int lastScale = 8;
    int nextScale = 8;

    if(s == NULL)  return;
	
    for (int j = 0; j < sizeOfScalingList; ++j)
    {
        if(nextScale != 0)
        {
            int delta_scale = read_se_golomb(s);
            nextScale = (lastScale + delta_scale + 256) % 256;
        }

        lastScale = (nextScale == 0) ? lastScale : nextScale;
    }
}

int ubp::media::h264_read_seq_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec)
{
    bit_context s;
	
    s.start = buffer + 5;
    s.p     = s.start;
    s.end   = s.start + buflen - 5;
    s.left  = 8;

    int profile_idc = read_bit(&s, 8);          /* Get profile */	
    skip_bit(&s, 1+1+1+1+4);                    /* Skip constraint_set0123, reserved(4) */
    read_bit( &s, 8);                           /* Get level */
	
    int sps_id = read_ue_golomb(&s);
    if(sps_id >= 32 || sps_id < 0)
    {
	    return -1;
    }
	
    if(profile_idc == 100 || profile_idc == 110 ||
       profile_idc == 122 || profile_idc == 244 ||
       profile_idc ==  44 || profile_idc ==  83 ||
       profile_idc ==  86)
    {
	  /* chroma_format_idc */
        int chroma_format_idc = read_ue_golomb(&s);		
        if(chroma_format_idc == 3)
        {
            skip_bit(&s, 1);
        }

        read_ue_golomb(&s);
        read_ue_golomb(&s);
        skip_bit(&s, 1);
		
        /* seq_scaling_matrix_present_flag */
        int tmp = read_bit(&s, 1);
        if(tmp) 
        {
            for (int i = 0; i < 8; ++i) 
            {
                unsigned int present_flag = read_bit(&s, 1);
                if (present_flag) 
                {
                    if(i < 6) 
                    {
                        h264_skip_scaling_list(&s, 16);
                    } 
                    else 
                    {
                        h264_skip_scaling_list(&s, 64);
                    }
                }
            }
        }
    }
	
    /***add by shenkaibo for N05202***/
    //read_ue_golomb(&s); read log2_max_frame_num_minus4. log2_max_frame_num = log2_max_frame_num_minus4 + 4	
    dec->log2_max_frame_num = read_ue_golomb(&s) + 4;

    /* Read poc_type */
    int pic_order_cnt_type = read_ue_golomb(&s);	
    if(pic_order_cnt_type == 0)
    {
        read_ue_golomb(&s);
    }
    else if(pic_order_cnt_type == 1)
    {		
        read_bit(&s, 1);		
        read_se_golomb(&s);
        read_se_golomb(&s);
		
        int cycle = read_ue_golomb(&s);
        if(cycle > 256) 
        {
		    cycle = 256;
        }
		
        while(cycle > 0)
        {
            read_se_golomb(&s);
            cycle--;
        }
    }
	
    read_ue_golomb(&s);
    //skip_bit(&s, 1);
    //dec->gaps_in_frame_num_value_allowed_flag = read_ue_golomb(&s);//read gaps_in_frame_num_value_allowed_flag
    dec->gaps_in_frame_num_value_allowed_flag = read_bit(&s, 1);

    unsigned pic_width_in_mbs_minus1 = read_ue_golomb(&s);
    unsigned pic_height_in_map_units_minus1 = read_ue_golomb(&s);
    unsigned frame_mbs_only_flag = read_bit(&s, 1);
	
    dec->pic_width = pic_width_in_mbs_minus1 * 16 + 16;
    dec->pic_height = (2 - frame_mbs_only_flag)
    * (pic_height_in_map_units_minus1 * 16 + 16);

	if(!frame_mbs_only_flag)
	{
        read_bit(&s, 1);  // mb_adaptive_frame_field_flag
	}
	read_bit(&s, 1);   //direct_8x8_inference_flag

	unsigned frame_cropping_flag = read_bit(&s, 1);	
	if (frame_cropping_flag) {  // frame_cropping_flag
        unsigned frame_crop_left_offset = read_se_golomb(&s);
        unsigned frame_crop_right_offset = read_se_golomb(&s);
        unsigned frame_crop_top_offset = read_se_golomb(&s);
        unsigned frame_crop_bottom_offset = read_se_golomb(&s);

        unsigned cropUnitX, cropUnitY;
        if (profile_idc == 0  /* monochrome */) {
            cropUnitX = 1;
            cropUnitY = 2 - frame_mbs_only_flag;
        } else {
            unsigned subWidthC = (profile_idc == 3) ? 1 : 2;
            unsigned subHeightC = (profile_idc == 1) ? 2 : 1;

            cropUnitX = subWidthC;
            cropUnitY = subHeightC * (2 - frame_mbs_only_flag);
        }

        dec->pic_width  -=
            (frame_crop_left_offset + frame_crop_right_offset) * cropUnitX;
        dec->pic_height -=
            (frame_crop_top_offset + frame_crop_bottom_offset) * cropUnitY;
    }
	
    return 0;
}
int ubp::media::h264_read_slice_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec, unsigned int log2_num)
{
    bit_context s;
	
    s.start = buffer + 5;
    s.p     = s.start;
    s.end   = s.start + buflen - 5;
    s.left  = 8;

    read_ue_golomb(&s);	
    dec->slice_type = read_ue_golomb(&s);
	
    /***add by shenkaibo for N05202***/
    dec->pps_id = read_ue_golomb(&s);          //read pps_id
    dec->frame_num = read_bit(&s, log2_num);//read fra_num
    return 0;
}


/*Mod for H.265 stream recording, by zwx435552, at 2017-11-01.*/
/*nal_size is updated to allow better error detection.*/
unsigned int ubp::media:: h265_remove_emulation_bytes(unsigned char *buffer_src, unsigned char *buffer_dst, int nal_size)//const 
{
	unsigned int  num_zero = 0, emulation_bytes_count = 0;
       int i=0;
	while (i < nal_size)
	{
		/*ISO 14496-10: "Within the NAL unit, any four-byte sequence that starts with 0x000003
		  other than the following sequences shall not occur at any byte-aligned position:
		  0x00000300
		  0x00000301
		  0x00000302
		  0x00000303"
		*/
		if (num_zero == 2
		        && buffer_src[i] == 0x03/*emulation code found*/
		        && i+1 < nal_size          /*next byte is readable*/
		        && buffer_src[i+1] < 0x04)
		{			
			num_zero = 0;
			emulation_bytes_count++;
			i++;
		}

		buffer_dst[i-emulation_bytes_count] =buffer_src[i];

		if (!buffer_src[i])
			num_zero++;
		else
			num_zero = 0;

		i++;
	}

	return emulation_bytes_count;
}

unsigned int ubp::media::h265_parse_ptl(PTL *ptl, bool ProfilePresentFlag, unsigned int max_sub_layers_minus1, bit_context *s)
{	
    unsigned int i,level=0;
    PTLCommon *ptlc=&(ptl->general_ptl);
	
    if(ProfilePresentFlag)
    {
        ptlc->profile_space = read_bit(s, 2); //0
        ptlc->tier_flag     = read_bit(s, 1);   //0
        ptlc->profile_idc   = read_bit(s, 5);  ///1.    0x01

        for (i = 0; i < 32; i++) 
        {
            ptlc->profile_compatibility_flag[i] = read_bit(s, 1);//i=1,2,value=1, else0. 0x60 00 00 00
        }
       skip_bit_new(s, 4);  //0x90 + 00 00 00 00 00

       skip_bit_new(s, 16); // XXX_reserved_zero_44bits[0..15]
       skip_bit_new(s, 16); // XXX_reserved_zero_44bits[16..31]
       skip_bit_new(s, 12); // XXX_reserved_zero_44bits[32..43]
    }
	
    level=read_bit(s, 8);   // level idc ptlc->level_idc =read_byte(s);             // 0x78, 120

    for (i = 0; i < max_sub_layers_minus1; i++) 
    {
        ptl->sub_layer_profile_present_flag[i] = read_bit(s, 1);
        ptl->sub_layer_level_present_flag[i]   = read_bit(s, 1);
    }

    if (max_sub_layers_minus1> 0)
    {
        for (i =max_sub_layers_minus1; i < 8; i++)
             skip_bit_new(s, 2);  // reserved_zero_2bits[i]
    }
	
    for (i = 0; i <max_sub_layers_minus1; i++) 
   {
        if (ptl->sub_layer_profile_present_flag[i])
        {
            ptlc=&(ptl->sub_layer_ptl[i]);     
			
            ptlc->profile_space = read_bit(s, 2); //0
            ptlc->tier_flag     = read_bit(s, 1);   //0
            ptlc->profile_idc   = read_bit(s, 5);  ///1.    0x01

            for (i = 0; i < 32; i++) 
            {
                ptlc->profile_compatibility_flag[i] = read_bit(s, 1);//i=1,2,value=1, else0. 0x60 00 00 00
            }
            skip_bit_new(s, 4);   //0x90 + 00 00 00 00 00

            skip_bit_new(s, 16); // XXX_reserved_zero_44bits[0..15]
            skip_bit_new(s, 16); // XXX_reserved_zero_44bits[16..31]
            skip_bit_new(s, 12); // XXX_reserved_zero_44bits[32..43]
        }
		
        if (ptl->sub_layer_level_present_flag[i]) 
        {
            skip_bit_new(s, 8); // level idc
        }
    }
	
    return level;
}


int ubp::media::h265_parse_poc(video_decode_t *dec, unsigned int nal_unit_type)
{
    int max_poc_lsb  = 1 << dec->log2_max_poc_lsb;
	
    int prev_poc_lsb = dec->pocTid0 % max_poc_lsb;
    int prev_poc_msb = dec->pocTid0 - prev_poc_lsb;
    int poc_msb;
	
    /*POC reset for IDR frames, NOT for CRA*/	
    if (IS_IDR(nal_unit_type) )
    {
        prev_poc_lsb = 0;
        prev_poc_msb =0;
    }
	
    if (dec->poc_lsb < prev_poc_lsb && prev_poc_lsb - dec->poc_lsb>= max_poc_lsb / 2)
        poc_msb = prev_poc_msb + max_poc_lsb;
    else if (dec->poc_lsb > prev_poc_lsb && dec->poc_lsb - prev_poc_lsb > max_poc_lsb / 2)
        poc_msb = prev_poc_msb - max_poc_lsb;
    else
        poc_msb = prev_poc_msb;

    /* For BLA picture types, poc msb is set to 0*/
    if (IS_BLA(nal_unit_type) )
        poc_msb = 0;

    return poc_msb + dec->poc_lsb;
}

int ubp::media::h265_read_vid_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec)
{
    bit_context s;
	
    s.start = buffer + 6;
    s.p     = s.start;
    s.end   = s.start + buflen - 6;
    s.left  = 8;

    unsigned short temp = ntohs(*((unsigned short *)(buffer+4)));	
    HEVC_NAL_HEADER *nal_header = (HEVC_NAL_HEADER *)&temp;
    //unsigned int layer_id =nal_header->LAYER;
 		
    unsigned int vps_id = read_bit(&s, 4);   //vps_video_parameter_set_id(4)
    UBP_ASSERT(vps_id <MAX_VPS_COUNT && "H265_read_vid_info, VPS id out of range.");
    if (vps_id >= MAX_VPS_COUNT) 
    {
        return -1;
    }

    skip_bit_new(&s, 2);                        //vps_reserved_3_2bis(2)
    
    unsigned int max_sub_layers_minus1 = read_bit(&s, 6);   //vps_max_layers_minus1(6)
    if (max_sub_layers_minus1+1>4) 
    {
        return -1;
    }
	 
    dec->numTemporalLayer =read_bit(&s, 3)+1;  //vps_max_sub_layers_minus1(3)  ,((buffer[7] & 0x0E) >> 1) + 1;
    dec->temporalIdNested =read_bit(&s, 1);      // vps_temporal_id_nesting_flags, (bool)(buffer[7]  & 0x01);
     
     skip_bit_new(&s, 16);                                   //reserved 0xffff

    PTL ptl;	
    memset_s(&ptl, sizeof(PTL), 0, sizeof(PTL));
    unsigned int level=0;			
    level= h265_parse_ptl(&ptl, 1, max_sub_layers_minus1,&s);//ptl
    if (!level) 
    {
            return -1;
    }
    dec->levelIdc =level;

    return 0;	
}


int ubp::media::h265_read_seq_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec)
{
    bit_context s;
	
    s.start = buffer + 6;
    s.p     = s.start;
    s.end   = s.start + buflen - 6;
    s.left  = 8;

    unsigned short temp = ntohs(*((unsigned short *)(buffer+4)));	
    HEVC_NAL_HEADER *nal_header = (HEVC_NAL_HEADER *)&temp;
    unsigned int layer_id =nal_header->LAYER;
 		
    unsigned int vps_id = read_bit(&s, 4);                               //vps_id,u(4),0
    UBP_ASSERT(vps_id <MAX_VPS_COUNT && "H265_read_seq_info, VPS id out of range.");
    if (vps_id >= MAX_VPS_COUNT) 
    {
        return -1;
    }

    unsigned int max_sub_layers_minus1 = 0;
    unsigned int sps_ext_or_max_sub_layers_minus1 = 0;
    if (layer_id == 0)
		max_sub_layers_minus1 =read_bit(&s, 3);           //sps_max_sub_layer,u(3),0
    else
		sps_ext_or_max_sub_layers_minus1 = read_bit(&s, 3);  


    PTL ptl;	
    memset_s(&ptl, sizeof(PTL), 0, sizeof(PTL));
    unsigned int level=0;
	
    bool multiLayerExtSpsFlag = (layer_id != 0) && (sps_ext_or_max_sub_layers_minus1 == 7);	
    if (!multiLayerExtSpsFlag) 
    {		
       skip_bit_new(&s, 1);                                               //temporal_id_nesting_flag,1
	
       level= h265_parse_ptl(&ptl, 1, max_sub_layers_minus1,&s);//ptl
       if (!level) 
       {
            return -1;
       }
       dec->levelIdc =level;	 
    }


    dec->sps_id =read_ue_golomb_new(&s);               // sps_id,ue(v),  0xA0, 1010 0000  
	
    unsigned  int chroma_format_idc = read_ue_golomb(&s);        // chroma_format,ue(v),1	
    unsigned  int separate_colour_plane_flag =0;
	
    if (chroma_format_idc == 3)
       separate_colour_plane_flag = read_bit(&s, 1);         // separate_colour_plane_flag,u(1)

    if (separate_colour_plane_flag) 
       chroma_format_idc = 0;
	
    dec->chroma_format_idc =chroma_format_idc;	
    dec->separate_colour_plane_flag =separate_colour_plane_flag;
	
    dec->pic_width   =read_ue_golomb_new(&s);       //width and height,ue(v) ,1920, 1080
    dec->pic_height  =read_ue_golomb_new(&s);
	
    //TODO:check width and height.

    if ( read_bit(&s, 1))                                             // pic_conformance_flag,u(1),0
    {                                
       unsigned int vert_mult  = 1 + (chroma_format_idc < 2);
       unsigned int horiz_mult = 1 + (chroma_format_idc < 3);
       unsigned int left_offset   =  read_ue_golomb_new(&s) * horiz_mult;
       unsigned int right_offset  = read_ue_golomb_new(&s)* horiz_mult;
       unsigned int top_offset    = read_ue_golomb_new(&s) *   vert_mult;
       unsigned int bottom_offset = read_ue_golomb_new(&s)* vert_mult;

       dec->pic_width-=  (left_offset+right_offset);      
       dec->pic_height-= (top_offset+bottom_offset);    	
    }
	
    dec->bit_depth_luma_minus8 = read_ue_golomb_new(&s);	
    dec->bit_depth_chroma_minus8 = read_ue_golomb_new(&s); 

    if (chroma_format_idc ) 
    {
       UBP_ASSERT(dec->bit_depth_chroma_minus8 == dec->bit_depth_luma_minus8 && "H265_read_seq_info, bit depth of luma  is different from chroma.");			
       if (dec->bit_depth_chroma_minus8 != dec->bit_depth_luma_minus8) 
       {
             return -1;
       }
    }
  
    unsigned int log2_max_poc_lsb = read_ue_golomb_new(&s)+ 4;  //log2_max_poc_lsb,ue(v) ,4+4
    UBP_ASSERT(log2_max_poc_lsb <= 16 && "H265_read_seq_info, log2_max_poc_lsb_minus4 out range.");    
    if (log2_max_poc_lsb > 16) 
    {
       return -1;
    }
    dec->log2_max_poc_lsb  = log2_max_poc_lsb; 

    unsigned int sublayer_ordering_info = read_bit(&s, 1);     ///1
    unsigned int start = sublayer_ordering_info ? 0 : max_sub_layers_minus1;
    for (unsigned int i = start; i < max_sub_layers_minus1+1; i++) 
   {
       read_ue_golomb(&s);//sps->temporal_layer[i].max_dec_pic_buffering-1,3
       read_ue_golomb(&s);//sps->temporal_layer[i].num_reorder_pics ,0     
       read_ue_golomb(&s);//sps->temporal_layer[i].max_latency_increase+1 ,1
    }

    unsigned int log2_min_cb_size                = read_ue_golomb_new(&s) + 3;  ///0  +3
    unsigned int log2_diff_coding_block_size = read_ue_golomb_new(&s);       ///3
	
    dec->log2_ctb_size = log2_min_cb_size +log2_diff_coding_block_size;  
    UBP_ASSERT(dec->log2_ctb_size <= 6 && "H265_read_seq_info, CTB size out of range.");	
    if (dec->log2_ctb_size > 6) 
    {
       return -1;
    }
	
    dec->ctb_width  = (dec->pic_width  + (1 << dec->log2_ctb_size) - 1) >> dec->log2_ctb_size;
    dec->ctb_height = (dec->pic_height + (1 << dec->log2_ctb_size) - 1) >> dec->log2_ctb_size;
    dec->ctb_size   = dec->ctb_width * dec->ctb_height;	
	
     return 0;
}

int ubp::media::h265_read_pic_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec)
{
    bit_context s;
	
    s.start = buffer + 6;
    s.p     = s.start;
    s.end   = s.start + buflen - 6;
    s.left  = 8;
  
    unsigned int pps_id = read_ue_golomb_new(&s);  ///0
    UBP_ASSERT(pps_id  <= MAX_PPS_COUNT && "H265_read_pic_info, PPS id is out of range.");    
    if (pps_id  > MAX_PPS_COUNT) 
    {
        return -1;
    }
	
    unsigned int sps_id = read_ue_golomb_new(&s); ///0
    UBP_ASSERT(sps_id  <= MAX_SPS_COUNT && "H265_read_pic_info, SPS id is out of range.");    
    if (sps_id  > MAX_SPS_COUNT) 
    {
        return -1;
    }
	
    dec->dependent_slice_segments_enabled_flag = read_bit(&s, 1);///0
    dec->output_flag_present_flag=read_bit(&s, 1);      ///0
    dec->num_extra_slice_header_bits= read_bit(&s, 3);///0
    
    skip_bit_new(&s, 2);   //sign_data_hiding_flag, cabac_init_present_flag

    int num_ref_idx_l0_default_active = read_ue_golomb_new(&s) + 1;
    int num_ref_idx_l1_default_active = read_ue_golomb_new(&s)  + 1;
    int pic_init_qp_minus26 = read_ue_golomb_new(&s) ;

    ACE_UINT8 constrained_intra_pred_flag = read_bit(&s, 1);
    ACE_UINT8 transform_skip_enabled_flag = read_bit(&s, 1);

    ACE_UINT8 cu_qp_delta_enabled_flag = read_bit(&s, 1);
    int diff_cu_qp_delta_depth   = 0;
	
    if (cu_qp_delta_enabled_flag)
        diff_cu_qp_delta_depth = read_ue_golomb_new(&s) ;
	
    int cb_qp_offset = read_ue_golomb_new(&s) ;		
    int cr_qp_offset = read_se_golomb(&s) ;	
    ACE_UINT8 pic_slice_level_chroma_qp_offsets_present_flag = read_bit(&s, 1);

    ACE_UINT8 weighted_pred_flag   = read_bit(&s, 1);
    ACE_UINT8 weighted_bipred_flag = read_bit(&s, 1);
    ACE_UINT8 transquant_bypass_enable_flag    = read_bit(&s, 1);
	
    dec->tiles_enabled_flag               = read_bit(&s, 1);
    dec->entropy_coding_sync_enabled_flag = read_bit(&s, 1);

    if (dec->tiles_enabled_flag) 
    {
        dec->num_tile_columns = read_ue_golomb_new(&s) + 1;
        dec->num_tile_rows    = read_ue_golomb_new(&s) + 1;
		
        UBP_ASSERT((dec->num_tile_columns< 60 && dec->num_tile_rows < 60) && "H265_read_pic_info, num_tile_columns or num_tile_rows  is out of range.");    
        if (dec->num_tile_columns>=60 || dec->num_tile_rows >=60) 
        {
            return -1;
        }		
        //dec->column_width = av_malloc_array(dec->num_tile_columns, sizeof(*dec->column_width));
        //dec->row_height    = av_malloc_array(dec->num_tile_rows,    sizeof(*dec->row_height));

        dec->uniform_spacing_flag = read_bit(&s, 1);
		
        if (!dec->uniform_spacing_flag) 
        {
            ACE_UINT64 sum = 0;
            for (int i = 0; i < dec->num_tile_columns - 1; i++) 
            {
                dec->column_width[i] = read_ue_golomb_new(&s) + 1;
                sum                 += dec->column_width[i];
            }
			
            dec->column_width[dec->num_tile_columns - 1] = dec->ctb_width - sum;

            sum = 0;
            for (int i = 0; i < dec->num_tile_rows - 1; i++) 
            {
                dec->row_height[i] = read_ue_golomb_new(&s)+ 1;
                sum               += dec->row_height[i];
            }

            dec->row_height[dec->num_tile_rows - 1] = dec->ctb_height - sum;
        }
        dec->loop_filter_across_tiles_enabled_flag = read_bit(&s, 1);
    }	
    return 0;
}

int ubp::media::h265_read_slice_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec)
{
    bit_context s;
	
    s.start = buffer + 6;
    s.p     = s.start;
    s.end   = s.start + buflen - 6;
    s.left  = 8;

    unsigned short temp = ntohs(*((unsigned short *)(buffer+4)));	
    HEVC_NAL_HEADER *nal_header = (HEVC_NAL_HEADER *)&temp;
    unsigned int nal_unit_type=nal_header->TYPE;
    unsigned int temporal_id=nal_header->TID;
		
    unsigned int first_slice_in_pic_flag=read_bit(&s, 1); // first slice in pic,1
    unsigned int no_output_of_prior_pics_flag=0;
	
    if (IS_IRAP(nal_unit_type))
        no_output_of_prior_pics_flag=read_bit(&s, 1);      // no output of prior pics,0

    int pps_id = read_ue_golomb(&s);                       // pps id,0
    UBP_ASSERT(pps_id  <= MAX_PPS_COUNT && "H265_read_slice_info, PPS id out of range.");    
    if (pps_id  > MAX_PPS_COUNT) 
    {
        return -1;
    }
	
    unsigned int dependent_slice_segment_flag=0;
    if (!first_slice_in_pic_flag) 
   {
        if (dec->dependent_slice_segments_enabled_flag)
             dependent_slice_segment_flag = read_bit(&s, 1);
		
        unsigned int ctb_width  = (dec->pic_width  + (1 << dec->log2_ctb_size) - 1) >> dec->log2_ctb_size;
        unsigned int ctb_height = (dec->pic_height + (1 << dec->log2_ctb_size) - 1) >> dec->log2_ctb_size;		
        unsigned int ctb_num   = ctb_width *ctb_height;
	  
        unsigned int slice_address_length = 0;    //log2(ctb_num);
        unsigned int n = ctb_num;        
        if( n & 0xffff0000) { slice_address_length +=16; n  >>= 16; }  
        if( n & 0xff00)       { slice_address_length +=8; n  >>= 8; }  
        if( n & 0xf0)          { slice_address_length +=4; n  >>= 4; }  
        if( n & 0x0c)          { slice_address_length +=2; n  >>= 2; }  
        if( n & 0x02)          { slice_address_length +=1; n  >>= 1; }
	  
        unsigned int slice_segment_addr = slice_address_length?read_bit(&s, slice_address_length):0;
        UBP_ASSERT(slice_segment_addr < ctb_num && "H265_read_slice_info, invalid slice segment address.");    
        if (slice_segment_addr >= ctb_num)
        {
            return -1;
        }		
    }
   else 
   {
         dependent_slice_segment_flag = 0;
   }

   
    if (!dependent_slice_segment_flag) 
   {
        for (unsigned int i = 0; i < dec->num_extra_slice_header_bits; i++)
            skip_bit_new(&s, 1);  // slice_reserved_undetermined_flag[]

        dec->slice_type = read_ue_golomb_new(&s);  ///2

        // when flag is not present, picture is inferred to be output
        unsigned int pic_output_flag = 1;
        unsigned int colour_plane_id = 0;		 
        if (dec->output_flag_present_flag)   ///not go into by test.
               pic_output_flag = read_bit(&s, 1);

        if (dec->separate_colour_plane_flag) ///not go into by test.
               colour_plane_id = read_bit(&s, 2);

        if (!IS_IDR(nal_unit_type))           ///not go into by test.
        {
            dec->poc_lsb = read_bit(&s, dec->log2_max_poc_lsb);
            dec->POC = h265_parse_poc(dec, nal_unit_type);
        } 
        else 
        {
            dec->POC = 0;
        }

        bool not_some_nalu= nal_unit_type != H265_NALU_SLICE_TRAIL_N &&
            nal_unit_type != H265_NALU_SLICE_TSA_N   &&
            nal_unit_type != H265_NALU_SLICE_STSA_N  &&
            nal_unit_type != H265_NALU_SLICE_RADL_N  &&
            nal_unit_type != H265_NALU_SLICE_RASL_R  &&
            nal_unit_type != H265_NALU_SLICE_RASL_N  &&
            nal_unit_type != H265_NALU_SLICE_RASL_R;
        
        if(!temporal_id && not_some_nalu)
	  	dec->pocTid0 = dec->POC;
  }
	
    return 0;
}

