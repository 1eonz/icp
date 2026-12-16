#ifndef UBP_MEDIA_FFMPEG_WRAPPER_H
#define UBP_MEDIA_FFMPEG_WRAPPER_H

#include <stdio.h>
#include <list>
#include "ace/Singleton.h"
#include "ace/Mutex.h"
#include "ace/Null_Mutex.h"
#include <string>
#ifndef WIN32
#define IPP_LIBRARY
//#define IPP_AMR_CODEC
#define IPP_H264_CODEC
#endif

extern "C"
{
    #include "libavcodec/avcodec.h"
    #include "libavformat/avformat.h"
    #include "libavutil/imgutils.h"
    #include "libswscale/swscale.h"
	#include "libavutil/opt.h"
	#include "libavutil/channel_layout.h"
	#include "libavutil/samplefmt.h"
	#include "libswresample/swresample.h"
}
void ms_ffmpeg_check_init();
/*void ms_ffmpeg_log_callback(void* ptr, int level, const char* fmt, va_list vl);
*/
namespace ubp
{
namespace media
{

#define FF_INPUT_BUFFER_PADDING_SIZE 32

enum Mode 
{
	MR475 = 0,/* 4.75 kbps */
    MR515,    /* 5.15 kbps */
	MR59,     /* 5.90 kbps */
	MR67,     /* 6.70 kbps */
	MR74,     /* 7.40 kbps */
	MR795,    /* 7.95 kbps */
	MR102,    /* 10.2 kbps */
	MR122,    /* 12.2 kbps */
	MRDTX,    /* DTX       */
	N_MODES   /* Not Used  */
};

enum WBMode 
{
	MR66 = 0,  /* 6.60 kbps */
    MR885,     /* 8.85 kbps */
	MR1265,    /* 12.65 kbps */
	MR1425,    /* 14.25 kbps */
	MR1585,    /* 15.85 kbps */
	MR1825,    /* 18.25 kbps */
	MR1985,    /* 19.85 kbps */
	MR2305,    /* 23.05 kbps */
	MR2385,    /* 23.85 kbps */
	UN_USED    /* Not Used  */
};


typedef struct 
{
    unsigned char csrc_len:4; 
    unsigned char extension:1;       
    unsigned char padding:1;        
    unsigned char version:2;        

    unsigned char payload:7;        
    unsigned char marker:1;        

    unsigned short seq_no;            
    unsigned int timestamp;        
    unsigned int ssrc; 
}RTP_HEADER;

typedef struct
{
	unsigned char reserved:4;
	unsigned char cmr:4;
}CMR_STRU;

typedef struct
{
	unsigned char reserved:2;
	unsigned char q_bit:1;
	unsigned char ft_index:4;
	unsigned char f_bit:1;
}TOC_ENTRY;

enum nal_type_ext
{
    STAP_A = 24,             //Single-time aggregation packet
    STAP_B = 25,             //Single-time aggregation packet
    MTAP16 = 26,             //Multi-time aggregation packet
    MTAP24 = 27,             //Multi-time aggregation packet
    FU_A   = 28,             //Fragmentation unit
    FU_B   = 29,             //Fragmentation unit
};

typedef struct 
{
	unsigned char TYPE:5;
    unsigned char NRI:2;
	unsigned char F:1;
}NALU_HEADER;

typedef struct
{
    int prefix_len;               //! 4 for parameter sets and first slice in picture, 3 for everything else (suggested)
    int forbidden_bit;            //! should be always FALSE
    int nal_reference_idc;        //! NALU_PRIORITY_xxxx
    int nal_unit_type;            //! NALU_TYPE_xxxx
    int nal_len;                  //! Length of the NAL unit (Excluding the start code, which does not belong to the NALU)
    unsigned char *buf;           //! contains the first byte followed by the EBSP
}NALU_st;

typedef struct 
{
    unsigned char TYPE:5;
	unsigned char NRI:2; 
	unsigned char F:1;                            
}FU_INDICATOR;

typedef struct 
{
    unsigned char TYPE:5;
	unsigned char R:1;
	unsigned char E:1;
	unsigned char S:1;    
}FU_HEADER;

/* add by lwx201687 hevc b*/

typedef struct
{
	unsigned short TID:3;
	unsigned short LAYER:6;
	unsigned short TYPE:6;
	unsigned short F:1;
}HEVC_NAL_HEADER;

typedef struct
{
    int prefix_len;
    int forbidden_bit;
	int nal_type;
	int layer_id;
	int tid;
	int nal_len;
	unsigned char *buf;
}HEVC_NAL_st;

typedef struct
{
	unsigned char TYPE:6;
	unsigned char E:1;
	unsigned char S:1;
}HEVC_FU_HEADER;

/* add by lwx201687 hevc e*/

enum 
{
    NAL_UNKNOWN = 0,
    NAL_SLICE,
    NAL_DPA,
    NAL_DPB,
    NAL_DPC,
    NAL_IDR_SLICE,
    NAL_SEI,
    NAL_SPS,
    NAL_PPS,
    NAL_AUD,
    NAL_END_SEQUENCE,
    NAL_END_STREAM,
    NAL_FILLER_DATA,
    NAL_SPS_EXT,
    NAL_AUXILIARY_SLICE = 19,
    NAL_FF_IGNORE       = 0xff0f001,
};

enum
{
    SLICE_TYPE_P = 0,
    SLICE_TYPE_B,
    SLICE_TYPE_I,
    SLICE_TYPE_SP,
    SLICE_TYPE_SI,
    SLICE_TYPE2_P,
    SLICE_TYPE2_B,
    SLICE_TYPE2_I,
    SLICE_TYPE2_SP,
    SLICE_TYPE2_SI,
};

class RawPacket
{
public:
    RawPacket(int len = 1500);
	virtual ~RawPacket();
	
