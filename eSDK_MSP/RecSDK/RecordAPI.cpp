#include "RecordAPI.h"
#include "rec/rec_context_imp.h"
#include "rec_context_itf.h"
#include "media_log.h"

RecSDKLogOut *REC_sdk_logger = NULL;

using namespace ubp::dc::rec;

int MEDIA_IMPORT_EXPORT CreateRecord(RecFileSessionInfo* info)
{
	RecFileSessionInfo* reFileInfo = (RecFileSessionInfo*)info;
	P_RecFileSession_T rec_session(RecFileSessionFactory::Instance().Create(reFileInfo));
	if (RecContext_T::instance() == NULL)
	{
		return -1;
	}

	if (!RecContext_T::instance()->StartSession(rec_session))
	{
		RecContext_T::instance()->StopSession(rec_session);
		return -1;
	}

	return rec_session->SessionId();
}

int MEDIA_IMPORT_EXPORT StopRecord(int sessionId)
{
	UBP_MEDIA_SDK_INFO("StopRecord enter");

	RecContext_T::instance()->StopSession(sessionId);
	return 0;
}

void MEDIA_IMPORT_EXPORT SaveFrame(void *data, void *session_info)
{
	if (RecContext_T::instance())
	{
		RecContext_T::instance()->BufferedFrame((FrameData*)data, (RtpRecvDataCallBackSession*)session_info);
	}
}


myTaskTest test;
bool MEDIA_IMPORT_EXPORT Recsdk_init(RecSDKLogOut logFun, std::string rec_path)
{
	REC_sdk_logger = logFun;
	//初始化录音录像上下文
	if (!InitRecContext(rec_path))
	{
		return false;
	}
	return true;
}
