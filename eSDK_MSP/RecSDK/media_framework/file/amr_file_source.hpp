#ifndef UBP_MEDIA_AMR_FILE_SOURCE_HPP_
#define UBP_MEDIA_AMR_FILE_SOURCE_HPP_

#include "media_framework/framework/media_process_unit_itf.hpp"

namespace ubp
{
namespace media
{
    class AmrFileSource
    {
    public:
        AmrFileSource(std::string file_path);
        virtual ~AmrFileSource();
        bool Open();
        void Close();
        bool GetNextAmrFrame(char* data,int& len);
    private:
        FILE* file_;
        bool is_wind; // by default
        int num_channels; // by default
        std::string file_path_;
    };
}
}

#endif