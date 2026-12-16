/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    http_socket.h
Author:      caohui
Created:     2024/11/20 16:00
Description: HTTP管理类，用于HTTP文件的接收，发送
*********************************************************************/

#ifndef HTTP_SOCKET_H__
#define HTTP_SOCKET_H__

#include <string>
#include "stdio.h"

typedef unsigned char BYTE;


class HttpSocket
{
public:
    HttpSocket(void);

    ~HttpSocket(void);

    static int ProgressFunc (void* bar, double totalToDownload, double nowDownloaded,
                                 double totalToUpload, double nowUploaded);
    int DownloadMspInstallPkgFile(std::string downloadHttpURL, std::string savePath, std::string strFileName, std::string local_ip);
    int CancelDownloadMspInstallPkgFile();
private:
    static size_t AttachFwrite(void *buffer, size_t attach_size, size_t nmemb, void *stream);
    static size_t GetPkgLengthFunc(void *ptr, size_t size, size_t nmemb, void *stream);
    bool IsDiskFull(const std::string &savePath);
};


#endif // HTTP_SOCKET_H__
