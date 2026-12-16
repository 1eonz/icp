#include "CButton.h"
#include "wsService_d.h"

LRESULT BtnWndProc(HWND hWnd, UINT msg, WPARAM wParam, LPARAM lParam)

{
	if (auto window_ptr = reinterpret_cast<CButton *>(GetWindowLongPtrW(hWnd, GWLP_USERDATA))) {
		switch (msg) {
			case WM_PAINT: {
				LOG_ENTER;
				BITMAP    bminfo;
				HBITMAP hbm = window_ptr->GetBgBmp();
				GetObject(hbm, sizeof(bminfo), &bminfo);
				PAINTSTRUCT    ps;
				HDC dc = BeginPaint(hWnd, &ps);
				HDC memdc = CreateCompatibleDC(dc);
				SelectObject(memdc, hbm);
				BitBlt(dc, 0, 0, bminfo.bmWidth, bminfo.bmHeight, memdc, 0, 0, SRCCOPY);
				DeleteDC(memdc);
				EndPaint(hWnd, &ps);
				break;
			}
			case WM_MOUSEMOVE: {
				if (window_ptr->isIn == false) {
					window_ptr->isIn = true;
					RedrawWindow(hWnd, 0, 0, RDW_INVALIDATE | RDW_UPDATENOW);
				}
				
				if (!window_ptr->isFocus) {
					TRACKMOUSEEVENT tme;
					tme.cbSize = sizeof(tme);
					tme.hwndTrack = hWnd;
					tme.dwFlags = TME_HOVER | TME_LEAVE;
					tme.dwHoverTime = 1;
					TrackMouseEvent(&tme);
					window_ptr->isFocus = true;
				}
				break;
			}
			case WM_LBUTTONDOWN: {
				if (window_ptr->isPressed == false) {
					window_ptr->isPressed = true;
					RedrawWindow(hWnd, 0, 0, RDW_INVALIDATE | RDW_UPDATENOW);
				}
				
				break;
			}
			case WM_LBUTTONUP: {
				if (window_ptr->isPressed == true) {
					window_ptr->isPressed = false;
					RedrawWindow(hWnd, 0, 0, RDW_INVALIDATE | RDW_UPDATENOW);
					if (window_ptr->isIn && window_ptr->func) {
						window_ptr->func(window_ptr->funcHwnd);
					}
				}
				break;
			}
			case WM_MOUSELEAVE: {
				window_ptr->isFocus = false;
				if (window_ptr->isIn == true) {
					window_ptr->isIn = false;
					RedrawWindow(hWnd, 0, 0, RDW_INVALIDATE | RDW_UPDATENOW);
				}
				break;
			}
		}
	}
	return DefWindowProc(hWnd, msg, wParam, lParam);//调用控件重绘
}

CButton::CButton(int w, int h) : width(w)
	, height(h)
	, isFocus(false)
	, isIn(false)
	, isPressed(false)
{

}

void CButton::Create(LPCWSTR lpClassName, HWND hWndParent, int x, int y)
{
	LOG_ENTER;
	hwnd = CreateWindowExW(0, lpClassName, LPCWSTR("btn"),
		WS_CHILD | WS_VISIBLE | WS_SYSMENU, x, y, width, height,
		hWndParent, NULL, (HINSTANCE)GetWindowLong(hWndParent, GWL_HINSTANCE), this);
	if (!hwnd) {
		auto errorCode = GetLastError();
		LOG_ERR << "failed to create window, error is " << errorCode;
		return;
	}
	parentHwnd = hWndParent;
	GetWindowLong(hwnd, GWL_WNDPROC/* -4 */);	//保存原窗口消息处理函数地址
	lpfnOldProc = (WNDPROC)SetWindowLong(hwnd, GWL_WNDPROC, (DWORD)BtnWndProc);
	ShowWindow(hwnd, SW_SHOW);
}


void CButton::PrepareImage(LPCSTR norPath, LPCSTR hoverPath, LPCSTR pressPath)
{
	normalBmp = (HBITMAP)::LoadImage(
		NULL,
		norPath,
		IMAGE_BITMAP,
		width, height,
		LR_DEFAULTCOLOR | LR_DEFAULTSIZE | LR_LOADFROMFILE);

	hoverBmp = (HBITMAP)::LoadImage(
		NULL,
		hoverPath,
		IMAGE_BITMAP,
		width, height,
		LR_DEFAULTCOLOR | LR_DEFAULTSIZE | LR_LOADFROMFILE);

	pressBmp = (HBITMAP)::LoadImage(
		NULL,
		hoverPath,
		IMAGE_BITMAP,
		width, height,
		LR_DEFAULTCOLOR | LR_DEFAULTSIZE | LR_LOADFROMFILE);
}

HBITMAP CButton::GetBgBmp()
{
	if (isPressed) {
		return pressBmp;
	}
	if (isIn) {
		return hoverBmp;
	}
	return normalBmp;
}

void CButton::RegisterClickFunc(std::function<void(HWND)> callback, HWND wnd)
{
	func = callback;
	funcHwnd = wnd;
}

void CButton::Show()
{
	if (hwnd) {
		ShowWindow(hwnd, SW_SHOW);
	}
}