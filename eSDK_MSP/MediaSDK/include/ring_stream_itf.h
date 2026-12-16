#ifndef MEDIA_SDK_RING_STREAM_ITF_HPP_
#define MEDIA_SDK_RING_STREAM_ITF_HPP_

#include "media_export.h"
#include <string>

typedef enum
{
    RING_STOP_TYPE_MANUAL,
    RING_STOP_TYPE_REPEAT_TIME,
    RING_STOP_TYPE_TIMEOUT,
    RING_STOP_TYPE_BUTTON
} ringtype_e;

typedef enum
{
    RING_NOFILE=-1,
    RING_INVALID_StrategyTYPE=-2,
    RING_INVALID_REPEAT_TIMES=-3,
    RING_INVALID_DURATION=-4,
    RING_INVALID_DELAY=-5,
    RING_PLAY_FAIL=-6
} ring_errcode_e;

class MEDIA_IMPORT_EXPORT RingStrategy{
public:
    /*
    *功能：创建默认播放策略
    *说明：播放一次文件后停止，等同于CreateRepeatRingStratry(1)
    *输入：无
    *输出：播放策略对象，需要调用者释放；创建失败返回NULL
    */
    static RingStrategy* CreateDefaultRingStrategy(); 

    /*
    *功能：创建超时播放策略
    *说明：在指定的时间内播放声音，如果文件播放时间小于msec，则重新重头播放；达到超时时间，自动关闭
    *输入：int msec为超时时间，单位为毫秒,msec必须大约0
    *输出：播放策略对象，需要调用者释放；创建失败返回NULL
    */
    static RingStrategy* CreateTimeoutRingStrategy(int msec); 

    /*
    *功能：创建重复播放策略
    *说明：达到播放次数后，自动停止播放
    *输入：int repaetTimes为自动播放文件的次数;repaetTimes必须大于0
    *输出：播放策略对象，需要调用者释放；创建失败返回NULL
    */
    static RingStrategy* CreateRepeatRingStrategy(int repaetTimes); 

    /************************************************************
    *功能：创建手动停止策略
    *说明：自动循环播放文件，不自动停止，直到调用ringstop停止
    *输入：无
    *输出：播放策略对象，需要调用者释放；创建失败返回NULL
    *************************************************************/
    static RingStrategy* CreateManuallyStopRingStrategy(); 

    //下列函数上层应用无需关心
    virtual ~RingStrategy();
    int RepeatTimes() const { return repeat_times_; }
    int PlayType() const { return play_type_; }
    int TimeoutMsec() const { return timeout_msec_; }
private:
    RingStrategy(ringtype_e play_type,int repeat_times,int timeout_msec);

    //0:手动停止 1:按照播放次数停止 2:按照超时时间停止
    int play_type_;

    //播放次数，默认为1，-1表示循环播放
    int repeat_times_;

    //超时时间,默认值为0,表示没有超时检查(单位为毫秒)
    int timeout_msec_;
};

class MEDIA_IMPORT_EXPORT RingStreamHelper
{
public:
    /*
    *功能：启动一个播放铃声资源的请求
    *说明：启动一个播放铃声资源的请求
    *输入：const std::string& ringFilePath为铃声文件的路径;
    *      RingStrategy* ringStrategy是铃声播放策略，默认为NULL(此时使用默认播放策略（播发文件一次后自动关闭）)
    *输出：返回播放资源ID，该ID具有唯一性，大于等于0表示启动正确。小于0表示播发失败
    */
    static int ringstart(const char* ringFilePath,RingStrategy* ringStrategy = NULL,const char* speaker_id = NULL);

    /*
    *功能：启动一个播放铃声资源的请求
    *说明：启动一个播放铃声资源的请求
    *输入：const char* ringFilePath为铃声文件的路径;
    *      delay播放完毕后下一次播放的延时>=0，单位ms, =0则忽略
    *      duration播放时间>=0，单位ms， =0则忽略
    *      playcount播放次数>=0，=0则忽略
    *      如果配置多个策略，比如duration=1000，playcoun=2t那么哪个先到就先停止，如果希望一直播放那么duration=0;playcount=0
    *      举例:
    *      一直播放ringstart(file, 0, 0, 0);    或者希望每次播放完后delay 1s后再次播放ringstart(file, 1000, 0, 0);
    *      播放10次，不限时间，delay xms: ringstart(file, x, 0, 10);
    *      播放10秒钟，不限次数，delay xms: ringstart(file, x, 10*1000, 0);
    *      播放10秒钟，10次，delay xms: ringstart(file, x, 10*1000, 10); 无论那个条件先到达就停止，比如10s后才放到4次，那么停止或者放了10次了，但是才7s，那么停止
    *输出：返回播放资源ID，该ID具有唯一性，大于0表示启动正确。小于0表示播发失败
    */
    static int ringstart(const char* ringFilePath, int delay, int duration, int playcount,float ringgain,const char* speaker_id = NULL);

    /*
    *功能：停止播放一个铃声资源
    *说明：停止播放一个铃声资源
    *输入：int ringId为ringstart返回的资源ID
    *输出：无
    */
    static void ringstop(int ringId);

     /*
    *功能：检查MIC是否已经连接
    *说明：检查MIC是否已经连接
    *输入：无
    *输出：true表示已经连接，false表示未连接
    */
    static bool isMicAttached();

	/*
    *功能：设置铃音音量
    *说明：设置铃音音量
    *输入：int ringId为ringstart返回的资源ID
		   float gain为设置的音量
    *输出：无
    */
	static void setRingVolume(float gain, int resID = -1);
};

#endif
