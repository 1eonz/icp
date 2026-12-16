/********************************************************************
filename		: 	AppContext.h
author			:	caohui
created		    :	2021/09/21
description		:	AppContext
copyright		:	Copyright (C) 2020-2022
history			:	2020/12/31 初始版本
*********************************************************************/
#include "logsrv.h"
#include "AppContext.h"
#include "msp_service_media.h"
#include <boost/thread/locks.hpp>
#include "StringUtil.h"
#include "media_util.h"
#include "mediasdk/include/lpconfig.h"

LPCTSTR szAppName = "MSP_S";
LPCTSTR szWndName = "MSP_S";
std::string MSP_S_TAG_NAME = "MSP_S";
const std::string configIniFileName = ".//MSP_Config.ini";
extern bool g_wssflow_ssl_enable;
extern bool g_follow_enable;
extern bool g_switch_enable;
extern std::string localIP;
static int VOL_GAIN_SCOPE = MAX_VOL_GAIN_DB - MIN_VOL_GAIN_DB;

std::map<int, VideoWindowInfo> m_Hwnd2WindowInfoMap;// windowHandle windowInfo
std::mutex m_Hwnd2WindowInfoMapLock;

void LRTrims(char* ptr)
{
	char* p, * q;
	if (ptr == NULL)
		return;
	for (p = ptr; ; ++p) {
		if ((*p != ' ') && (*p != '\t')) {
			break;
		}
	}
	if (*p == '\0')
	{
		*ptr = 0;
		return;
	}
	for (q = ptr; *p!='\0'; ++p, ++q)
	{
		*q = *p;
	}
	*q = 0;
	for (q--; (*q == ' ') || (*q == '\t'); --q) {
		*q = '\0';
	}
}

AppContext::AppContext()
{
	m_WorkMode = Work_other_mode;
	language = 0;
}

AppContext::~AppContext()
{
}

bool AppContext::CheckIsRunning()//aaron_modify
{
	//HANDLE m_hMutex = CreateMutex(nullptr, TRUE, "MSP_S.exe");// 输出文件名
	//ELTE_ULONG dwRet = GetLastError();

	//if (m_hMutex)
	//{
	//	if (ERROR_ALREADY_EXISTS == dwRet)
	//	{
	//		MessageBox(nullptr, "Application is already running", szAppName, MB_ICONERROR);
	//		// 防止泄露
	//		CloseHandle(m_hMutex);
	//		return true;
	//	}
	//}
	return false;
}

// int AppContext::GetDiskFreeSpaces(std::string strDir)
// {
// 	BOOL fResult;
// 	int iFreeSpaceMB = 0;//
// 	INT64 i64FreeBytesToCaller;
// 	INT64 i64TotalBytes;
// 	INT64 i64FreeBytes;
// 	fResult = GetDiskFreeSpaceEx(strDir.c_str(), (PULARGE_INTEGER)&i64FreeBytesToCaller, (PULARGE_INTEGER)&i64TotalBytes, (PULARGE_INTEGER)&i64FreeBytes);
// 	if (fResult)//通过返回的BOOL数据判断驱动器是否在工作状态
// 	{
// 		iFreeSpaceMB = (int)(i64FreeBytesToCaller / 1024 / 1024);
// 		MSP_LOG_INFO << "[GetDiskFreeSpaces] FreeBytesToCaller:" << iFreeSpaceMB << ", TotalBytes:" << i64TotalBytes / 1024 / 1024 << ", FreeBytes:" << i64FreeBytes / 1024 / 1024;
// 	}
// 	else
// 	{
// 		iFreeSpaceMB = 10000;
// 	}
// 	return iFreeSpaceMB;
// }

BOOST_LOG_INLINE_GLOBAL_LOGGER_INIT(MediaSDKLog, LogType)
{
	return LogType(keywords::channel = "mediaSDK");
}

