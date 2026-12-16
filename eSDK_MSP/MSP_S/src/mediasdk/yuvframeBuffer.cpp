#include <process.h>
#include <algorithm>

#include "yuvframeBuffer.h"
#include "mutex_locker.h"
#include "common/log/logsrv.h"
#include "common/msp_common_def.h"

/* V1123.10: when render ring is full, log the drop counter on the first drop and every PRODUCEFAIL_LOG_STEP drops */
#define PRODUCEFAIL_LOG_STEP 100

ImageWrapper::~ImageWrapper()
{
	
}

//下定义一个round_robin queue;
//round_robin queue 充当绘制时的jitterbuffer， 视频帧缓冲区静态分配
//缓冲区中的帧个数由IMAGE_COUNT定义，帧尺寸在绘制第一帧时决定，后面不能变

int roque_init(roque_t* roque, int rgblen)
{
	roque->max_size = IMAGE_COUNT;

	for (int i = 0; i < roque->max_size; i++)
	{
		roque->base[i] = NULL;
		ImageWrapper* one = new ImageWrapper();

		if (one == NULL) {
			continue;
		}
		one->_rawdata = NULL;
		one->done = false;
		one->m_bImageValidFlag = false;
		unsigned char* buf = (unsigned char*)malloc(rgblen);
		if (buf == NULL)
		{
			MSP_LOG_ERROR << "Failed to alloc memory for rawdata of ImageWrapper, size = " << rgblen << ", item index = " << i;
			delete one;
			one = NULL;
		}
		else
		{
			one->_rawdata = buf;
			roque->base[i] = one;
		}
	}
	roque->head = roque->tail = 0;
	return 0;
}

int roque_repair(roque_t* roque, int iImgRGBLen)
{
	int i;

	//roque->max_size = IMAGE_COUNT;

	for (i = 0; i < roque->max_size; i++)
	{
		if (roque->base[i])
		{//该帧缓冲区已经存在
			if (NULL == roque->base[i]->_rawdata)
			{//该帧缓冲区的_rawdata未分配
				roque->base[i]->done = false;
				roque->base[i]->m_bImageValidFlag = false;

				void* pImgRGBBuf = (unsigned char*)malloc(iImgRGBLen);
				if (!pImgRGBBuf)
				{
					MSP_LOG_ERROR << "Failed to alloc memory for rawdata of ImageWrapper whren repair, size = " << iImgRGBLen << ", item index = " << i;
				}
				else
				{
					roque->base[i]->_rawdata = (unsigned char*)pImgRGBBuf;
				}
			}
		}
		else
		{
			//该帧缓冲区不存在
			ImageWrapper* pImgWrapper = new ImageWrapper();

			if (pImgWrapper == NULL)
				continue;

			pImgWrapper->_rawdata = NULL;
			pImgWrapper->done = false;
			pImgWrapper->m_bImageValidFlag = false;

			unsigned char* pImgRGBBuf = (unsigned char*)malloc(iImgRGBLen);
			if (pImgRGBBuf == NULL)
			{
				MSP_LOG_ERROR << "Failed to alloc memory for rawdata of ImageWrapper whren repair, size = " << iImgRGBLen << ", item index = " << i;
				delete pImgWrapper;
				// pImgWrapper = NULL;

			}
			else
			{
				pImgWrapper->_rawdata = pImgRGBBuf;
				roque->base[i] = pImgWrapper;
			}
		}
	}

	//roque->head = 0;
	//roque->tail = 0;

	return 0;
}

void roque_clear(roque_t* roque)
{
	roque->head = roque->tail = 0;
}

void roque_distroy(roque_t* roque)
{
	roque_clear(roque);

	for (int i = 0; i < roque->max_size; i++)
	{
		if (roque->base[i] != NULL && roque->base[i]->_rawdata != NULL) //if one item was initialized then free it
		{
			roque->base[i]->done = false;
			roque->base[i]->m_bImageValidFlag = false;
			if (NULL != roque->base[i]->_rawdata) {
				free(roque->base[i]->_rawdata);
			}
			roque->base[i]->_rawdata = NULL;

			MSP_LOG_DEBUG << "roque_distroy,one roque buffer is freed";
		}

		if (roque->base[i])
		{
			delete roque->base[i];
		}
		roque->base[i] = NULL;
	}
}