	int size;
	int packet_len;
	bool last_fragment;    
	unsigned char *packet_buf;
};

typedef std::list<RawPacket *> RawPacketList;
typedef std::list<RawPacket *>::iterator RawPacketIterator;

const int rtp_default_payload_length = 1388;

const uint8_t slice_sequence[] = { 0, 0, 1 };
const uint8_t frame_sequence[] = { 0, 0, 0, 1 };

const int AMR_bitrates[] = {4750, 5150, 5900, 6700, 7400, 7950, 10200, 12200};
const int AMR_framesize[] = {12, 13, 15, 17, 19, 20, 26, 31, 5, 0, 0, 0, 0, 0, 0, 0};
const int AMR_framesizebits[] = {95, 103, 118, 134, 148, 159, 204, 244, 39};

const int AMR_wbbitrates[] = {6600, 8850, 12650, 14250, 15850, 18250, 19850, 23050, 23850};

#ifdef IPP_AMR_CODEC
const int AMR_NB_nOrderMap_122[] =
{
    0,      1,      2,      3,      4,      5,      6,      7,      8,      9,
    10,     11,     12,     13,     14,     23,     15,     16,     17,     18,
    19,     20,     21,     22,     24,     25,     26,     27,     28,     38,
    141,    39,     142,    40,     143,    41,     144,    42,     145,    43,
    146,    44,     147,    45,     148,    46,     149,    47,     97,     150,
    200,    48,     98,     151,    201,    49,     99,     152,    202,    86,
    136,    189,    239,    87,     137,    190,    240,    88,     138,    191,
    241,    91,     194,    92,     195,    93,     196,    94,     197,    95,
    198,    29,     30,     31,     32,     33,     34,     35,     50,     100,
    153,    203,    89,     139,    192,    242,    51,     101,    154,    204,
    55,     105,    158,    208,    90,     140,    193,    243,    59,     109,
    162,    212,    63,     113,    166,    216,    67,     117,    170,    220,
    36,     37,     54,     53,     52,     58,     57,     56,     62,     61,
    60,     66,     65,     64,     70,     69,     68,     104,    103,    102,
    108,    107,    106,    112,    111,    110,    116,    115,    114,    120,
    119,    118,    157,    156,    155,    161,    160,    159,    165,    164,
    163,    169,    168,    167,    173,    172,    171,    207,    206,    205,
    211,    210,    209,    215,    214,    213,    219,    218,    217,    223,
    222,    221,    73,     72,     71,     76,     75,     74,     79,     78,
    77,     82,     81,     80,     85,     84,     83,     123,    122,    121,
    126,    125,    124,    129,    128,    127,    132,    131,    130,    135,
    134,    133,    176,    175,    174,    179,    178,    177,    182,    181,
    180,    185,    184,    183,    188,    187,    186,    226,    225,    224,
    229,    228,    227,    232,    231,    230,    235,    234,    233,    238,
    237,    236,    96,     199
};

const int AMR_NB_nOrderMap_102[] =
{
    7,      6,      5,      4,      3,      2,      1,      0,      16,     15,
    14,     13,     12,     11,     10,     9,      8,      26,     27,     28,
    29,     30,     31,     115,    116,    117,    118,    119,    120,    72,
    73,     161,    162,    65,     68,     69,     108,    111,    112,    154,
    157,    158,    197,    200,    201,    32,     33,     121,    122,    74,
    75,     163,    164,    66,     109,    155,    198,    19,     23,     21,
    22,     18,     17,     20,     24,     25,     37,     36,     35,     34,
    80,     79,     78,     77,     126,    125,    124,    123,    169,    168,
    167,    166,    70,     67,     71,     113,    110,    114,    159,    156,
    160,    202,    199,    203,    76,     165,    81,     82,     92,     91,
    93,     83,     95,     85,     84,     94,     101,    102,    96,     104,
    86,     103,    87,     97,     127,    128,    138,    137,    139,    129,
    141,    131,    130,    140,    147,    148,    142,    150,    132,    149,
    133,    143,    170,    171,    181,    180,    182,    172,    184,    174,
    173,    183,    190,    191,    185,    193,    175,    192,    176,    186,
    38,     39,     49,     48,     50,     40,     52,     42,     41,     51,
    58,     59,     53,     61,     43,     60,     44,     54,     194,    179,
    189,    196,    177,    195,    178,    187,    188,    151,    136,    146,
    153,    134,    152,    135,    144,    145,    105,    90,     100,    107,
    88,     106,    89,     98,     99,     62,     47,     57,     64,     45,
    63,     46,     55,     56
};

const int AMR_NB_nOrderMap_795[] =
{
    8,      7,      6,      5,      4,      3,      2,      14,     16,     9,
    10,     12,     13,     15,     11,     17,     20,     22,     24,     23,
    19,     18,     21,     56,     88,     122,    154,    57,     89,     123,
    155,    58,     90,     124,    156,    52,     84,     118,    150,    53,
    85,     119,    151,    27,     93,     28,     94,     29,     95,     30,
    96,     31,     97,     61,     127,    62,     128,    63,     129,    59,
    91,     125,    157,    32,     98,     64,     130,    1,      0,      25,
    26,     33,     99,     34,     100,    65,     131,    66,     132,    54,
    86,     120,    152,    60,     92,     126,    158,    55,     87,     121,
    153,    117,    116,    115,    46,     78,     112,    144,    43,     75,
    109,    141,    40,     72,     106,    138,    36,     68,     102,    134,
    114,    149,    148,    147,    146,    83,     82,     81,     80,     51,
    50,     49,     48,     47,     45,     44,     42,     39,     35,     79,
    77,     76,     74,     71,     67,     113,    111,    110,    108,    105,
    101,    145,    143,    142,    140,    137,    133,    41,     73,     107,
    139,    37,     69,     103,    135,    38,     70,     104,    136
};

const int AMR_NB_nOrderMap_74[] =
{
    0,      1,      2,      3,      4,      5,      6,      7,      8,      9,
    10,     11,     12,     13,     14,     15,     16,     26,     87,     27,
    88,     28,     89,     29,     90,     30,     91,     51,     80,     112,
    141,    52,     81,     113,    142,    54,     83,     115,    144,    55,
    84,     116,    145,    58,     119,    59,     120,    21,     22,     23,
    17,     18,     19,     31,     60,     92,     121,    56,     85,     117,
    146,    20,     24,     25,     50,     79,     111,    140,    57,     86,
    118,    147,    49,     78,     110,    139,    48,     77,     53,     82,
    114,    143,    109,    138,    47,     76,     108,    137,    32,     33,
    61,     62,     93,     94,     122,    123,    41,     42,     43,     44,
    45,     46,     70,     71,     72,     73,     74,     75,     102,    103,
    104,    105,    106,    107,    131,    132,    133,    134,    135,    136,
    34,     63,     95,     124,    35,     64,     96,     125,    36,     65,
    97,     126,    37,     66,     98,     127,    38,     67,     99,     128,
    39,     68,     100,    129,    40,     69,     101,    130
};

const int AMR_NB_nOrderMap_67[] =
{
    0,      1,      4,      3,      5,      6,      13,     7,      2,      8,
    9,      11,     15,     12,     14,     10,     28,     82,     29,     83,
    27,     81,     26,     80,     30,     84,     16,     55,     109,    56,
    110,    31,     85,     57,     111,    48,     73,     102,    127,    32,
    86,     51,     76,     105,    130,    52,     77,     106,    131,    58,
    112,    33,     87,     19,     23,     53,     78,     107,    132,    21,
    22,     18,     17,     20,     24,     25,     50,     75,     104,    129,
    47,     72,     101,    126,    54,     79,     108,    133,    46,     71,
    100,    125,    128,    103,    74,     49,     45,     70,     99,     124,
    42,     67,     96,     121,    39,     64,     93,     118,    38,     63,
    92,     117,    35,     60,     89,     114,    34,     59,     88,     113,
    44,     69,     98,     123,    43,     68,     97,     122,    41,     66,
    95,     120,    40,     65,     94,     119,    37,     62,     91,     116,
    36,     61,     90,     115
};

const int AMR_NB_nOrderMap_59[] =
{
    0,      1,      4,      5,      3,      6,      7,      2,      13,     15,
    8,      9,      11,     12,     14,     10,     16,     28,     74,     29,
    75,     27,     73,     26,     72,     30,     76,     51,     97,     50,
    71,     96,     117,    31,     77,     52,     98,     49,     70,     95,
    116,    53,     99,     32,     78,     33,     79,     48,     69,     94,
    115,    47,     68,     93,     114,    46,     67,     92,     113,    19,
    21,     23,     22,     18,     17,     20,     24,     111,    43,     89,
    110,    64,     65,     44,     90,     25,     45,     66,     91,     112,
    54,     100,    40,     61,     86,     107,    39,     60,     85,     106,
    36,     57,     82,     103,    35,     56,     81,     102,    34,     55,
    80,     101,    42,     63,     88,     109,    41,     62,     87,     108,
    38,     59,     84,     105,    37,     58,     83,     104
};

const int AMR_NB_nOrderMap_515[] =
{
    7,      6,      5,      4,      3,      2,      1,      0,      15,     14,
    13,     12,     11,     10,     9,      8,      23,     24,     25,     26,
    27,     46,     65,     84,     45,     44,     43,     64,     63,     62,
    83,     82,     81,     102,    101,    100,    42,     61,     80,     99,
    28,     47,     66,     85,     18,     41,     60,     79,     98,     29,
    48,     67,     17,     20,     22,     40,     59,     78,     97,     21,
    30,     49,     68,     86,     19,     16,     87,     39,     38,     58,
    57,     77,     35,     54,     73,     92,     76,     96,     95,     36,
    55,     74,     93,     32,     51,     33,     52,     70,     71,     89,
    90,     31,     50,     69,     88,     37,     56,     75,     94,     34,
    53,     72,     91
};

const int AMR_NB_nOrderMap_475[] =
{
    0,      1,      2,      3,      4,      5,      6,      7,      8,      9,
    10,     11,     12,     13,     14,     15,     23,     24,     25,     26,
    27,     28,     48,     49,     61,     62,     82,     83,     47,     46,
    45,     44,     81,     80,     79,     78,     17,     18,     20,     22,
    77,     76,     75,     74,     29,     30,     43,     42,     41,     40,
    38,     39,     16,     19,     21,     50,     51,     59,     60,     63,
    64,     72,     73,     84,     85,     93,     94,     32,     33,     35,
    36,     53,     54,     56,     57,     66,     67,     69,     70,     87,
    88,     90,     91,     34,     55,     68,     89,     37,     58,     71,
    92,     31,     52,     65,     86
};

const int *AMR_NB_nOrderMaps[] =
{
    AMR_NB_nOrderMap_475,
    AMR_NB_nOrderMap_515,
    AMR_NB_nOrderMap_59,
    AMR_NB_nOrderMap_67,
    AMR_NB_nOrderMap_74,
    AMR_NB_nOrderMap_795,
    AMR_NB_nOrderMap_102,
    AMR_NB_nOrderMap_122
};
#endif

void Audio_Mixing(short *buffer1, short *buffer2, short buff_size);

int GetAnnexbNALU (NALU_st *nalu, unsigned char *buf, int len, bool has_start_code = true);

int rtp_nal_packetizing(AVPacket *pkt, unsigned char *buf, int len);

void nal_rtp_packetizing(RawPacketList *pkt_list, unsigned char *buf, int len);

/* add by lwx201687 hevc b*/
int rtp_hevc_nal_packetizing(AVPacket *pkt, unsigned char *buf, int len);
int get_hevc_annexb_nalu(HEVC_NAL_st *nalu, unsigned char *buf, int len);
/* add by lwx201687 hevc e*/

class AVCodecManager
{
friend class ACE_Singleton<AVCodecManager, ACE_Null_Mutex>;
    
public:

#ifndef FFMPEG_UPDATE_5_X_X	
	int open_avcodec(AVCodecContext *context, AVCodec *codec);
#else
	int open_avcodec(AVCodecContext* context, const AVCodec* codec);
#endif

