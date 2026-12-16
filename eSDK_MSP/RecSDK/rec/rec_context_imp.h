#ifndef MEDIA_SDK_REC_CONTEXT_IMP_HPP_
#define MEDIA_SDK_REC_CONTEXT_IMP_HPP_

#include <map>
#include "ace/Singleton.h"
#include "ace/Recursive_Thread_Mutex.h"
#include "ace/Null_Mutex.h"
#include "ace/Event.h"
#include "ace/Synch.h"
#include "ace/Task_T.h"

#include "rec_context_itf.h"
#include "media_framework/file/mp4_file_sinker.hpp"
#include "media_framework/pool/media_frame_pool.hpp"
#include "media_framework/framework/media_process_unit_itf.hpp"
#include <thread>
extern "C"
{
//#include "mediastreamer2/msfilter.h"
}

using ubp::media::P_MediaFrameWrapper_T;

//[TDTECH-jinglai.li-20150314]{
typedef void (*FileFullCallbackFun)(void *user_pointer, void *user_args);
//[TDTECH-jinglai.li-20150314]}

namespace ubp
{
namespace dc
{
namespace rec
{

	typedef struct FrameData
	{
		char* data;
		int len;
		uint32_t rtp_timestamp;
		uint32_t rtp_seq;
	}FrameData;

	/* begin added by wugang */
	typedef struct RtpRecvDataCallBackSession
	{
		int session_id;
		int stream_id;
		int media_type;
	}RtpRecvDataCallBackSession;

class MsPullMediaFrameUnit;

class RecFileSession
{
  public:

    ~RecFileSession();


    int SessionId() const
    {
      return session_id_;
    }
    bool IsAvtive() const
    {
      return active_;
    }
    bool IsStop() const
    {
      return is_stop_;
    }
    unsigned int GetPicWidth() const
    {
	  return pic_width;
    }
    unsigned int GetPicHeight() const
    {
      return pic_height;
    }
    void SetPicWidth(unsigned int width)
    {
      pic_width = width;
    }
    void SetPicHeight(unsigned int height)
    {
      pic_height = height;
    }
	const RecFileSessionInfo& GetSessionInfo() const
    {
      return session_info_;
	}

	//[TDTECH-jinglai.li-20150314]{
	void SetFileFullBackFun(FileFullCallbackFun cb) {filefull_cb = cb;};
	FileFullCallbackFun &GetFileFullBackFun(void) {return filefull_cb;};
	void SetVideoSession(void *session) {video_session = session;};
	void *GetVideoSession(void) {return video_session;};
	//[TDTECH-jinglai.li-20150314]}
	
  private:
    void Dump(P_MediaFrameWrapper_T frame);
    void Fini();
    bool Init();
    void Stop()
    {
      is_stop_ = true;
    }
    friend class RecFileSessionFactory;
    friend class RecContext;
    RecFileSession(RecFileSessionInfo *session_info);
    int session_id_;
    RecFileSessionInfo session_info_;
    MsPullMediaFrameUnit* frame_dump_unit_;
    ubp::media::MediaProcessFlow flow_;
	//[TDTECH-jinglai.li-20150314]{
	FileFullCallbackFun filefull_cb;
	void* video_session;
	//[TDTECH-jinglai.li-20150314]}
	bool active_;
    bool is_stop_;
    unsigned int pic_width;
    unsigned int pic_height;
    
};

typedef boost::shared_ptr<RecFileSession> P_RecFileSession_T;

class RecFileSessionFactory
{
  public:
    static RecFileSessionFactory &Instance();
    RecFileSession *Create(RecFileSessionInfo *info);
  private:
    RecFileSessionFactory();
    int cur_session_id_;
};

class RecContext;

class RecContextTask
    :public ACE_Task<ACE_MT_SYNCH>
{
public:
    explicit RecContextTask(RecContext& context);
private:
    virtual int svc(void);
    RecContext& context_;
};


class myTaskTest
	:public ACE_Task<ACE_MT_SYNCH>
{
private:
	virtual int svc(void);
};


class RecContext
{
    typedef std::vector<P_MediaFrameWrapper_T> MEDIA_FRAME_VEC_T;
  public:
    ~RecContext();

    bool StartSession(P_RecFileSession_T session);
    void StopSession(int session_id);
    void StopSession(P_RecFileSession_T session);
    void BufferedFrame(FrameData *frame, RtpRecvDataCallBackSession *session_info);

    bool Init();
    void Fini();

  private:
    friend class ACE_Singleton<RecContext, ACE_Null_Mutex>;
    friend class RecContextTask;
    void Dump();
    void Process();    //线程主体
    void RmvSession();
    void Print();
    bool PullFrame(std::map<int, MEDIA_FRAME_VEC_T>& bufferd_frames);

    RecContext();
    ACE_Recursive_Thread_Mutex mutex_session_;
    std::map<int, P_RecFileSession_T> session_map_;

    bool active_;
    ACE_Recursive_Thread_Mutex mutex_framebuf_;

    ACE_Event event_;
    std::map<int, MEDIA_FRAME_VEC_T> bufferd_frames_;

    RecContextTask task_;
	myTaskTest mytest;

	std::thread curTask;
};

typedef ACE_Unmanaged_Singleton<RecContext, ACE_Null_Mutex> RecContext_T;

}
}
}

#endif