int roque_reinit(roque_t* roque, int rgblen)
{
	roque_distroy(roque);

	return roque_init(roque, rgblen);
}

int roque_size(roque_t* roque)
{
	if (0 == roque->max_size) {
		return 0;
	}
	return (roque->tail - roque->head + roque->max_size) % roque->max_size;
}

int roque_max_size(roque_t* roque)
{
	return roque->max_size;
}

int roque_is_empty(roque_t* roque)
{
	return roque->head == roque->tail;
}

node_t* roque_peek_head(roque_t* roque)
{
	if (roque_is_empty(roque))
		return NULL;      //the queue is empty
	if (roque->base[roque->head]->done) {
		return (roque->base[roque->head]);
	} else {
		return NULL; 
	}
}

node_t* roque_push(roque_t* roque)
{
	if ((roque->tail + 1) % roque->max_size == roque->head) {
		return NULL;  //the queue is full
	}

	node_t* node = (roque->base[roque->tail]);
	if (0 == roque->max_size) {
		roque->tail = 0;
	} else {
		roque->tail = (roque->tail + 1) % roque->max_size;
	}
	return node;
}

int roque_pop(roque_t* roque, node_t* /*node*/)
{
	if (roque_is_empty(roque))
		return -1;      //the queue is empty
	roque->base[roque->head]->done = false;
	if (0 == roque->max_size) {
		roque->head = 0;
	} else {
		roque->head = (roque->head + 1) % roque->max_size;
	}
	return 0;
}

yuvFrameBuf::yuvFrameBuf()
{
	rgblen = 0;
	picbuf_initiated = false;
	picbuf.max_size = IMAGE_COUNT;
	picbuf.head = picbuf.tail = 0;
	for (int i = 0; i < IMAGE_COUNT; i++) {
		picbuf.base[i] = NULL;
	}

	InitPixmapBMPInfo();

	stat_produced = 0;
	stat_producefail = 0;
	stat_producefail_total = 0;
	snapshot_requested = false;
	RenderAccessMutex = CREATE_MUTEX();
}

yuvFrameBuf::~yuvFrameBuf()
{
	try
	{
		MSP_LOG_INFO << "enter yuvFrameBuf destructor";
		{
			MutexLocker Locker(RenderAccessMutex);
			picbuf_initiated = false; 
			roque_distroy(&picbuf);
		}
		DESTROY_MUTEX(RenderAccessMutex);
	}
	catch (...)
	{
		MSP_LOG_ERROR << "yuvFrameBuf destructor cause exception";
	}

}

ImageWrapper* yuvFrameBuf::alloc_picbuf(int rgblen)
{
	MutexLocker Locker(RenderAccessMutex);
	if (!this->picbuf_initiated)
	{
		MSP_LOG_INFO << "yuvFrameBuf::alloc_picbuf,init roque for render rgblen = " << rgblen << ", IMAGE_COUNT=" << IMAGE_COUNT;
		roque_init(&this->picbuf, rgblen);
		this->picbuf_initiated = true;

		this->rgblen = rgblen;
	}
	else if (this->rgblen != rgblen)
	{
		if (roque_is_empty(&this->picbuf))
		{//roque为空时才re-init
			//re-init之前阻止别的线程的访问
			this->picbuf_initiated = false;
			MSP_LOG_INFO << "yuvFrameBuf::alloc_picbuf,re-init roque for render ISDN:" << ", rgblen ISDN:" << rgblen << ",";
			roque_reinit(&this->picbuf, rgblen);
			this->picbuf_initiated = true;
			this->rgblen = rgblen;
			MSP_LOG_INFO << "yuvFrameBuf::alloc_picbuf,re-init roque end";
		}
		else
		{
			MSP_LOG_INFO << "yuvFrameBuf::alloc_picbuf,the rgblen in frame is different from source, new rgblen ISDN:" << this->rgblen << ", source rgblen ISDN:" << rgblen << ", for render ISDN:" << ",";
			return NULL;
		}
	}

	if (this->picbuf_initiated)
	{
		// V1123.06(P1): when the ring is full, drop the oldest queued frame and reuse its slot
		// instead of failing the new frame. Live render prefers the freshest frame; producer and
		// consumer are serialized by the caller's mutex, so the discarded head is never mid-read.
		node_t* node = roque_push(&this->picbuf);
		if (node == NULL)
		{
			roque_pop(&this->picbuf, NULL);
			node = roque_push(&this->picbuf);
			if (node != NULL)
			{
				++this->stat_producefail;
				++this->stat_producefail_total;
				/* V1123.10: render ring full -> oldest frame dropped. Log on the first drop and every PRODUCEFAIL_LOG_STEP drops. */
				if (this->stat_producefail_total == 1 ||
					(this->stat_producefail_total % PRODUCEFAIL_LOG_STEP) == 0)
				{
					MSP_LOG_WARNING << "yuvFrameBuf::alloc_picbuf render ring is full, drop oldest frame. total dropped=" << this->stat_producefail_total << ", rgblen=" << rgblen;
				}
			}
		}
		return node;
	}
	else
		return NULL;

}

