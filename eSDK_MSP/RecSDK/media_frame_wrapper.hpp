#ifndef UBP_MEDIA_FRAME_WRAPPER_HPP_
#define UBP_MEDIA_FRAME_WRAPPER_HPP_

#include "boost/shared_ptr.hpp"
#include "media_framework/pool/media_frame_pool.hpp"
#ifdef WIN32
#include "stdint.h"
#endif

namespace ubp
{
namespace media
{
typedef struct video_decode_t
{
   /*by zwx435552, for H.265 record and callback.*/
    unsigned int media_type;
   
    unsigned int sps_id;	
    unsigned int pps_id;
    unsigned int slice_type;		
    unsigned int pic_width;
    unsigned int pic_height;
	
   //for H.264 only	
    unsigned int frame_num;
    unsigned int log2_max_frame_num;  
    bool gaps_in_frame_num_value_allowed_flag;

   //for H.265 only
    unsigned  int separate_colour_plane_flag; 
    unsigned  int chroma_format_idc;
    unsigned int bit_depth_luma_minus8;
    unsigned int bit_depth_chroma_minus8;
    unsigned int log2_max_poc_lsb;	
    unsigned int log2_ctb_size;

    unsigned int dependent_slice_segments_enabled_flag;
    unsigned int output_flag_present_flag;	
    unsigned int num_extra_slice_header_bits;
    unsigned int ctb_width;
    unsigned int ctb_height;
    unsigned int ctb_size;
	
    ACE_UINT8 tiles_enabled_flag;
    ACE_UINT8 entropy_coding_sync_enabled_flag;

    int num_tile_columns;   ///< num_tile_columns_minus1 + 1
    int num_tile_rows;      ///< num_tile_rows_minus1 + 1
    ACE_UINT8 uniform_spacing_flag;
    ACE_UINT8 loop_filter_across_tiles_enabled_flag;
	
    unsigned int column_width[60];  ///< ColumnWidth
    unsigned int row_height[60];    ///< RowHeight
    
    int poc_lsb;
    int pocTid0;
    int POC;

     uint8_t numTemporalLayer;
     bool temporalIdNested;

    unsigned int levelIdc;
	
	video_decode_t()
	{
		media_type=0;
		sps_id=0;
		pps_id=0;
		slice_type=0;
		pic_width=0;
		pic_height=0;
		frame_num=0;
		log2_max_frame_num=0;
		gaps_in_frame_num_value_allowed_flag=false;
		separate_colour_plane_flag=0;
		chroma_format_idc=0;
		bit_depth_luma_minus8=0;
		bit_depth_chroma_minus8=0;
		log2_max_poc_lsb=0;
		log2_ctb_size=0;
		dependent_slice_segments_enabled_flag=0;
		output_flag_present_flag=0;
		num_extra_slice_header_bits=0;
		ctb_width=0;
		ctb_height=0;
		ctb_size=0;
		tiles_enabled_flag=0;
		entropy_coding_sync_enabled_flag=0;
		num_tile_columns=0;
		num_tile_rows=0;
		uniform_spacing_flag=0;
		loop_filter_across_tiles_enabled_flag=0;		
		poc_lsb=0;
		pocTid0=0;
		POC=0;
		numTemporalLayer=0;
		temporalIdNested=false;
		levelIdc=0;
		for(int i=0; i<60;i++)
		{
		  column_width[i]=0;
		  row_height[i]=0;
		}
	}
	
	~video_decode_t(){}
}video_decode_t;

typedef struct
{
    unsigned char *start;
    unsigned char *p;
    unsigned char *end;
    unsigned int  left;    /* number of available bits */
}bit_context;


/*by zwx435552, for H.265 record and callback.*/
#define MAX_SUB_LAYERS 7
#define MAX_VPS_COUNT 16
#define MAX_SPS_COUNT 32
#define MAX_PPS_COUNT 256
#define MAX_CU_SIZE     128
#define MAX_SHORT_TERM_RPS_COUNT 64


typedef struct PTLCommon {
    unsigned int profile_space;
    unsigned int tier_flag;
    unsigned int profile_idc;
    unsigned int profile_compatibility_flag[32];
    unsigned int level_idc;
} PTLCommon;

typedef struct PTL {
    PTLCommon general_ptl;
    PTLCommon sub_layer_ptl[MAX_SUB_LAYERS];

    uint8_t sub_layer_profile_present_flag[MAX_SUB_LAYERS];
    uint8_t sub_layer_level_present_flag[MAX_SUB_LAYERS];
} PTL;


class AmrMediaFrameParser
{
public:
    static unsigned char GetAmrHeader(P_MediaFrameWrapper_T frame);
    static unsigned char GetAmrHeader(MediaFrame* frame);
};


class H264MediaFrameParser//only for DC SDK
{
public:  
    static unsigned char GetNaulWidthHeight( unsigned char *buf, unsigned int buflen, video_decode_t *video_dec);
    static unsigned char GetNaulWidthHeight( P_MediaFrameWrapper_T frame, video_decode_t *video_dec);
    static unsigned char GetNaulWidthHeightwithoutStartCode( P_MediaFrameWrapper_T frame, video_decode_t *video_dec, int offset);
    static unsigned char GetNaulWidthHeightwithStartCode( P_MediaFrameWrapper_T frame, video_decode_t *video_dec);
    static unsigned char GetNaulType(P_MediaFrameWrapper_T frame);
    static unsigned char GetNaulType(MediaFrame* frame);
    static unsigned char GetForbiddenBit(P_MediaFrameWrapper_T frame);
    static unsigned char GetForbiddenBit(MediaFrame* frame);
    static unsigned char GetNalReferenceIdc(P_MediaFrameWrapper_T frame);
    static unsigned char GetNalReferenceIdc(MediaFrame* frame);
    static int HasStartCode(unsigned char* frame, int size);   //  0 no; 3, 4 start code length; <0 error
};

class H265MediaFrameParser
{
public:  
    static unsigned char GetNaulWidthHeight( P_MediaFrameWrapper_T frame, video_decode_t *video_dec);
    static unsigned char GetLevelIdc( P_MediaFrameWrapper_T frame, video_decode_t *video_dec);
    static unsigned char GetNaulType(P_MediaFrameWrapper_T frame);
    static unsigned char GetNaulType(MediaFrame* frame);
};

class VideoMediaFrameParser
{
public:  
    static unsigned char GetNaulWidthHeight( P_MediaFrameWrapper_T frame, video_decode_t *video_dec);
    static unsigned char GetLevelIdc( P_MediaFrameWrapper_T frame, video_decode_t *video_dec);	
    static unsigned char GetNaulType(P_MediaFrameWrapper_T frame);
    static unsigned char GetForbiddenBit(P_MediaFrameWrapper_T frame);
    static unsigned char GetNalReferenceIdc(P_MediaFrameWrapper_T frame);
};

void h264_skip_scaling_list(bit_context *s, int sizeOfScalingList);
int h264_read_seq_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec);
int h264_read_slice_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec, unsigned int log2_num);//mod by shenkaibo for N05202

/*by zwx435552, for H.265 record and callback.*/
unsigned int h265_remove_emulation_bytes(unsigned char *buffer_src, unsigned char *buffer_dst, int nal_size);//const 
unsigned int h265_parse_ptl(PTL *ptl, bool ProfilePresentFlag, unsigned int max_sub_layers_minus1, bit_context *s);
int h265_parse_poc(video_decode_t *dec, unsigned int nal_unit_type);

int h265_read_vid_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec);
int h265_read_seq_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec);
int h265_read_pic_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec);
int h265_read_slice_info(unsigned char *buffer, unsigned int buflen, video_decode_t *dec);
}
}
#endif