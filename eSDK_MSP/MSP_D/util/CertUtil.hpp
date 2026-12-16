//
// Created by p00451414 on 2019/6/28.
//

#ifndef ESDK_MSP_CERTUTIL_HPP
#define ESDK_MSP_CERTUTIL_HPP
#pragma once

#define WIN32_LEAN_AND_MEAN

#include <Windows.h>

#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0400
#endif

#include <stdio.h>
#include <conio.h>

#include <wincrypt.h>
#include <tchar.h>
#include <MSP_D/wsService_d.h>
#include "wsService_d.h"

#pragma comment(lib, "crypt32.lib")
#define ENCODING_TYPE (PKCS_7_ASN_ENCODING |X509_ASN_ENCODING)


class CertUtil {
public:
    CertUtil() {
        hStore = CertOpenStore(CERT_STORE_PROV_SYSTEM, 0, 0,
                CERT_STORE_OPEN_EXISTING_FLAG | CERT_SYSTEM_STORE_LOCAL_MACHINE, L"Root");
    }

    ~CertUtil() {
        if (hStore) {
            CertCloseStore(hStore, 0);
        }
        hStore = NULL;
    }

public:
    PCCERT_CONTEXT LoadCertificationFile(std::string certFileName) {
        PCCERT_CONTEXT pCertContext = NULL;
		char pemPubKey[2048];
		DWORD readLen;
		unsigned char derPubKey[2048];
		unsigned long derPubKeyLen = 2048;
        HANDLE hFile = CreateFileA(certFileName.c_str(), GENERIC_READ, 0, NULL, OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL, NULL);
        if (hFile == INVALID_HANDLE_VALUE) {
            LOG_ERR << "Failed to open file " << certFileName << " . error " << GetLastError();
            return pCertContext;
        }
        if (!ReadFile(hFile, pemPubKey, 2048, &readLen, NULL)) {
            LOG_ERR << "Failed to read file  " << certFileName << " . error " << GetLastError();
            return pCertContext;
        }
        CloseHandle(hFile);
        if (!CryptStringToBinaryA(pemPubKey, 0, CRYPT_STRING_BASE64HEADER, derPubKey, &derPubKeyLen, NULL, NULL)) {
            LOG_ERR << "CryptStringToBinary " << certFileName << " failed. error " << GetLastError();
            return pCertContext;
        }

        pCertContext = CertCreateCertificateContext(ENCODING_TYPE, derPubKey, derPubKeyLen);
        if (pCertContext == NULL) {
            LOG_ERR << "CertCreateCertificateContext " << certFileName << " failed. error " << GetLastError();

        }
        return pCertContext;
    }

    PCCERT_CONTEXT LoadCertificationByName(char *name, bool isSubject = true) {
        if (!hStore) {
            LOG_ERR << "hStore is null ";
			return NULL;
        }
        PCCERT_CONTEXT certContext = NULL;

        TCHAR sName[1024];
        int flag = isSubject ? 0 : CERT_NAME_ISSUER_FLAG;
        DWORD nNameSize = 1024;
        DWORD nNameType = 0;
        do {
            certContext = CertEnumCertificatesInStore(hStore, certContext);
            if (certContext == NULL) {
                break;
            }
            auto infoPtr = certContext->pCertInfo;
            if (infoPtr != NULL) {
                CertGetNameString(certContext, CERT_NAME_SIMPLE_DISPLAY_TYPE, flag, &nNameType,
                        sName, nNameSize);
                LOG_INF << "sName  " << sName;
                if (std::strncmp(sName, name, nNameSize) == 0) {
                    break;
                }
            }
        } while (certContext != NULL);
        return certContext;
    }

    int VerifyCertExpired(PCCERT_CONTEXT certContext) {
        if (certContext == NULL) {
            return -1;
        }
        auto infoPtr = certContext->pCertInfo;
        if (infoPtr == NULL) {
            return -1;
        }
        auto expireFileTime = infoPtr->NotAfter;
        SYSTEMTIME nowSystemTime;      
        GetSystemTime(&nowSystemTime);

		time_t timeNow = SystemTimeToTime_t(nowSystemTime);
		time_t timeExpire;
        FileTimeToTime_t(expireFileTime, &timeExpire);

		LOG_INF << "timeExpirer " << timeExpire << "  timeNow " << timeNow;
        if ((timeExpire - timeNow) <= expirePeriod) {
            return -1;
        }
        return 0;
    }

    int StoreCertification(PCCERT_CONTEXT pCertContext) {


        if (!hStore) {
            LOG_ERR << "hStore is null ";
            CertFreeCertificateContext(pCertContext);

            return -1;
        }
        if (pCertContext == NULL) {
            LOG_ERR << "pCertContext is null ";
            return -1;
        }

        if (!CertAddCertificateContextToStore(hStore, pCertContext, CERT_STORE_ADD_REPLACE_EXISTING, 0)) {
            LOG_ERR << "CertAddCertificateContextToStore failed. error " << GetLastError();
            CertFreeCertificateContext(pCertContext);
            return -1;
        }

        LOG_INF << "StoreCertification  successful";
        return 0;
    }


    void FreeCertificateContext(PCCERT_CONTEXT pCertContext) {
        if (pCertContext != NULL) {
            CertFreeCertificateContext(pCertContext);
        }
    }

	time_t SystemTimeToTime_t(SYSTEMTIME st) {
		struct tm gm = { st.wSecond, st.wMinute, st.wHour, st.wDay, st.wMonth - 1, st.wYear - 1900, st.wDayOfWeek, 0, 0 };
		return mktime(&gm);
     
    }

    void FileTimeToTime_t(FILETIME ft, time_t *t) {
        ULARGE_INTEGER ui;
        ui.LowPart = ft.dwLowDateTime;
        ui.HighPart = ft.dwHighDateTime;

        *t = ((LONGLONG) (ui.QuadPart - 116444736000000000) / 10000000);
    }

    void TimetToSystemTime(time_t t, LPSYSTEMTIME pst) {
        FILETIME ft;
        LONGLONG ll = Int32x32To64(t, 10000000) + 116444736000000000;
        ft.dwLowDateTime = (DWORD) ll;
        ft.dwHighDateTime = (DWORD) (ll >> 32);

        FileTimeToSystemTime(&ft, pst);
    }

private:
    HCERTSTORE hStore = NULL;
    const __int64 expirePeriod = (__int64) (60 * 60 * 24 * 30 * 6);
};

#endif //ESDK_MSP_CERTUTIL_HPP
