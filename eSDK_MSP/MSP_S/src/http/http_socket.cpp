/********************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    http_socket.cpp
Author:      caohui
Created:     2024/11/20 16:00
Description: HTTP管理类，用于HTTP文件的接收，发送
*********************************************************************/
#include <io.h>
#include <stdio.h>
#include <stdlib.h>
#include <iostream>
#include <direct.h>
#include "http_socket.h"
#include "curl/curl.h"
#include "logsrv.h"
#include "msp_common_def.h"
#include "WsManager.h"
#include "json.h"

#define CIPHER_LIST "AES256-SHA:ECDH-ECDSA-AES128-SHA:ECDH-ECDSA-AES256-SHA:ECDH-RSA-AES128-SHA:ECDH-RSA-AES256-SHA:ECDHE-ECDSA-AES128-SHA:ECDHE-ECDSA-AES256-SHA:ECDHE-RSA-AES128-SHA:ECDHE-RSA-AES256-SHA:DHE-RSA-AES128-SHA:DHE-RSA-AES256-SHA:DHE-DSS-AES128-SHA:DHE-DSS-AES256-SHA"
#define LOGIN_RESPONSE_SIZE 2048
#define LOGOUT_RESPONSE_SIZE 128
#define REFRESHTOKEN_RESPONSE_SIZE 128
#define VDM_RESPONSE_SIZE 2048
#define PUSHSERVERTOKEN_RESPONSE_SIZE 128
#define CHANGEPWD_RESPONSE_SIZE 1024
#define UDCVERSION_RESPONSE_SIZE 1024
#define QUERYAPPLIST_RESPONSE_SIZE 2048
#define UPLOAD_RESPONSE_SIZE 1024

static int write_down_number = 0;
static const int GAP_PERCENT = 1; //每个1%上报一次
static bool is_cancel =false;
static bool is_disk_full = false;
const int FILE_UPLOAD_RESPONSE_SIZE = 2048;      //文件上传服务器放response最大值
const int ATTACH_UPLOAD_EXCEPT = 600;
class HttpFile {
public:
  const char *filename;
  FILE *stream;
};

struct Http_Stream {
    char *filename;
    FILE *stream;
};

struct Header_Info {
    CURL *inner;
    std::string attachName;
    Http_Stream *inHS;

    Header_Info(CURL *curl, Http_Stream *hs) : inner(curl), inHS(hs) { }
};

struct progress_func_first_param
{
    const char *url;
    const char *savepath;
    int next_percent;
};

static std::string Util_number2String(int val)
{
	char ret[20];
	itoa(val, ret, 10);
	return std::string(ret);
}

static std::string Util_number2String(unsigned long val)
{
	char ret[20];
	ltoa(val, ret, 10);
	return std::string(ret);
}

static std::string Util_number2String(unsigned int val)
{
	std::stringstream strStream;
	strStream << val;
	return strStream.str();
}

static std::string Util_number2String(long long val)
{
	std::stringstream strStream;
	strStream << val;
	return strStream.str();
}

static void Util_createDir(std::string path)
{
	std::string tempPath = "";
	char ch = 0;
	for (int i = 0; i < path.size(); i++)
	{
		ch = path[i];
		tempPath += path[i];
		if (ch == '/' || ch == '\\')
		{
			if (_access(tempPath.c_str(), 0) != 0)
			{
				int ret = _mkdir(tempPath.c_str());
				if (ret != 0)
				{
					return;
				}
			}
		}
	}
}

HttpSocket::HttpSocket(void)
{
}

HttpSocket::~HttpSocket(void)
{
}

size_t HttpSocket::AttachFwrite(void *buffer, size_t attach_size, size_t nmemb, void *stream)
{
    HttpFile *attach_out=(class HttpFile *)stream;
    if (NULL==attach_out) {
        return -1;
    }

    if (!attach_out->stream) {
        /* open file for writing */
        attach_out->stream=fopen(attach_out->filename, "wb");
        if (!attach_out->stream) {
            return -1; /* failure, can't open file to write */
        }
    }

    size_t size = fwrite(buffer, attach_size, nmemb, attach_out->stream);
    if (nmemb != size) {
        write_down_number = MSP_ERR;
    }

    return size;
}

