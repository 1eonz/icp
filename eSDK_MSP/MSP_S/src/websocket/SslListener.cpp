//
// Created by p00451414 on 2019/5/14.
//

#include "SslListener.h"
#include "SslSession.h"
#include "WsManager.h"
#include <thread>

/**
 * @ClassName SslListener
 * @Description //TODO
 * @Author p00451414
 * @Date 2019/5/14 17:26
 * @Version 1.0
**/


SslListener::SslListener(const std::string &addressStr, unsigned short port, boost::asio::io_context &ioc)
    : iListener(addressStr, port, ioc), m_iPort(port){
    ctx_ = new boost::asio::ssl::context(boost::asio::ssl::context::sslv23);
    load_server_certificate();
    MSP_LOG_INFO << "SslListener build succeed, port:" << port;
}

SslListener::~SslListener() {
    delete ctx_;
    ctx_ = NULL;
}

void SslListener::close_Listener()
{
    MSP_LOG_ENTER;
    acceptor_->close();
    MSP_LOG_EXIT;
}

void SslListener::do_accept() {
    MSP_LOG_INFO << "SslListener do_accept()";
    auto sp = shared_from_this();
    acceptor_->async_accept([&, sp](const boost::system::error_code &ec, boost::asio::ip::tcp::socket peer) {
        if (ec) {
            MSP_LOG_ERROR << "acceptor async accept failed, ec = " << ec << ", msg = " << ec.message();
            // Keep the listener alive after a temporary accept failure, but stop when
            // the acceptor has been closed on purpose.
            if (acceptor_ != nullptr && acceptor_->is_open()) {
                do_accept();
            }
            return;
        }

        long totalTemp = 0;
        int iType = getType();
        try {
            std::shared_ptr<SslSession> session = nullptr;
            if (LISTENER_TYPE_BUSINESS == iType) {
                if (total != 0) {
                    std::string msg = "this session has been downgraded";
                    WsManager::getInstance()->send(total, msg);
                }
                totalTemp = total.operator++();
                // 100MB socket buffers per session are a large nonpaged-pool risk in a
                // 32-bit process with 16 concurrent wssflow sessions. 20MB is enough for
                // the 85KB-per-frame video stream and avoids silent pool exhaustion.
                boost::asio::socket_base::send_buffer_size sendBufSize(1024 * 1024 * 20);
                boost::asio::socket_base::receive_buffer_size receiveBufSize(1024 * 1024 * 20);
                boost::system::error_code optionEc;
                peer.set_option(sendBufSize, optionEc);
                peer.set_option(receiveBufSize, optionEc);
                session = std::make_shared<SslSession>(std::move(peer), *ctx_, totalTemp, this);
            }
            else if (LISTENER_TYPE_YUVSTREAM == iType)
            {
                totalTemp = m_cid + 10;
                // Keep the wssflow socket buffer modest, see comment above.
                boost::asio::socket_base::send_buffer_size sendBufSize(1024 * 1024 * 20);
                boost::system::error_code optionEc;
                peer.set_option(sendBufSize, optionEc);
                session = std::make_shared<SslSession>(std::move(peer), *ctx_, totalTemp, this);
            }

            if (nullptr == session) {
                MSP_LOG_ERROR << "SslListener unsupported listener type, port=" << m_iPort << ", type=" << iType;
            } else {
                session->run();
                MSP_LOG_INFO << "SslListener do_accept get new socket, totalID=" << totalTemp << ", port=" << m_iPort << ", m_cid=" << m_cid <<", type=" << iType;
                if (m_iPort == 17803) {
                    WsManager::getInstance()->AddSslSession(m_iPort, session);
                } else {
                    if (LISTENER_TYPE_BUSINESS == iType) {
                        WsManager::getInstance()->AddSslSession(totalTemp, session);
                    }
                    else if (LISTENER_TYPE_YUVSTREAM == iType)
                    {
                        WsManager::getInstance()->AddSslYuvSession(m_cid, session);
                    }
                }
            }
        } catch (const std::exception &e) {
            // Session construction may throw boost::system::system_error (for example
            // when the OS timer/thread resources of the strand cannot be created).
            // Swallow it so that a single failed connection never kills the process.
            MSP_LOG_ERROR << "SslListener create session failed, port=" << m_iPort
                          << ", type=" << iType << ", msg=" << e.what();
        } catch (...) {
            MSP_LOG_ERROR << "SslListener create session failed with unknown exception, port=" << m_iPort;
        }
        do_accept();
    });
}

void SslListener::load_server_certificate() {
    std::string certFile = "./cert/server.pem";

    std::string keyFile = "./cert/server.key";


    boost::system::error_code ec;


    ctx_->set_password_callback(
            [](std::size_t,
               boost::asio::ssl::context_base::password_purpose) {
                return "test";
            });

    ctx_->set_options(
            boost::asio::ssl::context::default_workarounds |
                    boost::asio::ssl::context::no_sslv2 |
                    boost::asio::ssl::context::single_dh_use);

    // Icpd.Jssdk.BugFix.V1203.06: 加密套件优化。
    // 1) 仅保留 AES-CBC + SHA(1/256/384) 套件，配合已启用 AES-NI 的 OpenSSL 使用；
    // 2) 移除 RC4/3DES/DES/EXPORT 等弱套件以及非 AES 套件；
    // 3) 优先 ECDHE 套件以保持前向安全。
    const char *cipherList =
            "ECDHE-RSA-AES128-SHA256:ECDHE-RSA-AES256-SHA384:"
            "ECDHE-RSA-AES128-SHA:ECDHE-RSA-AES256-SHA:"
            "AES128-SHA256:AES256-SHA256:"
            "AES128-SHA:AES256-SHA";
    if (1 != SSL_CTX_set_cipher_list(ctx_->native_handle(), cipherList)) {
        MSP_LOG_ERROR << "SSL_CTX_set_cipher_list failed, cipherList = " << cipherList;
    } else {
        MSP_LOG_INFO << "SSL cipher list applied: " << cipherList;
    }

    ctx_->use_certificate_chain_file(certFile, ec);
    if (ec) {
        MSP_LOG_ERROR << "use_certificate_chain_file failed, ec = " << ec << ", msg = " << ec.message();

    }


    boost::system::error_code ec1;
    ctx_->use_rsa_private_key_file(keyFile, boost::asio::ssl::context::pem, ec1);
    if (ec1) {
        MSP_LOG_ERROR << "use_private_key_file failed, ec = " << ec1 << ", msg = " << ec1.message();
        return;
    }
}

