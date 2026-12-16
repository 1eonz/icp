//
// Created by p00451414 on 2019/6/20.
//

#ifndef ESDK_MSP_NORMALSESSION_H
#define ESDK_MSP_NORMALSESSION_H
#pragma once


#include "iSession.hpp"

class NormalListener;

class NormalSession : public iSession<boost::asio::ip::tcp::socket> {
public:
    NormalSession(boost::asio::ip::tcp::socket, long);
    void sendOnceMsgtoMsp2(std::string str);

    ~NormalSession();
public:
    void run();
    void closeMsps();
    void close();

protected:
    void connectToMSP();
};

#endif //ESDK_MSP_NORMALSESSION_H
