#include "rec_process_unit.h"

#include "boost/foreach.hpp"

#include "media_framework/common/media_macro.hpp"
#include "media_framework/pool/media_frame_wrapper.hpp"
#include "media_log.h"

using namespace ubp::media;

/*
ubp::dc::rec::GuessVideoFrameRateUnit::GuessVideoFrameRateUnit( RecFileSession& session )
:H264RtpFramerateAnalyseUnit(),session_(session)
{

}

void ubp::dc::rec::GuessVideoFrameRateUnit::AfterGuessing()
{
//set framerate
UBP_MEDIA_SDK_INFO("Guess framerate success.frame_rate = "<<frame_rate_<<" session_id = "<<session_.SessionId());

BOOST_FOREACH(P_MediaProcessUnit_T consumer,consumers_)
{
DcFileSinkerProcessUnit* rec_unit = dynamic_cast<DcFileSinkerProcessUnit*>(consumer.get());
if (rec_unit)
{
rec_unit->SetVideoFramerate(frame_rate_);
}
}

H264RtpFramerateAnalyseUnit::AfterGuessing();
}*/

ubp::dc::rec::DcFileSinkerProcessUnit::DcFileSinkerProcessUnit( RecFileSession& session )
    :MediaProcessUnit(),
    cur_sinker_(NULL),
    session_(session),
	cur_file_id_(0),
	//[TDTECH-jinglai.li-20150314]{
	fullfilename(""),
	//[TDTECH-jinglai.li-20150314]}
    video_frame_rate_(25.0),
	vpsMediaFrame(200)
{
}

ubp::dc::rec::DcFileSinkerProcessUnit::~DcFileSinkerProcessUnit()
{
    CloseFile();
}

void ubp::dc::rec::DcFileSinkerProcessUnit::Action()
{
    if (NULL == cur_frame_)
    {
		UBP_MEDIA_SDK_ERROR("NULL == cur_frame " << __FUNCTION__ << " " << __LINE__);
        return;
    }

	if(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H265 && H265MediaFrameParser::GetNaulType(cur_frame_) == H265_NALU_VID_PARAM)
	{
		vpsMediaFrame = *cur_frame_->GetMediaFrame();
		return ;
	}

    if(NULL == cur_sinker_)
    {
        //第一个I帧才创建文件
        if(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H264 && H264MediaFrameParser::GetNaulType(cur_frame_) == H264_NAL_TYPE_SEQ_PARAM ||
			cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H265 && H265MediaFrameParser::GetNaulType(cur_frame_) == H265_NALU_SEQ_PARAM)
        {
#if defined(WIN32)
			if (cur_file_id_ == 0)
			{
				bool bRet;
				bRet = this->CreateFile();
				if (! bRet)
				{
					UBP_MEDIA_SDK_ERROR("!bRet " << __FUNCTION__ << " " << __LINE__);
					return;
				} else
				{
					UBP_MEDIA_SDK_INFO("--- create rec file failed");
				}
			} else
			{
				return;
			}
#else
			if (!CreateFile())
            {
                return;
            }
#endif
            video_decode_t info;
			if(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H264){
				H264MediaFrameParser::GetNaulWidthHeightwithStartCode(cur_frame_,&info);
			}else if(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H265){
				H265MediaFrameParser::GetNaulWidthHeight(cur_frame_,&info);
			}
            
            session_.SetPicWidth(info.pic_width);
            session_.SetPicHeight(info.pic_height);
        }else{
             return;
        }
    }
    else if (cur_sinker_->IsFull())
    {
        //I帧处才分割文件
        if ((cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H264 && H264MediaFrameParser::GetNaulType(cur_frame_) == H264_NAL_TYPE_SEQ_PARAM) || 
			(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H265 && H265MediaFrameParser::GetNaulType(cur_frame_) == H265_NALU_SEQ_PARAM ))
        {
            CloseFile();
			//[TDTECH-jinglai.li-20150314]{
			FileFullCallbackFun cb = session_.GetFileFullBackFun();
			if(cb != NULL)
			{
				cb(session_.GetVideoSession(),(void*)fullfilename.c_str());
			}
#if defined(WIN32)
			if (! session_.GetSessionInfo().GetAppendDatetime())
			{
				cur_file_id_ = 1;
				UBP_MEDIA_SDK_INFO("---GetAppendDatetime() false");
				return;
			}
			//[TDTECH-jinglai.li-20150314]}
			bool bRet;
			bRet = this->CreateFile();
			if (! bRet)
			{
				UBP_MEDIA_SDK_ERROR("CreateFile fail!");
				return;
			} else
			{
				UBP_MEDIA_SDK_INFO("---create rec file when full" );
			}
#else
			if (!CreateFile())
            {
                return;
            }
#endif
        }
    }
	else
	{
		video_decode_t info;
		if(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H264){
			H264MediaFrameParser::GetNaulWidthHeightwithStartCode(cur_frame_,&info);
		}else if(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H265){
			H265MediaFrameParser::GetNaulWidthHeight(cur_frame_,&info);
		}
		if (((cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H264&& H264MediaFrameParser::GetNaulType(cur_frame_) == H264_NAL_TYPE_SEQ_PARAM) ||
			(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H265 && H265MediaFrameParser::GetNaulType(cur_frame_) == H265_NALU_SEQ_PARAM))
			&& ((info.pic_width!=session_.GetPicWidth())||(info.pic_height!=session_.GetPicHeight())))
		{
			session_.SetPicWidth(info.pic_width);
			session_.SetPicHeight(info.pic_height);
			CloseFile();
			FileFullCallbackFun cb = session_.GetFileFullBackFun();
			if(cb != NULL)
			{
				cb(session_.GetVideoSession(),(void*)fullfilename.c_str());
			}
#if defined(WIN32)
			if (! session_.GetSessionInfo().GetAppendDatetime())
			{
				cur_file_id_ = 1;
				UBP_MEDIA_SDK_INFO("+++ GetAppendDatetime() false");
				return;
			}
#endif
			if (!CreateFile())
			{
				UBP_MEDIA_SDK_ERROR("CreateFile fail!");
				return;
			}
		}
	}

	if(cur_frame_->GetMediaFrame()->media_type == ENUM_VIDEO_H265 && H265MediaFrameParser::GetNaulType(cur_frame_) == H265_NALU_SEQ_PARAM)
	{
		 cur_sinker_->Dump(&vpsMediaFrame);
	}
    cur_sinker_->Dump(cur_frame_->GetMediaFrame());
}

