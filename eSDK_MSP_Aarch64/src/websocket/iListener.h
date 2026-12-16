//
// Created by p00451414 on 2019/5/14.
//

#ifndef ESDK_MSP_ILISTENER_H
#define ESDK_MSP_ILISTENER_H
#pragma once

#include "websocketStdafx.h"
#include "logsrv.h"
#include <atomic>
#include "MspSStdafx.h"

#define LISTENER_TYPE_BUSINESS 0
#define LISTENER_TYPE_YUVSTREAM 1

class NormalSession;
class SslSession;

class iListener : public std::enable_shared_from_this<iListener> {
public:

	iListener(const std::string&, unsigned short, boost::asio::io_context&);
	~iListener();
	virtual void close_Listener() = 0;

public:
    void run();

    bool updateSingleId(long, bool);

    bool resetSingleId(long);

	bool checkSingleId(long);

	void setCid(int val);
	bool  isSuccess();
	void  setType(int iType);
    int   getType();
protected:

    virtual void do_accept() = 0;


protected:
    boost::asio::ip::tcp::acceptor *acceptor_ = nullptr;
    std::atomic_long  total{0};
	long singleId;
	int m_type;       //0:业务socket 1:yuv视频流传送socket
	int m_cid;       //业务id
};


#endif //ESDK_MSP_ILISTENER_H
