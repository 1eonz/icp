#ifndef CBUTTON_H
#define CBUTTON_H
#include "UiHelper.h"
#include <functional>

class CButton {
public:
	CButton(int w, int h);
	void Create(LPCWSTR lpClassName, HWND hWndParent,int x, int y);
	void PrepareImage(LPCSTR norPath, LPCSTR hoverPath, LPCSTR pressPath);
	void RegisterClickFunc(std::function<void(HWND)> callback, HWND wnd);
	HBITMAP GetBgBmp();
	void Show();
public:
	WNDPROC lpfnOldProc;
	bool isFocus;
	bool isPressed;
	bool isIn;
	HWND funcHwnd;
	HWND parentHwnd;
	std::function<void(HWND)> func;
private:
	int width;
	int height;
	HWND hwnd;
	HBITMAP normalBmp;
	HBITMAP hoverBmp;
	HBITMAP pressBmp;
	
};
#endif // !CBUTTON_H
