#ifndef MEDIA_SDK_REC_CONTEXT_ITF_HPP_
#define MEDIA_SDK_REC_CONTEXT_ITF_HPP_

#pragma warning(disable: 4251)

#include "media_export.h"
#include <string>

namespace ubp
{
namespace dc
{
namespace rec
{

const int CONST_1M = 1024 * 1024;

class MEDIA_IMPORT_EXPORT RecFileSessionInfo
{
  public:
    RecFileSessionInfo(std::string dir_path, std::string base_file_name,
	int max_file_size = 256 * CONST_1M, int payload_type=102
#if defined(WIN32)
	, bool append_datetime=true
#endif
	);
    ~RecFileSessionInfo();

    std::string GetFilePath() const;

    int MaxFileSize() const
    {
      return max_file_size_;
    }
#if defined(WIN32)
    bool GetAppendDatetime() const
	{
	    return append_datetime_;
	}
#endif

	RecFileSessionInfo(const RecFileSessionInfo& info);

	int getPayloadType()const
	{
		return payload_type_;
	}
  private:
    std::string dir_path_;
    std::string base_file_name_;
    int max_file_size_;
	int payload_type_;
#if defined(WIN32)
	bool append_datetime_;
#endif
};

}
}
}

bool InitRecContext(std::string rec_path);
void ExitRecContext();

#endif