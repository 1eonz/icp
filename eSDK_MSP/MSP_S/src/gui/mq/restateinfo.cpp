#include "restateinfo.h"

VideoState::VideoState():
    _selected(false),
    _recording(false),
    _mute(false),
    _noVoice(false),
    _ptz(0),
    _onWall(false),
    _isDispatch(false),
    _onScreen(false),
    _resID(0),
    _camId(1),
    _row(-1),
    _col(-1),
    _isRecovering(-1),
    _subType(-1),
    _sharedBy(0)
{

}

void VideoState::resetState()
{
    _selected = false;
    _recording = false;
    _mute = false;
    _noVoice = false;
    _ptz = 0;

    _onWall = false;
    _isDispatch = false;
    _onScreen = false;
    _resID = 0;

    _row = -1;
    _col = -1;
    _isRecovering = -1;
    _subType = -1;
    _sharedBy = 0;
}


void VideoState::attatch(int row, int col)
{
    //绑定后即为上屏,下屏后去绑定
    _onScreen = true;

    _row = row;
    _col = col;
}

void VideoState::detatch()
{
    _onScreen = false;
    _selected = false;

    _row = -1;
    _col = -1;
}
