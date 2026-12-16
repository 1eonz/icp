#include <utility>

//
// Created by p00451414 on 2019/6/28.
//

#include "BorderlessWindow.h"
#include <utility>
#include <stdexcept>
#include <system_error>

#include <windowsx.h>
#include <dwmapi.h>
#include "resource.h"
#include "StringUtil.h"
#include <dwmapi.h>
#include "wsService_d.h"
#include "NativeWindowDevice.h"
#pragma comment(lib, "dwmapi.lib")

#include <iostream>
namespace {
	const int ID_TIMER = 1;
	const int TIMER_ELAPSE_U = 300;
}


const std::string NativeWindowClassName = "IcpNativeWindow";
wchar_t *classNamePtr = new wchar_t[MAX_STR_LEN];

const float Scale = 1.75;
int default_width = 640;
int default_height = 480;

// we cannot just use WS_POPUP style
// WS_THICKFRAME: without this the window cannot be resized and so aero snap, de-maximizing and minimizing won't work
// WS_SYSMENU: enables the context menu with the move, close, maximize, minize... commands (shift + right-click on the task bar item)
// WS_CAPTION: enables aero minimize animation/transition
// WS_MAXIMIZEBOX, WS_MINIMIZEBOX: enable minimize/maximize
enum class Style : DWORD {
	windowed = WS_OVERLAPPEDWINDOW | WS_THICKFRAME | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX,
	aero_borderless = WS_POPUP | WS_THICKFRAME | WS_CAPTION | WS_SYSMENU /* | WS_MAXIMIZEBOX | WS_MINIMIZEBOX */,
	basic_borderless = WS_POPUP | WS_THICKFRAME | WS_SYSMENU | WS_MAXIMIZEBOX | WS_MINIMIZEBOX
};

auto maximized(HWND hwnd) -> bool {
	WINDOWPLACEMENT placement;
	if (!GetWindowPlacement(hwnd, &placement)) {
		return false;
	}

	return placement.showCmd == SW_MAXIMIZE;
}

/* Adjust client rect to not spill over monitor edges when maximized.
	* rect(in/out): in: proposed window rect, out: calculated client rect
	* Does nothing if the window is not maximized.
	*/
auto adjust_maximized_client_rect(HWND window, RECT &rect) -> void {
	if (!maximized(window)) {
		return;
	}

	auto monitor = MonitorFromWindow(window, MONITOR_DEFAULTTONULL);
	if (!monitor) {
		return;
	}

	MONITORINFO monitor_info{};
	monitor_info.cbSize = sizeof(monitor_info);
	if (!GetMonitorInfoW(monitor, &monitor_info)) {
		return;
	}

	// when maximized, make the client area fill just the monitor (without task bar) rect,
	// not the whole window rect which extends beyond the monitor.
	rect = monitor_info.rcWork;
}

auto last_error(const std::string &message, unsigned long errorCode) -> std::system_error {
	return std::system_error(
		std::error_code(errorCode, std::system_category()),
		message
	);
}

auto composition_enabled() -> bool {
	BOOL composition_enabled = FALSE;
	bool success = DwmIsCompositionEnabled(&composition_enabled) == S_OK;
	return composition_enabled && success;
}


auto CALLBACK WindowProc(HWND hwnd, UINT msg, WPARAM wparam, LPARAM lparam) noexcept -> LRESULT {
	if (msg == WM_NCCREATE) {
		auto userdata = reinterpret_cast<CREATESTRUCTW *>(lparam)->lpCreateParams;
		// store window instance pointer in window user data
		SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(userdata));
	}
	if (auto window_ptr = reinterpret_cast<BorderlessWindow *>(GetWindowLongPtrW(hwnd, GWLP_USERDATA))) {
		auto &window = *window_ptr;

		switch (msg) {
		case WM_TIMER:
			
			POINT pt;
			GetCursorPos(&pt);//获取坐标
			RECT rc;
			GetWindowRect(hwnd, &rc);
			if ( PtInRect(&rc, pt) ) {
				window.controlWindow.Show();
			} else {
				window.controlWindow.Hide();
			}
			break;
		case WM_NCCALCSIZE: {
			if (wparam == TRUE && window.borderless) {
				auto &params = *reinterpret_cast<NCCALCSIZE_PARAMS *>(lparam);
				adjust_maximized_client_rect(hwnd, params.rgrc[0]);
				return 0;
			}
			break;
		}
		case WM_NCHITTEST: {
			// When we have no border or title bar, we need to perform our
			// own hit testing to allow resizing and moving.
			if (window.borderless) {
				return window.hit_test(POINT{
						GET_X_LPARAM(lparam),
						GET_Y_LPARAM(lparam)
					});
			}
			break;
		}
		
		case WM_MOVE:
		case WM_SIZE: {
			window.controlWindow.UpdatePos();
			break;
		}
		case WM_NCACTIVATE: {
			if (!composition_enabled()) {
				// Prevents window frame reappearing on window activation
				// in "basic" theme, where no aero shadow is present.
				return 1;
			}
			break;
		}
		case WM_CLOSE: {
			DestroyWindow(hwnd);
			return 0;
		}
		case WM_DESTROY: {
			KillTimer(hwnd, ID_TIMER);
			NativeWindowDevice::ClearWindowHandle(hwnd);
			PostQuitMessage(0);
			return 0;
		}
		}
	}

	return DefWindowProcW(hwnd, msg, wparam, lparam);
}

