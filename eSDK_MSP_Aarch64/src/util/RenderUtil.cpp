//
// Created by cwx1035118 on 2022/6/7.
//


//aaron_arm
// #include <atlimage.h> 
//#include <process.h>

#include <algorithm>

#include "RenderUtil.h"
#include "StringUtil.h"
#include "mediamanager.h"
#include "mutex_locker.h"
#include "common/eSDK_Securec2.h"
#include "mediastreamer2/mediastream.h"
#include "common/log/logsrv.h"
#include "common/msp_common_def.h"
#include "common/log/logsrv.h"
#include "common/eLTE_Error.h"


// std::string RenderUtil::GetTimeFormatyyyyMMddhhmmssddd()
// {
// 	char ms_char[64] = { 0 };
// 	SYSTEMTIME timeStru;
// 	GetLocalTime(&timeStru);
// 	snprintf(ms_char, 64, "%04d%02d%02d%02d%02d%02d%03d", timeStru.wYear, timeStru.wMonth, timeStru.wDay, timeStru.wHour, timeStru.wMinute, timeStru.wSecond, timeStru.wMilliseconds);
// 	std::string Millitm = std::string(ms_char);
// 	return Millitm;
// }

ELTE_INT32 RenderUtil::ConvertYUV420ToRGB(YuvFrame* frame, ELTE_UCHAR* pData)
{
	if (NULL == frame)
	{
		MSP_LOG_ERROR << "m_pCurrentYuvFrame or its planes is null.";
		return eLTE_SDK_ERR_NULL_POINTER;
	}

	ELTE_UCHAR* pY = frame->planes[0];
	ELTE_UCHAR* pU = frame->planes[1];
	ELTE_UCHAR* pV = frame->planes[2];
	ELTE_INT32 iHeight = frame->h;
	ELTE_INT32 iWidth = frame->w;
	if (!pData)
	{
		MSP_LOG_ERROR << "pData is null.";
		return eLTE_SDK_ERR_FAILED;
	}
	ELTE_INT32 iBaseSize = iHeight * iWidth;
	ELTE_INT32 iRGBSize = iBaseSize * 3;

	ELTE_UCHAR* pRGBData = new ELTE_UCHAR[iRGBSize];
	if (NULL == pRGBData)
	{
		MSP_LOG_ERROR << "new pRGBData failed.";
		return eLTE_SDK_ERR_NULL_POINTER;
	}
	memset(pRGBData, 0, iRGBSize);

	ELTE_INT32 iTemp = 0;
	ELTE_UCHAR* pRData = pRGBData;
	ELTE_UCHAR* pGData = pRGBData + iBaseSize;
	ELTE_UCHAR* pBData = pGData + iBaseSize;
	ELTE_INT32 iIndex = 0;
	ELTE_INT32 iYUVIndex = 0;

	for (ELTE_INT32 i = 0; i < iHeight; ++i)
	{
		for (ELTE_INT32 j = 0; j < iWidth; ++j)
		{
			iIndex = i * iWidth + j;
			iYUVIndex = (i >> 1) * (iWidth >> 1) + (j >> 1);
			/* r分量 */
			iTemp = (ELTE_INT32)(pY[iIndex] + (pV[iYUVIndex] - 128) * 1.4022);
			pRData[iIndex] = iTemp < 0 ? 0 : (iTemp > 255 ? 255 : iTemp);

			/* g分量 */
			iTemp = (ELTE_INT32)(pY[iIndex] + (pU[iYUVIndex] - 128) * (-0.3456) + (pV[iYUVIndex] - 128) * (-0.7145));
			pGData[iIndex] = iTemp < 0 ? 0 : (iTemp > 255 ? 255 : iTemp);

			/* b分量 */
			iTemp = (ELTE_INT32)(pY[iIndex] + (pU[iYUVIndex] - 128) * 1.771);
			pBData[iIndex] = iTemp < 0 ? 0 : (iTemp > 255 ? 255 : iTemp);
		}
	}

	ELTE_INT32 iWidthStep = iWidth * 3;

	for (ELTE_INT32 i = 0; i < iHeight; ++i)
	{
		for (ELTE_INT32 j = 0; j < iWidth; ++j)
		{
			pData[i * iWidthStep + j * 3 + 2] = pRData[i * iWidth + j];   //R  
			pData[i * iWidthStep + j * 3 + 1] = pGData[i * iWidth + j];   //G  
			pData[i * iWidthStep + j * 3 + 0] = pBData[i * iWidth + j];   //B  
		}
	}

	FREE_ARRAY(pRGBData);

	return eLTE_SDK_ERR_SUCCESS;
}

