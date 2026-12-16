#ifndef UI_HELPER_H
#define UI_HELPER_H

#define WIN32_LEAN_AND_MEAN
#include <Windows.h>
#include <memory>
struct hwnd_deleter {
	using pointer = HWND;

	auto operator()(HWND handle) const -> void {
		::DestroyWindow(handle);
	}
};
using unique_handle = std::unique_ptr<HWND, hwnd_deleter>;

enum DEAMON_CMD_NOTIFY {
	DEAMON_NOTIFY_CMD_CLOSE = 0x5000
};

#endif // !UI_HELPER_H