void ubp::dc::rec::DcFileSinkerProcessUnit::TimeOut()
{
}

void ubp::dc::rec::DcFileSinkerProcessUnit::OnOver()
{
    CloseFile();
}

void ubp::dc::rec::DcFileSinkerProcessUnit::AfterGettingFrame()
{
    Action();
}

bool ubp::dc::rec::DcFileSinkerProcessUnit::CreateFile()
{
    std::string file_path = session_.GetSessionInfo().GetFilePath();
	fullfilename = file_path;
	UBP_MEDIA_SDK_INFO("file_path: " << file_path);
    MP4FileSinker* sinker = new MP4FileSinker(file_path,session_.GetSessionInfo().MaxFileSize());
    sinker->SetVideoFramerate(video_frame_rate_);
    std::auto_ptr<FileSinker> p_sinker(sinker);
    if (p_sinker.get() != NULL && p_sinker->Open())
    {
        cur_sinker_ = p_sinker.release();
        return true;
    }

    return false;
}

bool ubp::dc::rec::DcFileSinkerProcessUnit::CloseFile()
{
    if(cur_sinker_ != NULL)
    {
        cur_sinker_->Close();
        delete cur_sinker_;
        cur_sinker_ = NULL;
    }

    return true;
}

void ubp::dc::rec::MsPullMediaFrameUnit::Action()
{
    PushData(cur_frame_);

    P_MediaFrameWrapper_T temp;
    cur_frame_ = temp;
}

void ubp::dc::rec::MsPullMediaFrameUnit::TimeOut()
{
    return;
}

void ubp::dc::rec::MsPullMediaFrameUnit::AfterGettingFrame()
{
    Action();
}

void ubp::dc::rec::MsPullMediaFrameUnit::SetCurFrame( P_MediaFrameWrapper_T frame )
{
    cur_frame_ = frame;
    AfterGettingFrame();
}

ubp::dc::rec::MsPullMediaFrameUnit::~MsPullMediaFrameUnit()
{

}

ubp::dc::rec::MsPullMediaFrameUnit::MsPullMediaFrameUnit()
    :MediaProcessUnit()
{
}