void MediaLogOut(int level, char *msg)
{
	severity_level lev = (severity_level)level;
	string strLevel = "info";
	switch(level){
		case MEDIA_SDK_DEBUG:
			strLevel = "debug";
		break;
		case MEDIA_SDK_INFO:
			strLevel = "info";
		break;
		case MEDIA_SDK_WARN:
			strLevel = "warn";
		break;
		case MEDIA_SDK_ERROR:
			strLevel = "error";
		break;
		case MEDIA_SDK_FATAL:
			strLevel = "fatal";
		break;
		default:
		break;
	}
	BOOST_LOG_SEV(MediaSDKLog::get(), lev) << "[" << strLevel << "]: " << msg;
}

void AppContext::Init()
{
	MSP_LOG_ENTER;
	MediaInit();
	LoadConfig();
	InitHostsConfig();
	MSP_LOG_INFO << "InitHostsConfig finish";
	MSP_LOG_EXIT;
}

void AppContext::MediaInit()
{
	AddLogModule("mediaSDK", "./log");
	mediasdk_init(MediaLogOut); 
	//int ret = SDL_Init(SDL_INIT_VIDEO);
	//MSP_LOG_INFO << "SDL_VideoInit return: " << ret;
	//SDL_LogSetAllPriority(SDL_LOG_PRIORITY_ERROR);
	//MSP_LOG_INFO << "MediaInit finish";
}

void AppContext::GetCurrBrowerWindowHwnd(int browerType)
{
	//videoWindowMgr->UpdateParentHwnd(browerType);
}

std::string AppContext::GetMdcIP()
{
	string mdcip = "0.0.0.0";
	FILE* fnew;
	char buffer[1024], ipBuf[128] = {0};
	std::string hostFileName = "/etc/hosts";
	//读取源文件到临时文件
	if (NULL == (fnew = fopen(hostFileName.c_str(), "r")))
	{
		MSP_LOG_ERROR << "[GetMdcIP] create file:" << hostFileName.c_str() << " failed.";
		return mdcip;
	}
	while (NULL != fgets(buffer, sizeof(buffer), fnew))
	{
		char* pEnd = strstr(buffer, "sdkserver.cloudicp.huawei.com");
		if (NULL != pEnd) {
			memset(ipBuf, 0, sizeof(ipBuf));
			memcpy(ipBuf, buffer, pEnd-buffer);
			LRTrims(ipBuf);
			mdcip.assign(ipBuf);
			break;
		}
	}
	fclose(fnew);
	return mdcip;
}

int AppContext::ModifyMdcIP(const char* ip)
{
	int result = 0;
	char buffer[1024] = { 0 };
	bool sdkserverFlag = false;
	bool localhostFlag = false;
	std::string hostFileName = "/etc/hosts";
	std::string hostFileNamebak = "./hosts.td.bak";
	std::string hostFileNameTemp = "./hosts.temp";
	std::string strSdkServer = "", strfix = " sdkserver.cloudicp.huawei.com\n";
	std::string strLocalHost = "127.0.0.1 localhost.cloudicp.huawei.com\n";

	FILE* fnew, * fbak, * ftemp;
	strSdkServer = std::string(ip).append(strfix);
	try {
		//读取源文件到临时文件
		if (NULL == (ftemp = fopen(hostFileNameTemp.c_str(), "w")))
		{
			MSP_LOG_ERROR << "create file:" << hostFileNameTemp.c_str() << " failed.";
			return result;
		}
		if (NULL == (fnew = fopen(hostFileName.c_str(), "r")))
		{
			MSP_LOG_ERROR << "open file:" << hostFileName.c_str() << " failed.";
			return result;
		}
		while (NULL != fgets(buffer, sizeof(buffer), fnew))
		{
			fwrite(buffer, sizeof(char), strlen(buffer), ftemp);
		}
		fclose(fnew);
		fclose(ftemp);
		//将改动部分更新到源文件中
		if (NULL == (fnew = fopen(hostFileName.c_str(), "w")))
		{
			MSP_LOG_ERROR << "create file:" << hostFileName.c_str() << " failed.";
			return result;
		}
		if (NULL == (ftemp = fopen(hostFileNameTemp.c_str(), "r")))
		{
			MSP_LOG_ERROR << "open file:" << hostFileNameTemp.c_str() << " failed.";
			return result;
		}
		while (NULL != fgets(buffer, sizeof(buffer), ftemp))
		{
			if (NULL != strstr(buffer, "localhost.cloudicp.huawei.com")) {//
				localhostFlag = true;
				fwrite(strLocalHost.c_str(), sizeof(char), strLocalHost.length(), fnew);
				continue;
			}
			if (NULL != strstr(buffer, "sdkserver.cloudicp.huawei.com")) {//
				sdkserverFlag = true;
				fwrite(strSdkServer.c_str(), sizeof(char), strSdkServer.length(), fnew);
				continue;
			}
			fwrite(buffer, sizeof(char), strlen(buffer), fnew);
		}
		if (false == localhostFlag) {
			fwrite(strLocalHost.c_str(), sizeof(char), strLocalHost.length(), fnew);
		}
		if (false == sdkserverFlag) {
			fwrite(strSdkServer.c_str(), sizeof(char), strSdkServer.length(), fnew);
		}
		fclose(fnew);
		fclose(ftemp);
		result = 1;
	}
	catch (exception e) {
		MSP_LOG_ERROR << "InitHostsConfig get exception, error=" << e.what();
	}

	return result;
}

