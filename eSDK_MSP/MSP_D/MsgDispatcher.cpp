//
// Created by p00451414 on 2019/6/28.
//

#include "MsgDispatcher.h"
#include "wsService_d.h"

const unsigned int VideoWindowServiceFlag = 3;

MsgDispatcher::MsgDispatcher(long cid) {
    nativeWindowDevice = new NativeWindowDevice(cid);

}

MsgDispatcher::~MsgDispatcher() {

    //TODO 回收资源，卸载钩子以及其他操作
    delete nativeWindowDevice;
    nativeWindowDevice = NULL;
}

bool MsgDispatcher::dispatchMsg(std::string &req, std::string &rsp) {
    LOG_INF << "receive msg: " << req;
    if (req.length() == 0) {
        LOG_INF << "receive empty msg: " << req;
        return false;
    }
    Json::Reader reader;
    Json::Value root, jsonRsp;

    bool parseFlag = false;
    try {
        parseFlag = reader.parse(req, root, false);

        if (parseFlag) {

            if (root.type() == Json::objectValue) {
                unsigned int cmd = (0xFFFFF & (root["cmd"].asUInt() >> 16));
                switch (cmd) {
                    case VideoWindowServiceFlag:{
                        auto flag = nativeWindowDevice->ProcessRecvMsg(root, jsonRsp);
                        rsp = jsonRsp.toStyledString();
                        return flag;
                    }
                    default:
                        return false;
                }
            }
        } 
    }
    catch (...) {
        LOG_ERR << "process msg failed!";
        return false;
    }

    LOG_ERR << "Dispatch msg failed:" << req;
    return false;
}