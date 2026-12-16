#include "file_sinker.hpp"
#include "ace/OS_NS_sys_time.h"

#include "ubp_assert.hpp"

#include "bdc_time_util.hpp"                      //by zwx435552, for relative timer of amr.
using namespace ubp::bdc::framework; 

using namespace ubp::media;

ubp::media::FileSinker::FileSinker( std::string file_path,int max_size )
    :cur_file_size_(0),max_file_size_(max_size),file_path_(file_path),file_id_(NULL),last_recv_time_(0,0)
{
}

ubp::media::FileSinker::~FileSinker()
{
	// 这里面调用了虚函数
    // Close();

	Clear();
}

bool ubp::media::FileSinker::IsFull() const
{
    return (max_file_size_ <= cur_file_size_);
}

void ubp::media::FileSinker::UpdateFileSize( unsigned int size )
{
    cur_file_size_ += size;
}

void ubp::media::FileSinker::Dump( MediaFrame *media_frame )
{
    UBP_ASSERT(media_frame != NULL);
    AddData(media_frame->p_data,media_frame->len);
}

bool ubp::media::FileSinker::OnOpen()
{
#ifdef WIN32
	auto ret = fopen_s( &file_id_, file_path_.c_str(), "wb" );
	if ( ret != 0 )
	{ 
	   return false;
	}
#else
    file_id_ = std::fopen(file_path_.c_str(),"wb");
#endif

    if (NULL == file_id_)
    {
        return false;
    }
    return true;
}

bool ubp::media::FileSinker::OnClose()
{
	Clear();
    return true;
}

void ubp::media::FileSinker::AddData(const char* data,int len )
{
    UBP_ASSERT(file_id_ != NULL);
    if (data == NULL || len < 0)
    {
        return;
    }

    std::fwrite(data, 1, len, file_id_);
    UpdateFileSize(len);
}

void ubp::media::FileSinker::UpdateLastRecvTime()
{
    last_recv_time_=ubp::bdc::framework::TimeUtil::GetCurRelativeTime();   //by zwx435552, for relative timer of amr.    
}

void ubp::media::FileSinker::CNGProcess( int msecs )
{
}

void ubp::media::FileSinker::CNGProcess()
{
}

void ubp::media::FileSinker::Clear()
{
	if (file_id_ != NULL) 
	{
		std::fclose(file_id_);
		file_id_ = NULL;
	}
}
