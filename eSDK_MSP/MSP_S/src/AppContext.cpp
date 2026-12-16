/********************************************************************
filename		: 	AppContext.h
author			:	caohui
created		    :	2021/09/21
description		:	AppContext
copyright		:	Copyright (C) 2020-2022
history			:	2020/12/31 ��ʼ�汾
*********************************************************************/

#include "AppContext.h"
#define WIN32_LEAN_AND_MEAN
#include <Windows.h>
#include "logsrv.h"
#include "msp_service_media.h"
#include "CrashDumper.h"
#include <boost/thread/locks.hpp>
#include "StringUtil.h"
#include "media_util.h"
#include "RecordAPI.h"
#include <sysinfoapi.h>
#include <io.h>
#include <fileapi.h>

extern char *g_pMspVersion;
LPCTSTR szAppName = TEXT("MSP_S");
LPCTSTR szWndName = TEXT("MSP_S");
std::string MSP_S_TAG_NAME = "MSP_S";
std::string g_rec_file_path = "";
const std::string configIniFileName = ".//MSP_Config.ini";
bool g_rec_enable = false;
bool g_checkcamera_enable = true;
extern bool g_ssl_enable;
extern bool g_wssflow_ssl_enable;
extern bool g_follow_enable;
extern bool g_switch_enable;
extern bool g_msp_has_used; 
extern int g_language;

#define MAX_VOL_GAIN_DB  10
#define MIN_VOL_GAIN_DB  0
static int VOL_GAIN_SCOPE = MAX_VOL_GAIN_DB - MIN_VOL_GAIN_DB;

namespace {
	const int UNIT_CONVERSION_VALUE = 1024;
	const int DEFAULT_FREE_DISK_SPACE_UNIT_MB = 1024;
	const int CUR_MAX_PATH_LENGTH = 512;
}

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
	m_bCoverFlag = false;
	m_strTitleName = "CloudICP";
	ringVolumeF = 40.F;
}

AppContext::~AppContext()
{
}

bool AppContext::CheckIsRunning()
{
	HANDLE m_hMutex = CreateMutex(nullptr, TRUE, TEXT("MSP_S.exe"));// ����ļ���
	DWORD dwRet = GetLastError();

	if (m_hMutex)
	{
		if (ERROR_ALREADY_EXISTS == dwRet)
		{
			MessageBox(nullptr, TEXT("Application is already running"), (LPCSTR)g_pMspVersion, MB_ICONERROR);
			// ��ֹй¶
			CloseHandle(m_hMutex);
			return true;
		}
	}

	return false;
}

BOOST_LOG_INLINE_GLOBAL_LOGGER_INIT(MediaSDKLog, LogType)
{
	return LogType(keywords::channel = "mediaSDK");
}

void MediaLogOut(int level, char *msg)
{
	severity_level lev = (severity_level)level;
	switch (lev) {
	case debug:
		BOOST_LOG_SEV(MediaSDKLog::get(), lev) << "[DEBUG]" << msg;
		break;
	case info:
		BOOST_LOG_SEV(MediaSDKLog::get(), lev) << "[INFO]" << msg;
		break;
	case warning:
		BOOST_LOG_SEV(MediaSDKLog::get(), lev) << "[WARN]" << msg;
		break;
	case error:
		BOOST_LOG_SEV(MediaSDKLog::get(), lev) << "[ERROR]" << msg;
		break;
	case critical:
		BOOST_LOG_SEV(MediaSDKLog::get(), lev) << "[FATAL]" << msg;
		break;
	default:
		BOOST_LOG_SEV(MediaSDKLog::get(), lev) << "[OTHER]" << msg;
		break;
	}
	
}

void AppContext::Init()
{
	MSP_LOG_ENTER;
	LoadConfig();
	InitCrashDumper(MSP_S_TAG_NAME);
	MediaInit();
	InitHostsConfig();
	MSP_LOG_INFO << "InitHostsConfig finish";
	videoWindowMgr.reset(new VideoWindowMgr());
	MSP_LOG_EXIT;
}

