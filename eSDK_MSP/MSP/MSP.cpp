// MSP.cpp : 此文件包含 "main" 函数。程序执行将在此处开始并结束。
//

#include <iostream>
#include <Windows.h>


#include <shellapi.h>
#include <atomic>
#include <Psapi.h>
#include <atlstr.h>

#pragma comment (lib,"Psapi.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment( linker, "/subsystem:\"windows\" /entry:\"mainCRTStartup\"" )
int main()
{
	HANDLE hMutex = CreateMutex(NULL, TRUE, L"MyAppMutex");

	if (GetLastError() == ERROR_ALREADY_EXISTS) {
		// 已经有一个实例在运行
		return 0;  // 退出当前进程
	}
	WCHAR* pStrPath = new WCHAR[300];
	memset(pStrPath, 0, sizeof(WCHAR) * 300);
	DWORD processid = GetCurrentProcessId();
	HANDLE h_Process = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, processid);
	if (!GetModuleFileNameEx(h_Process, NULL, pStrPath, MAX_PATH + 1)) {
		return false;
	}
	CString strFile = pStrPath;
	CString strCheckFilePath;
	CString strStartFilePath;
	int iPos = strFile.ReverseFind(L'\\');
	strFile = strFile.Left(iPos);
	strCheckFilePath = L"/c " + strFile + L"\\check.bat";
	strStartFilePath = L"/c " + strFile + L"\\start.bat";
	//std::wcout << "Hello World! pFilePath=" << strFilePath.GetBuffer() << std::endl;
	//Sleep(100000);
	HWND hDesktop = GetDesktopWindow();
	SetForegroundWindow(hDesktop);
	SetFocus(hDesktop);
	ShellExecute(NULL, L"open", L"cmd.exe", strCheckFilePath.GetBuffer(), NULL, SW_HIDE);
	ShellExecute(NULL, L"open", L"cmd.exe", strStartFilePath.GetBuffer(), NULL, SW_HIDE);
	delete[] pStrPath;
	Sleep(1000);
	// 在退出时释放互斥锁
	CloseHandle(hMutex);

	//WCHAR* pPath = new WCHAR[256];
	//char cBuf[256] = { 0 };
	//memset(pPath, 0, sizeof(WCHAR) * 256);
	//GetCurrentDirectory(256, pPath);
	//wsprintf(pFilePath, L"%s%s", pPath, L"\\start.bat");
	//std::wcout << "Hello World! Path=" << pPath << std::endl;
	//std::wcout << "Hello World! filePath=" << pFilePath << std::endl;
	//delete[] pPath;
	//delete[] pFilePath;
}

// 运行程序: Ctrl + F5 或调试 >“开始执行(不调试)”菜单
// 调试程序: F5 或调试 >“开始调试”菜单

// 入门使用技巧: 
//   1. 使用解决方案资源管理器窗口添加/管理文件
//   2. 使用团队资源管理器窗口连接到源代码管理
//   3. 使用输出窗口查看生成输出和其他消息
//   4. 使用错误列表窗口查看错误
//   5. 转到“项目”>“添加新项”以创建新的代码文件，或转到“项目”>“添加现有项”以将现有代码文件添加到项目
//   6. 将来，若要再次打开此项目，请转到“文件”>“打开”>“项目”并选择 .sln 文件
