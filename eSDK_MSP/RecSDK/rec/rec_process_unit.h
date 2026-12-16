#ifndef MEDIA_SDK_REC_PROCESS_UNIT_HPP_
#define MEDIA_SDK_REC_PROCESS_UNIT_HPP_

#include "media_framework/analyse/rtp_framerate_analyse_unit.hpp"
#include "rec_context_imp.h"
#include "media_framework/pool/media_frame_pool.hpp"

namespace ubp
{
namespace dc
{
namespace rec
{
    class MsPullMediaFrameUnit
        :public ubp::media::MediaProcessUnit
    {

    public:
        MsPullMediaFrameUnit();
        ~MsPullMediaFrameUnit();

        void SetCurFrame(ubp::media::P_MediaFrameWrapper_T frame);
    private:
        virtual void Action();

        virtual void TimeOut();

        virtual void AfterGettingFrame();
    };

    //class GuessVideoFrameRateUnit
    //    :public ubp::media::H264RtpFramerateAnalyseUnit
    //{
    //public:
    //    explicit GuessVideoFrameRateUnit(RecFileSession& session);
    //private:
    //    virtual void AfterGuessing();
    //    RecFileSession& session_;
    //};


    class DcFileSinkerProcessUnit
        :public ubp::media::MediaProcessUnit
    {
    public:
        explicit DcFileSinkerProcessUnit(RecFileSession& session);
        virtual ~DcFileSinkerProcessUnit();

        void SetVideoFramerate(double val) { video_frame_rate_ = val; }
    protected:
        virtual void Action();

        virtual void TimeOut();

        virtual void OnOver();
    private:
        bool CreateFile();
        bool CloseFile();

        virtual void AfterGettingFrame();

        ubp::media::FileSinker *cur_sinker_;
        RecFileSession& session_;

        int cur_file_id_;
        double video_frame_rate_;

		//[TDTECH-jinglai.li-20150314]{
		std::string fullfilename;
		//[TDTECH-jinglai.li-20150314]}

		ubp::media::MediaFrame vpsMediaFrame;

    };
}
}
}

#endif