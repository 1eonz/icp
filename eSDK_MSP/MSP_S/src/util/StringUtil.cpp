//
// Created by p00451414 on 2019/7/8.
//

#include "StringUtil.h"


std::string StringUtil::TrueStr = "true";

void StringUtil::stringToLPCWSTR(std::string orig, wchar_t *wcstring) {
    size_t origsize = orig.length() + 1;
    size_t convertedChars = 0;
    mbstowcs_s(&convertedChars, wcstring, origsize, orig.c_str(), _TRUNCATE);
}

Json::Value StringUtil::readFromJsonFile(const std::string &fileName) {
    Json::Value root;
    Json::Reader reader;
    std::ifstream infile(fileName.c_str());
    if (!infile || !infile.is_open()) {
        return root;
    }
    reader.parse(infile, root);
    infile.close();
    return root;
}

void StringUtil::writeToJsonFile(Json::Value &root, const std::string &fileName) {
    Json::StyledWriter writer;
    std::ofstream os;
    os.open(fileName.c_str());
    os << writer.write(root);
    os.close();
}

bool StringUtil::write2IniFile(const char *sectionName, const char *key, const char *value,
                               const char *fileName) {
    return WritePrivateProfileString(sectionName, key, value, fileName);
}

int StringUtil::readIntFromIniFile(const char *sectionName, const char *key, const int defaultValue,
                                   const char *fileName) {
    return GetPrivateProfileInt(sectionName, key, defaultValue, fileName);
}

void StringUtil::readStringFromIniFile(const char *sectionName, const char *key, const char *defaultValue, char *value,
                                       unsigned long size, const char *fileName) {
    GetPrivateProfileString(sectionName, key, defaultValue, value, size, fileName);
}

BOOL StringUtil::IsTextUTF8(const char* str, ULONGLONG length)
{
    DWORD nBytes = 0;//UFT8可用1-6个字节编码,ASCII用一个字节  
    UCHAR chr;
    BOOL bAllAscii = TRUE; //如果全部都是ASCII, 说明不是UTF-8  
    for (int i = 0; i < length; ++i)
    {
        chr = *(str + i);
        if ((chr & 0x80) != 0) // 判断是否ASCII编码,如果不是,说明有可能是UTF-8,ASCII用7位编码,但用一个字节存,最高位标记为0,o0xxxxxxx  
            bAllAscii = FALSE;
        if (nBytes == 0) //如果不是ASCII码,应该是多字节符,计算字节数  
        {
            if (chr >= 0x80)
            {
                if (chr >= 0xFC && chr <= 0xFD)
                    nBytes = 6;
                else if (chr >= 0xF8)
                    nBytes = 5;
                else if (chr >= 0xF0)
                    nBytes = 4;
                else if (chr >= 0xE0)
                    nBytes = 3;
                else if (chr >= 0xC0)
                    nBytes = 2;
                else
                    return FALSE;

                nBytes--;
            }
        }
        else //多字节符的非首字节,应为 10xxxxxx  
        {
            if ((chr & 0xC0) != 0x80)
                return FALSE;

            nBytes--;
        }
    }
    if (nBytes > 0) //违返规则  
        return FALSE;
    if (bAllAscii) //如果全部都是ASCII, 说明不是UTF-8  
        return FALSE;

    return TRUE;
}

bool StringUtil::UTF8ToUnicode(const char* UTF8, wchar_t* strUnicode)
{
	DWORD dwUnicodeLen;    // 转换后Unicode的长度
	wchar_t  *pwText;      // 保存Unicode的指针
						
	dwUnicodeLen = MultiByteToWideChar(CP_UTF8, 0, UTF8, -1, NULL, 0);
	pwText = new wchar_t[dwUnicodeLen];
	if (!pwText)
	{
		return false;
	}
	// 转为Unicode
	MultiByteToWideChar(CP_UTF8, 0, UTF8, -1, pwText, dwUnicodeLen);
	// 转为CString
	wcscpy(strUnicode, pwText);
	// 清除内存
	delete[] pwText;
	return true;
}

std::wstring StringUtil::string2wstring(std::string str)
{
    std::wstring result;
    //获取缓冲区大小，并申请空间，缓冲区大小按字符计算  
    int len = MultiByteToWideChar(CP_ACP, 0, str.c_str(), str.size(), NULL, 0);
    wchar_t* buffer = new wchar_t[len + 1];
    //多字节编码转换成宽字节编码  
    MultiByteToWideChar(CP_ACP, 0, str.c_str(), str.size(), buffer, len);
    buffer[len] = '\0';             //添加字符串结尾  
    //删除缓冲区并返回值  
    result.append(buffer);
    delete[] buffer;
    return result;
}

//将wstring转换成string  
std::string StringUtil::wstring2string(std::wstring wstr)
{
    std::string result;
    //获取缓冲区大小，并申请空间，缓冲区大小事按字节计算的  
    int len = WideCharToMultiByte(CP_ACP, 0, wstr.c_str(), wstr.size(), NULL, 0, NULL, NULL);
    char* buffer = new char[len + 1];
    //宽字节编码转换成多字节编码  
    WideCharToMultiByte(CP_ACP, 0, wstr.c_str(), wstr.size(), buffer, len, NULL, NULL);
    buffer[len] = '\0';
    //删除缓冲区并返回值  
    result.append(buffer);
    delete[] buffer;
    return result;
}