void AppContext::InitHostsConfig()
{
	FILE file = { 0 };
	char buffer[1024] = { 0 };
	bool sdkserverFlag = false;
	bool localhostFlag = false;
	std::string hostFileName = "/etc/hosts";
	std::string hostFileNamebak = "./hosts.td.bak";
	std::string hostFileNameTemp = "./hosts.temp";
	std::string strSdkServer = "127.0.0.1 sdkserver.cloudicp.huawei.com\n";
	std::string strLocalHost = "127.0.0.1 localhost.cloudicp.huawei.com\n";

	FILE *fnew = NULL, *fbak = NULL, *ftemp = NULL;
	try {
		if (NULL == fopen(hostFileNamebak.c_str(), "r")) {//不存在备份文件,先备份
			if (NULL == (fbak = fopen(hostFileNamebak.c_str(), "w")))
			{
				MSP_LOG_ERROR << "create file:" << hostFileNamebak.c_str() << " failed.";
				return;
			}
			if (NULL == (fnew = fopen(hostFileName.c_str(), "r")))
			{
				MSP_LOG_ERROR << "open file:" << hostFileName.c_str() << " failed.";
				return;
			}
			while (NULL != fgets(buffer, sizeof(buffer), fnew))
			{
				fwrite(buffer, sizeof(char), strlen(buffer), fbak);
			}
			fclose(fnew);
			fclose(fbak);
		}
		//读取源文件到临时文件
		if (NULL == (ftemp = fopen(hostFileNameTemp.c_str(), "w")))
		{
			MSP_LOG_ERROR << "create file:" << hostFileNameTemp.c_str() << " failed.";
			return;
		}
		if (NULL == (fnew = fopen(hostFileName.c_str(), "r")))
		{
			MSP_LOG_ERROR << "open file:" << hostFileName.c_str() << " failed.";
			return;
		}
		while (NULL != fgets(buffer, sizeof(buffer), fnew))
		{
			if (NULL != strstr(buffer, "localhost.cloudicp.huawei.com")) {//
				localhostFlag = true;
			}
			if (NULL != strstr(buffer, "sdkserver.cloudicp.huawei.com")) {//
				sdkserverFlag = true;
			}
			fwrite(buffer, sizeof(char), strlen(buffer), ftemp);
		}
		fwrite("\n", sizeof(char), strlen("\n"), ftemp);
		fclose(fnew);
		fclose(ftemp);
		if ((true == localhostFlag) && (true == sdkserverFlag)) {
			return;
		}
		//将改动部分更新到源文件中
		if (NULL == (fnew = fopen(hostFileName.c_str(), "w")))
		{
			MSP_LOG_ERROR << "create file:" << hostFileName.c_str() << " failed.";
			return;
		}
		if (NULL == (ftemp = fopen(hostFileNameTemp.c_str(), "r")))
		{
			MSP_LOG_ERROR << "open file:" << hostFileNameTemp.c_str() << " failed.";
			return;
		}
		while (NULL != fgets(buffer, sizeof(buffer), ftemp))
		{
			if (NULL != strstr(buffer, "localhost.cloudicp.huawei.com")) {//
				localhostFlag = true;
			}
			if (NULL != strstr(buffer, "sdkserver.cloudicp.huawei.com")) {//
				sdkserverFlag = true;
			}
			fwrite(buffer, sizeof(char), strlen(buffer), fnew);
		}
		if (false == localhostFlag) {
			MSP_LOG_INFO << "InitHostsConfig write strLocalHost:" << strLocalHost;
			fwrite(strLocalHost.c_str(), sizeof(char), strLocalHost.length(), fnew);
		}
		if (false == sdkserverFlag) {
			MSP_LOG_INFO << "InitHostsConfig write strSdkServer:" << strSdkServer;
			fwrite(strSdkServer.c_str(), sizeof(char), strSdkServer.length(), fnew);
		}
		fclose(fnew);
		fclose(ftemp);
	}
	catch (exception e) {
		MSP_LOG_ERROR << "InitHostsConfig get exception, error=" << e.what();
	}
}

