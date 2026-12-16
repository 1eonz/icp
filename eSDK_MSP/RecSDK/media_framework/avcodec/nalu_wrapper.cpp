#include <string>
#include "media_framework/common/media_trace.hpp"
#include "ffmpeg_wrapper.hpp"

using namespace ubp::media;

int ubp::media::get_hevc_annexb_nalu(HEVC_NAL_st *nalu, unsigned char *buf, int len)
{	
	if(len <= 4)
	{
		return -1;
	}

	nalu->prefix_len=3;

	unsigned int prefix = (buf[0] << 16) | (buf[1] << 8) | buf[2];

	if(prefix == 1)
	{
		//0x000001
		nalu->prefix_len = 3;
	}
	else
	{
		prefix = (prefix << 8) | buf[3];
		if(prefix == 1)
		{
			//0x00000001
		    nalu->prefix_len = 4;
		}
		else
		{
			return -1;
		}
	}

	unsigned char *bp = NULL;

	for(bp = buf + nalu->prefix_len; bp < buf + len - 4; bp++)
	{
		prefix = (bp[0] << 16) | (bp[1] << 8) | bp[2];

		if(prefix == 1 || ((prefix << 8) | bp[3]) == 1)
		{
			break;
		}
	}

	if(bp == buf + len - 4)
	{
		nalu->nal_len = len - nalu->prefix_len;
	}
	else
	{
		nalu->nal_len = int(bp - buf) - nalu->prefix_len;
	}

	if((nalu->nal_len <= 0) || (nalu->nal_len > len))
	{
		MEDIA_LOG_ERROR("invalid hevc frame ");
		return -1;
	}

	nalu->buf = &buf[nalu->prefix_len];
	unsigned short header = ntohs(*((unsigned short *)nalu->buf));
	HEVC_NAL_HEADER *nal_head = (HEVC_NAL_HEADER *)&header;
	
	nalu->forbidden_bit = nal_head->F;
	nalu->nal_type = nal_head->TYPE;
	nalu->layer_id = nal_head->LAYER;
	nalu->tid = nal_head->TID;
	return 0;
}
