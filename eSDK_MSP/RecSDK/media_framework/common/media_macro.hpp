#ifndef UBP_MEDIA_MACRO_HPP_
#define UBP_MEDIA_MACRO_HPP_

const unsigned int CONST_DEFAULT_STREAM_ID = 0xFFFFFFFF;

const int CONST_FILE_SIZE_1M = 1024*1024;
const int CONST_AMR_TIMR_SCALE = 8000;
const float CONST_AMR_FRAME_RATE = 50.0;
const int CONST_AMR_DEFAULT_FRAME_DURATION = 160;

const int CONST_H264_TIMR_SCALE = 90000;
const int CONST_H264_DEFAULT_FRAME_DURATION = 3600;
const float CONST_H264_DEFAULT_FRAMERATE = 25.0;

const int MAX_MEDIA_FRAME_DATA_LEN = 2097152;//1048576;//327680;  //frame最大长度
const int MAX_AUDIO_FRAME_DATA_LEN = 1024;

const int JITT_CTL_INTERVAL = 10;
//const int JITT_BUFFER_LENGTH = 200;
const int JITT_BUFFER_LENGTH = 400;

/* add by lwx201687 hevc b*/
const int CONST_HEVC_TIMR_SCALE = 90000;
const int CONST_HEVC_DEFAULT_FRAME_DURATION = 3600;
const float CONST_HEVC_DEFAULT_FRAMERATE = 25.0;
/* add by lwx201687 hevc e*/
#define PT_AMR    114
#define PT_H264  102
#define PT_H265  104

enum Media_Type_T
{
    ENUM_MEDIA_AUDIO, //音频
    ENUM_MEDIA_VIDEO, //视频
    ENUM_MEDIA_UNKNOW
};

enum e_media_type
{
    ENUM_MEDIA_TYPE_UNKNOW = -1,
    ENUM_AUDIO_MEDIA_TYPE_START = 0,
    ENUM_AUDIO_PCM,
    ENUM_AUDIO_PCMU,
    ENUM_AUDIO_PCMA,
    ENUM_AUDIO_AMR_475,
    ENUM_AUDIO_ARM_122,
    ENUM_AUDIO_AMR, //这个不区分比特率 
    ENUM_AUDIO_MEDIA_TYPE_BUTT,

    ENUM_VIDIO_MEDIA_TYPE_START = 1023,
    ENUM_VIDEO_H264,
    ENUM_VIDEO_H265,
    ENUM_VIDEO_MEDIA_TYPE_BUTT
};

enum e_av_sample_format 
{
    ENUM_AV_SAMPLE_FMT_START = -1,
    ENUM_AV_SAMPLE_FMT_U8,          ///< unsigned 8 bits
    ENUM_AV_SAMPLE_FMT_S16,         ///< signed 16 bits
    ENUM_AV_SAMPLE_FMT_S32,         ///< signed 32 bits
    ENUM_AV_SAMPLE_FMT_FLT,         ///< float
    ENUM_AV_SAMPLE_FMT_DBL,         ///< double

    ENUM_AV_SAMPLE_FMT_U8P,         ///< unsigned 8 bits, planar
    ENUM_AV_SAMPLE_FMT_S16P,        ///< signed 16 bits, planar
    ENUM_AV_SAMPLE_FMT_S32P,        ///< signed 32 bits, planar
    ENUM_AV_SAMPLE_FMT_FLTP,        ///< float, planar
    ENUM_AV_SAMPLE_FMT_DBLP,        ///< double, planar

    ENUM_AV_SAMPLE_FMT_BUTT
};

enum e_video_fmt
{
    ENUM_VIDEO_INVALID_FMT = 0,
    ENUM_VIDEO_QCIF,
    ENUM_VIDEO_CIF,
    ENUM_VIDEO_D1,
    ENUM_VIDEO_720P,
    ENUM_VIDEO_1080P,
    ENUM_VIDEO_2K,
    ENUM_VIDEO_4K,
    ENUM_VIDEO_BUTT
};

#define  MEDIA_ERROR   1
#define  MEDIA_SUCCESS 0 

//h264 nal define
#define H264_NAL_TYPE_NON_IDR_SLICE 1
#define H264_NAL_TYPE_DP_A_SLICE 2
#define H264_NAL_TYPE_DP_B_SLICE 3
#define H264_NAL_TYPE_DP_C_SLICE 0x4
#define H264_NAL_TYPE_IDR_SLICE 0x5
#define H264_NAL_TYPE_SEI 0x6
#define H264_NAL_TYPE_SEQ_PARAM 0x7
#define H264_NAL_TYPE_PIC_PARAM 0x8
#define H264_NAL_TYPE_ACCESS_UNIT 0x9
#define H264_NAL_TYPE_END_OF_SEQ 0xa
#define H264_NAL_TYPE_END_OF_STREAM 0xb
#define H264_NAL_TYPE_FILLER_DATA 0xc
#define H264_NAL_TYPE_SEQ_EXTENSION 0xd


//h265 profile define
#define H265_PROFILE_MAIN                            1   
#define H265_PROFILE_MAIN_10                      2
#define H265_PROFILE_MAIN_STILL_PICTURE 3
#define H265_PROFILE_REXT                            4


//h265 nal define
#define H265_NALU_SLICE_TRAIL_N    0
#define H265_NALU_SLICE_TRAIL_R    1
#define H265_NALU_SLICE_TSA_N       2
#define H265_NALU_SLICE_TSA_R       3
#define H265_NALU_SLICE_STSA_N     4
#define H265_NALU_SLICE_STSA_R     5

#define H265_NALU_SLICE_RADL_N     6
#define H265_NALU_SLICE_RADL_R     7
#define H265_NALU_SLICE_RASL_N     8
#define H265_NALU_SLICE_RASL_R     9

#define H265_NALU_SLICE_BLA_W_LP    16
#define H265_NALU_SLICE_BLA_W_DLP  17
#define H265_NALU_SLICE_BLA_N_LP    18
#define H265_NALU_SLICE_IDR_W_DLP  19
#define H265_NALU_SLICE_IDR_N_LP     20
#define H265_NALU_SLICE_CRA             21

#define H265_NALU_VID_PARAM           32
#define H265_NALU_SEQ_PARAM          33
#define H265_NALU_PIC_PARAM           34
#define H265_NALU_ACCESS_UNIT       35

#define H265_NALU_END_OF_SEQ       36
#define H265_NALU_END_OF_STREAM 37
#define H265_NALU_FILLER_DATA       38
#define H265_NALU_SEI_PREFIX         39
#define H265_NALU_SEI_SUFFIX         40

#endif