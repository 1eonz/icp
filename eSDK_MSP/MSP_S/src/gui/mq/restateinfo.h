#ifndef RESTATEINFO_H
#define RESTATEINFO_H

#include "boost/shared_ptr.hpp"
//#include "resourceinfo.h"
#include <map>

/* Video播放资源状态记录器*/
class VideoState
{
public:
    VideoState();

    bool _selected;  /* 选中标志 */
    bool _recording;  /* 录像状态 */
    bool _mute;  /* 静音标志 */
    bool _noVoice; /*伴音能力*/
    int _ptz;   //云台控制能力

    bool _onWall; /* 是否上墙 */
    bool _isDispatch; /* 是否被分发给其他用户 */
    bool _onScreen; /* 是否在屏上 */
    int _camId; /* 摄像头 0:前置，1：后置*/
    long long _resID; /* 资源号 */

    int _row;    /*视频网格中的行号*/
    int _col;    /*视频网格中的列号*/

    int _isRecovering; /* 是否正在进行调度台重启后的视频业务的恢复, -1默认，0没有进行恢复，1正在进行恢复*/
    int _subType; /*当前业务类型，default is -1, 0:videomonitor, 1: videodial, 2:videodispatch */
    long long _sharedBy;

    void resetState();

    void attatch(int row,int col);

    void detatch();

private:

};

//引用计数保护
typedef boost::shared_ptr<VideoState> VideoStateRef;
typedef std::map<int, VideoStateRef> VideoStateMap;

#endif // RESTATEINFO_H
