//
// Created by p00451414 on 2019/7/8.
//

#include "StringUtil.h"


std::string StringUtil::TrueStr = "true";

// void StringUtil::stringToLPCWSTR(std::string orig, wchar_t *wcstring) {
//     size_t origsize = orig.length() + 1;
//     size_t convertedChars = 0;
//     mbstowcs_s(&convertedChars, wcstring, origsize, orig.c_str(), _TRUNCATE);
// }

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
    return 0;//WritePrivateProfileString(sectionName, key, value, fileName);//aaron_modify
}

int StringUtil::readIntFromIniFile(const char *sectionName, const char *key, const int defaultValue,
                                   const char *fileName) {
    return 0;//GetPrivateProfileInt(sectionName, key, defaultValue, fileName);//aaron_modify
}

void StringUtil::readStringFromIniFile(const char *sectionName, const char *key, const char *defaultValue, char *value,
                                       unsigned long size, const char *fileName) {
    ;// GetPrivateProfileString(sectionName, key, defaultValue, value, size, fileName);//aaron_modify
}

//bool StringUtil::UTF8ToUnicode(const char* UTF8, wchar_t* strUnicode)
//{
//	DWORD dwUnicodeLen;    // 转换后Unicode的长度
//	wchar_t  *pwText;      // 保存Unicode的指针
//						
//	dwUnicodeLen = MultiByteToWideChar(CP_UTF8, 0, UTF8, -1, NULL, 0);
//	pwText = new wchar_t[dwUnicodeLen];
//	if (!pwText)
//	{
//		return false;
//	}
//	// 转为Unicode
//	MultiByteToWideChar(CP_UTF8, 0, UTF8, -1, pwText, dwUnicodeLen);
//	// 转为CString
//	wcscpy(strUnicode, pwText);
//	// 清除内存
//	delete[] pwText;
//	return true;
//}
