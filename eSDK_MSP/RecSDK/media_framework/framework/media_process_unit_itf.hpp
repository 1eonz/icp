#ifndef MEDIA_PROCESS_UNIT_ITF_HPP_
#define MEDIA_PROCESS_UNIT_ITF_HPP_

#include <vector>
#include "boost/shared_ptr.hpp"
#include "media_framework/pool/media_frame_pool.hpp"
#include "media_framework/common/media_macro.hpp"

namespace ubp
{
namespace media
{

class MediaProcessUnit;
typedef boost::shared_ptr<MediaProcessUnit> P_MediaProcessUnit_T;

enum UnitType
{
    HEAD_UNIT,
    BODY_UNIT,
    TAIL_UNIT
};

class SingleHeaderMediaProcessFlow;
class MediaProcessUnit
{
public:
    void RegisterComsumer(P_MediaProcessUnit_T consumer,int stream_id = CONST_DEFAULT_STREAM_ID);
    virtual void Action() =0;               //本处理单元对当前的数据帧做的处理在此实现
    virtual void TimeOut()=0;               //本处理单元需要定时做的处理在此实现
    
    bool Init();                            //初始化
    void Fini();                            //结束动作

    int UnitType() const;
    void UnitType(int type) { unit_type_ = type; }

    bool TimeOutFlag() const { return time_out_flag_; }
    void TimeOutFlag(bool val) { time_out_flag_ = val; }
	virtual bool IsSameTask(const std::string& task_id) const
	{		
		return false;
	}

    virtual bool IsSameCallerCalleeTask() const
    {
        return false;
    }
	virtual void SetTaskID(std::string val) {return;}
	virtual void SetIsLastFilesinkerFlag(bool val) {return;}

    virtual void SetRecCaller(ACE_INT64 val){return;}
    virtual void SetRecCallee(ACE_INT64 val){return;}
        
    virtual ACE_INT64 GetRecCaller(){return 0;}
    virtual ACE_INT64 GetRecCallee(){return 0;}

    virtual void setDefaultSrcFlag( int val ) { return; }
    virtual int getDefaultSrcFlag() { return 0; }
    virtual void SetCurSrc(unsigned int val) { return; }

    virtual void SetIsNeedCreatefileFlag(bool val){return;}
    virtual void SetHasFileFlag(bool val){return;}
    virtual void setStreamInfo(unsigned int s_src, unsigned int d_src, int type = 1) { return; }
protected:
    virtual bool OnInit();                   //子类订制的初始化信息
    virtual void AfterGettingFrame() = 0;    //子类订制的收到数据帧后的处理
    virtual void OnOver();                   //子类订制的退出处理
    MediaProcessUnit();
    virtual ~MediaProcessUnit();

    P_MediaFrameWrapper_T cur_frame_;                   //当前处理的数据帧

    void PushData(P_MediaFrameWrapper_T frame);         //推数据到下游环节，调用consumer_的PullData

    bool is_init_;                            //初始化成功标志
    //std::vector<P_MediaProcessUnit_T> consumers_;  //下游环境
	typedef std::vector<P_MediaProcessUnit_T> MediaProcessUnit_VEC_T;
    std::map<int,MediaProcessUnit_VEC_T> stream_consumers_map_;//下游环境
    MediaProcessUnit* source_;

private:
    void PullData(P_MediaFrameWrapper_T frame);         //从上游环节收数据，然后调用AfterGettingFrame
    
    bool time_out_flag_;                      //定时任务标志
    int unit_type_;                           //节点类型
    //P_MediaProcessUnit_T consumer_;          
};

class SingleHeaderMediaProcessFlow   //单源处理链,每个环节最多一个消费者，最多一个源
{
public:
    SingleHeaderMediaProcessFlow(P_MediaProcessUnit_T head);
    virtual ~SingleHeaderMediaProcessFlow();   

    void PushBackProcessUnit(P_MediaProcessUnit_T unit);   //按照顺序初始化链条
    P_MediaProcessUnit_T Head();
    P_MediaProcessUnit_T Tail();

    void Fini();
private:
    std::vector<P_MediaProcessUnit_T> unit_vec_;
};

class MediaProcessFlow
{
public:
    MediaProcessFlow();
    ~MediaProcessFlow();

    void AddProcessUnit(P_MediaProcessUnit_T unit);
    void RmvProcessUnit(P_MediaProcessUnit_T unit);
	P_MediaProcessUnit_T GetProcessUnit(const std::string &task_id);
    P_MediaProcessUnit_T GetSameProcessUnit(ACE_INT64 caller, ACE_INT64 callee);
    void TimeOut();
    void Action();
    void Fini();
private:
    std::vector<P_MediaProcessUnit_T> unit_vec_;
    std::vector<P_MediaProcessUnit_T> header_vec_;
};

}
}
#endif