int HttpSocket::DownloadMspInstallPkgFile(std::string downloadHttpURL, std::string savePath, std::string strFileName, std::string local_ip)
{
    MSP_LOG_INFO << "DownloadMspInstallPkgFile savePath is:" << savePath;
    CURL *curl;
    CURLcode res;
    Http_Stream httpfile;
    long http_code = -999;
    double downloadSize = 0;
    double total_size = 0;
    is_cancel = false;
    write_down_number = 0;
    int downloadfile_timeout = 1200;//120s

    struct curl_slist *headerlist=NULL;
    char out[MAX_PATH_LENGTH]={0};
    const char *file = savePath.c_str();

    progress_func_first_param first_param;
    first_param.url = downloadHttpURL.c_str();
    first_param.savepath = savePath.c_str();
    first_param.next_percent = 0;

    //需要转换成本地字符集，防止出现下载到中文路径下出错问题。
    //code_convert(file,strlen(file),out,MAX_PATH_LENGTH);
	snprintf(out, sizeof(out), "%s\\%s", savePath.c_str(), strFileName.c_str());

    httpfile.filename = out;
    httpfile.stream = NULL;

	FILE* fp = nullptr;
	MSP_LOG_INFO << "DownloadMspInstallPkgFile open filename: " << std::string(httpfile.filename);
	//创建文件
	fp = fopen(httpfile.filename, "w+");
	if (fp == nullptr)
	{
		// 创建创建文件夹
		Util_createDir(httpfile.filename);
		fp = fopen(httpfile.filename, "w+");
		if (fp == nullptr) {
			MSP_LOG_ERROR << "DownloadMcdataHttpFile open file fail";
			return MSP_ERR;
		}
	}
	fclose(fp);

    curl_global_init(CURL_GLOBAL_DEFAULT);
    curl = curl_easy_init();
    if (curl) {
        Header_Info tmp(curl, &httpfile);

        std::string new_URLName=downloadHttpURL;
        curl_easy_setopt(curl, CURLOPT_URL,
                         new_URLName.c_str());

        /* Define our callback to get called when there's data to be written */
        curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, AttachFwrite);
        /* Set a pointer to our struct to pass to the callback */
        curl_easy_setopt(curl, CURLOPT_WRITEDATA, &httpfile);

        /* Switch on full protocol/debug output */
        curl_easy_setopt(curl, CURLOPT_VERBOSE, 1L);

        curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 0L);
        curl_easy_setopt(curl, CURLOPT_SSL_VERIFYHOST, 0L);
        curl_easy_setopt(curl, CURLOPT_SSLVERSION, CURL_SSLVERSION_TLSv1);
        curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headerlist);

        /*get response from server and this will be called-back*/
        curl_easy_setopt(curl, CURLOPT_HEADERFUNCTION, GetPkgLengthFunc);
        curl_easy_setopt(curl, CURLOPT_HEADERDATA, &tmp);

        curl_easy_setopt(curl, CURLOPT_HTTPAUTH, CURLAUTH_ANY);
        //curl_easy_setopt(curl, CURLOPT_USERPWD, "username:password");
        curl_easy_setopt (curl, CURLOPT_NOPROGRESS, 0); //设置进度回调功能
        curl_easy_setopt (curl, CURLOPT_PROGRESSFUNCTION, ProgressFunc); //设置进度回调函数
        curl_easy_setopt (curl, CURLOPT_PROGRESSDATA, /*new_URLName.c_str()*/&first_param); //设置进度回调函数的第一个参数

        curl_easy_setopt(curl,  CURLOPT_INTERFACE, local_ip.c_str());
        curl_easy_setopt(curl, CURLOPT_TIMEOUT, downloadfile_timeout);

        res = curl_easy_perform(curl);
        res = curl_easy_getinfo (curl, CURLINFO_SIZE_DOWNLOAD, &downloadSize);

        res = curl_easy_getinfo (curl, CURLINFO_CONTENT_LENGTH_DOWNLOAD, &total_size);
        MSP_LOG_DEBUG <<  "totalSize =" << total_size << ",downloadSize=" << downloadSize;
        MSP_LOG_DEBUG << "totalSize is:" << total_size/1024.0 << "kb" << ", downloadSize is:" << downloadSize/1024.0 << "kb";
        curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &http_code);
        curl_easy_cleanup(curl);

        if (CURLE_OK != res) {
            /* we failed */
            MSP_LOG_ERROR << "curl told us error code: " << res;
			return (int)res;
        }
    }

    if (httpfile.stream) {
        fclose(httpfile.stream); /* close the local file */
    }

    curl_global_cleanup();

    MSP_LOG_INFO << "download file responseCode:" << http_code << ", downloadSize=" << 
                 downloadSize/1024.0 << ",totalSize=" << total_size/1024.0;
	if (http_code != 200) {
		return http_code == 0 ? 400 : http_code;
	}
    //fix DTS2016063009645,DTS2016063009717
    MSP_LOG_DEBUG << "end downloadSize=" << downloadSize << ",end total_size=" << total_size;
    if (write_down_number == MSP_ERR || ( downloadSize != total_size )) {
        MSP_LOG_WARNING << "file write down failed, empty size.Change http code with 417!";
        http_code = 417;// Expectation Failed
		return http_code;
    }

    if (IsDiskFull(savePath)) {
        http_code = 418;//磁盘空间满
		return http_code;
    }

    return MSP_OK;
}

int HttpSocket::CancelDownloadMspInstallPkgFile()
{
    is_cancel = true;
    return MSP_OK;
}

