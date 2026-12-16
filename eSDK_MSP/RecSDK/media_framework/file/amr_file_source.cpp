#include "amr_file_source.hpp"

#include "ubp_assert.hpp"

#include "media_framework/pool/media_frame_pool.hpp"

#define FT_INVALID 65535
static unsigned short const frameSize[16] = {
    12, 13, 15, 17,
    19, 20, 26, 31,
    5, FT_INVALID, FT_INVALID, FT_INVALID,
    FT_INVALID, FT_INVALID, FT_INVALID, 0
};
static unsigned short const frameSizeWideband[16] = {
    17, 23, 32, 36,
    40, 46, 50, 58,
    60, 5, FT_INVALID, FT_INVALID,
    FT_INVALID, FT_INVALID, 0, 0
};

ubp::media::AmrFileSource::AmrFileSource( std::string file_path )
    :file_(NULL), is_wind(false), num_channels(0), file_path_(file_path)
{
}

ubp::media::AmrFileSource::~AmrFileSource()
{
    Close();
}

bool ubp::media::AmrFileSource::Open()
{
    UBP_ASSERT(file_ == NULL);

    if (NULL == (file_ = fopen(file_path_.c_str(), "rb")))
    {
        return false;
    }

    is_wind = false;
    num_channels = 1;

    char buf[100];
    // Start with the first 6 bytes (the first 5 of which must be "#!AMR"):
    if (fread(buf, 1, 6, file_) < 6) 
    {
        fclose(file_);
        file_ = NULL;
        return false;
    }
    if (strncmp(buf, "#!AMR", 5) != 0) 
    {
        return false;
    }// bad magic #
    unsigned bytesRead = 6;

    if (buf[5] == '-') {
        // The next bytes must be "WB\n" or "WB_MC1.0\n"
        if (fread(&buf[bytesRead], 1, 3, file_) < 3) 
        {
            fclose(file_);
            file_ = NULL;
            return false;
        }
        if (strncmp(&buf[bytesRead], "WB", 2) != 0) 
        {
            fclose(file_);
            file_ = NULL;
            return false;
        }
        is_wind = true;
        bytesRead += 3;
    }
    if (buf[bytesRead-1] == '_') {
        // The next bytes must be "MC1.0\n"
        if (fread(&buf[bytesRead], 1, 6, file_) < 6) 
        {
            fclose(file_);
            file_ = NULL;
            return false;
        }
        if (strncmp(&buf[bytesRead], "MC1.0\n", 6) != 0)  
        {
            fclose(file_);
            file_ = NULL;
            return false;
        }
        bytesRead += 6;

        // The next 4 bytes contain the number of channels:
        char channelDesc[4];
        if (fread(channelDesc, 1, 4, file_) < 4) 
        {
            fclose(file_);
            file_ = NULL;
            return false;
        }
        num_channels = channelDesc[3]&0xF;
    } else if (buf[bytesRead-1] != '\n') {
        fclose(file_);
        file_ = NULL;
        return false;
    }
    return true;
}

void ubp::media::AmrFileSource::Close()
{
    if (file_ != NULL)
    {
        fclose(file_);
        file_ = NULL;
    }
}

bool ubp::media::AmrFileSource::GetNextAmrFrame( char* data,int& len )
{
    if (file_ == NULL)
    {
        return false;
    }

    if (feof(file_) || ferror(file_)) {
        fclose(file_);
        file_ = NULL;
        return false;
    }

    char fLastFrameHeader = 0;
    unsigned fFrameSize = 0;
    while (1) {
        if (fread(&fLastFrameHeader, 1, 1, file_) < 1) {
            fclose(file_);
            file_ = NULL;
            return false;
        }
        if ((fLastFrameHeader&0x83) != 0) {
        } else {
            unsigned char ft = (fLastFrameHeader&0x78)>>3;
            fFrameSize = is_wind ? frameSizeWideband[ft] : frameSize[ft];
            if (fFrameSize == FT_INVALID) {
                continue;
            } 
            else {
                // The frame header is OK
                break;
            }
        }
    }

    // Next, read the frame-block into the buffer provided:
    fFrameSize *= num_channels; // because multiple channels make up a frame-block
    if (fFrameSize > 160) {
        fFrameSize = 160;
    }

    data[0] = fLastFrameHeader;
    fFrameSize = fread(&data[1], 1, fFrameSize, file_);
    len = fFrameSize+1;

    return true;
}