ELTE_INT32 RenderUtil::ReverseConvertYUV420ToRGB(YuvFrame* frame, ELTE_UCHAR* pData)
{
	if (NULL == frame)
	{
		MSP_LOG_ERROR << "m_pCurrentYuvFrame or its planes is null.";
		return eLTE_SDK_ERR_NULL_POINTER;
	}

	ELTE_UCHAR* pY = frame->planes[0];
	ELTE_UCHAR* pU = frame->planes[1];
	ELTE_UCHAR* pV = frame->planes[2];
	ELTE_INT32 iHeight = frame->h;
	ELTE_INT32 iWidth = frame->w;
	if (!pData)
	{
		MSP_LOG_ERROR << "pData is null.";
		return eLTE_SDK_ERR_FAILED;
	}
	ELTE_INT32 iBaseSize = iHeight * iWidth;
	ELTE_INT32 iRGBSize = iBaseSize * 3;

	ELTE_UCHAR* pRGBData = new ELTE_UCHAR[iRGBSize];
	if (NULL == pRGBData)
	{
		MSP_LOG_ERROR << "new pRGBData failed.";
		return eLTE_SDK_ERR_NULL_POINTER;
	}
	memset(pRGBData, 0, iRGBSize);

	ELTE_INT32 iTemp = 0;
	ELTE_UCHAR* pRData = pRGBData;
	ELTE_UCHAR* pGData = pRGBData + iBaseSize;
	ELTE_UCHAR* pBData = pGData + iBaseSize;
	ELTE_INT32 iIndex = 0;
	ELTE_INT32 iYUVIndex = 0;

	for (ELTE_INT32 i = 0; i < iHeight; ++i)
	{
		for (ELTE_INT32 j = 0; j < iWidth; ++j)
		{
			iIndex = i * iWidth + j;
			iYUVIndex = (i >> 1) * (iWidth >> 1) + (j >> 1);
			/* r分量 */
			iTemp = (ELTE_INT32)(pY[iIndex] + (pV[iYUVIndex] - 128) * 1.4022);
			pRData[iIndex] = iTemp < 0 ? 0 : (iTemp > 255 ? 255 : iTemp);

			/* g分量 */
			iTemp = (ELTE_INT32)(pY[iIndex] + (pU[iYUVIndex] - 128) * (-0.3456) + (pV[iYUVIndex] - 128) * (-0.7145));
			pGData[iIndex] = iTemp < 0 ? 0 : (iTemp > 255 ? 255 : iTemp);

			/* b分量 */
			iTemp = (ELTE_INT32)(pY[iIndex] + (pU[iYUVIndex] - 128) * 1.771);
			pBData[iIndex] = iTemp < 0 ? 0 : (iTemp > 255 ? 255 : iTemp);
		}
	}

	ELTE_INT32 iWidthStep = iWidth * 3;

	for (ELTE_INT32 i = 0, ii = iHeight - 1; i < iHeight; ++i, --ii)
	{
		for (ELTE_INT32 j = 0; j < iWidth; ++j)
		{
			pData[i * iWidthStep + j * 3 + 2] = pRData[ii * iWidth + j];   //R  
			pData[i * iWidthStep + j * 3 + 1] = pGData[ii * iWidth + j];   //G  
			pData[i * iWidthStep + j * 3 + 0] = pBData[ii * iWidth + j];   //B  
		}
	}

	FREE_ARRAY(pRGBData);

	return eLTE_SDK_ERR_SUCCESS;
}