void RegisterWindowClass() {
	WNDCLASSEXW wcx{ 0 };
	StringUtil::stringToLPCWSTR(NativeWindowClassName, classNamePtr);
	wcx.cbSize = sizeof(wcx);
	wcx.cbClsExtra = 0;
	wcx.cbWndExtra = 0;
	wcx.hIcon = LoadIcon(GetModuleHandle(NULL), MAKEINTRESOURCE(IDI_ICON2));
	wcx.hIconSm = nullptr;

	wcx.style = CS_HREDRAW | CS_VREDRAW;
	wcx.hInstance = nullptr;
	wcx.lpfnWndProc = WindowProc;
	wcx.lpszClassName = classNamePtr;

	wcx.lpszMenuName = nullptr;
	wcx.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
	wcx.hCursor = nullptr;
	const ATOM result = RegisterClassExW(&wcx);
	if (!result) {
		auto errorCode = GetLastError();
		LOG_ERR << "failed to register window class, error is " << GetLastError();
	}
}



auto select_borderless_style() -> Style {
	return composition_enabled() ? Style::aero_borderless : Style::basic_borderless;
}

auto set_shadow(HWND handle, bool enabled) -> void {
	if (composition_enabled()) {
		static const MARGINS shadow_state[2]{ {0, 0, 0, 0},
											 {1, 1, 1, 1} };
		DwmExtendFrameIntoClientArea(handle, &shadow_state[enabled]);
	}
}


auto create_window(void *userdata, std::string winName, int width, int height, int x, int y) -> unique_handle {

	int scree_width = GetSystemMetrics(SM_CXFULLSCREEN);
	int screen_height = GetSystemMetrics(SM_CYFULLSCREEN);
	LOG_INF << "scree_width is " << scree_width << ", screen_height is "<< screen_height;
    width = width >= scree_width ? scree_width : width;
    height = height >= screen_height ? screen_height : height;


	if (x < 0) {
		x = abs(scree_width - width);
	}

	if (y < 0) {
		y = abs(screen_height - height);
	}
	LOG_INF << "x is " << x << ", y is " << y<<", width is "<<width<<", height is "<<height;
	wchar_t winNameArray[MAX_STR_LEN];
	StringUtil::stringToLPCWSTR(std::move(winName), winNameArray);
	auto handle = CreateWindowExW(
		0, classNamePtr, winNameArray,
		static_cast<DWORD>(Style::aero_borderless),
		x, y, width, height,
		nullptr, nullptr, nullptr, userdata
	);

	if (!handle) {
		auto errorCode = GetLastError();
		LOG_ERR << "failed to create window, error is " << errorCode;
		throw last_error("failed to create window", errorCode);
	}
	return unique_handle{ handle };
}

BorderlessWindow::BorderlessWindow(std::string winName, int width, int height, int x, int y, long cid)
        : handle{create_window(this, std::move(winName), width, height, x, y)}, id(cid), controlWindow(cid), isFocus(false){
    set_borderless(borderless);
    set_borderless_shadow(borderless_shadow);
	HWND hForeWnd = GetForegroundWindow();
	DWORD dwForeID = GetWindowThreadProcessId(hForeWnd, NULL);
	DWORD dwCurID = GetCurrentThreadId();
	AttachThreadInput(dwCurID, dwForeID, TRUE);
	ShowWindow(handle.get(), SW_SHOW);
	controlWindow.Create(classNamePtr, handle.get());
	//SetWindowPos(cWnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE);
	SetWindowPos(handle.get(), HWND_TOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE);
	SetWindowPos(handle.get(), HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE);
	SetForegroundWindow(handle.get());
	controlWindow.UpdatePos();
	controlWindow.Hide();
	
	
	AttachThreadInput(dwCurID, dwForeID, FALSE);
	SetTimer(handle.get(), ID_TIMER, TIMER_ELAPSE_U, NULL);

}