void yuvFrameBuf::validData(ImageWrapper* pImageWrapper, bool bValue)
{
	MutexLocker Locker(RenderAccessMutex);
	pImageWrapper->done = bValue;
}

void yuvFrameBuf::release_picbuf()
{
	MutexLocker Locker(RenderAccessMutex);
	if (picbuf_initiated)
	{
		roque_pop(&picbuf, NULL);
	}
}

void yuvFrameBuf::clear_picbuf()
{
	MutexLocker Locker(RenderAccessMutex);
	if (picbuf_initiated)
	{
		roque_clear(&picbuf);
	}
}

ImageWrapper* yuvFrameBuf::peek_picbuf()
{
	MutexLocker Locker(RenderAccessMutex);
	if (picbuf_initiated) {
		return roque_peek_head(&picbuf);
	} else {
		return NULL;
	}
}

roque_t* yuvFrameBuf::getPicbuf() const
{
	return (roque_t*)&picbuf;

}

bool yuvFrameBuf::initiated()
{
	return picbuf_initiated;
}

void yuvFrameBuf::InitPixmapBMPInfo()
{
	//Set BITMAPINFOHEADER
	memset(&m_biPixmap, 0, sizeof(m_biPixmap));

	m_biPixmap.biSize = sizeof(m_biPixmap);
	m_biPixmap.biWidth = 0;//IMAGEWIDTH
	m_biPixmap.biHeight = 0;//IMAGEHEIGHT
	m_biPixmap.biPlanes = 1;//This value must be set to 1
	m_biPixmap.biBitCount = 24;
	m_biPixmap.biCompression = BI_RGB;//0;
	m_biPixmap.biSizeImage = 0;//m_biPixmap.biWidth*m_biPixmap.biHeight*3;
	m_biPixmap.biXPelsPerMeter = 0;
	m_biPixmap.biYPelsPerMeter = 0;
	m_biPixmap.biClrUsed = 0;
	m_biPixmap.biClrImportant = 0;


	//Set BITMAPFILEHEADER
	memset(&m_bfPixmap, 0, sizeof(m_bfPixmap));

	UINT32 uiBMPHeadSize = sizeof(m_biPixmap) + sizeof(m_bfPixmap);
	m_bfPixmap.bfType = 0x4d42;//"BM"
	m_bfPixmap.bfSize = uiBMPHeadSize + m_biPixmap.biSizeImage;
	m_bfPixmap.bfReserved1 = 0;
	m_bfPixmap.bfReserved2 = 0;
	m_bfPixmap.bfOffBits = uiBMPHeadSize;
}

void yuvFrameBuf::SetPixmapBMPSizeInfo(UINT32 uiBMPWidth, UINT32 uiBMPHeight)
{
	//Set BITMAPINFOHEADER
	m_biPixmap.biWidth = uiBMPWidth;
	m_biPixmap.biHeight = uiBMPHeight;
	m_biPixmap.biSizeImage = m_biPixmap.biWidth * m_biPixmap.biHeight * 3;


	//Set BITMAPFILEHEADER
	UINT32 uiBMPHeadSize = sizeof(m_biPixmap) + sizeof(m_bfPixmap);
	m_bfPixmap.bfSize = uiBMPHeadSize + m_biPixmap.biSizeImage;

}

unsigned long yuvFrameBuf::restartRenderStat()
{
	unsigned long frames = stat_produced;
	stat_produced = 0;
	stat_producefail = 0;

	return frames;
}