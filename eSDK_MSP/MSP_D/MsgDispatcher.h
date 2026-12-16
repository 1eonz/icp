//
// Created by p00451414 on 2019/6/28.
//

#ifndef ESDK_MSP_MSGDISPATCHER_H
#define ESDK_MSP_MSGDISPATCHER_H
#pragma once

#include "string"
#include "NativeWindowDevice.h"

class MsgDispatcher {
public:
    MsgDispatcher(long);

    ~MsgDispatcher(void);
    bool dispatchMsg(std::string&, std::string &);

private:

    NativeWindowDevice *nativeWindowDevice;
};


#endif //ESDK_MSP_MSGDISPATCHER_H