	int close_avcodec(AVCodecContext *context);

private:
	AVCodecManager();

	~AVCodecManager();
	
	ACE_Mutex mutex_;
};

typedef ACE_Unmanaged_Singleton<AVCodecManager, ACE_Null_Mutex> AVCodecMgr_T;


class AVEncoder
{
public:

	AVEncoder();

	virtual ~AVEncoder();

	virtual int init();
	
	virtual void close();		
	
	virtual int restart();

	virtual int encode(AVFrame *input, AVPacket *output);

	virtual int encode(void *input, int input_size, void *output, int *output_size);

protected:

	bool initiated;

#ifndef FFMPEG_UPDATE_5_X_X	
	AVCodec *encoder;
#else
	const AVCodec* encoder;
#endif

	AVCodecContext *enc_context;
	AVFrame *enc_frame;
};


class AVDecoder
{
public:

	AVDecoder();

	virtual ~AVDecoder();

	virtual int init();
	
	virtual void close();	
	
	virtual int restart();	

	virtual int get_framerate();	

	virtual int decode(AVPacket *input, AVFrame *output);

	virtual int decode(void *input, int input_size, void *output, int *output_size);

protected:

	bool initiated;

#ifndef FFMPEG_UPDATE_5_X_X	
	AVCodec *decoder;
#else
	const AVCodec* decoder;
#endif