//int RenderUtil::SaveSnapshot(YuvFrame* frame, const std::string& strSnapshotPath, const  unsigned long& ulSnapshotFormat)
//{
//	MSP_LOG_INFO << "SaveSnapshot enter";
//
//	ELTE_UCHAR* pRGBData = NULL;
//	ELTE_INT32 iRGBSize = 0;
//	ELTE_INT32 iHeight = 0;
//	ELTE_INT32 iWidth = 0;
//	{
//		if (NULL == frame || NULL == frame->planes[0] || NULL == frame->planes[1] || NULL == frame->planes[2])
//		{
//			MSP_LOG_ERROR << "m_pCurrentYuvFrame or its planes is null.";
//			return eLTE_SDK_ERR_NULL_POINTER;
//		}
//		iHeight = frame->h;
//		iWidth = frame->w;
//
//		ELTE_INT32 iBaseSize = iHeight * iWidth;
//		iRGBSize = iBaseSize * 3 + 10;
//
//		pRGBData = new ELTE_UCHAR[iRGBSize];
//		if (NULL == pRGBData)
//		{
//			MSP_LOG_ERROR << "new pRGBData failed.";
//			return eLTE_SDK_ERR_NULL_POINTER;
//		}
//		memset(pRGBData, 0, iRGBSize);
//
//		ELTE_INT32 iRet = ConvertYUV420ToRGB(frame, pRGBData);
//		if (eLTE_SDK_ERR_SUCCESS != iRet)
//		{
//			MSP_LOG_ERROR << "eLTE_SDK_ERR_SUCCESS != iRet";
//			FREE_ARRAY(pRGBData);
//			return iRet;
//		}
//	}
//
//	BITMAPINFOHEADER bmInfoHeader = { 0 };
//	bmInfoHeader.biSize = sizeof(BITMAPINFOHEADER);
//	bmInfoHeader.biWidth = iWidth;
//	bmInfoHeader.biHeight = -iHeight;
//	bmInfoHeader.biPlanes = 1;
//	bmInfoHeader.biBitCount = 24;
//	bmInfoHeader.biSizeImage = iWidth * iHeight * 4;// ((((bmInfoHeader.biWidth * bmInfoHeader.biBitCount) + 31) & ~31) / 8) * bmInfoHeader.biHeight;
//
//	MSP_LOG_INFO << "width: " << bmInfoHeader.biWidth;
//	MSP_LOG_INFO << "biHeight: " << bmInfoHeader.biHeight;
//
//	BITMAPFILEHEADER bmFileHeader = { 0 };
//	bmFileHeader.bfType = 0x4d42; //bmp 
//	bmFileHeader.bfOffBits = sizeof(BITMAPFILEHEADER) + sizeof(BITMAPINFOHEADER);
//	bmFileHeader.bfSize = bmFileHeader.bfOffBits + bmInfoHeader.biSizeImage;
//
//	IStream* postStream = NULL;
//	HRESULT hr = S_FALSE;
//	HGLOBAL hBmpGlobal = GlobalAlloc(GMEM_MOVEABLE, bmFileHeader.bfSize);
//	if (NULL == hBmpGlobal)
//	{
//		MSP_LOG_ERROR << "hBmpGlobal GlobalAlloc failed.";
//	}
//
//	hr = CreateStreamOnHGlobal(hBmpGlobal, true, &postStream);
//	if (S_OK != hr)
//	{
//		MSP_LOG_ERROR << "CreateStreamOnHGlobal failed.";
//		GlobalFree(hBmpGlobal);
//		hBmpGlobal = NULL;
//		delete[] pRGBData;
//		pRGBData = NULL;
//		if (NULL == hBmpGlobal && NULL == pRGBData) {}
//		return eLTE_SDK_ERR_FAILED;
//	}
//	DWORD dwWrite = 0;
//	if (S_OK != postStream->Write(&bmFileHeader, sizeof(BITMAPFILEHEADER), &dwWrite))
//	{
//		MSP_LOG_ERROR << "write bmFileHeader failed.";
//		RELEASE_RESOURCE(postStream, hBmpGlobal, pRGBData);
//		return eLTE_SDK_ERR_FAILED;
//	}
//	if (S_OK != postStream->Write(&bmInfoHeader, sizeof(BITMAPINFOHEADER), &dwWrite))
//	{
//		MSP_LOG_ERROR << "write bmInfoHeader failed.";
//		RELEASE_RESOURCE(postStream, hBmpGlobal, pRGBData);
//		return eLTE_SDK_ERR_FAILED;
//	}
//	if (S_OK != postStream->Write(pRGBData, iRGBSize, &dwWrite))
//	{
//		MSP_LOG_ERROR << "write bmData failed.";
//		RELEASE_RESOURCE(postStream, hBmpGlobal, pRGBData);
//		return eLTE_SDK_ERR_FAILED;
//	}
//	ATL::CImage ima;
//	if (S_OK != ima.Load(postStream))
//	{
//		MSP_LOG_ERROR << "ima load failed";
//		RELEASE_RESOURCE(postStream, hBmpGlobal, pRGBData);
//		return eLTE_SDK_ERR_FAILED;
//	}
//
//	MSP_LOG_INFO << "strSavePath: " << strSnapshotPath.c_str();
//
//	std::string strSavePath = strSnapshotPath;// GetSavePath(strSnapshotPath);
//	MSP_LOG_INFO << "strSavePath: " << strSavePath.c_str();
//
//	wchar_t strUnicode[MAX_PATH_LEN] = { 0 };
//	StringUtil::UTF8ToUnicode(strSavePath.c_str(), strUnicode);
//
//	LPCSTR savePath = (LPCSTR)CStringA(CString(strUnicode));
//	if (eLTE_SNAPSHOT_JPG == ulSnapshotFormat)
//	{
//		if (eLTE_SDK_ERR_SUCCESS != ima.Save(savePath, Gdiplus::ImageFormatJPEG))//ImageFormatJPEG
//																				  // if(eLTE_SDK_ERR_SUCCESS != ima.Save(pStream, Gdiplus::ImageFormatJPEG))//ImageFormatJPEG
//		{
//			MSP_LOG_ERROR << "Save jpg failed";
//			RELEASE_RESOURCE(postStream, hBmpGlobal, pRGBData);
//			return eLTE_SDK_ERR_FAILED;
//		}
//	}
//	else if (eLTE_SNAPSHOT_BMP == ulSnapshotFormat)
//	{
//		if (eLTE_SDK_ERR_SUCCESS != ima.Save(savePath, Gdiplus::ImageFormatBMP))//ImageFormatBMP
//		{
//			RELEASE_RESOURCE(postStream, hBmpGlobal, pRGBData);
//			MSP_LOG_ERROR << "Save bmp failed";
//			return eLTE_SDK_ERR_FAILED;
//		}
//	}
//
//	MSP_LOG_INFO << "snapshot  success!";
//
//	RELEASE_RESOURCE(postStream, hBmpGlobal, pRGBData);
//
//	return eLTE_SDK_ERR_SUCCESS;
//}