void AppContext::LoadConfig()
{
	const char* pEnableString = nullptr;
	
	try {
		language = lp_config_get_int(get_cfg(MSPCONFINI),"LAN", "language", 1);		
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Language Error";
	}

	try {
		pEnableString = lp_config_get_string(get_cfg(MSPCONFINI), "RingVolume", "ringVolume", "40");
		int fileRingVolume  = std::atoi(pEnableString);
		ConverRingVolumeOfConfigFile(fileRingVolume);
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config RingVolume ringVolume Error";
	}

	try {
		bool bSslEnable = false;
		pEnableString = lp_config_get_string(get_cfg(MSPCONFINI),"SSL", "ssl_enable", "false");
		bSslEnable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
		AppContext_T.SetSslEnableFlag(bSslEnable);
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Cert SSL Error";
	}

	try {
		pEnableString = lp_config_get_string(get_cfg(MSPCONFINI),"SSL", "wssflow_ssl_enable", "false");
		g_wssflow_ssl_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert wssflow_SSL Error";
	}

	try {
		pEnableString = lp_config_get_string(get_cfg(MSPCONFINI),"FOLLOW", "follow_enable", "false");
		g_follow_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert follow_enable Error";
	}

	try {
		pEnableString = lp_config_get_string(get_cfg(MSPCONFINI),"SWITCH", "switch_enable", "false");
		g_switch_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert switch_enable Error";
	}

	try {
		localIP = lp_config_get_string(get_cfg(MSPCONFINI),"LOCALIP", "localIP", "127.0.0.1");
		MSP_LOG_INFO << "Read Config Ini LOCALIP:"<<localIP;
		g_switch_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert switch_enable Error";
	}
	pEnableString = nullptr;
}

int AppContext::GetLanguage() const
{
	return language;
}

void AppContext::Exit()
{
	mediasdk_exit();
}

void AppContext::SetWorkMode(Msp_Work_Mode workMode)
{
	m_WorkMode = workMode;
}

void AppContext::SetSslEnableFlag(bool value)
{
	m_sslEnable = value;
}

bool AppContext::GetSslEnableFlag()
{
	return m_sslEnable;
}

Msp_Work_Mode AppContext::GetWorkMode()
{
	return m_WorkMode;
}

void AppContext::SetRingVolume(float value) {
    this->ringVolumeF = value;
}

float AppContext::GetRingVolume() {
    return ringVolumeF;
}

void AppContext::ConverRingVolumeOfConfigFile(int value) {

	if (value < 0) {
		value = 0;
	}

	if (value > 100) {
		value = 100;
	}
	auto totalVolume = (float)(MIN_VOL_GAIN_DB + (value * VOL_GAIN_SCOPE)/100);
	AppContext_T.SetRingVolume(totalVolume);
    
    MSP_LOG_INFO << "default Ring Volume: " << AppContext_T.GetRingVolume();
}