	AVCodecContext *dec_context;	
	AVFrame *dec_frame;
};


class AudioEncoder : public AVEncoder
{
public:

	AudioEncoder();

	virtual ~AudioEncoder();

	virtual int init();

	virtual int encode(void *input, int input_size, void *output, int *output_size);
};


class AudioDecoder : public AVDecoder
{
public:

	AudioDecoder();

	virtual ~AudioDecoder();

	virtual int init();

	virtual int decode(void *input, int input_size, void *output, int *output_size);
};


class AMREncoder : public AudioEncoder
{
public:

	AMREncoder(int bitrate);
	AMREncoder(int bitrate,bool wide);

	~AMREncoder();

	int init();
	
	void close();
	
	int encode(void *input, int input_size, void *output, int *output_size);

private:

	int bit_rate;
	bool is_wide;
	int enc_mode;	
	void *enc_state;
};

class AMRDecoder : public AudioDecoder
{
public:

	AMRDecoder();
	AMRDecoder(bool wide);
	~AMRDecoder();

	int init();
	
	void close();	
	
	int decode(void *input, int input_size, void *output, int *output_size);
	
private:

    void *dec_state;
	bool is_wide;
};

class AMRWBEncoder : public AudioEncoder
{
public:

	AMRWBEncoder(int bitrate);