void BorderlessWindow::set_borderless(bool enabled) {
	Style new_style = (enabled) ? select_borderless_style() : Style::windowed;
	Style old_style = static_cast<Style>(GetWindowLongPtrW(handle.get(), GWL_STYLE));

	if (new_style != old_style) {
		borderless = enabled;

		SetWindowLongPtrW(handle.get(), GWL_STYLE, static_cast<LONG>(new_style));

		// when switching between borderless and windowed, restore appropriate shadow state
		set_shadow(handle.get(), borderless_shadow && (new_style != Style::windowed));

		// redraw frame
		SetWindowPos(handle.get(), nullptr, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE);
		ShowWindow(handle.get(), SW_SHOW);
	}
}

void BorderlessWindow::set_borderless_shadow(bool enabled) {
	if (borderless) {
		borderless_shadow = enabled;
		set_shadow(handle.get(), enabled);
	}
}

void adjustRect(WPARAM &wParam, LPARAM &lParam) {
	auto &rect = *reinterpret_cast<RECT *>(lParam);
	switch (wParam) {
		//拖动下边，改变右边
	case WMSZ_BOTTOM: {
		rect.right = (long)(rect.left + (rect.bottom - rect.top) * Scale);
		break;
	}

					  //拖动左边,改变下边
	case WMSZ_LEFT: {
		rect.bottom = (long)(rect.top + (rect.right - rect.left) / Scale);
		break;
	}
					//拖动右边，改变下边
	case WMSZ_RIGHT: {
		rect.bottom = (long)(rect.top + (rect.right - rect.left) / Scale);
		break;
	}
					 //拖动上边，改变右边
	case WMSZ_TOP: {
		rect.right = (long)(rect.left + (rect.bottom - rect.top) * Scale);
		break;
	}
				   //左上角，改变左上角
	case WMSZ_TOPLEFT: {

		rect.right = (long)(rect.left + (rect.bottom - rect.top) * Scale);
		break;
	}
					   //右上角,改变下边
	case WMSZ_TOPRIGHT: {
		rect.bottom = (long)((rect.right - rect.left) / Scale + rect.top);
		break;
	}
						//左下角，改变右边
	case WMSZ_BOTTOMLEFT: {
		rect.right = (long)(rect.left + (rect.bottom - rect.top) * Scale);
		break;
	}
						  //右下角，改变左边
	case WMSZ_BOTTOMRIGHT: {
		rect.left = (long)(rect.right - (rect.bottom - rect.top) * Scale);
		break;
	}
	default: {
		break;
	}
	}
}



auto BorderlessWindow::hit_test(POINT cursor) const -> LRESULT {
	// identify borders and corners to allow resizing the window.
	// Note: On Windows 10, windows behave differently and
	// allow resizing outside the visible window frame.
	// This implementation does not replicate that behavior.
	const POINT border{
			GetSystemMetrics(SM_CXFRAME) + GetSystemMetrics(SM_CXPADDEDBORDER),
			GetSystemMetrics(SM_CYFRAME) + GetSystemMetrics(SM_CXPADDEDBORDER)
	};
	RECT window;
	if (!GetWindowRect(handle.get(), &window)) {
		return HTNOWHERE;
	}

	const auto drag = borderless_drag ? HTCAPTION : HTCLIENT;

	enum region_mask {
		client = 0b0000,
		left = 0b0001,
		right = 0b0010,
		top = 0b0100,
		bottom = 0b1000,
	};

	const auto result =
		left * (cursor.x < (window.left + border.x)) |
		right * (cursor.x >= (window.right - border.x)) |
		top * (cursor.y < (window.top + border.y)) |
		bottom * (cursor.y >= (window.bottom - border.y));

	switch (result) {
	case left:
		return borderless_resize ? HTLEFT : drag;
	case right:
		return borderless_resize ? HTRIGHT : drag;
	case top:
		return borderless_resize ? HTTOP : drag;
	case bottom:
		return borderless_resize ? HTBOTTOM : drag;
	case top | left:
		return borderless_resize ? HTTOPLEFT : drag;
	case top | right:
		return borderless_resize ? HTTOPRIGHT : drag;
	case bottom | left:
		return borderless_resize ? HTBOTTOMLEFT : drag;
	case bottom | right:
		return borderless_resize ? HTBOTTOMRIGHT : drag;
	case client:
		return drag;
	default:
		return HTNOWHERE;
	}
}

auto BorderlessWindow::HandleMsg(MSG& msg) -> void {
	
}