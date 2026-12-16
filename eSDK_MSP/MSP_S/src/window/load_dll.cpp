
#include <iostream>

#include <stdio.h>
#include <tchar.h>
#include "ShmUtils.h"



//LRESULT CALLBACK WndProc(HWND hWnd, UINT uMsg, WPARAM wParam, LPARAM lParam) {
//    switch (uMsg) {
////        case  UM_SEND_PARENT_RECT: {
////            FILE *file;
////            fopen_s(&file, "F:\\hooklog1111.txt", "a+");
////            ParentMove *move = (ParentMove *) lParam;
////            if (file != NULL) {
////                fprintf(file, "UM_SEND_PARENT_RECT (%d, %d) for target window.\n", move->xPos, move->yPos);
////                fclose(file);
////            }
////        }
////
////            break;
//
//        //todo 其他的消息，比如move，参考TUP
//        case WM_COPYDATA: {
//            COPYDATASTRUCT *copyData = (COPYDATASTRUCT *) lParam;
//            ParentMove *move = (ParentMove *) copyData->lpData;
//
//            FILE *file;
//            fopen_s(&file, "F:\\hooklog1111.txt", "a+");
//            if (file != NULL) {
//                fprintf(file, "WM_COPYDATA (%d) lpdata\n", move->xPos);
//                fclose(file);
//            }
//
//        }
//            break;
////
////        case WM_MOVE:
////        {
////            if (!hasMovingMsg)
////            {
////                int xPos = (int)(short)LOWORD(lParam);
////                int yPos = (int)(short)HIWORD(lParam);
////                if (IsWindow(g_AttachWnd)) SetWindowPos(g_AttachWnd, g_WndBeAttached, xPos + gRelX, yPos + gRelY, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER);
////            }
////        }
////            break;
////
////        case WM_MOVING:
////        {
////            hasMovingMsg = true;
////            LPRECT rect = (LPRECT)lParam;
////            if (IsWindow(g_AttachWnd)) SetWindowPos(g_AttachWnd, g_WndBeAttached, rect->left + gRelX, rect->top + gRelY, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER);
////        }
////            break;
////
////        case WM_SIZING:
////        {
////            LPRECT rect = (LPRECT)lParam;
////            //if (IsWindow(g_AttachWnd)) SetWindowPos(g_AttachWnd, g_WndBeAttached, 0, 0,(rect->right - rect->left) * gSizeRate, (rect->bottom - rect->top) * gSizeRate, SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOZORDER);
////            int tmpX = (rect->right - rect->left) * gRateX;
////            int tmpY = (rect->bottom - rect->top) * gRateY;
////            //防止浮点运行引起的抖动
////            if (abs(gRelX - tmpX) > 3) gRelX = tmpX;
////            if (abs(gRelY - tmpY) > 3) gRelY = tmpY;
////            if (IsWindow(g_AttachWnd)) SetWindowPos(g_AttachWnd, g_WndBeAttached, rect->left + gRelX, rect->top + gRelY, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER);
////            //cout << "relative x : " << gRelX << ", relative y : " << gRelY << endl;
////        }
////            break;
////
////        case WM_SIZE:
////        {
////            int width = (int)(short)LOWORD(lParam);
////            int height = (int)(short)HIWORD(lParam);
////            //if (IsWindow(g_AttachWnd)) SetWindowPos(g_AttachWnd, g_WndBeAttached, 0, 0, width * gSizeRate, height  * gSizeRate, SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOZORDER);
////            int tmpX = width * gRateX;
////            int tmpY = height * gRateY;
////            //防止浮点运行引起的抖动
////            if (abs(gRelX - tmpX) > 3) gRelX = tmpX;
////            if (abs(gRelY - tmpY) > 3) gRelY = tmpY;
////            RECT rect;
////            GetWindowRect(g_WndBeAttached, &rect);
////            if (IsWindow(g_AttachWnd)) SetWindowPos(g_AttachWnd, g_WndBeAttached, rect.left + gRelX, rect.top + gRelY, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER);
////            //cout << "relative x : " << gRelX << ", relative y : " << gRelY << endl;
////        }
////            break;
////
////        case WM_DESTROY:
////            PostQuitMessage(0);//可以使GetMessage返回0
////            break;
//        default:
//            break;
//    }
//    return DefWindowProc(hWnd, uMsg, wParam, lParam);
//}