	~AMRWBEncoder();

	int init();
	
	void close();
	
	int encode(void *input, int input_size, void *output, int *output_size);

private:

	int bit_rate;	
	int enc_mode;	
	void *enc_state;
};

class PCMUEncoder : public AudioEncoder
{
public:

	PCMUEncoder();

	~PCMUEncoder();

	int init();
	void close();
};


class PCMUDecoder : public AudioDecoder
{
public:

	PCMUDecoder();

	~PCMUDecoder();

	int init();
	void close();
};


class PCMAEncoder : public AudioEncoder
{
public:

	PCMAEncoder();

	~PCMAEncoder();

	int init();
	void close();
};


class PCMADecoder : public AudioDecoder
{
public:

	PCMADecoder();

	~PCMADecoder();

	int init();
	void close();
};


class G723Encoder : public AudioEncoder
{
public:

	G723Encoder(int bitrate);

	~G723Encoder();

	int init();
	void close();

private:

	int bit_rate;   
};


class G723Decoder : public AudioDecoder
{
public:

	G723Decoder();

	~G723Decoder();

	int init();    
	void close();
};

class G729Encoder : public AudioEncoder
{
public:

	G729Encoder();

	~G729Encoder();

	int init();
	void close();
};


class G729Decoder : public AudioDecoder
{
public:

	G729Decoder();

	~G729Decoder();

	int init();    
	void close();	
};


class H264Encoder : public AVEncoder
{
public:

	H264Encoder(std::string &tune, std::string &profile,
	            int preset, int rcmode, int bitrate, int crf,
				int keyint_max, int keyint_min, int qcomp,
	            int width, int height, int fps);

	~H264Encoder();

	int init();
	
	void close();		
	
	int get_bitrate();
	
	int get_framerate();
	
	int set_bitrate(int bitrate);
	
	int set_framerate(int framerate);
	
	int set_resolution(int width, int height);

	int encode(AVFrame *input, AVPacket *output);
	
	

private:
    std::string enc_tune, enc_profile;
    int enc_preset, enc_rcmode, enc_bitrate, enc_crf;
	int enc_keyint_max, enc_keyint_min, enc_qcomp;
    int video_width, video_height, frame_rate;
		
	void *video_enc;
};


class H264Decoder : public AVDecoder
{
public:

	H264Decoder();

	~H264Decoder();

	int init();
	
	int get_framerate();

	int decode(AVPacket *input, AVFrame *output);
};

class HEVCDecoder : public AVDecoder
{
public:

    HEVCDecoder();
	
	~HEVCDecoder();
	
	int init();
	
	int get_framerate();
	
	int decode(AVPacket *input, AVFrame *output);
};


class SwsScaler
{
public:

	SwsScaler();

	~SwsScaler();

	int scale(AVFrame *src, AVFrame *dst);

private:

	void close();
	
	SwsContext *sws_context;

	int src_width, src_height;

	int dst_width, dst_height;

	AVPixelFormat src_pix_fmt, dst_pix_fmt;
};

class AudioResample
{
public:
	AudioResample(int o_channels,int i_channels,int o_rate,int i_rate);
	~AudioResample();

	int resample(void *output,void *input,int nb_samples);

private:
	
	struct SwrContext *swr_ctx;

	int output_channels;
	int input_channels;
	int output_rate;
	int input_rate;
	
	int init();
	void close();
};

void AVCodeInit();
}
}

#endif