//返回非0代表此次下载结束
int HttpSocket::ProgressFunc(void* bar, double totalToDownload, double nowDownloaded, double totalToUpload, double nowUploaded)
{
    int tkb = (int)(totalToDownload / 1024.0);
    int dkb = (int)(nowDownloaded / 1024.0);
    std::string tsize = Util_number2String(tkb);
    std::string dsize = Util_number2String(dkb);

    progress_func_first_param *first_para = (progress_func_first_param *)bar;
    if (tkb < 0 || first_para == NULL) {
        //最开始下载的时大小可能为0
        return -1;
    }

    //判断当前下载的url是否在要取消的范围内
    if (is_cancel) {
        MSP_LOG_INFO << "cancel this url=" << first_para->url;
        return -1;
    }

    double percent = ((dkb * 1.00) / tkb) * 100;
	MSP_LOG_DEBUG << "[" << __FUNCTION__ << "] percent =" << percent;

    if (percent >= first_para->next_percent) {
        first_para->next_percent = (int)percent + GAP_PERCENT;
		Json::Value para;
		Json::Value jsonResult;
		para["downloadsize"] = dsize;
		para["totalsize"] = tsize;
		para["url"] = first_para->url;
		para["savepath"] = first_para->savepath;
		jsonResult["param"] = para;
		jsonResult["reqId"] = 0;
		jsonResult["result"] = 0;
		if (dsize == tsize) {
			jsonResult["rsp"] = 258051;
		} else {
			jsonResult["rsp"] = 258050;
		}
		jsonResult["description"] = "OnDownloadProgressEvent";
		MSP_LOG_INFO << "[" << __FUNCTION__ << "] jsonResult =" << jsonResult.toStyledString();
		WsManager::getInstance()->sendAll(jsonResult.toStyledString());
    }

    return 0;
}

/* parse headers*/
size_t HttpSocket::GetPkgLengthFunc(void* buffer, size_t size, size_t nmemb, void *stream)
{
    static const std::string headerField("Content-Disposition");
    static const std::string markStr("attachment; filename=\"");

    size_t totalSize = size * nmemb;
    long httpCode = 0;

    Header_Info *hi = (Header_Info *)stream;
    CURL* handle = hi->inner;

    curl_easy_getinfo(handle, CURLINFO_RESPONSE_CODE, &httpCode);
    MSP_LOG_DEBUG << "GetPkgContentLengthFunc::HttpCode: " << httpCode;

    if (401 == httpCode) {
		std::string tempuserpwd = "";// GetUserPwd(); //aaron_modify
        curl_easy_setopt(handle, CURLOPT_USERPWD, tempuserpwd.c_str());
        tempuserpwd.clear();
        curl_easy_setopt(handle, CURLOPT_HTTPAUTH, CURLAUTH_DIGEST);
    }

    std::string content((char*) buffer, size * nmemb);
    if (content.find(headerField) != std::string::npos) {
        std::size_t bpos = content.find(markStr);
        bpos += markStr.size();
        std::size_t epos = content.rfind('"');

        hi->attachName = content.substr(bpos, epos - bpos);
        MSP_LOG_INFO << "file name from MRS side: " << hi->attachName;
        char *tmpfn = hi->inHS->filename;
        int i;
        for (i = 0; tmpfn[i] != '\0'; i++) {
            ;
        }

        tmpfn[i-1] = hi->attachName.at(hi->attachName.size() - 1);
        tmpfn[i-2] = hi->attachName.at(hi->attachName.size() - 2);
        tmpfn[i-3] = hi->attachName.at(hi->attachName.size() - 3);

        MSP_LOG_INFO << "file name specified by client: " << tmpfn;
    }

    return totalSize;
}

bool HttpSocket::IsDiskFull(const std::string &savePath)
{
    if (savePath.empty()) {
        return false;
    }

    //判断磁盘大小小于300M，就返回下载失败
    char disk = savePath.at(0);
    char DiskDir[4] = {disk, ':', '\\', '\0'};

    MSP_LOG_INFO << "--download-mrsfile-disk savePath: " << savePath;

    unsigned __int64 i64FreeBytesToCaller;
    unsigned __int64 i64TotalBytes;
    unsigned __int64 i64FreeBytes;

    bool bResult = GetDiskFreeSpaceEx ((LPCSTR)DiskDir, (PULARGE_INTEGER)&i64FreeBytesToCaller,
                                       (PULARGE_INTEGER)&i64TotalBytes, (PULARGE_INTEGER)&i64FreeBytes);
    if (!bResult) {
        MSP_LOG_ERROR << "Failed to get disk space infomation,fail code-- " << GetLastError();
    }

    if (300>((float)i64FreeBytesToCaller/1024/1024)) {
        MSP_LOG_INFO << "--download-mrsfile-disk totalspace:" << (float)i64TotalBytes/1024/1024 << " MB";//磁盘总容量
        MSP_LOG_INFO << "--download-mrsfile--disk freespace:" << (float)i64FreeBytesToCaller/1024/1024 << " MB";//磁盘剩余空间
        MSP_LOG_INFO << "--download-mrsfile---download disk is full--";
        return true;
    }

    return false;
}
