//
// Created by p00451414 on 2019/6/20.
//

#include "iListener.h"
std::atomic_long iListener::total = 0;

iListener::iListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc) {

    acceptor_ = NULL;


    auto const address = boost::asio::ip::make_address(addressStr);

    acceptor_ = new boost::asio::ip::tcp::acceptor(ioc);
    boost::asio::ip::tcp::endpoint endpoint{address, port};
    boost::system::error_code ec;

    // Open the acceptor
    acceptor_->open(endpoint.protocol(), ec);
    if (ec) {
        LOG_ERR << "acceptor open failed, ec = " << ec << ", msg = " << ec.message();
        return;

    }

    // Allow address reuse
    acceptor_->set_option(boost::asio::socket_base::reuse_address(true), ec);
    if (ec) {
        LOG_ERR << "acceptor set option failed, ec = " << ec << ", msg = " << ec.message();
        return;
    }

    // Bind to the server address
    acceptor_->bind(endpoint, ec);
    if (ec) {
        LOG_ERR << "acceptor bind failed, ec = " << ec << ", msg = " << ec.message();
        return;
    }

    // Start listening for connections
    acceptor_->listen(boost::asio::socket_base::max_listen_connections, ec);
    if (ec) {
        LOG_ERR << "acceptor listen failed, ec = " << ec << ", msg = " << ec.message();
        return;
    }

}

iListener::~iListener() {
    delete acceptor_;
    acceptor_ = NULL;
}

void iListener::run() {
    if (!acceptor_->is_open()) {
        return;
    }
    do_accept();

}