bool RenderUtil::static_ScalerVideoFrame(YuvFrame* frame, unsigned char* buf, int dstWidth, int dstHeight)
{
	try {
		MSScalerContext* sws = NULL;
		sws = ms_video_scalercontext_init(frame->w, frame->h, MS_YUV420P,
			dstWidth, dstHeight, MS_YUV420P,
			MS_YUVFAST, NULL, NULL, NULL);
		if (!sws) {
			MSP_LOG_ERROR << "ms_video_scalercontext_init fail!";
			return false;
		}

		int strides[4];
		strides[0] = dstWidth;
		strides[1] = dstWidth / 2;
		strides[2] = dstWidth / 2;
		strides[3] = 0;

		unsigned char* planes[4];
		planes[0] = buf;
		planes[1] = planes[0] + dstWidth * dstHeight;
		planes[2] = planes[1] + (dstWidth * dstHeight) / 4;
		planes[3] = 0;

		if (ms_video_scalercontext_convert(sws, frame->planes, frame->strides, 0, frame->h, planes, strides) < 0) {
			MSP_LOG_ERROR << "ms_video_scalercontext_convert fail!";
			return false;
		}

		if (sws) {
			ms_video_scalercontext_free(sws);
			sws = NULL;
		}
	}
	catch (...) {
		MSP_LOG_ERROR << "ms_video_scalercontext_convert excepton!";
		return false;
	}
	return true;

}
