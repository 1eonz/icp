#ifndef  RECORD_API_HPP_
#define  RECORD_API_HPP_

#include "rec_context_itf.h"

typedef void RecSDKLogOut(int level, char* str);
using namespace ubp::dc::rec;

int MEDIA_IMPORT_EXPORT CreateRecord(RecFileSessionInfo *info);
int MEDIA_IMPORT_EXPORT StopRecord(int sessionId);
void MEDIA_IMPORT_EXPORT SaveFrame(void *data, void *session_info);
bool MEDIA_IMPORT_EXPORT Recsdk_init(RecSDKLogOut logFun, std::string rec_path);


#endif 