void AppContext::MediaInit()
{
	int iWebcamNums;
	AddLogModule("mediaSDK", "./log");
	mediasdk_init(MediaLogOut, iWebcamNums);
	MSP_LOG_INFO << "after mediasdk_init, get webcamera total: " << iWebcamNums;
	if (0 == iWebcamNums && true == g_checkcamera_enable) {
		if (1 == g_language) {
			MessageBox(nullptr, TEXT("��ʾ ������δ��⵽��������ͷ����\n�����Ҫʹ������ͷ�������°�װ����ͷ������msp��������������ʾ."), "MSP_S.exe", MB_ICONWARNING|MB_SYSTEMMODAL);
		}
		else {
			MessageBox(nullptr, TEXT("not camera to use, please reinstall the camera and restart msp again if you want use camera, or Ignoring."), "MSP_S.exe", MB_ICONWARNING);
		}
	}
	int ret = SDL_Init(SDL_INIT_VIDEO);
	MSP_LOG_INFO << "SDL_VideoInit return: " << ret;
	SDL_LogSetAllPriority(SDL_LOG_PRIORITY_ERROR);
	if (true == g_rec_enable) {
		Recsdk_init(MediaLogOut, g_rec_file_path);
		MSP_LOG_INFO << "Recsdk_init finish";
	}
	else {
		MSP_LOG_INFO << "Local audio and video recording not enable";
	}
	MSP_LOG_INFO << "MediaInit finish";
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
	std::string hostFileName = "C:\\Windows\\System32\\drivers\\etc\\hosts";
	//��ȡԴ�ļ�����ʱ�ļ�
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

bool AppContext::GetShowBtnFlag()
{
	return m_bBtnFlag;
}

int AppContext::ModifyMdcIP(const char* ip, const char* serverDomain)
{
	int result = 0;
	HANDLE hFlle = 0;
	char buffer[1024] = { 0 };
	bool sdkserverFlag = false;
	bool localhostFlag = false;
	std::string hostFileName = "C:\\Windows\\System32\\drivers\\etc\\hosts";
	std::string hostFileNamebak = "C:\\Windows\\System32\\drivers\\etc\\hosts.td.bak";
	std::string hostFileNameTemp = "C:\\Windows\\System32\\drivers\\etc\\hosts.temp";
	std::string strSdkServer = "", strfix = "sdkserver.cloudicp.huawei.com\n";
	std::string strLocalHost = "127.0.0.1 localhost.cloudicp.huawei.com\n";
	if (strlen(serverDomain) > 0) {
		strfix = serverDomain;
		strfix.append("\n");
	}
	FILE* fnew, * fbak, * ftemp;
	strSdkServer = std::string(ip).append(" ").append(strfix);
	try {
		//��ȡԴ�ļ�����ʱ�ļ�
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
		//���Ķ����ָ��µ�Դ�ļ���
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
	HANDLE hFlle = 0;
	FILE file = { 0 };
	char buffer[1024] = { 0 };
	bool sdkserverFlag = false;
	bool localhostFlag = false;
	std::string hostFileName = "C:\\Windows\\System32\\drivers\\etc\\hosts";
	std::string hostFileNamebak = "C:\\Windows\\System32\\drivers\\etc\\hosts.td.bak";
	std::string hostFileNameTemp = "C:\\Windows\\System32\\drivers\\etc\\hosts.temp";
	std::string strSdkServer = "127.0.0.1 sdkserver.cloudicp.huawei.com\n";
	std::string strLocalHost = "127.0.0.1 localhost.cloudicp.huawei.com\n";

	FILE *fnew = NULL, *fbak = NULL, *ftemp = NULL;
	try {
		if (NULL == fopen(hostFileNamebak.c_str(), "r")) {//�����ڱ����ļ�,�ȱ���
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
		//��ȡԴ�ļ�����ʱ�ļ�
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
		//���Ķ����ָ��µ�Դ�ļ���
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
			fwrite(strLocalHost.c_str(), sizeof(char), strLocalHost.length(), fnew);
		}
		if (false == sdkserverFlag) {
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
	try {
		g_language = StringUtil::readIntFromIniFile("LAN", "language", 1, configIniFileName.c_str());		
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Language Error";
	}
	try {
		int fileRingVolume = StringUtil::readIntFromIniFile("RingVolume", "ringVolume", 40, configIniFileName.c_str());
		ConverRingVolumeOfConfigFile(fileRingVolume);
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config RingVolume ringVolume Error";
	}
	char* pEnableString = nullptr;
	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("LocalRecord", "rec_enable", "false", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		g_rec_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config LocalRecord rec_enable Error";
	}
	delete[] pEnableString;
	
	try {
		pEnableString = new char[MAX_STR_LEN];
        memset(pEnableString, 0, sizeof(pEnableString));
		StringUtil::readStringFromIniFile("LocalRecordPath", "rec_path", "D:\\MSP\\rec", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		g_rec_file_path = pEnableString;
	}
	catch (...) {
		MSP_LOG_INFO << "Read Config LocalRecordPath rec_path Error.";
	}
	delete[] pEnableString;

	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("SSL", "ssl_enable", "false", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		g_ssl_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Cert SSL Error";
	}
	delete[] pEnableString;

	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("SSL", "wssflow_ssl_enable", "false", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		g_wssflow_ssl_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert wssflow_SSL Error";
	}
	delete[] pEnableString;

	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("FOLLOW", "follow_enable", "false", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		g_follow_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert follow_enable Error";
	}
	delete[] pEnableString;

	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("BTN", "windowBtn_enable", "false", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		m_bBtnFlag = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert windowBtn_enable Error";
	}
	delete[] pEnableString;

	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("SWITCH", "switch_enable", "false", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		g_switch_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert switch_enable Error";
	}
	delete[] pEnableString;

	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("DETECT_CAMERA", "checkcamera", "true", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		g_checkcamera_enable = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini, get checkcamera_enable Error";
	}
	delete[] pEnableString;
	
	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("TITLE", "title_name", "false", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		m_strTitleName = pEnableString;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Ini Cert title_name Error";
	}
	delete[] pEnableString;

	try {
		pEnableString = new char[MAX_STR_LEN];
		StringUtil::readStringFromIniFile("USAGE_STATUS", "has_used", "true", pEnableString, MAX_STR_LEN,
			configIniFileName.c_str());
		g_msp_has_used = std::strncmp(pEnableString, StringUtil::TrueStr.c_str(), MAX_STR_LEN) == 0;
	}
	catch (...) {
		MSP_LOG_ERROR << "Read Config Cert SSL Error";
	}
	delete[] pEnableString;

	pEnableString = nullptr;
}

std::string AppContext::GetTitleName()
{
	return m_strTitleName;
}

void AppContext::Exit()
{
	mediasdk_exit();
	SDL_Quit();
}

VideoWindowMgr* AppContext::GetVideoWindowMgr()
{
	return videoWindowMgr.get();
}

void AppContext::SetWorkMode(Msp_Work_Mode workMode)
{
	m_WorkMode = workMode;
}

void AppContext::SetCoverFlag(bool value)
{
	m_bCoverFlag = value;
}

bool AppContext::GetCoverFlag()
{
	return m_bCoverFlag;
}

Msp_Work_Mode AppContext::GetWorkMode()
{
	return m_WorkMode;
}

//HANDLE AppContext::getEvent() {
//	static HANDLE m_GetBrowerWindowParamEvent = CreateEvent(NULL, FALSE, FALSE, NULL);
//	return m_GetBrowerWindowParamEvent;
//}
//
//void AppContext::closeEvent() {
//	HANDLE event = getEvent();
//	CloseHandle(event);
//}

void AppContext::restart() {
	FILE* pf;
	::DeleteFile("restart.cmd");							//ȷ��ɾ���ϴ������µ��������ļ�
	errno_t err = ::_wfopen_s(&pf, L"restart.cmd", L"w");	//��w����ʾ��һ�����ļ��Խ���д�롣������ļ����ڣ������ݽ������١�
	if (err == 0)											//restart.cmd������ʱ��err == 0
	{
		char szExeName[1024];
		GetModuleFileNameA(NULL, szExeName, 1024);			//��ȡ���̵�����
		MSP_LOG_INFO << "restart, get szExeName:" << szExeName;
		fprintf(pf, "@echo off\n:a\n taskkill /f /im %s \n start \"\" \"%s\" \ndel %%0", MSP_S_EXENAME, szExeName);
		//restart.exeΪ��Ҫ�����Ľ�������
		//taskkill /f(ָ��Ҫǿ����ֹ�Ľ���) /im( image name ��������Ϊָ��Ҫ��ֹ�Ľ���������)
		//%%0���������б�ʾ%0��del %%0(ɾ������������)
		fclose(pf);
	}
	else
	{
		MSP_LOG_ERROR << "can not open restart.cmd";
	}
	return;
	STARTUPINFO si;
	PROCESS_INFORMATION pi;
	ZeroMemory(&si, sizeof si);
	ZeroMemory(&pi, sizeof pi);
	si.cb = sizeof si;
	si.dwFlags = STARTF_USESHOWWINDOW;
	si.wShowWindow = SW_HIDE;
	TCHAR winSysDir[1024];
	ZeroMemory(winSysDir, sizeof winSysDir);
	::GetSystemDirectory(winSysDir, 1024);
	std::string appName = winSysDir;
	appName += "\\cmd.exe";
	BOOL bRet = CreateProcess(
		appName.c_str(),
		"/c restart.cmd",					//ִ���ַ���ָ��������Ȼ���ն�
		NULL,
		NULL,
		FALSE,
		0,
		NULL,
		NULL,
		&si,
		&pi);

	if (bRet == FALSE)
	{
		int err = GetLastError();
		MSP_LOG_ERROR << "can not restart test, error code:" << err;
	}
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

void AppContext::SetRingVolume(float value) {
    this->ringVolumeF = value;
}

float AppContext::GetRingVolume() {
    return ringVolumeF;
}

long long AppContext::GetDiskFreeSpaces(std::string filePath)
{
	BOOL fResult = false;
	long long iFreeSpaceMB = 0;
	INT64 i64FreeBytesToCaller = 0;
	INT64 i64TotalBytes = 0;
	INT64 i64FreeBytes = 0;
	char currentDirectoryPath[CUR_MAX_PATH_LENGTH + 1] = { 0 };
	DWORD currentDirectoryPathLength = 0;
	wchar_t wCharDirBuf[512];

	if (filePath.find(":") != std::string::npos) {
		currentDirectoryPathLength = filePath.length();
		if (filePath.length() >= CUR_MAX_PATH_LENGTH) {
			MSP_LOG_INFO << "[GetDiskFreeSpaces] The length of recFile is too long!";
			return -1;
		}
		memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
		if (StringUtil::IsTextUTF8(filePath.c_str(), filePath.length())) {
			StringUtil::UTF8ToUnicode(filePath.c_str(), wCharDirBuf);
		} else {
			memset(currentDirectoryPath, 0, CUR_MAX_PATH_LENGTH + 1);
			strncpy_s(currentDirectoryPath, filePath.c_str(), filePath.length());
		}
	} else {
		MSP_LOG_INFO << "[GetDiskFreeSpaces] filePath not has \":\", use msp install directory.";
		memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
		if (StringUtil::IsTextUTF8(filePath.c_str(), filePath.length()) && StringUtil::UTF8ToUnicode(filePath.c_str(), wCharDirBuf)) {
			currentDirectoryPathLength = GetCurrentDirectoryW(CUR_MAX_PATH_LENGTH, wCharDirBuf);
		} else {
			currentDirectoryPathLength = GetCurrentDirectoryA(CUR_MAX_PATH_LENGTH, currentDirectoryPath);
		}
	}

	if (currentDirectoryPathLength <= 0) {
		MSP_LOG_INFO << "[GetDiskFreeSpaces] dest directory is invalid, filePath:" << filePath;
		return -1;
	}

	if (StringUtil::IsTextUTF8(filePath.c_str(), filePath.length())) {
		MSP_LOG_INFO << "[GetDiskFreeSpaces] dest utf-8 directory \"" << filePath << "\".";
		fResult = GetDiskFreeSpaceExW(wCharDirBuf, (PULARGE_INTEGER)&i64FreeBytesToCaller, (PULARGE_INTEGER)&i64TotalBytes, (PULARGE_INTEGER)&i64FreeBytes);
	} else {
		MSP_LOG_INFO << "[GetDiskFreeSpaces] dest directory \"" << currentDirectoryPath << "\".";
		fResult = GetDiskFreeSpaceExA(currentDirectoryPath, (PULARGE_INTEGER)&i64FreeBytesToCaller, (PULARGE_INTEGER)&i64TotalBytes, (PULARGE_INTEGER)&i64FreeBytes);
	}
	
	//ͨ�����ص�BOOL�����ж��������Ƿ��ڹ���״̬
	if (fResult) {
		iFreeSpaceMB = (i64FreeBytesToCaller / UNIT_CONVERSION_VALUE / UNIT_CONVERSION_VALUE); // 1MB Ϊ��λ
		MSP_LOG_INFO << "[GetDiskFreeSpaces] FreeBytesToCaller:" << iFreeSpaceMB << " MB" << ", TotalBytes:" << i64TotalBytes / 1024 / 1024 << ", FreeBytes:" << i64FreeBytes / 1024 / 1024;
	} else {
		iFreeSpaceMB = DEFAULT_FREE_DISK_SPACE_UNIT_MB;
		MSP_LOG_INFO << "[GetDiskFreeSpaces] failure. use default size:" << iFreeSpaceMB;
	}
	return iFreeSpaceMB;
}

int AppContext::CheckDirRWPermission(const char* filePath, int filePathLen, const int mode)
{
	wchar_t wCharDirBuf[512];
	int iRet = 0;
	memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
	if (StringUtil::IsTextUTF8(filePath, filePathLen) && StringUtil::UTF8ToUnicode(filePath, wCharDirBuf)) {
		iRet = _waccess(wCharDirBuf, mode);
	} else {
		iRet = _access(filePath, mode);
	}
	return iRet;
}

bool AppContext::SetDiskFreeSpacesSufficient(const char* filePath, const int spaces)
{
	long long freeSpace = 0;
	std::string removeFile = "";
	wchar_t wCharDirBuf[512];
	int iRet = 0;

	freeSpace = GetDiskFreeSpaces(filePath);
	MSP_LOG_INFO << "Directory[" << filePath << "] total existed size:" << freeSpace << ", need mix size:" << spaces;
	while ((freeSpace < spaces) && (freeSpace > 0)) {
		removeFile = GetLatestFileTimeInDirectory(filePath);
		MSP_LOG_INFO << "[" << __FUNCTION__ << "] GetLatestFileTimeInDirectory name:" << removeFile;
		if (removeFile != "" && removeFile != ".") {
			std::string removePath = filePath;
			removePath.append("/");
			removePath.append(removeFile);

			memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
			if (StringUtil::IsTextUTF8(removePath.c_str(), removePath.length()) && StringUtil::UTF8ToUnicode(removePath.c_str(), wCharDirBuf)) {
				if (0 != _wremove(wCharDirBuf)) {
					MSP_LOG_INFO << "[" << __FUNCTION__ << "] removePath 1 failure, name:" << removePath;
					return false;
				}
				MSP_LOG_INFO << "[" << __FUNCTION__ << "] removePath 1 name:" << removePath;
			} else {
				if (0 != remove(removePath.c_str())) {
					MSP_LOG_INFO << "[" << __FUNCTION__ << "] removePath 2 failure, name:" << removePath;
					return false;
				}
				MSP_LOG_INFO << "[" << __FUNCTION__ << "] removePath 2 name:" << removePath;
			}
		} else {
			MSP_LOG_INFO << "[" << __FUNCTION__ << "] removePath failure.";
			return false;
		}
		freeSpace = GetDiskFreeSpaces(filePath);
		MSP_LOG_INFO << "Directory[" << filePath << "] total existed size:" << freeSpace << ", need mix size:" << spaces;
	}
	return true;
}

std::string AppContext::GetLatestFileTimeInDirectory(std::string strDir)
{
    WIN32_FIND_DATA findData;
	WIN32_FIND_DATAW wFindData;
	std::string fileName = "";
	std::wstring wFileName = L"";
	char fileNameBuf[512] = "";
	wchar_t wCharDirBuf[512], wCharDirBuf1[512];
	HANDLE hFind = 0;

	memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
	if (StringUtil::IsTextUTF8(strDir.c_str(), strDir.length()) && StringUtil::UTF8ToUnicode(strDir.c_str(), wCharDirBuf)) {
		swprintf(wCharDirBuf1, L"%s%s", wCharDirBuf, L"\\*");
		hFind = FindFirstFileW(wCharDirBuf1, &wFindData);
		if (hFind == INVALID_HANDLE_VALUE) {
			MSP_LOG_WARNING << "Error finding files in directory " << strDir;
			return "";
		}
		FILETIME latestTime = wFindData.ftLastWriteTime;
		wFileName = wFindData.cFileName;

		while (FindNextFileW(hFind, &wFindData) != 0) {
			if ((CompareFileTime(&wFindData.ftLastWriteTime, &latestTime) == -1)) {
				latestTime = wFindData.ftLastWriteTime;
				wFileName = wFindData.cFileName;
			}
		}
		fileName = StringUtil::wstring2string(wFileName);
	} else {
		hFind = FindFirstFile((strDir + "\\*").c_str(), &findData);
		if (hFind == INVALID_HANDLE_VALUE) {
			MSP_LOG_INFO << "Error finding files in directory " << strDir;
			return "";
		}
		FILETIME latestTime = findData.ftLastWriteTime;
		fileName = findData.cFileName;

		while (FindNextFile(hFind, &findData) != 0) {
			if ((CompareFileTime(&findData.ftLastWriteTime, &latestTime) == -1)) {
				latestTime = findData.ftLastWriteTime;
				fileName = findData.cFileName;
			}
		}
	}
	FindClose(hFind);

	MSP_LOG_INFO << "[" << __FUNCTION__ << "] finding files in directory, name:" << fileName;
    return fileName;
}