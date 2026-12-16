//
// Created by p00451414 on 2019/5/14.
//

#ifndef ESDK_MSP_NORMALSESSION_H
#define ESDK_MSP_NORMALSESSION_H
#pragma once

#include "iSession.hpp"

class NormalListener;

class NormalSession : public iSession<boost::asio::ip::tcp::socket> {
public:
    NormalSession(boost::asio::ip::tcp::socket, long, NormalListener *);

    ~NormalSession();

public:

    void run();
    void close();

private:
    boost::asio::ip::tcp::socket* socket_;

};


#endif //ESDK_MSP_NORMALSESSION_H
