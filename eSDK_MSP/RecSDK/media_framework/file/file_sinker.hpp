#ifndef MRS_REC_FILE_SINKER_HPP_
#define MRS_REC_FILE_SINKER_HPP_

#include <string>
#include <cstdio>

#include "ace/Time_Value.h"
#include "media_framework/framework/media_sinker.hpp"

namespace ubp
{
namespace media
{

class FileSinker
    :public MediaSinker
{
public:
    virtual ~FileSinker();
    bool IsFull() const;
    void UpdateFileSize(unsigned int size);
	unsigned int FileSize() const
    {
        return cur_file_size_;
	}

    virtual void Dump( MediaFrame *media_frame );
    virtual void CNGProcess(int msecs); //外部接口调用
protected:
    virtual void CNGProcess();
    FileSinker(std::string file_path,int max_size);

    virtual bool OnOpen();

    virtual bool OnClose();

    void AddData(const char* data,int len);
    void UpdateLastRecvTime();
private:
	void Clear();
protected:
    unsigned int cur_file_size_;
    unsigned int max_file_size_;
    std::string file_path_;
    std::FILE* file_id_;
    ACE_Time_Value last_recv_time_;
};

}
}

#endif