//todo 64位和32位
int load_dll(const std::string &parentTitleName, HWND &hwnd, HHOOK &hook) {

//     using namespace boost::interprocess;


//     //todo 64和32位
//     HMODULE hdll = LoadLibrary(_T("HOOK_SRC.dll"));
//     if (nullptr == hdll) {
//         //todo log
//         std::cout << "Not found" << std::endl;
//     }
//     auto hproc = (HOOKPROC) GetProcAddress(hdll, "CallWndRefProc");


//     int a = GetLastError();

//     std::cout << "error: " << a << std::endl;
//     // HWND hwnd = FindWindow(nullptr, _T("Google - Google Chrome"));
//     hwnd = FindWindow(nullptr, parentTitleName.c_str());

//     if (hwnd == nullptr) {
//         std::cout << "hwnd is null" << std::endl;
//         FreeLibrary(hdll);
//         return 12345;
//     }
//     std::cout << "hwnd: " << hwnd << GetLastError() << std::endl;
// //    auto f = boost::bind(&test, hwnd);
// //    boost::thread t(f);


//     DWORD dwThreadID = GetWindowThreadProcessId(hwnd, NULL);
//     std::cout << "dwThreadID: " << dwThreadID << GetLastError() << std::endl;
//     hook = SetWindowsHookEx(WH_CALLWNDPROCRET, hproc, hdll, dwThreadID);
//     std::cout << "HOOK_SRC: " << hook << GetLastError() << std::endl;
// //    std::cout << boost::thread::hardware_concurrency() << std::endl;


// ////        char c = 'a';
// ////        std::cout << "c " << c << std::endl;



//     //  managed_shared_memory segment1(open_only, parentRect);
//     //  fprintf(file, "error (%d) \n", GetLastError());
//     //std::pair<RECT *, managed_shared_memory::size_type> res1 = segment1.find<RECT>(parentRect);
//     //    fprintf(file, "error (%d) \n", GetLastError());

//     //  RECT *rect = res1.first;
//     //  segment1.destroy<HWND>(parentRect);


// ////        fprintf(file, "Move or size (%d, %d, %d, %d) for target window.\n", rect->left, rect->right, rect->top,
// ////                rect->bottom);

//     FreeLibrary(hdll);
    return 0;
}

bool CreateVideoWindow(HWND hwnd) {

    WNDCLASSEX wce = {0};
    wce.cbSize = sizeof(wce);
    wce.cbClsExtra = 0;
    wce.cbWndExtra = 0;
    wce.hbrBackground = (HBRUSH) (COLOR_WINDOW + 1);
    wce.hCursor = NULL;
    wce.hIcon = NULL;
    wce.hIconSm = NULL;
    wce.hInstance = NULL;
//    wce.lpfnWndProc = WndProc;
    wce.lpszClassName = _T("TUPMsgWnd");
    wce.lpszMenuName = NULL;
    wce.style = CS_HREDRAW | CS_VREDRAW;
    ATOM nAtom = RegisterClassEx(&wce);
    DWORD err = GetLastError();
    if (!nAtom) {

        std::cout << "reg fail" << err;

        //return 0;
        return true;
    }
    std::cout << "reg wnd error " << GetLastError() << "  " << std::endl;
    //RECT rect = {0};
    //GetWindowRect(g_WndBeAttached, &rect);


    HWND hwnd222 = CreateWindowEx(NULL, _T("TUPMsgWnd"), _T("VideoWnd"),
                                  WS_OVERLAPPEDWINDOW | WS_CHILD /*| WS_VISIBLE*/ | WS_POPUP,
                                  100, 100, 100, 100,
                                  hwnd, nullptr, NULL, NULL);


    std::cout << "create wnd error " << GetLastError() << "  " << hwnd222 << std::endl;
    ShowWindow(hwnd222, SW_SHOW);
    std::cout << "show wnd error " << GetLastError() << "  " << std::endl;
    //PostMessage(hwnd222, UM_SET_PARENT_HWND, hwnd, NULL);

    SendNotifyMessage(hwnd, UM_SET_PARENT_HWND, 0, (LPARAM) hwnd222);
    MSG msg;
    while (GetMessage(&msg, 0, 0, 0)) {
        TranslateMessage(&msg);
        DispatchMessage(&msg);
    }
    return true;
}