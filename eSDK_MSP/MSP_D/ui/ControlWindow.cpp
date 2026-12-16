#include "ControlWindow.h"
#include "wsService_d.h"
#include "WsManager.h"

namespace {
	const int BTN_WIDTH = 30;
	const int BTN_HEIGHT = 30;
	const int TOOLWIN_WIDTH = BTN_WIDTH * 2;
	const int TOOLWIN_HEIGHT = BTN_HEIGHT;
}

LRESULT ControlWndProc(HWND hWnd, UINT msg, WPARAM wParam, LPARAM lParam)
{
	if (auto window_ptr = reinterpret_cast<ControlWindow *>(GetWindowLongPtrW(hWnd, GWLP_USERDATA))) {
	
	}
	return DefWindowProc(hWnd, msg, wParam, lParam);//µ÷ÓÃ¿Ø¼þÖØ»æ
}

ControlWindow::ControlWindow(long cid) : id(cid)
, hwnd(nullptr)
, parentHwnd(nullptr)
, width(0)
, height(0)
, minBtn(BTN_WIDTH, BTN_HEIGHT)
, maxBtn(BTN_WIDTH, BTN_HEIGHT)
, closeBtn(BTN_WIDTH, BTN_HEIGHT)
, isFocus(false)
{

}

void ControlWindow::Create(LPCWSTR lpClassName, HWND hWndParent)
{
	RECT wnd;
	GetWindowRect(hWndParent, &wnd);

	hwnd = CreateWindowExW(0, lpClassName, LPCWSTR("ControlWindow"),
		WS_POPUP | WS_VISIBLE | WS_SYSMENU, wnd.right-width, wnd.top, TOOLWIN_WIDTH, TOOLWIN_HEIGHT,
		hWndParent, NULL, (HINSTANCE)GetWindowLong(hWndParent, GWL_HINSTANCE), this);
	if (!hwnd) {
		auto errorCode = GetLastError();
		LOG_ERR << "failed to create window, error is " << errorCode;
		return;
	}

	SetWindowLong(hwnd, GWL_EXSTYLE, GetWindowLong(hwnd, GWL_EXSTYLE) | WS_EX_LAYERED);
	//SetLayeredWindowAttributes(hwnd, RGB(255,255,255), 0, LWA_COLORKEY);
	SetLayeredWindowAttributes(hwnd, 0, 120, LWA_ALPHA);

	PrepareUI(lpClassName);
	
	this->width = TOOLWIN_WIDTH;
	this->height = TOOLWIN_HEIGHT;
	this->parentHwnd = hWndParent;
	PrepareBtnCallback();
	//GetWindowLong(hwnd, GWL_WNDPROC/* -4 */);
	//SetWindowLong(hwnd, GWL_WNDPROC, (DWORD)ControlWndProc);

	// ºÚÉ«±³¾°Èõ»¯±³¾°ÉÁË¸
	HBRUSH brush = CreateSolidBrush(RGB(0, 0, 0));
	SetClassLong(hwnd, GCL_HBRBACKGROUND, (long)brush);

	//ShowWindow(hwnd, SW_SHOW);
}

void ControlWindow::UpdatePos()
{
	RECT wnd;
	GetWindowRect(parentHwnd, &wnd);
	SetWindowPos(hwnd, HWND_TOP, wnd.right-width, wnd.top, 0, 0, SWP_NOSIZE);
}

void ControlWindow::PrepareUI(LPCWSTR lpClassName)
{
	minBtn.PrepareImage(TEXT("images/minNormal.bmp"), TEXT("images/minHover.bmp"), TEXT("images/minPress.bmp"));
	minBtn.Create(lpClassName, hwnd, 0, 0);

	/*maxBtn.PrepareImage(TEXT("images/maxNormal.bmp"), TEXT("images/maxHover.bmp"), TEXT("images/maxPress.bmp"));
	maxBtn.Create(lpClassName, hwnd, 40, 0);*/

	closeBtn.PrepareImage(TEXT("images/closeNormal.bmp"), TEXT("images/closeHover.bmp"), TEXT("images/closePress.bmp"));
	closeBtn.Create(lpClassName, hwnd, BTN_WIDTH*1, 0);
}

void ControlWindow::PrepareBtnCallback()
{
	minBtn.RegisterClickFunc([](HWND hwnd){
		LOG_ERR << "RegisterClickFunc SW_SHOWMAXIMIZED" << hwnd;
		ShowWindow(hwnd, SW_SHOWMINIMIZED);
	}, parentHwnd);

	closeBtn.RegisterClickFunc([=](HWND hwnd) {
		LOG_ERR << "RegisterClickFunc close" << hwnd;
		Json::Value jsonRsp;
		jsonRsp["description"] = "close_window";
		jsonRsp["rsp"] = DEAMON_NOTIFY_CMD_CLOSE;
		jsonRsp["windowHandle"] = Json::Value(Json::Int64(hwnd));
		WsManager::getInstance()->send(id, jsonRsp.toStyledString());
	}, parentHwnd);

	
	//maxBtn.RegisterClickFunc([](HWND hwnd) {
	//	LOG_ERR << "RegisterClickFunc SW_SHOWMAXIMIZED" << hwnd;
	//	ShowWindow(hwnd, SW_SHOWMAXIMIZED);
	//}, parentHwnd);
}

void ControlWindow::Show()
{
	if (hwnd) {
		ShowWindow(hwnd, SW_SHOW);
	}
	
}

void ControlWindow::Hide()
{
	if (hwnd) {
		ShowWindow(hwnd, SW_HIDE);
	}
}